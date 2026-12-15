-- Que hace: revisa que la base este lista para el aviso a Conectividad (solo lectura).
-- Proyecto: SIGOprueba (iadojhaibxpnirzijivf) y despues produccion (rtwjwfpaturmbmegwtys), tal cual.
-- Resultado esperado: 1 fila con todo_listo = true. Si sale false, NO correr el 01 y mandar la fila completa.
-- No se pudo medir por MCP al escribirlo (2026-12-14): la huella de es_coordinador() es la de la fase 1 (2026-11-03).

select
  to_regclass('public.destinatarios_correo') is null                                     as sin_destinatarios_correo,
  to_regclass('public.enviadores_conectividad') is null                                  as sin_enviadores_conectividad,
  to_regclass('public.envios_conectividad') is null                                      as sin_envios_conectividad,
  to_regprocedure('public.puede_enviar_conectividad()') is null                          as sin_puede_enviar,
  md5(replace(pg_get_functiondef('public.es_coordinador()'::regprocedure), E'\r', ''))
    = '9ed2b30dd261b6d3243aad357c727dad'                                                  as es_coordinador_igual,
  (select count(*) from public.profiles
    where id = '7063db07-ed16-4ca5-8c98-53b63d128702')                                    as coordinador_fijo_existe,
  (to_regclass('public.destinatarios_correo') is null
   and to_regclass('public.enviadores_conectividad') is null
   and to_regclass('public.envios_conectividad') is null
   and to_regprocedure('public.puede_enviar_conectividad()') is null
   and md5(replace(pg_get_functiondef('public.es_coordinador()'::regprocedure), E'\r', '')) = '9ed2b30dd261b6d3243aad357c727dad') as todo_listo;
