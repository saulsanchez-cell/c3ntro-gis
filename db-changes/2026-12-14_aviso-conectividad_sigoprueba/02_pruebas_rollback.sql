-- Que hace: pruebas del aviso a Conectividad (12) dentro de begin ... rollback, con perfiles, UO y checklist ficticios y SET LOCAL ROLE + request.jwt.claims; no deja datos.
-- Proyecto: SIGOprueba (iadojhaibxpnirzijivf). Solo despues de 01. No se corre en produccion.
-- Resultado esperado: 1 fila "OK: todas las pruebas pasaron (12)". Si una falla, el script se detiene con "FALLO <n> ..." y no queda nada: mandar el mensaje completo.
--
-- Perfiles ficticios:
--   C   e8000000-0000-4000-8000-0000000000c0  coordinador activo
--   E   e8000000-0000-4000-8000-0000000000e0  en la lista de quien envia
--   EI  e8000000-0000-4000-8000-0000000000e1  en la lista pero INACTIVO
--   N   e8000000-0000-4000-8000-0000000000d0  sin permiso
-- Correos de prueba: dominio @c3ntro.com con nombres que no existen (prueba.*).

begin;

do $$
begin
  if to_regclass('public.envios_conectividad') is null then
    raise exception 'Primero corre 01_escribe_cambio.sql';
  end if;
end $$;

create function pg_temp.verificar(p_prueba text, p_ok boolean)
returns void language plpgsql as $$
begin
  if p_ok is distinct from true then
    raise exception 'FALLO %', p_prueba;
  end if;
  raise notice 'OK   %', p_prueba;
end $$;

create function pg_temp.como(p_uid text)
returns void language plpgsql as $$
begin
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims', '{"sub":"' || p_uid || '","role":"authenticated"}', true);
end $$;

create function pg_temp.sin_sesion()
returns void language plpgsql as $$
begin
  perform set_config('role', 'none', true);  -- igual que RESET ROLE
  perform set_config('request.jwt.claims', '', true);
end $$;

insert into public.profiles (id, nombre, iniciales, rol, activo) values
  ('e8000000-0000-4000-8000-0000000000c0', 'Prueba Con C',  'PCC', 'coordinador',   true),
  ('e8000000-0000-4000-8000-0000000000e0', 'Prueba Con E',  'PCE', 'digitalizador', true),
  ('e8000000-0000-4000-8000-0000000000e1', 'Prueba Con EI', 'PCI', 'digitalizador', false),
  ('e8000000-0000-4000-8000-0000000000d0', 'Prueba Con N',  'PCN', 'digitalizador', true);

insert into public.unidades_operativas (id, referencia_operativa, nombre, tipo_proyecto, estado, metodo_constructivo, km_teoricos)
values ('e8000000-0000-4000-8000-0000000000a1', 'PRUEBA-CON-1', 'Proyecto de prueba PRUEBA-CON-1', 'Baseline', 'Validada', 'Aereo', 15),
       ('e8000000-0000-4000-8000-0000000000a2', 'PRUEBA-CON-2', 'Proyecto de prueba PRUEBA-CON-2', 'Baseline', 'En Validacion', 'Aereo', 15);

insert into public.checklist_versiones (id, version, descripcion, activa)
values ('e8000000-0000-4000-8000-0000000000f0', 'prueba-con', 'Version de prueba', false);
insert into public.checklist_resultados (id, uo_id, version_id, analista_id, resultado, no_revision_al_momento)
values ('e8000000-0000-4000-8000-0000000000f1', 'e8000000-0000-4000-8000-0000000000a1', 'e8000000-0000-4000-8000-0000000000f0',
        'e8000000-0000-4000-8000-0000000000d0', 'Aprobado', 2),
       ('e8000000-0000-4000-8000-0000000000f2', 'e8000000-0000-4000-8000-0000000000a2', 'e8000000-0000-4000-8000-0000000000f0',
        'e8000000-0000-4000-8000-0000000000d0', 'Aprobado', 1);

insert into public.enviadores_conectividad (profile_id, creado_por) values
  ('e8000000-0000-4000-8000-0000000000e0', null),
  ('e8000000-0000-4000-8000-0000000000e1', null);

-- -----------------------------------------------------------------------------
-- Estructura y permisos
-- -----------------------------------------------------------------------------

select pg_temp.verificar('01 tablas con RLS; anon y public sin nada; authenticated sin TRUNCATE, REFERENCES ni TRIGGER; envios sin DELETE ni UPDATE fuera de estado y cancelado_por',
  (select bool_and(c.relrowsecurity) from pg_class c
    where c.oid in ('public.destinatarios_correo'::regclass, 'public.enviadores_conectividad'::regclass, 'public.envios_conectividad'::regclass))
  and not has_table_privilege('anon', 'public.destinatarios_correo', 'select, insert, update, delete, truncate, references, trigger')
  and not has_table_privilege('anon', 'public.enviadores_conectividad', 'select, insert, update, delete, truncate, references, trigger')
  and not has_table_privilege('anon', 'public.envios_conectividad', 'select, insert, update, delete, truncate, references, trigger')
  and not has_table_privilege('public', 'public.envios_conectividad', 'select, insert, update, delete, truncate, references, trigger')
  and not has_table_privilege('authenticated', 'public.envios_conectividad', 'delete, truncate, references, trigger')
  and not has_table_privilege('authenticated', 'public.enviadores_conectividad', 'update, truncate, references, trigger')
  and not has_column_privilege('authenticated', 'public.envios_conectividad', 'destinatarios', 'update')
  and not has_column_privilege('authenticated', 'public.envios_conectividad', 'enviado_en', 'update')
  and has_column_privilege('authenticated', 'public.envios_conectividad', 'estado', 'update'));

select pg_temp.verificar('02 puede_enviar_conectividad y preparar_envio_conectividad: search_path vacio, no SECURITY DEFINER, sin EXECUTE para public ni anon',
  (select bool_and(coalesce(proconfig @> array['search_path=""'], false)
                   and not prosecdef
                   and not has_function_privilege('public', oid, 'execute')
                   and not has_function_privilege('anon', oid, 'execute'))
     from pg_proc where oid in ('public.puede_enviar_conectividad()'::regprocedure,
                                'public.preparar_envio_conectividad()'::regprocedure))
  and has_function_privilege('authenticated', 'public.puede_enviar_conectividad()', 'execute'));

-- -----------------------------------------------------------------------------
-- Destinatarios
-- -----------------------------------------------------------------------------

select pg_temp.como('e8000000-0000-4000-8000-0000000000c0');
do $$
begin
  insert into public.destinatarios_correo (correo, nombre) values ('prueba.conectividad@c3ntro.com', 'Prueba');
  begin
    insert into public.destinatarios_correo (correo) values ('alguien@gmail.com');
    raise exception 'FALLO 03 se acepto un correo fuera de @c3ntro.com';
  exception when check_violation then null;
  end;
  begin
    insert into public.destinatarios_correo (correo) values ('Prueba.Mayus@C3ntro.com');
    raise exception 'FALLO 03 se acepto un correo con mayusculas';
  exception when check_violation then null;
  end;
  begin
    insert into public.destinatarios_correo (correo) values ('x@c3ntro.com.mx');
    raise exception 'FALLO 03 se acepto un dominio parecido';
  exception when check_violation then null;
  end;
  raise notice 'OK   03 destinatarios: el coordinador agrega; solo @c3ntro.com en minusculas';
end $$;
select pg_temp.sin_sesion();

select pg_temp.como('e8000000-0000-4000-8000-0000000000e0');
do $$
declare v_n int;
begin
  if (select count(*) from public.destinatarios_correo where correo = 'prueba.conectividad@c3ntro.com') <> 1 then
    raise exception 'FALLO 04 quien envia no ve los destinatarios';
  end if;
  begin
    insert into public.destinatarios_correo (correo) values ('prueba.otro@c3ntro.com');
    raise exception 'FALLO 04 quien envia (no coordinador) agrego un destinatario';
  exception when insufficient_privilege then null;
  end;
  update public.destinatarios_correo set activo = false where correo = 'prueba.conectividad@c3ntro.com';
  get diagnostics v_n = row_count;
  if v_n <> 0 then raise exception 'FALLO 04 quien envia desactivo un destinatario'; end if;
  begin
    insert into public.enviadores_conectividad (profile_id) values ('e8000000-0000-4000-8000-0000000000d0');
    raise exception 'FALLO 04 quien envia agrego a otro a la lista';
  exception when insufficient_privilege then null;
  end;
  raise notice 'OK   04 quien envia ve los destinatarios pero no los cambia ni cambia la lista';
end $$;
select pg_temp.sin_sesion();

select pg_temp.como('e8000000-0000-4000-8000-0000000000d0');
select pg_temp.verificar('05 sin permiso: puede_enviar false y no ve destinatarios',
  public.puede_enviar_conectividad() = false
  and (select count(*) from public.destinatarios_correo) = 0);
select pg_temp.sin_sesion();

select pg_temp.como('e8000000-0000-4000-8000-0000000000e1');
select pg_temp.verificar('06 en la lista pero inactivo: puede_enviar false',
  public.puede_enviar_conectividad() = false);
select pg_temp.sin_sesion();

select pg_temp.como('e8000000-0000-4000-8000-0000000000c0');
select pg_temp.verificar('07 coordinador que no esta en la lista: puede_enviar false (la lista manda)',
  public.puede_enviar_conectividad() = false);
select pg_temp.sin_sesion();

-- -----------------------------------------------------------------------------
-- Envios
-- -----------------------------------------------------------------------------

select pg_temp.como('e8000000-0000-4000-8000-0000000000d0');
do $$
begin
  begin
    insert into public.envios_conectividad (uo_id) values ('e8000000-0000-4000-8000-0000000000a1');
    raise exception 'FALLO 08 alguien sin permiso pidio un envio';
  exception when insufficient_privilege or raise_exception then null;
  end;
  raise notice 'OK   08 sin permiso no se puede pedir un envio';
end $$;
select pg_temp.sin_sesion();

select pg_temp.como('e8000000-0000-4000-8000-0000000000e0');
do $$
declare v record;
begin
  -- Intenta poner sus propios destinatarios y estado: el trigger los reemplaza
  insert into public.envios_conectividad (uo_id, destinatarios, estado, solicitado_por)
  values ('e8000000-0000-4000-8000-0000000000a1', array['alguien@gmail.com'], 'enviado', 'e8000000-0000-4000-8000-0000000000c0');
  select * into v from public.envios_conectividad where uo_id = 'e8000000-0000-4000-8000-0000000000a1';
  if v.estado <> 'pendiente'
     or not ('prueba.conectividad@c3ntro.com' = any(v.destinatarios))
     or 'alguien@gmail.com' = any(v.destinatarios)
     or v.solicitado_por <> 'e8000000-0000-4000-8000-0000000000e0'
     or v.resultado_id <> 'e8000000-0000-4000-8000-0000000000f1' or v.no_revision <> 2 then
    raise exception 'FALLO 09 el trigger no fijo los datos: %', row_to_json(v);
  end if;
  raise notice 'OK   09 pedir envio: queda pendiente con los destinatarios de la tabla, quien lo pidio y la revision 2';
end $$;

do $$
begin
  begin
    insert into public.envios_conectividad (uo_id) values ('e8000000-0000-4000-8000-0000000000a1');
    raise exception 'FALLO 10 se acepto un segundo envio pendiente de la misma UO';
  exception when raise_exception or unique_violation then null;
  end;
  begin
    insert into public.envios_conectividad (uo_id) values ('e8000000-0000-4000-8000-0000000000a2');
    raise exception 'FALLO 10 se acepto el envio de una UO En Validacion';
  exception when raise_exception then null;
  end;
  raise notice 'OK   10 no hay dos pendientes por UO y solo UOs Validadas o Cerradas';
end $$;

do $$
declare v_n int;
begin
  begin
    update public.envios_conectividad set estado = 'enviado' where uo_id = 'e8000000-0000-4000-8000-0000000000a1';
    raise exception 'FALLO 11 la app marco un envio como enviado';
  exception when insufficient_privilege then null;
  end;
  begin
    update public.envios_conectividad set destinatarios = array['alguien@c3ntro.com'];
    raise exception 'FALLO 11 la app cambio destinatarios';
  exception when insufficient_privilege then null;
  end;
  begin
    delete from public.envios_conectividad;
    raise exception 'FALLO 11 la app borro un envio';
  exception when insufficient_privilege then null;
  end;
  update public.envios_conectividad set estado = 'cancelado', cancelado_por = auth.uid()
   where uo_id = 'e8000000-0000-4000-8000-0000000000a1';
  get diagnostics v_n = row_count;
  if v_n <> 1 then raise exception 'FALLO 11 quien lo pidio no pudo cancelar su envio pendiente'; end if;
  raise notice 'OK   11 la app no marca, no cambia destinatarios ni borra; quien lo pidio cancela su pendiente';
end $$;
select pg_temp.sin_sesion();

select pg_temp.como('e8000000-0000-4000-8000-0000000000c0');
do $$
begin
  update public.destinatarios_correo set activo = false where tipo = 'conectividad';  -- todos (se deshace al final)
  insert into public.enviadores_conectividad (profile_id) values ('e8000000-0000-4000-8000-0000000000c0');
  begin
    insert into public.envios_conectividad (uo_id) values ('e8000000-0000-4000-8000-0000000000a1');
    raise exception 'FALLO 12 se acepto un envio sin destinatarios activos';
  exception when raise_exception then null;
  end;
  raise notice 'OK   12 el coordinador se agrega a la lista; sin destinatarios activos no se pide envio';
end $$;
select pg_temp.sin_sesion();

select 'OK: todas las pruebas pasaron (12)' as resultado;

rollback;
