// Texto del correo del aviso a Conectividad. Sin React y sin Supabase: lo usan
// la API de correos (supabase/functions/sigo-api), para armar el correo, y
// FichaUO, para mostrar el asunto en la confirmación. Así los dos dicen lo mismo.
// El PDF adjunto es el mismo del botón AVISO CONECTIVIDAD (crearCertificadoConectividad).

function escapar(t) {
  return String(t ?? '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

// Solo correos de la empresa. La base ya lo exige; aquí se revisa otra vez
// antes de mandar.
export function esCorreoC3ntro(correo) {
  return /^[a-z0-9._%+-]+@c3ntro\.com$/.test(String(correo ?? ''))
}

export function asuntoConectividad({ referencia, noRevision }) {
  return `Validación GIS UO ${referencia}${noRevision ? ` Rev ${noRevision}` : ''}`
}

// '14/12/2026 10:32' en hora de Ciudad de México
export function fechaHoraMexico(valor) {
  if (!valor) return '---'
  const f = new Date(valor)
  if (Number.isNaN(f.getTime())) return '---'
  return f.toLocaleString('es-MX', {
    timeZone: 'America/Mexico_City', day: '2-digit', month: '2-digit', year: 'numeric',
    hour: '2-digit', minute: '2-digit', hour12: false,
  })
}

// uo: fila de unidades_operativas; resultado: fila de checklist_resultados;
// solicitante: nombre de quien presionó el botón; solicitadoEn: timestamp.
export function armarCorreoConectividad({ uo, resultado, noRevision, solicitante, solicitadoEn }) {
  const asunto = asuntoConectividad({ referencia: uo.referencia_operativa, noRevision })
  const datos = [
    ['UO', uo.nombre],
    ['Referencia', uo.referencia_operativa],
    ['Revisión', noRevision ?? '---'],
    ['Resultado', resultado?.resultado ?? '---'],
    ['Fecha de validación', resultado?.fecha_revision ?? '---'],
    ['Proyecto Vetro', uo.proyecto_vetro || '---'],
    ['ID Basecamp', uo.id_basecamp || '---'],
  ]
  const pie = `Lo solicitó ${solicitante || 'SIGO'} en SIGO el ${fechaHoraMexico(solicitadoEn)} (hora de Ciudad de México).`

  const texto = [
    'Hola,',
    '',
    `Les comparto el aviso de validación GIS de la UO ${uo.nombre} (REF ${uo.referencia_operativa}). El PDF va adjunto.`,
    '',
    ...datos.map(([k, v]) => `${k}: ${v}`),
    '',
    pie,
    'Enviado desde SIGO.',
  ].join('\n')

  const filas = datos.map(([k, v]) =>
    `<tr><td style="padding:4px 12px 4px 0;color:#666">${escapar(k)}</td><td style="padding:4px 0"><b>${escapar(v)}</b></td></tr>`).join('')
  const html = [
    '<div style="font-family:Arial,Helvetica,sans-serif;font-size:14px;color:#111">',
    '<p>Hola,</p>',
    `<p>Les comparto el aviso de validación GIS de la UO <b>${escapar(uo.nombre)}</b> (REF ${escapar(uo.referencia_operativa)}). El PDF va adjunto.</p>`,
    `<table style="border-collapse:collapse;font-size:13px">${filas}</table>`,
    `<p style="color:#666;font-size:12px">${escapar(pie)}<br>Enviado desde SIGO.</p>`,
    '</div>',
  ].join('')

  return { asunto, texto, html }
}
