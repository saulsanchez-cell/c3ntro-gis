# Aviso a Conectividad: pasos en producción

**Estado: PROPUESTO, NO APLICADO.**

Producción: `rtwjwfpaturmbmegwtys`. Se corre en el SQL Editor, un archivo a la vez y sin texto seleccionado.

Requisito: el cambio ya está aplicado y probado en SIGOprueba, con `02_pruebas_rollback.sql` en OK (12) y una prueba completa del botón con el script (ver `docs/aviso-conectividad.md`).

| Paso | Archivo (en `../2026-12-14_aviso-conectividad_sigoprueba/`) | Resultado esperado |
|---|---|---|
| 1 | `00_lectura_previa.sql` | 1 fila con `todo_listo = true` y `coordinador_fijo_existe = 1`. Si sale `false`, no seguir y mandar la fila. |
| 2 | `01_escribe_cambio.sql` | Sin filas y sin error. |
| 3 | `03_lectura_permisos.sql` | 6 filas con `ok = true`. La última dice `lista de quien envia: <tu nombre>`. |
| 4 | `../2026-11-02_seguridad-anon-y-profiles_sigoprueba/03_lectura_auditoria-seguridad.sql` | 0 filas. |

No se corren en producción: `02_pruebas_rollback.sql` (crea perfiles y UOs ficticios) ni `04_escribe_enviador-prueba.sql` ni `05_escribe_uo-prueba.sql` (solo SIGOprueba).

Después:
- Publicar `sigo-api` en producción y actualizar el script (ver `docs/aviso-conectividad.md`).
- Agregar los destinatarios reales desde la app (ENVIAR A CONECTIVIDAD > CONFIGURAR).
- Anotar la fecha en el encabezado del `01` (`APLICADO EN SIGOPRUEBA Y PRODUCCIÓN`).
- Hasta entonces no se fusiona el frontend.

Qué cambia para el equipo en cuanto se aplica, aunque el frontend todavía no esté: nada visible. Las tablas nacen vacías salvo la lista de quien envía, que solo tiene al coordinador.

Reversa: `../2026-12-14_aviso-conectividad_reversa.sql`. Antes se revierte el frontend y se apaga el disparador del script.
