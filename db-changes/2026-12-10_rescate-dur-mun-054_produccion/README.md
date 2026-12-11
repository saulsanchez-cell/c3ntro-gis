# Asignar de nuevo la UO 2025-DUR-MUN-054 (producción)

Estado: APLICADO EN PRODUCCIÓN el 2026-12-11. El 00 se corrió el 2026-12-10; el 01, la asignación en la app y las verificaciones, el 2026-12-11. Saúl confirmó que todo salió como se esperaba.

## Por qué

La 2025-DUR-MUN-054 se detuvo por dependencias y se reactivó en diciembre de 2026. Debe quedar como cualquier UO asignada hoy: los 4 pasos, la validación de calidad y la carga en el plan semanal, desde el lunes 2026-12-14.

Lo que dio el 00 (2026-12-10):

- Estado **Pendiente**, tipo Tikva, Aéreo, 12.61 km (0.33 jornadas, la mínima).
- Digitalizador Miguel Angel Sanchez y analista QA Ademir Marquez (no son la misma persona).
- `fecha_asignacion` = 2026-06-04, `fecha_no_antes_de` vacía.
- 0 actividades, 0 carga y 0 logs.
- Historial: solo "Pendiente → Asignada" del 2026-06-04. Se regresó a Pendiente sin dejar registro.

FichaUO solo asigna (estado Asignada, fecha de hoy, historial y trigger `trg_generar_actividades_uo`, que crea los pasos, la validación y la carga) si la UO **no** tiene `fecha_asignacion`. Por la fecha del 2026-06-04, la app no puede asignarla.

Decisión de Saúl (2026-12-10): vaciar `fecha_asignacion` y asignarla desde la app, como una UO nueva. Contará como asignada en diciembre y no en junio (Alertas y KPI de UOs asignadas).

## Orden

1. `00_lectura_vista-previa.sql` (solo lectura): ya corrido, con el resultado de arriba.
2. `01_escritura_quitar-fecha-asignacion.sql`: aviso "Lista para asignar: 2025-DUR-MUN-054 (fecha_asignacion anterior: 2026-06-04)". Solo vacía esa columna. Falla sin cambiar nada si la UO no está como la dejó el 00.
3. **En la app** (coordinador), en la FichaUO de 2025-DUR-MUN-054:
   - Revisa que el digitalizador sea Miguel, el analista Ademir y el método Aéreo.
   - En "NO EMPEZAR ANTES DE" pon **2026-12-14**.
   - Guarda la asignación. La UO pasa a Asignada con fecha de hoy y el trigger crea todo.
4. Verificación, cada consulta por separado:
   - `02_lectura_verificacion-uo.sql`: Asignada, `fecha_no_antes_de` = 2026-12-14, 5 actividades y carga desde el 2026-12-14.
   - `03_lectura_verificacion-actividades.sql`: los 4 pasos con Miguel y la validación con Ademir (0.5 jornadas).
   - `04_lectura_verificacion-inconsistencias.sql`: 0 inconsistencias.

Reversa: `db-changes/2026-12-10_rescate-dur-mun-054_reversa.sql`. Devuelve la fecha del 2026-06-04, y solo sirve antes del paso 3.

Es un cambio de datos, no de esquema: no hace falta correr la auditoría de seguridad.
