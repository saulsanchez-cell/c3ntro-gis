-- Parte C (3 de 3). Que hace: revisa que el plan no marque inconsistencias en la UO 2025-DUR-MUN-054 (solo lectura).
-- Proyecto: PRODUCCIÓN (rtwjwfpaturmbmegwtys). Correr DESPUES de asignar desde FichaUO.
-- Resultado esperado: 1 fila con inconsistencias = 0 y reglas = null.

select count(*)                                   as inconsistencias,
       string_agg(x.regla, ' | ' order by x.regla) as reglas
  from (select i.referencia, i.regla from public.plan_inconsistencias() i
        union all
        select v.referencia, v.regla from public.plan_inconsistencias_validacion() v) x
 where x.referencia = '2025-DUR-MUN-054';
