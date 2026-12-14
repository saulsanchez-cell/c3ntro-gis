// Texto de los correos programados de SIGO: el cierre de los viernes y el plan
// de los lunes. Sin React y sin Supabase: recibe el modelo de construirModelo
// (lib/modeloSemana.js) y devuelve el asunto, el cuerpo en texto y en HTML, y un
// borrador para el jefe que la persona revisa y envía ella misma.
//
// Lo usa la API de correos (supabase/functions/sigo-api). La pantalla no lo usa.

import { PASOS, esValidacion, ddmm, textoSemana, fmt, diasEntre } from './modeloSemana.js'

const TITULO = { cierre: 'Cierre semanal', plan: 'Plan semanal' }

function escapar(t) {
  return String(t ?? '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

// 'Semana del 7 al 11 de diciembre de 2026' -> '7 al 11 de diciembre de 2026'
function rango(lunes) {
  return textoSemana(lunes).replace(/^Semana del /, '')
}

// Actividades de la semana (pasos 1-4 y validación) de los integrantes que no
// están hechas, con el último motivo de reprogramación si lo hay.
// motivos: { [actividad_id]: texto } con el motivo más reciente de 'reprogramar'.
function pendientesDeLaSemana(datos, m, lunes, motivos) {
  const vie = m.dias[4]
  return (datos.actividades || [])
    .filter(a => m.uoPorId[a.uo_id] && m.nombres[a.responsable_id])
    .filter(a => PASOS.includes(a.orden) || esValidacion(a))
    .filter(a => a.fecha_programada && a.fecha_programada >= lunes && a.fecha_programada <= vie && !a.completada_en)
    .map(a => ({
      referencia: m.uoPorId[a.uo_id].referencia_operativa,
      proyecto: m.uoPorId[a.uo_id].nombre,
      actividad: a.nombre,
      persona: m.nombres[a.responsable_id],
      fecha: a.fecha_programada,
      validacion: esValidacion(a),
      motivo: motivos?.[a.id] || null,
    }))
    .sort((a, b) => (a.referencia < b.referencia ? -1 : a.referencia > b.referencia ? 1 : a.fecha < b.fecha ? -1 : 1))
}

// Junta los pendientes por UO para el borrador: una línea por UO
function porUo(pendientes) {
  const grupos = {}
  for (const p of pendientes) (grupos[p.referencia] ||= { ...p, actividades: [], personas: new Set(), motivos: new Set() })
  for (const p of pendientes) {
    const g = grupos[p.referencia]
    g.actividades.push(p.actividad)
    g.personas.add(p.persona)
    if (p.motivo) g.motivos.add(p.motivo)
  }
  return Object.values(grupos)
}

function uosDeLaPersona(m, fila) {
  const refs = fila.items
    .map(it => {
      const uo = m.uoPorId[it.uoId]
      if (!uo) return null
      return uo.referencia_operativa + (it.tipo === 'validacion' ? ' (validación)' : '')
    })
    .filter(Boolean)
  return [...new Set(refs)]
}

// tipo: 'cierre' | 'plan'. para: nombre de pila de quien recibe el borrador.
// firma: nombre con el que termina el borrador.
export function armarCorreoSemanal({ tipo, datos, m, lunes, hoy, motivos = {}, para = '', firma = '' }) {
  if (!TITULO[tipo]) throw new Error(`Tipo de correo desconocido: ${tipo}`)
  const k = m.kpis
  const semana = rango(lunes)
  const asunto = `SIGO · ${TITULO[tipo]} ${semana}`
  const pendientes = pendientesDeLaSemana(datos, m, lunes, motivos)
  const atrasos = m.atrasos.map(a => ({
    referencia: a.uo?.referencia_operativa ?? '',
    actividad: a.nombre,
    persona: a.persona?.nombre ?? '---',
    fecha: a.fecha_programada,
    dias: diasEntre(a.fecha_programada, hoy),
  }))

  const cifras = [
    ['Actividades hechas', `${k.hechas} de ${k.planeadas}`],
    ['Validaciones', `${k.valHechas} de ${k.valPlaneadas}` + (k.valAtrasadas > 0 ? ` (${k.valAtrasadas} atrasada${k.valAtrasadas === 1 ? '' : 's'})` : '')],
    ['Atrasadas (de cualquier semana)', String(k.atrasadas + k.valAtrasadas)],
    ['Jornadas planeadas', `${fmt(k.jornadas)} de ${fmt(k.capacidad)}`],
  ]
  if (tipo === 'plan') {  // el lunes casi nada está hecho todavía: se muestra lo planeado
    cifras[0] = ['Actividades planeadas', String(k.planeadas)]
    cifras[1] = ['Validaciones planeadas', String(k.valPlaneadas)]
  }

  const personas = m.filasPlan.map(f => ({
    nombre: f.persona.nombre,
    linea: tipo === 'cierre'
      ? `${f.hechas} de ${f.planeadas} actividades, ${f.valHechas} de ${f.valPlaneadas} validaciones` + (f.atrasadas > 0 ? `, ${f.atrasadas} atrasada${f.atrasadas === 1 ? '' : 's'}` : '')
      : `${f.planeadas} actividades y ${f.valPlaneadas} validaciones planeadas`,
    uos: uosDeLaPersona(m, f),
  }))

  const libres = (m.dondeAsignar || []).filter(d => d.caben > 0)

  // ── Borrador para el jefe, en primera persona, para revisar y enviar a mano ──
  const b = []
  b.push(para ? `Hola ${para},` : 'Hola,', '')
  if (tipo === 'cierre') {
    b.push(`Te comparto el cierre de la semana del ${semana}. Se completaron ${k.hechas} de ${k.planeadas} actividades y ${k.valHechas} de ${k.valPlaneadas} validaciones.`)
    const grupos = porUo(pendientes)
    if (grupos.length === 0) b.push('', 'No quedaron pendientes de la semana.')
    else {
      b.push('', 'Quedaron pendientes:')
      for (const g of grupos) {
        const motivo = g.motivos.size > 0 ? [...g.motivos].join('; ') : '[motivo]'
        b.push(`- ${g.referencia} (${[...g.personas].join(', ')}): ${motivo}`)
      }
    }
  } else {
    b.push(`Te comparto el plan de la semana del ${semana}: ${k.planeadas} actividades y ${k.valPlaneadas} validaciones planeadas, con ${fmt(k.jornadas)} de ${fmt(k.capacidad)} jornadas ocupadas.`)
    if (atrasos.length > 0) b.push('', `Arrastramos ${atrasos.length} actividad${atrasos.length === 1 ? '' : 'es'} atrasada${atrasos.length === 1 ? '' : 's'} de semanas anteriores.`)
  }
  b.push('', 'Va el PDF adjunto con el detalle.')
  if (firma) b.push('', firma)
  const borrador = b.join('\n')

  // ── Texto ──
  const t = []
  t.push(`${TITULO[tipo]} ${semana}`, '')
  for (const [l, v] of cifras) t.push(`${l}: ${v}`)
  t.push('', 'Por persona:')
  for (const p of personas) t.push(`- ${p.nombre}: ${p.linea}` + (tipo === 'plan' && p.uos.length ? `. UOs: ${p.uos.join(', ')}` : ''))
  if (tipo === 'cierre') {
    t.push('', pendientes.length ? 'Pendientes de la semana:' : 'No quedaron pendientes de la semana.')
    for (const p of pendientes) t.push(`- ${p.referencia} · ${p.actividad} · ${p.persona} · programada ${ddmm(p.fecha)}` + (p.motivo ? ` · motivo: ${p.motivo}` : ''))
  }
  if (atrasos.length) {
    t.push('', 'Atrasadas:')
    for (const a of atrasos) t.push(`- ${a.referencia} · ${a.actividad} · ${a.persona} · programada ${ddmm(a.fecha)} (${a.dias} día${a.dias === 1 ? '' : 's'})`)
  }
  if (tipo === 'plan' && libres.length) {
    t.push('', 'Con espacio para asignar:')
    for (const d of libres) t.push(`- ${d.persona.nombre}: libre ${fmt(d.libre)} jornadas, caben ${d.caben} UO${d.caben === 1 ? '' : 's'} cortas`)
  }
  t.push('', '---', `Borrador para ${para || 'tu jefe'} (revísalo antes de enviarlo):`, '', borrador)
  const texto = t.join('\n')

  // ── HTML ──
  const td = 'padding:4px 10px;border-bottom:1px solid #eee;font-size:13px'
  const h = []
  h.push(`<div style="font-family:Arial,Helvetica,sans-serif;color:#111;max-width:640px">`)
  h.push(`<h2 style="font-size:17px;margin:0 0 12px">${escapar(TITULO[tipo])} ${escapar(semana)}</h2>`)
  h.push(`<table style="border-collapse:collapse;margin-bottom:14px">`)
  for (const [l, v] of cifras) h.push(`<tr><td style="${td};color:#666">${escapar(l)}</td><td style="${td};font-weight:bold">${escapar(v)}</td></tr>`)
  h.push(`</table>`)
  h.push(`<p style="font-size:14px;font-weight:bold;margin:12px 0 4px">Por persona</p><ul style="margin:0;padding-left:18px;font-size:13px">`)
  for (const p of personas) h.push(`<li><b>${escapar(p.nombre)}:</b> ${escapar(p.linea)}` + (tipo === 'plan' && p.uos.length ? `<br><span style="color:#666">UOs: ${escapar(p.uos.join(', '))}</span>` : '') + `</li>`)
  h.push(`</ul>`)
  if (tipo === 'cierre') {
    if (pendientes.length) {
      h.push(`<p style="font-size:14px;font-weight:bold;margin:12px 0 4px">Pendientes de la semana</p><table style="border-collapse:collapse">`)
      for (const p of pendientes) {
        h.push(`<tr><td style="${td}">${escapar(p.referencia)}</td><td style="${td}">${escapar(p.actividad)}</td><td style="${td}">${escapar(p.persona)}</td><td style="${td}">${ddmm(p.fecha)}</td><td style="${td};color:${p.motivo ? '#111' : '#c2410c'}">${escapar(p.motivo || 'sin motivo')}</td></tr>`)
      }
      h.push(`</table>`)
    } else h.push(`<p style="font-size:13px">No quedaron pendientes de la semana.</p>`)
  }
  if (atrasos.length) {
    h.push(`<p style="font-size:14px;font-weight:bold;margin:12px 0 4px;color:#b91c1c">Atrasadas</p><table style="border-collapse:collapse">`)
    for (const a of atrasos) h.push(`<tr><td style="${td}">${escapar(a.referencia)}</td><td style="${td}">${escapar(a.actividad)}</td><td style="${td}">${escapar(a.persona)}</td><td style="${td}">${ddmm(a.fecha)} (${a.dias} d)</td></tr>`)
    h.push(`</table>`)
  }
  if (tipo === 'plan' && libres.length) {
    h.push(`<p style="font-size:14px;font-weight:bold;margin:12px 0 4px">Con espacio para asignar</p><ul style="margin:0;padding-left:18px;font-size:13px">`)
    for (const d of libres) h.push(`<li>${escapar(d.persona.nombre)}: libre ${fmt(d.libre)} jornadas, caben ${d.caben} UO${d.caben === 1 ? '' : 's'} cortas</li>`)
    h.push(`</ul>`)
  }
  h.push(`<hr style="border:none;border-top:1px solid #ddd;margin:18px 0">`)
  h.push(`<p style="font-size:13px;color:#666;margin:0 0 6px">Borrador para ${escapar(para || 'tu jefe')} (revísalo antes de enviarlo):</p>`)
  h.push(`<div style="font-size:13px;white-space:pre-wrap;background:#f6f6f6;border-radius:6px;padding:10px 12px">${escapar(borrador)}</div>`)
  h.push(`</div>`)

  return { asunto, asuntoBorrador: `${TITULO[tipo]} ${semana}`, texto, html: h.join('\n'), borrador, pendientes: pendientes.length, sinMotivo: pendientes.filter(p => !p.motivo).length }
}
