// SIGO · correos programados (Google Apps Script en la cuenta de quien coordina)
//
// Viernes 2 pm: cierre semanal. Lunes 11 am: plan de la semana. Los dos llegan
// solo a tu correo, con el PDF del plan adjunto y un borrador para tu jefe que
// tú revisas y envías. Nada sale a otra persona sin que tú lo mandes.
//
// Propiedades del script (Configuración del proyecto > Propiedades del script):
//   SIGO_URL        https://<ref>.supabase.co/functions/v1/sigo-api
//   SIGO_CLAVE      la misma clave que el secreto SIGO_API_KEY en Supabase
//                   (la crea generarClave(); no la copies a ningún otro lado)
//   SIGO_PARA       nombre de pila de tu jefe, para el saludo del borrador (opcional)
//   SIGO_FIRMA      tu nombre, para firmar el borrador (opcional)
//   SIGO_BORRADOR_A correo de tu jefe (opcional). Si está, además se guarda un
//                   borrador en tu Gmail dirigido a él, con el PDF; no se envía.
//
// Instrucciones completas: docs/correos-programados.md

var HORA_CIERRE = 14  // viernes
var HORA_PLAN = 11    // lunes

function enviarCierre() { enviarCorreo_('cierre') }
function enviarPlan() { enviarCorreo_('plan') }

// Para probar a mano desde el editor (Ejecutar > probarCierre)
function probarCierre() { enviarCorreo_('cierre', true) }
function probarPlan() { enviarCorreo_('plan', true) }

function enviarCorreo_(tipo, esPrueba) {
  var props = PropertiesService.getScriptProperties()
  var url = props.getProperty('SIGO_URL')
  var clave = props.getProperty('SIGO_CLAVE')
  var yo = Session.getEffectiveUser().getEmail()
  if (!url || !clave) throw new Error('Faltan SIGO_URL o SIGO_CLAVE en las propiedades del script')

  var consulta = '?tipo=' + tipo +
    '&para=' + encodeURIComponent(props.getProperty('SIGO_PARA') || '') +
    '&firma=' + encodeURIComponent(props.getProperty('SIGO_FIRMA') || '')
  var resp = UrlFetchApp.fetch(url + consulta, {
    method: 'get',
    headers: { 'x-sigo-clave': clave },
    muteHttpExceptions: true,
  })
  var codigo = resp.getResponseCode()
  var r = null
  try { r = JSON.parse(resp.getContentText()) } catch (e) { r = null }

  if (codigo !== 200 || !r || r.error) {
    var detalle = (r && r.error) ? r.error : ('Respuesta ' + codigo)
    GmailApp.sendEmail(yo, 'SIGO · No se pudo armar el ' + tipo + ' semanal',
      'La API de SIGO respondió: ' + detalle + '\n\nRevisa docs/correos-programados.md, sección "Si algo falla".')
    return
  }

  // En un día inhábil (plan_dias_inhabiles) no se manda nada, salvo en una prueba
  if (r.diaInhabil && !esPrueba) {
    console.log('Hoy es inhábil (' + r.diaInhabil + '): no se envía el ' + tipo)
    return
  }

  var pdf = Utilities.newBlob(Utilities.base64Decode(r.pdf.base64), 'application/pdf', r.pdf.nombre)
  var asunto = (esPrueba ? '[PRUEBA] ' : '') + r.asunto
  GmailApp.sendEmail(yo, asunto, r.texto, { htmlBody: r.html, attachments: [pdf], name: 'SIGO' })

  var jefe = props.getProperty('SIGO_BORRADOR_A')
  if (jefe) {
    GmailApp.createDraft(jefe, r.asuntoBorrador, r.borrador, { attachments: [pdf] })
  }
}

// Crea (o vuelve a crear) los dos disparadores semanales, en hora de Ciudad de México.
// Google los corre dentro de los 15 minutos de la hora indicada.
function crearDisparadores() {
  borrarDisparadores()
  ScriptApp.newTrigger('enviarCierre').timeBased()
    .onWeekDay(ScriptApp.WeekDay.FRIDAY).atHour(HORA_CIERRE).nearMinute(0)
    .inTimezone('America/Mexico_City').create()
  ScriptApp.newTrigger('enviarPlan').timeBased()
    .onWeekDay(ScriptApp.WeekDay.MONDAY).atHour(HORA_PLAN).nearMinute(0)
    .inTimezone('America/Mexico_City').create()
  console.log('Listo: viernes ' + HORA_CIERRE + ':00 y lunes ' + HORA_PLAN + ':00')
}

// Apaga los correos programados (no borra nada más)
function borrarDisparadores() {
  ScriptApp.getProjectTriggers().forEach(function (t) {
    var f = t.getHandlerFunction()
    if (f === 'enviarCierre' || f === 'enviarPlan') ScriptApp.deleteTrigger(t)
  })
}

// Genera una clave nueva de 64 caracteres, la guarda en SIGO_CLAVE y la muestra
// UNA vez en el registro de ejecución para que la pegues en Supabase como
// SIGO_API_KEY. Si la cambias aquí, cámbiala también allá.
function generarClave() {
  var bytes = []
  for (var i = 0; i < 2; i++) bytes = bytes.concat(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, Utilities.getUuid() + Utilities.getUuid() + Date.now()))
  var clave = bytes.map(function (b) { return ('0' + (b & 0xff).toString(16)).slice(-2) }).join('').slice(0, 64)
  PropertiesService.getScriptProperties().setProperty('SIGO_CLAVE', clave)
  console.log('Copia esta clave en Supabase > Edge Functions > Secrets como SIGO_API_KEY:\n' + clave)
}
