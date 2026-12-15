// SIGO · correos programados (Google Apps Script en la cuenta de quien coordina)
//
// Viernes 2 pm: cierre semanal. Lunes 11 am: plan de la semana. Los dos llegan
// solo a tu correo, con el PDF del plan adjunto y un borrador para tu jefe que
// tú revisas y envías. Nada sale a otra persona sin que tú lo mandes.
//
// Cada 10 minutos (si activas crearDisparadorConectividad): manda los avisos a
// Conectividad que alguien pidió con ENVIAR A CONECTIVIDAD en FichaUO, desde tu
// Gmail, a los destinatarios que tú configuraste en SIGO. Ver docs/aviso-conectividad.md.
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

// -----------------------------------------------------------------------------
// Aviso a Conectividad (cola envios_conectividad en SIGO)
// -----------------------------------------------------------------------------

var MINUTOS_CONECTIVIDAD = 10
// Ids que ya salieron de tu Gmail pero que SIGO todavía no marcó (por ejemplo,
// si la API falló justo después de enviar). Se vuelven a marcar y no se reenvían.
var PROP_SIN_MARCAR = 'SIGO_CONECTIVIDAD_SIN_MARCAR'

function revisarConectividad() { procesarConectividad_(false) }

// Prueba: manda SOLO A TI el siguiente aviso pendiente y lo marca como prueba
// (en FichaUO aparece "Prueba enviada", no "Enviado a Conectividad").
function probarConectividad() { procesarConectividad_(true) }

function procesarConectividad_(esPrueba) {
  var lock = LockService.getScriptLock()
  if (!lock.tryLock(5000)) { console.log('Otra revisión sigue corriendo'); return }
  try {
    var props = PropertiesService.getScriptProperties()
    var url = props.getProperty('SIGO_URL')
    var clave = props.getProperty('SIGO_CLAVE')
    var yo = Session.getEffectiveUser().getEmail()
    if (!url || !clave) throw new Error('Faltan SIGO_URL o SIGO_CLAVE en las propiedades del script')

    var sinMarcar = JSON.parse(props.getProperty(PROP_SIN_MARCAR) || '{}')
    Object.keys(sinMarcar).forEach(function (id) {
      if (marcarConectividad_(url, clave, id, sinMarcar[id])) delete sinMarcar[id]
    })
    props.setProperty(PROP_SIN_MARCAR, JSON.stringify(sinMarcar))

    var resp = UrlFetchApp.fetch(url + '?tipo=conectividad', {
      method: 'get', headers: { 'x-sigo-clave': clave }, muteHttpExceptions: true,
    })
    var r = null
    try { r = JSON.parse(resp.getContentText()) } catch (e) { r = null }
    if (resp.getResponseCode() !== 200 || !r || r.error) {
      avisarFallaApi_(yo, (r && r.error) ? r.error : ('Respuesta ' + resp.getResponseCode()))
      return
    }

    var envios = r.envios || []
    for (var i = 0; i < envios.length; i++) {
      var e = envios[i]
      if (sinMarcar[e.id]) continue  // ya salió; solo falta marcarlo
      if (e.omitir) {
        marcarConectividad_(url, clave, e.id, { estado: 'error', error: e.omitir })
        GmailApp.sendEmail(yo, 'SIGO · No se envió el aviso a Conectividad de ' + (e.referencia || 'una UO'),
          'No se mandó: ' + e.omitir + '.\n\nSi hace falta, vuelve a presionar ENVIAR A CONECTIVIDAD en la ficha de la UO.')
        continue
      }
      var para = (e.destinatarios || []).filter(function (c) { return /^[a-z0-9._%+-]+@c3ntro\.com$/.test(c) })
      if (para.length === 0) {
        marcarConectividad_(url, clave, e.id, { estado: 'error', error: 'Sin destinatarios @c3ntro.com' })
        continue
      }
      var a = esPrueba ? [yo] : para
      var asunto = esPrueba ? '[PRUEBA] ' + e.asunto + ' (iría a: ' + para.join(', ') + ')' : e.asunto
      var marca = { estado: esPrueba ? 'prueba' : 'enviado', enviadoA: a }
      try {
        var pdf = Utilities.newBlob(Utilities.base64Decode(e.pdf.base64), 'application/pdf', e.pdf.nombre)
        GmailApp.sendEmail(a.join(','), asunto, e.texto, { htmlBody: e.html, attachments: [pdf] })
      } catch (err) {
        marcarConectividad_(url, clave, e.id, { estado: 'error', error: String(err && err.message || err) })
        GmailApp.sendEmail(yo, 'SIGO · Falló el aviso a Conectividad de ' + e.referencia,
          'Gmail no lo pudo enviar: ' + (err && err.message || err) + '\n\nEn la ficha de la UO aparece el error; se puede volver a presionar ENVIAR A CONECTIVIDAD.')
        continue
      }
      sinMarcar[e.id] = marca
      props.setProperty(PROP_SIN_MARCAR, JSON.stringify(sinMarcar))
      if (marcarConectividad_(url, clave, e.id, marca)) {
        delete sinMarcar[e.id]
        props.setProperty(PROP_SIN_MARCAR, JSON.stringify(sinMarcar))
      }
      if (esPrueba) break  // la prueba manda solo uno
    }
    if (esPrueba && envios.length === 0) console.log('No hay avisos pendientes. Presiona ENVIAR A CONECTIVIDAD en una UO y vuelve a correr probarConectividad.')
  } finally {
    lock.releaseLock()
  }
}

// true si SIGO marcó el envío (o ya no estaba pendiente: 409)
function marcarConectividad_(url, clave, id, marca) {
  var cuerpo = { id: id, estado: marca.estado, enviadoA: marca.enviadoA || null, error: marca.error || null }
  try {
    var resp = UrlFetchApp.fetch(url + '?tipo=conectividad', {
      method: 'post', contentType: 'application/json', payload: JSON.stringify(cuerpo),
      headers: { 'x-sigo-clave': clave }, muteHttpExceptions: true,
    })
    var codigo = resp.getResponseCode()
    return codigo === 200 || codigo === 409
  } catch (e) {
    console.log('No se pudo marcar ' + id + ': ' + e)
    return false
  }
}

// Si la API falla, te avisa como máximo una vez cada 3 horas (el disparador corre cada 10 minutos)
function avisarFallaApi_(yo, detalle) {
  var cache = CacheService.getScriptCache()
  if (cache.get('sigo_conectividad_falla')) { console.log('API falló otra vez: ' + detalle); return }
  cache.put('sigo_conectividad_falla', '1', 3 * 60 * 60)
  GmailApp.sendEmail(yo, 'SIGO · No se pudieron revisar los avisos a Conectividad',
    'La API de SIGO respondió: ' + detalle + '\n\nLos avisos pendientes siguen en la cola y se mandan cuando la API responda. Revisa docs/aviso-conectividad.md, sección "Si algo falla".')
}

// Activa la revisión cada 10 minutos (no toca los disparadores del viernes y el lunes)
function crearDisparadorConectividad() {
  borrarDisparadorConectividad()
  ScriptApp.newTrigger('revisarConectividad').timeBased().everyMinutes(MINUTOS_CONECTIVIDAD).create()
  console.log('Listo: los avisos a Conectividad se revisan cada ' + MINUTOS_CONECTIVIDAD + ' minutos')
}

function borrarDisparadorConectividad() {
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === 'revisarConectividad') ScriptApp.deleteTrigger(t)
  })
}
