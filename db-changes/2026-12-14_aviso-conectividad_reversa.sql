-- Que hace: reversa de 2026-12-14_aviso-conectividad: quita envios_conectividad, destinatarios_correo, enviadores_conectividad y sus funciones; escribe y hace commit.
-- Proyecto: el que se este revirtiendo (SIGOprueba o produccion).
-- ANTES: revertir el frontend (boton ENVIAR A CONECTIVIDAD) y apagar el disparador del script (borrarDisparadorConectividad).
-- Resultado esperado: sin filas y sin error.
-- AVISO: borra el registro de envios y los destinatarios. Si hace falta conservarlos, guardar antes:
--   select * from public.envios_conectividad order by solicitado_en;
--   select * from public.destinatarios_correo order by correo;
-- Estado: PROPUESTO, NO APLICADO

begin;

drop table if exists public.envios_conectividad;
drop function if exists public.preparar_envio_conectividad();
drop table if exists public.destinatarios_correo;
drop function if exists public.puede_enviar_conectividad();
drop table if exists public.enviadores_conectividad;

commit;
