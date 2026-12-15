-- Que hace: SOLO SIGOprueba. Crea la UO PRUEBA-AVISO-1 Validada con un checklist Aprobado, para probar ENVIAR A CONECTIVIDAD; escribe y hace commit.
-- Proyecto: SIGOprueba (iadojhaibxpnirzijivf). NUNCA en produccion.
-- Por que: SIGOprueba no tiene versiones ni items de checklist, asi que no hay UOs Validadas con checklist para probar.
-- Antes de ejecutar: reemplaza PEGAR_UUID_USUARIO_PRUEBA por el UUID de tu usuario en SIGOprueba (el mismo del 04). No lo guardes en el repo.
-- Resultado esperado: 1 fila con PRUEBA-AVISO-1, Validada, Aprobado, revision 1. Si ya existe, aborta sin escribir.
-- Para borrarla despues (sus envios se borran con ella; la version 'prueba-aviso' se queda, inactiva):
--   delete from public.checklist_resultados where uo_id = 'e9a00000-0000-4000-8000-0000000000a1';
--   delete from public.unidades_operativas where id = 'e9a00000-0000-4000-8000-0000000000a1';

begin;

do $$
begin
  if exists (select 1 from public.unidades_operativas
              where referencia_operativa not like 'SEED-%'
                and referencia_operativa not like 'PRUEBA-%') then
    raise exception 'Hay UOs reales en esta base: esto no parece SIGOprueba. Abortado.';
  end if;
  if exists (select 1 from public.unidades_operativas where referencia_operativa = 'PRUEBA-AVISO-1') then
    raise exception 'PRUEBA-AVISO-1 ya existe. Abortado.';
  end if;
end $$;

insert into public.checklist_versiones (id, version, descripcion, activa)
values ('e9a00000-0000-4000-8000-0000000000f0', 'prueba-aviso', 'Version de prueba del aviso a Conectividad', false)
on conflict (id) do nothing;

insert into public.unidades_operativas (id, referencia_operativa, nombre, tipo_proyecto, estado, metodo_constructivo, km_teoricos, proyecto_vetro)
values ('e9a00000-0000-4000-8000-0000000000a1', 'PRUEBA-AVISO-1', 'Proyecto de prueba del aviso a Conectividad', 'Baseline', 'Validada', 'Aereo', 5, 'PRUEBA');

insert into public.checklist_resultados (uo_id, version_id, analista_id, resultado, no_revision_al_momento, fecha_revision)
values ('e9a00000-0000-4000-8000-0000000000a1', 'e9a00000-0000-4000-8000-0000000000f0',
        'PEGAR_UUID_USUARIO_PRUEBA', 'Aprobado', 1, (now() at time zone 'America/Mexico_City')::date);

select u.referencia_operativa, u.estado, r.resultado, r.no_revision_al_momento
  from public.unidades_operativas u join public.checklist_resultados r on r.uo_id = u.id
 where u.referencia_operativa = 'PRUEBA-AVISO-1';

commit;
