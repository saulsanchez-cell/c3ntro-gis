-- Parte B. Que hace: vacia fecha_asignacion de la UO 2025-DUR-MUN-054 para que la app pueda asignarla otra vez (escribe, begin/commit).
-- Proyecto: PRODUCCIÓN (rtwjwfpaturmbmegwtys). Se corre como postgres en el SQL Editor, sin texto seleccionado.
-- Resultado esperado: sin filas, sin error, y el aviso "Lista para asignar: 2025-DUR-MUN-054 (fecha_asignacion anterior: 2026-06-04)".
-- Si se corre otra vez: falla con "ya no tiene fecha_asignacion" y no cambia nada.
--
-- Por que: FichaUO solo asigna (estado Asignada, fecha de hoy, historial y trigger de pasos y plan) si la UO
-- no tiene fecha_asignacion. Esta UO esta Pendiente pero conserva la del 2026-06-04 (resultado de 00, 2026-12-10).
-- Decision de Saul (2026-12-10): vaciarla y asignarla desde la app con "No empezar antes de" = 2026-12-14.
-- Solo cambia esa columna de esa fila. No toca estado, digitalizador, analista ni historial_estados.

begin;

do $$
declare
  v_uo record;
  v_n  int;
begin
  select u.id, u.estado, u.fecha_asignacion, u.digitalizador_id
    into v_uo
    from public.unidades_operativas u
   where u.referencia_operativa = '2025-DUR-MUN-054';
  if not found then
    raise exception 'No existe la UO 2025-DUR-MUN-054';
  end if;

  if v_uo.estado is distinct from 'Pendiente' then
    raise exception 'La UO esta en % y debia estar Pendiente. No se cambio nada.', v_uo.estado;
  end if;
  if v_uo.fecha_asignacion is null then
    raise exception 'La UO ya no tiene fecha_asignacion. No se cambio nada.';
  end if;
  if v_uo.fecha_asignacion::date <> date '2026-06-04' then
    raise exception 'fecha_asignacion es % y se esperaba 2026-06-04. No se cambio nada.', v_uo.fecha_asignacion;
  end if;
  if exists (select 1 from public.actividades_uo a where a.uo_id = v_uo.id) then
    raise exception 'La UO ya tiene actividades. No se cambio nada.';
  end if;
  if exists (select 1 from public.plan_carga_uo c where c.uo_id = v_uo.id) then
    raise exception 'La UO ya tiene carga en el plan. No se cambio nada.';
  end if;

  update public.unidades_operativas u
     set fecha_asignacion = null
   where u.id = v_uo.id;
  get diagnostics v_n = row_count;
  if v_n <> 1 then
    raise exception 'Se esperaba actualizar 1 fila y fueron %', v_n;
  end if;

  raise notice 'Lista para asignar: 2025-DUR-MUN-054 (fecha_asignacion anterior: %)', v_uo.fecha_asignacion;
end $$;

commit;
