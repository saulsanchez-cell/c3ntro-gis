# Correos programados de SIGO

El viernes a las 2 pm te llega el **cierre semanal** y el lunes a las 11 am el
**plan de la semana**. Llegan solo a tu correo, con el PDF del plan adjunto (el
mismo de DESCARGAR PDF en Plan semanal) y un borrador para tu jefe que tú revisas
y envías. Nada sale a otra persona sin que tú lo mandes.

## Cómo funciona

| Pieza | Dónde vive | Qué hace |
|---|---|---|
| `app/src/lib/modeloSemana.js` | Repo | Cálculo del plan sin React. Lo usan la pantalla y la API, así que las cifras son las mismas. |
| `app/src/lib/correoSemanal.js` | Repo | Arma el asunto, el texto, el HTML y el borrador. |
| `app/src/lib/certificado.js` | Repo | `crearPDFPlanSemanal` arma el PDF sin descargarlo. |
| `supabase/functions/sigo-api` | Supabase (Edge Function) | API de solo lectura. Pide la clave `x-sigo-clave` y devuelve el correo y el PDF. |
| `apps-script/SIGO.gs` | Tu cuenta de Google | A la hora programada llama a la API y te manda el correo desde tu Gmail. |

La API lee con la llave de servicio que Supabase le da a la función (no está en
el repo ni la tienes que copiar). No escribe en ninguna tabla.

## Lo que haces tú (una sola vez)

Nada de esto lo hace el agente: la publicación de la función y la clave son tuyas.

### 1. Crear el script y la clave

1. Entra a https://script.google.com con tu cuenta de C3ntro y crea un proyecto
   nuevo. Ponle "SIGO correos".
2. Pega el contenido de `apps-script/SIGO.gs` en `Código.gs`.
3. En Configuración del proyecto marca "Mostrar el archivo de manifiesto
   appsscript.json" y pega el de `apps-script/appsscript.json` (deja la zona
   horaria en America/Mexico_City).
4. Ejecuta `generarClave`. Google te pide permiso la primera vez. En el registro
   de ejecución aparece la clave: cópiala para el paso 2. No la pegues en el
   repo, en un chat ni en un correo.

### 2. Publicar la API en Supabase

1. En el panel de Supabase del proyecto: Edge Functions > Secrets > agrega
   `SIGO_API_KEY` con la clave del paso 1.
2. Desde la raíz del repo, en tu computadora (necesita Node, no Docker):

   ```
   npx supabase@latest login
   npx supabase@latest functions deploy sigo-api --project-ref <ref-del-proyecto> --no-verify-jwt --use-api
   ```

   - `--no-verify-jwt`: la función no usa la sesión de Supabase, usa su propia clave.
   - `--use-api`: permite que la función importe los archivos de `app/src/lib`.
   - Si quieres probar primero sin datos reales, publícala antes en SIGOprueba
     (con su propio secreto). El correo saldrá vacío, pero confirma que todo conecta.

3. La URL queda así: `https://<ref-del-proyecto>.supabase.co/functions/v1/sigo-api`.

### 3. Terminar el script

1. En Configuración del proyecto > Propiedades del script agrega:
   - `SIGO_URL`: la URL del paso 2.
   - `SIGO_PARA` (opcional): nombre de pila de tu jefe, para el saludo del borrador.
   - `SIGO_FIRMA` (opcional): tu nombre, para la firma del borrador.
   - `SIGO_BORRADOR_A` (opcional): el correo de tu jefe. Si lo pones, además se
     guarda un borrador en tu Gmail dirigido a él, con el PDF. No se envía solo.
2. Ejecuta `probarCierre`. Te debe llegar un correo "[PRUEBA] SIGO · Cierre
   semanal ..." con el PDF.
3. Si se ve bien, ejecuta `crearDisparadores`. Desde ahí corre solo cada viernes
   y cada lunes (Google lo corre dentro de los 15 minutos de la hora).

## Para que el cierre traiga los motivos

El motivo de un retraso solo existe cuando reprogramas la actividad (botón
REPROGRAMAR). Si el viernes antes de las 2 reprogramas lo que no se terminó, el
motivo aparece en el resumen y en el borrador. Lo que no tenga motivo sale como
`[motivo]` para que lo completes antes de enviar. No pongas motivos de salud.

## Días inhábiles

Si el viernes o el lunes está en `plan_dias_inhabiles`, ese día no se manda nada
(por ejemplo 25 de diciembre y 1 de enero). Puedes correr `enviarCierre` a mano
el día anterior.

## Si algo falla

- Te llega "SIGO · No se pudo armar ...": el correo trae el motivo.
  - "Clave incorrecta": `SIGO_CLAVE` del script y `SIGO_API_KEY` de Supabase no
    son iguales.
  - "Falta configurar SIGO_API_KEY": falta el secreto en Supabase.
  - "No se pudo leer el plan": revisa los registros de la función en Supabase.
- Para apagar los correos: ejecuta `borrarDisparadores`.
- Para cambiar la clave: ejecuta `generarClave` y actualiza `SIGO_API_KEY`.

## Aviso a Conectividad

El mismo script manda el aviso a Conectividad cuando alguien lo pide desde la
ficha de una UO. Ver `docs/aviso-conectividad.md`.

## Seguridad

- El repo es público: la clave vive solo en las propiedades de tu script y en
  los secretos de Supabase.
- Quien tenga la clave puede leer el resumen de la semana (nombres, UOs, proyectos).
  Cámbiala si crees que alguien más la vio.
- El correo pasa por tu Gmail de C3ntro y no sale de la cuenta. Que TI o tu jefe
  estén de acuerdo con usar Apps Script es decisión de ustedes.
