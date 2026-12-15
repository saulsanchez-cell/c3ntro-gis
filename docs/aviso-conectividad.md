# Aviso a Conectividad desde SIGO

En la ficha de una UO **Validada** o **Cerrada** con checklist **Aprobado** aparece
el botón azul **ENVIAR A CONECTIVIDAD**. Al confirmarlo, SIGO deja el envío en
cola y, en los siguientes 10 minutos, tu script "SIGO correos" manda desde tu
Gmail el PDF "Aviso a Conectividad" (el mismo de la ficha) a los destinatarios de
Conectividad. El correo dice quién lo pidió y cuándo.

## Cómo funciona

| Pieza | Dónde vive | Qué hace |
|---|---|---|
| `destinatarios_correo` | Supabase | A quién va el aviso (solo correos `@c3ntro.com`). Lo edita el coordinador desde la app. |
| `enviadores_conectividad` | Supabase | Quién puede presionar el botón. Empieza solo con el coordinador fijo; el coordinador agrega o quita a los demás desde la app. |
| `envios_conectividad` | Supabase | Cola y registro: quién pidió, qué revisión, a quién se mandó, si salió o falló. |
| `app/src/components/EnviarConectividad.jsx` | Repo | Ventana de confirmación y panel CONFIGURAR (solo coordinador). |
| `app/src/lib/correoConectividad.js` | Repo | Arma asunto, texto y HTML del correo. |
| `supabase/functions/sigo-api` | Supabase | `GET ?tipo=conectividad` entrega los envíos pendientes con su PDF; `POST ?tipo=conectividad` marca cada uno como enviado, prueba o error. Es lo único que escribe la API. |
| `apps-script/SIGO.gs` | Tu cuenta de Google | `revisarConectividad` corre cada 10 minutos, manda los pendientes y los marca. |

Reglas que pone la base, no la pantalla:

- Solo quien está en la lista de envío puede pedir un aviso. Sergio, aunque es
  coordinador, no ve el botón hasta que lo agregues.
- La UO tiene que estar Validada o Cerrada y su último checklist en Aprobado. Se
  manda la revisión de ese checklist.
- Los destinatarios se copian de la lista en el momento de pedir el envío.
- Solo puede haber un envío pendiente por UO. Mientras está pendiente, quien lo
  pidió o el coordinador pueden cancelarlo.
- Si esa revisión ya se mandó, la app pide confirmar el reenvío.
- El script no vuelve a mandar un aviso que ya salió, aunque falle al marcarlo.

## Lo que haces tú

Nada de esto lo hace el agente. Primero en SIGOprueba, luego en producción.

### 1. SQL en SIGOprueba

En el SQL Editor de SIGOprueba, en orden, desde
`db-changes/2026-12-14_aviso-conectividad_sigoprueba/`:

1. `00_lectura_previa.sql`: debe salir `todo_listo = true`.
2. `01_escribe_cambio.sql`: crea las tablas, la función, el disparador y las reglas.
3. `02_pruebas_rollback.sql`: debe terminar con
   `OK: todas las pruebas pasaron (12)`. No deja nada escrito.
4. `03_lectura_permisos.sql`: 6 filas, todas con `ok = true`.
5. El script de auditoría de seguridad de siempre: 0 filas.
6. `04_escribe_enviador-prueba.sql`: cambia `PEGAR_UUID_USUARIO_PRUEBA` por el
   UUID de tu usuario de SIGOprueba (Authentication > Users). Te agrega a la
   lista de quien envía.
7. `05_escribe_uo-prueba.sql`: con el mismo UUID. Crea la UO `PRUEBA-AVISO-1`
   Validada con checklist Aprobado, porque SIGOprueba no tiene checklist.

### 2. Publicar la API en SIGOprueba

Desde la raíz del repo, con el parche aplicado:

```
npx supabase@latest functions deploy sigo-api --project-ref iadojhaibxpnirzijivf --no-verify-jwt --use-api
```

SIGOprueba necesita su propio secreto `SIGO_API_KEY` (Edge Functions > Secrets).
Si ya lo pusiste cuando probaste los correos semanales, se queda igual.

### 3. Script de prueba

Tu script "SIGO correos" ya apunta a producción, así que para no tocarlo usa una
copia para la prueba:

1. En script.google.com abre "SIGO correos" > Descripción general > Hacer una
   copia. Llámala "SIGO correos prueba".
2. En la copia pega el `apps-script/SIGO.gs` nuevo completo en `Código.gs`.
3. En sus Propiedades del script pon:
   - `SIGO_URL`: `https://iadojhaibxpnirzijivf.supabase.co/functions/v1/sigo-api`
   - `SIGO_CLAVE`: la clave del secreto de SIGOprueba. Si no la tienes, ejecuta
     `generarClave` en la copia y pon esa clave como `SIGO_API_KEY` en SIGOprueba.
4. No crees disparadores en la copia.

### 4. Probar con una UO, solo a ti

1. Abre la app local (`npm run dev`, con `app/.env.local` de SIGOprueba).
2. Abre `PRUEBA-AVISO-1` > ENVIAR A CONECTIVIDAD > CONFIGURAR y agrega **solo
   tu correo** como destinatario.
3. Cierra CONFIGURAR, revisa la ventana (PARA, ASUNTO, ADJUNTO) y confirma. En la
   ficha debe decir que el aviso está pendiente.
4. En la copia del script ejecuta `probarConectividad`. Te llega
   "[PRUEBA] Validación GIS UO PRUEBA-AVISO-1 Rev 1 (iría a: …)" con el PDF, y
   en la ficha el envío queda como prueba.
5. Si quieres ver el envío real: pide otro aviso (te pedirá confirmar el
   reenvío) y ejecuta `revisarConectividad`. Llega a tu correo, porque eres el
   único destinatario.
6. Prueba también CANCELAR ENVÍO con un envío pendiente.

Para borrar la UO de prueba al terminar, el `05` trae las dos líneas `delete` en
su encabezado.

### 5. Producción

1. SQL según `db-changes/2026-12-14_aviso-conectividad_produccion/README.md`
   (00, 01, 03 y auditoría; el 02, 04 y 05 no van en producción). El 01 ya te
   deja en la lista de quien envía.
2. PR, preview, Squash and merge. El preview usa producción: si pruebas el botón
   ahí, que sea la única prueba de escritura permitida y con tu correo como único
   destinatario.
3. Publica la API en producción con el mismo comando y `--project-ref rtwjwfpaturmbmegwtys`.
4. En tu script real "SIGO correos" pega el `SIGO.gs` nuevo (las propiedades se
   quedan igual) y ejecuta `crearDisparadorConectividad`. No borra los
   disparadores de viernes y lunes.
5. En la app, CONFIGURAR: agrega al coordinador de Conectividad y el correo
   general del área. Cuando quieras, agrega a las 3 personas que pueden enviar.

## Si algo falla

- Te llega "SIGO · No se envió el aviso a Conectividad de …": la UO ya no está
  Validada o Cerrada, o no quedan destinatarios `@c3ntro.com` válidos. El envío
  queda como error en la ficha y puedes pedirlo de nuevo.
- Te llega "SIGO · Falló el aviso a Conectividad de …": Gmail no lo mandó (por
  ejemplo, por el límite diario). Queda como error; puedes pedirlo de nuevo.
- Te llega "SIGO · No se pudieron revisar los avisos a Conectividad": como mucho
  uno cada 3 horas. Revisa `SIGO_URL`, la clave y los registros de la función en
  Supabase. Los envíos siguen en cola y salen cuando vuelva.
- Un envío se queda pendiente más de 15 minutos: revisa que exista el disparador
  `revisarConectividad` (Activadores) y sus ejecuciones.
- Para apagar los avisos: `borrarDisparadorConectividad`. Los correos semanales
  siguen igual.
- Para revertir la base: `db-changes/2026-12-14_aviso-conectividad_reversa.sql`
  (borra también el historial de envíos).

## Seguridad

- Los correos de destinatarios viven en la base, no en el repo, que es público.
- La API con la clave puede leer los avisos pendientes y marcarlos, nada más.
- El correo sale de tu Gmail y queda en tus Enviados. El texto dice quién lo
  pidió en SIGO, así se sabe aunque haya salido de tu cuenta.
