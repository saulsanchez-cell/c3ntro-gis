-- Que hace: aviso a Conectividad desde FichaUO: destinatarios, lista de quien puede enviar y cola/registro de envios; escribe y hace commit.
-- Proyecto: SIGOprueba (iadojhaibxpnirzijivf), y despues produccion tal cual (ver ../2026-12-14_aviso-conectividad_produccion/README.md).
-- Reversa: db-changes/2026-12-14_aviso-conectividad_reversa.sql (antes, revertir el frontend si ya se fusiono).
-- Resultado esperado: sin filas y sin error. Si aborta porque la base no esta como en el 00, no queda nada escrito: mandar el mensaje completo.
-- Estado: PROPUESTO, NO APLICADO
--
-- Decisiones de Saul (2026-12-14):
--   - Reciben el coordinador de Conectividad y un correo general del area. Los
--     correos los agrega el coordinador desde la app; no van en el repo.
--   - Se manda el "Aviso a Conectividad" (el PDF del boton AVISO CONECTIVIDAD),
--     no el certificado completo.
--   - Al inicio solo Saul envia; despues hasta 3 personas mas. El correo sale
--     siempre desde el Gmail del coordinador (script SIGO correos).
--
-- Como funciona:
--   - destinatarios_correo: lista de correos por tipo ('conectividad'). Solo
--     @c3ntro.com, en minusculas. La lee quien puede enviar; la escribe el
--     coordinador (es_coordinador()).
--   - enviadores_conectividad: quien ve y puede usar ENVIAR A CONECTIVIDAD. La
--     edita el coordinador. Nace con el UUID fijo del coordinador (Saul) si
--     existe en esta base. Ser coordinador NO basta para enviar: hay que estar
--     en la lista (asi Sergio no lo ve hasta que se le agregue).
--   - envios_conectividad: cola y registro a la vez. El boton inserta una fila;
--     el trigger fija quien la pidio, copia los destinatarios activos, toma el
--     ultimo checklist (debe ser Aprobado) y su revision, y exige que la UO este
--     Validada o Cerrada y que no haya otro envio pendiente de la misma UO.
--     El script SIGO correos la toma cada 10 minutos por sigo-api y la marca
--     (enviado, prueba o error) con la llave de servicio. Nadie edita ni borra;
--     solo se puede cancelar una fila pendiente (quien la pidio o el coordinador).

begin;

do $$
begin
  if to_regclass('public.envios_conectividad') is not null
     or to_regclass('public.destinatarios_correo') is not null
     or to_regclass('public.enviadores_conectividad') is not null then
    raise exception 'Alguna tabla del aviso a Conectividad ya existe. Abortado.';
  end if;
  if md5(replace(pg_get_functiondef('public.es_coordinador()'::regprocedure), E'\r', ''))
       is distinct from '9ed2b30dd261b6d3243aad357c727dad' then
    raise exception 'es_coordinador() no es la de la fase 1 (md5 distinto). Abortado.';
  end if;
end $$;

-- -----------------------------------------------------------------------------
-- Destinatarios
-- -----------------------------------------------------------------------------

create table public.destinatarios_correo (
  id         uuid primary key default gen_random_uuid(),
  tipo       text not null default 'conectividad' check (tipo in ('conectividad')),
  correo     text not null check (
               char_length(correo) <= 120
               and correo = lower(btrim(correo))
               and correo ~ '^[a-z0-9._%+-]+@c3ntro\.com$'),
  nombre     text check (nombre is null or char_length(nombre) <= 80),
  activo     boolean not null default true,
  creado_por uuid references public.profiles(id) default auth.uid(),  -- null si se carga desde el SQL Editor
  created_at timestamptz not null default now(),
  unique (tipo, correo)
);

comment on table public.destinatarios_correo is
  'Correos que reciben los envios de SIGO (por ahora solo tipo conectividad). Solo @c3ntro.com. Solo el coordinador escribe.';

alter table public.destinatarios_correo enable row level security;
revoke all on table public.destinatarios_correo from public, anon, authenticated;
grant select, insert, update, delete on table public.destinatarios_correo to authenticated;

-- -----------------------------------------------------------------------------
-- Quien puede enviar
-- -----------------------------------------------------------------------------

create table public.enviadores_conectividad (
  profile_id uuid primary key references public.profiles(id) on delete cascade,
  creado_por uuid references public.profiles(id) default auth.uid(),
  created_at timestamptz not null default now()
);

comment on table public.enviadores_conectividad is
  'Quien puede usar ENVIAR A CONECTIVIDAD en FichaUO. El correo sale siempre desde la cuenta del coordinador. Solo el coordinador agrega o quita.';

alter table public.enviadores_conectividad enable row level security;
revoke all on table public.enviadores_conectividad from public, anon, authenticated;
grant select, insert, delete on table public.enviadores_conectividad to authenticated;

create policy enviadores_conectividad_select on public.enviadores_conectividad
  for select to authenticated using (true);
create policy enviadores_conectividad_insert on public.enviadores_conectividad
  for insert to authenticated
  with check (public.es_coordinador() and creado_por = auth.uid());
create policy enviadores_conectividad_delete on public.enviadores_conectividad
  for delete to authenticated using (public.es_coordinador());

-- No es SECURITY DEFINER: lee con la sesion de quien llama (las dos tablas las
-- lee cualquier sesion).
create function public.puede_enviar_conectividad()
returns boolean
language sql
stable
set search_path = ''
as $$
  select coalesce((select p.activo is distinct from false
                     from public.enviadores_conectividad e
                     join public.profiles p on p.id = e.profile_id
                    where e.profile_id = auth.uid()), false)
$$;

revoke all on function public.puede_enviar_conectividad() from public, anon, authenticated;
grant execute on function public.puede_enviar_conectividad() to authenticated;

create policy destinatarios_correo_select on public.destinatarios_correo
  for select to authenticated
  using (public.es_coordinador() or public.puede_enviar_conectividad());
create policy destinatarios_correo_insert on public.destinatarios_correo
  for insert to authenticated
  with check (public.es_coordinador() and creado_por = auth.uid());
create policy destinatarios_correo_update on public.destinatarios_correo
  for update to authenticated
  using (public.es_coordinador()) with check (public.es_coordinador());
create policy destinatarios_correo_delete on public.destinatarios_correo
  for delete to authenticated using (public.es_coordinador());

-- -----------------------------------------------------------------------------
-- Cola y registro de envios
-- -----------------------------------------------------------------------------

create table public.envios_conectividad (
  id             uuid primary key default gen_random_uuid(),
  uo_id          uuid not null references public.unidades_operativas(id) on delete cascade,
  resultado_id   uuid not null references public.checklist_resultados(id) on delete cascade,
  no_revision    integer,
  destinatarios  text[] not null check (cardinality(destinatarios) between 1 and 20),
  solicitado_por uuid not null references public.profiles(id) default auth.uid(),
  solicitado_en  timestamptz not null default now(),
  estado         text not null default 'pendiente'
                   check (estado in ('pendiente', 'enviado', 'prueba', 'error', 'cancelado')),
  enviado_en     timestamptz,
  enviado_a      text[],
  error          text check (error is null or char_length(error) <= 500),
  cancelado_por  uuid references public.profiles(id)
);

comment on table public.envios_conectividad is
  'Cola y registro del aviso a Conectividad. La app inserta (pendiente) y puede cancelar una pendiente; el script SIGO correos la marca por sigo-api (enviado, prueba o error). Nadie edita ni borra.';

create index envios_conectividad_uo_idx on public.envios_conectividad (uo_id, solicitado_en desc);
create unique index envios_conectividad_un_pendiente on public.envios_conectividad (uo_id)
  where estado = 'pendiente';

alter table public.envios_conectividad enable row level security;
revoke all on table public.envios_conectividad from public, anon, authenticated;
grant select, insert on table public.envios_conectividad to authenticated;
grant update (estado, cancelado_por) on table public.envios_conectividad to authenticated;

create policy envios_conectividad_select on public.envios_conectividad
  for select to authenticated using (true);
create policy envios_conectividad_insert on public.envios_conectividad
  for insert to authenticated
  with check (public.puede_enviar_conectividad()
              and solicitado_por = auth.uid()
              and estado = 'pendiente');
create policy envios_conectividad_cancelar on public.envios_conectividad
  for update to authenticated
  using (estado = 'pendiente' and (solicitado_por = auth.uid() or public.es_coordinador()))
  with check (estado = 'cancelado' and cancelado_por = auth.uid());

-- Antes de insertar: fija los datos del envio para que la app no los elija.
-- No es SECURITY DEFINER: lee con la sesion de quien envia (UO, checklist y
-- destinatarios ya los puede leer).
create function public.preparar_envio_conectividad()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_estado    text;
  v_resultado record;
  v_para      text[];
begin
  new.solicitado_por := coalesce(auth.uid(), new.solicitado_por);
  new.solicitado_en  := now();
  new.estado         := 'pendiente';
  new.enviado_en     := null;
  new.enviado_a      := null;
  new.error          := null;
  new.cancelado_por  := null;

  select u.estado::text into v_estado
    from public.unidades_operativas u where u.id = new.uo_id;
  if v_estado is null then
    raise exception 'No se encontro la UO.';
  end if;
  if v_estado not in ('Validada', 'Cerrada') then
    raise exception 'La UO esta en %: solo se envia el aviso de una UO Validada o Cerrada.', v_estado;
  end if;

  select r.id, r.resultado, r.no_revision_al_momento into v_resultado
    from public.checklist_resultados r
   where r.uo_id = new.uo_id
   order by r.created_at desc
   limit 1;
  if v_resultado.id is null then
    raise exception 'La UO no tiene checklist guardado.';
  end if;
  if v_resultado.resultado is distinct from 'Aprobado' then
    raise exception 'El ultimo checklist de la UO no esta Aprobado.';
  end if;
  new.resultado_id := v_resultado.id;
  new.no_revision  := v_resultado.no_revision_al_momento;

  select array_agg(d.correo order by d.correo) into v_para
    from public.destinatarios_correo d
   where d.tipo = 'conectividad' and d.activo;
  if v_para is null then
    raise exception 'No hay destinatarios activos de Conectividad. El coordinador los agrega en CONFIGURAR.';
  end if;
  new.destinatarios := v_para;

  if exists (select 1 from public.envios_conectividad e
              where e.uo_id = new.uo_id and e.estado = 'pendiente') then
    raise exception 'Ya hay un envio pendiente de esta UO.';
  end if;

  return new;
end $$;

revoke all on function public.preparar_envio_conectividad() from public, anon, authenticated;

create trigger trg_preparar_envio_conectividad
  before insert on public.envios_conectividad
  for each row execute function public.preparar_envio_conectividad();

-- -----------------------------------------------------------------------------
-- Al inicio solo el coordinador (UUID fijo documentado en CLAUDE.md) puede enviar
-- -----------------------------------------------------------------------------

insert into public.enviadores_conectividad (profile_id, creado_por)
select p.id, null from public.profiles p
 where p.id = '7063db07-ed16-4ca5-8c98-53b63d128702';

commit;
