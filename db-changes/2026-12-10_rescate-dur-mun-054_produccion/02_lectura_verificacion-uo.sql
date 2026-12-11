-- Parte C (1 de 3). Que hace: confirma como quedo la UO 2025-DUR-MUN-054 despues de asignarla en la app (solo lectura).
-- Proyecto: PRODUCCIÓN (rtwjwfpaturmbmegwtys). Correr DESPUES de asignar desde FichaUO.
-- Resultado esperado: 1 fila con estado = Asignada, fecha_asignacion = 2026-12-10 (o el dia en que se asigno),
-- fecha_no_antes_de = 2026-12-14, actividades = 5, dias_con_carga >= 1, primer_dia_carga >= 2026-12-14
-- y ultimo_estado = "Pendiente -> Asignada" con la fecha de la asignacion.

select u.referencia_operativa,
       u.estado,
       u.fecha_asignacion,
       u.fecha_no_antes_de,
       d.nombre                                                                as digitalizador,
       q.nombre                                                                as analista_qa,
       (select count(*) from public.actividades_uo a where a.uo_id = u.id)     as actividades,
       (select count(*) from public.plan_carga_uo c where c.uo_id = u.id)      as dias_con_carga,
       (select min(c.fecha) from public.plan_carga_uo c where c.uo_id = u.id)  as primer_dia_carga,
       (select sum(c.jornadas) from public.plan_carga_uo c where c.uo_id = u.id) as jornadas_reservadas,
       (select to_char(h.created_at at time zone 'America/Mexico_City', 'YYYY-MM-DD') || ' '
               || coalesce(h.estado_anterior::text, '-') || ' -> ' || h.estado_nuevo::text
          from public.historial_estados h
         where h.uo_id = u.id
         order by h.created_at desc
         limit 1)                                                              as ultimo_estado
  from public.unidades_operativas u
  left join public.profiles d on d.id = u.digitalizador_id
  left join public.profiles q on q.id = u.analista_qa_id
 where u.referencia_operativa = '2025-DUR-MUN-054';
