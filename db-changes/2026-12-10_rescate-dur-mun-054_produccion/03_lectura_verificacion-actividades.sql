-- Parte C (2 de 3). Que hace: lista las actividades de la UO 2025-DUR-MUN-054 con su fecha, responsable y carga (solo lectura).
-- Proyecto: PRODUCCIÓN (rtwjwfpaturmbmegwtys). Correr DESPUES de asignar desde FichaUO.
-- Resultado esperado: 5 filas, ronda 1. Los pasos 1 a 4 con Miguel Angel Sanchez y fecha desde 2026-12-14;
-- la "Validacion de calidad" (orden 5) con Ademir Marquez, fecha igual o posterior al paso 4 y carga_validacion = 0.5.

select a.orden,
       a.nombre,
       a.ronda,
       p.momento_creacion,
       r.nombre                                                                   as responsable,
       a.fecha_programada,
       a.fecha_origen,
       a.completada_en,
       (select sum(c.jornadas) from public.plan_carga_actividad c where c.actividad_id = a.id) as carga_validacion
  from public.actividades_uo a
  join public.unidades_operativas u on u.id = a.uo_id
  join public.plantillas_actividad p on p.id = a.plantilla_id
  left join public.profiles r on r.id = a.responsable_id
 where u.referencia_operativa = '2025-DUR-MUN-054'
 order by a.ronda, a.orden;
