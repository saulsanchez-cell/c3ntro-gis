-- Reversa de 2026-12-10_rescate-dur-mun-054_produccion/01_escritura_quitar-fecha-asignacion.sql (escribe, begin/commit).
-- Proyecto: PRODUCCIÓN (rtwjwfpaturmbmegwtys). Sin fecha: no se ha aplicado.
-- Que hace: devuelve fecha_asignacion = 2026-06-04 a la UO 2025-DUR-MUN-054.
-- Solo sirve ANTES de asignarla en la app: si ya esta Asignada o tiene actividades, falla y no cambia nada.
-- Despues de asignarla, deshacer es otra cosa (pasos, validacion, carga e historial): pedir un script aparte.
-- Resultado esperado: sin filas, sin error, y el aviso "Restaurada fecha_asignacion 2026-06-04 en 2025-DUR-MUN-054".

begin;

do $$
declare
  v_uo record;
begin
  select u.id, u.estado, u.fecha_asignacion
    into v_uo
    from public.unidades_operativas u
   where u.referencia_operativa = '2025-DUR-MUN-054';
  if not found then
    raise exception 'No existe la UO 2025-DUR-MUN-054';
  end if;

  if v_uo.estado is distinct from 'Pendiente' then
    raise exception 'La UO esta en %: ya se asigno. Esta reversa no aplica.', v_uo.estado;
  end if;
  if v_uo.fecha_asignacion is not null then
    raise exception 'La UO ya tiene fecha_asignacion (%). No se cambio nada.', v_uo.fecha_asignacion;
  end if;
  if exists (select 1 from public.actividades_uo a where a.uo_id = v_uo.id) then
    raise exception 'La UO ya tiene actividades. Esta reversa no aplica.';
  end if;

  update public.unidades_operativas u
     set fecha_asignacion = date '2026-06-04'
   where u.id = v_uo.id;

  raise notice 'Restaurada fecha_asignacion 2026-06-04 en 2025-DUR-MUN-054';
end $$;

commit;
