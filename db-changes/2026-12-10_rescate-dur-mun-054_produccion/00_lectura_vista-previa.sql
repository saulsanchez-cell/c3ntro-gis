-- Parte A. Que hace: muestra lo necesario para planear la UO 2025-DUR-MUN-054 (solo lectura, no escribe nada).
-- Proyecto: PRODUCCIÓN (rtwjwfpaturmbmegwtys). Se corre como postgres en el SQL Editor (usa plan_jornadas_uo, sin EXECUTE para authenticated).
-- Resultado esperado: 1 fila. Mandar la fila completa (todas las columnas).
-- Si da 0 filas, la referencia no esta escrita igual en la base: avisar antes de seguir.
--
-- Origen (2026-12-10): la UO se asigno en agosto de 2025, se detuvo por dependencias y se reactivo.
-- Se asigno antes de que existieran los pasos y el plan semanal, asi que no tiene actividades ni carga.
-- Con este resultado se decide el script 01 (ver README).

select u.referencia_operativa,
       u.estado,
       u.tipo_proyecto,
       d.nombre                                                  as digitalizador,
       q.nombre                                                  as analista_qa,
       (u.digitalizador_id is not null
        and u.digitalizador_id = u.analista_qa_id)               as misma_persona,
       u.fecha_asignacion,
       u.fecha_no_antes_de,
       u.metodo_constructivo,
       u.km_teoricos,
       public.plan_jornadas_uo(u.id, date '2026-12-14')          as jornadas_a_reservar,
       u.es_historico,
       (select count(*) from public.actividades_uo a where a.uo_id = u.id)        as actividades,
       (select count(*) from public.plan_carga_uo c where c.uo_id = u.id)         as dias_con_carga,
       (select count(*) from public.logs_actividad g where g.uo_id = u.id)        as logs,
       (select string_agg(to_char(g.fecha, 'YYYY-MM-DD') || ' ' || coalesce(g.fase::text, '-')
                          || ' ' || coalesce(g.porcentaje_avance::text, '-') || '%', ' | ')
          from (select g.fecha, g.fase, g.porcentaje_avance
                  from public.logs_actividad g
                 where g.uo_id = u.id
                 order by g.fecha desc
                 limit 5) g)                                     as ultimos_5_logs,
       (select string_agg(to_char(h.created_at at time zone 'America/Mexico_City', 'YYYY-MM-DD') || ' '
                          || coalesce(h.estado_anterior::text, '-') || ' -> ' || h.estado_nuevo::text, ' | ')
          from (select h.created_at, h.estado_anterior, h.estado_nuevo
                  from public.historial_estados h
                 where h.uo_id = u.id
                 order by h.created_at desc
                 limit 8) h)                                     as ultimos_8_estados
  from public.unidades_operativas u
  left join public.profiles d on d.id = u.digitalizador_id
  left join public.profiles q on q.id = u.analista_qa_id
 where u.referencia_operativa = '2025-DUR-MUN-054';
