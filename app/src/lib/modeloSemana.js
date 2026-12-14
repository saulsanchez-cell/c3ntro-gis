// Cálculo del plan semanal sin React: lo usan la pantalla Plan semanal y la
// API de correos (supabase/functions/sigo-api). Fechas de negocio como texto
// 'YYYY-MM-DD'; la aritmética usa Date.UTC sobre año, mes y día, así que no
// depende de la zona horaria de quien lo corre.

export const DIAS = ['LUN', 'MAR', 'MIE', 'JUE', 'VIE']
export const MESES = ['enero','febrero','marzo','abril','mayo','junio','julio','agosto','septiembre','octubre','noviembre','diciembre']
// Los 4 pasos de asignación, por orden: insumos, preparación (Vertex), carga en Vetro, ajustes y autorrevisión en Vetro
export const PASOS = [1, 2, 3, 4]
// La validación de calidad (orden 5) del analista QA; su carga va en plan_carga_actividad
export const esValidacion = a => a?.plantilla?.momento_creacion === 'validacion'
export const EPS = 0.005
// La nota de una ausencia la leen todos los usuarios con sesion: sin motivos de salud.
export function textoAusencia(a) { return a.tipo + (Number(a.fraccion) < 1 ? ' ½ día' : '') }

export function partes(f) { return f.split('-').map(Number) }
export function sumarDias(f, n) {
  const [y, m, d] = partes(f)
  const t = new Date(Date.UTC(y, m - 1, d + n))
  const pad = v => String(v).padStart(2, '0')
  return `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}`
}
export function diaSemanaIso(f) {
  const [y, m, d] = partes(f)
  return (new Date(Date.UTC(y, m - 1, d)).getUTCDay() + 6) % 7 + 1
}
export function lunesDe(f) { return sumarDias(f, -(diaSemanaIso(f) - 1)) }
export function diasEntre(a, b) {
  const [y1, m1, d1] = partes(a), [y2, m2, d2] = partes(b)
  return Math.round((Date.UTC(y2, m2 - 1, d2) - Date.UTC(y1, m1 - 1, d1)) / 86400000)
}
export function ddmm(f) { const [, m, d] = partes(f); return `${String(d).padStart(2, '0')}/${String(m).padStart(2, '0')}` }
export function textoSemana(lunes) {
  const [, m1, d1] = partes(lunes), [y2, m2, d2] = partes(sumarDias(lunes, 4))
  return m1 === m2
    ? `Semana del ${d1} al ${d2} de ${MESES[m2 - 1]} de ${y2}`
    : `Semana del ${d1} de ${MESES[m1 - 1]} al ${d2} de ${MESES[m2 - 1]} de ${y2}`
}
// Fila vigente en una fecha (plan_capacidad, plan_parametros)
export function vigente(filas, fecha) {
  return filas
    .filter(r => r.vigente_desde <= fecha && (!r.vigente_hasta || r.vigente_hasta >= fecha))
    .sort((a, b) => (a.vigente_desde < b.vigente_desde ? 1 : -1))[0]
}
export function fmt(n) { return String(Number(Number(n).toFixed(2))) }

// Consulta que nunca rompe la pantalla: null si falla
export async function consultar(consulta) {
  try {
    const { data, error } = await consulta
    return error ? null : (data || [])
  } catch {
    return null
  }
}

export function estadoPaso(a, hoy) {
  if (!a) return 'sin'
  if (a.completada_en) return 'hecha'
  if (a.fecha_programada && a.fecha_programada < hoy) return 'atrasada'
  return 'pendiente'
}

export function estadoCarga(j, cap) {
  const libre = cap - j
  if (cap <= EPS && j <= EPS) return { txt:'Sin capacidad', tono:'muted', color:'var(--muted)' }
  if (libre > EPS) return { txt:'Libre ' + fmt(libre), tono:'green', color:'var(--green)' }
  if (libre >= -EPS) return { txt:'Completo', tono:'orange', color:'var(--orange)' }
  return { txt:'Sobrecarga +' + fmt(-libre), tono:'red', color:'var(--red)' }
}

// km_teoricos llega como texto ('0.000' es verdadero en JS): sin km = nulo o <= 0.
// Con eso el plan solo reservó la jornada mínima.
export function sinKm(uo) {
  return !(Number(uo.km_teoricos) > 0)
}

// Estado de una tarjeta de UO; lo usan la pantalla y el PDF
export function resumenTarjeta(uo, pasos, hoy) {
  const estados = PASOS.map(o => estadoPaso(pasos[o], hoy))
  const ajustadas = PASOS.map(o => pasos[o]).filter(a => a && a.fecha_origen === 'ajustada')
  const fechas = PASOS.map(o => pasos[o]?.fecha_programada).filter(Boolean).sort()
  const ultima = fechas[fechas.length - 1]
  const tarde = Boolean(uo.fecha_entrega_programada && ultima && ultima > uo.fecha_entrega_programada)
  const tono = estados.includes('atrasada') ? 'red' : estados.every(e => e === 'hecha') ? 'green' : 'orange'
  return { estados, ajustadas, ultima, tarde, tono }
}

// Lee de Supabase todo lo que necesita una semana. Cada consulta que falla
// queda en null y la sección que depende de ella no se muestra.
export async function cargarSemana(supabase, lun, hoy) {
  const vie = sumarDias(lun, 4)
  const [integrantes, capacidad, inhabiles, ausencias, carga, cargaActividad, parametros, atrasadas, actSemana] = await Promise.all([
    consultar(supabase.from('plan_integrantes').select('profile_id, orden, perfil:profiles(id,nombre,iniciales)').eq('activo', true).order('orden')),
    consultar(supabase.from('plan_capacidad').select('dia_semana,jornadas,etiqueta,vigente_desde,vigente_hasta')),
    consultar(supabase.from('plan_dias_inhabiles').select('fecha,descripcion').gte('fecha', lun).lte('fecha', vie)),
    consultar(supabase.from('plan_ausencias').select('profile_id,fecha,fraccion,tipo,nota').gte('fecha', lun).lte('fecha', vie)),
    consultar(supabase.from('plan_carga_uo').select('uo_id,fecha,responsable_id,jornadas').gte('fecha', lun).lte('fecha', vie)),
    consultar(supabase.from('plan_carga_actividad').select('actividad_id,fecha,responsable_id,jornadas,actividad:actividades_uo(uo_id)').gte('fecha', lun).lte('fecha', vie)),
    consultar(supabase.from('plan_parametros').select('clave,valor,vigente_desde,vigente_hasta').eq('clave', 'jornada_minima_uo')),
    consultar(supabase.from('actividades_uo').select('uo_id').lt('fecha_programada', hoy).is('completada_en', null)),
    consultar(supabase.from('actividades_uo').select('uo_id').gte('fecha_programada', lun).lte('fecha_programada', vie)),
  ])
  // Carga de la validación con el uo_id de su actividad; null si la consulta falló
  const cargaVal = cargaActividad
    ? cargaActividad.filter(c => c.actividad?.uo_id).map(c => ({ ...c, uo_id: c.actividad.uo_id }))
    : null

  const uoIds = [...new Set([...(carga || []), ...(cargaVal || []), ...(atrasadas || []), ...(actSemana || [])].map(r => r.uo_id))]
  let actividades = [], uos = []
  if (uoIds.length > 0) {
    ;[actividades, uos] = await Promise.all([
      consultar(supabase.from('actividades_uo')
        .select('id,uo_id,nombre,orden,ronda,responsable_id,fecha_programada,fecha_origen,completada_en,plantilla:plantillas_actividad(momento_creacion)')
        .in('uo_id', uoIds)),
      consultar(supabase.from('unidades_operativas')
        .select('id,referencia_operativa,nombre,km_teoricos,fecha_entrega_programada')
        .in('id', uoIds)),
    ])
  }

  return { lunes: lun, integrantes, capacidad, inhabiles, ausencias, carga, cargaVal, parametros, actividades, uos }
}

// Secciones que se muestran solo si sus consultas respondieron
export function seccionesOk(datos) {
  return {
    okPlan: Boolean(datos && datos.integrantes && datos.carga && datos.capacidad && datos.inhabiles && datos.actividades && datos.uos),
    okCarga: Boolean(datos && datos.integrantes && datos.carga && datos.capacidad && datos.inhabiles && datos.uos),
  }
}

// Modelo de la semana que empieza en lunes, visto el día hoy (lo que antes
// calculaba el useMemo de PlanSemanal.jsx)
export function construirModelo(datos, lunes, hoy) {
  if (!datos) return null
  const dias = [0, 1, 2, 3, 4].map(i => sumarDias(lunes, i))
  const vie = dias[4]
  const enSemana = f => f && f >= lunes && f <= vie

  const integrantes = (datos.integrantes || []).filter(r => r.perfil).map(r => r.perfil)
  const ids = new Set(integrantes.map(p => p.id))

  const inhabil = Object.fromEntries((datos.inhabiles || []).map(r => [r.fecha, r.descripcion]))
  const capDia = {}, etiquetaDia = {}
  for (const f of dias) {
    const fila = datos.capacidad ? vigente(datos.capacidad.filter(r => r.dia_semana === diaSemanaIso(f)), f) : null
    capDia[f] = inhabil[f] ? 0 : Number(fila?.jornadas ?? 0)
    etiquetaDia[f] = inhabil[f] ? 'Inhábil · ' + inhabil[f] : (fila?.etiqueta || null)
  }

  // Ausencias de la semana por persona y día; la ausencia ocupa su parte de la
  // capacidad del día (igual que public.plan_carga_persona en la base)
  const ausencias = Object.fromEntries((datos.ausencias || []).map(a => [`${a.profile_id}|${a.fecha}`, a]))
  const ausenciaDe = (persona, f) => ausencias[`${persona}|${f}`] || null
  const capPersona = (persona, f) => capDia[f] * (1 - Number(ausenciaDe(persona, f)?.fraccion ?? 0))

  const uoPorId = Object.fromEntries((datos.uos || []).map(u => [u.id, u]))
  const actividades = (datos.actividades || []).filter(a => uoPorId[a.uo_id])
  const pasosPorUo = {}
  for (const a of actividades) {
    if (!PASOS.includes(a.orden)) continue
    ;(pasosPorUo[a.uo_id] ||= {})[a.orden] = a
  }

  // Vista Plan: tramos (UO x persona) con los días de la semana que ocupan
  const tramos = {}
  const agregarDia = (persona, uoId, f, tipo = 'uo', act = null) => {
    if (!ids.has(persona) || !enSemana(f)) return
    const key = tipo === 'uo' ? `${persona}|${uoId}` : `${persona}|${act.id}`
    const t = (tramos[key] ||= { persona, uoId, tipo, act, dias: new Set() })
    t.dias.add(dias.indexOf(f))
  }
  for (const c of (datos.carga || [])) if (uoPorId[c.uo_id]) agregarDia(c.responsable_id, c.uo_id, c.fecha)
  for (const a of actividades) {
    if (PASOS.includes(a.orden)) agregarDia(a.responsable_id, a.uo_id, a.fecha_programada)
    else if (esValidacion(a)) agregarDia(a.responsable_id, a.uo_id, a.fecha_programada, 'validacion', a)  // tarjeta punteada
  }
  const validacionesDe = id => actividades.filter(a => a.responsable_id === id && esValidacion(a) && enSemana(a.fecha_programada))

  const filasPlan = integrantes.map(p => {
    const items = Object.values(tramos)
      .filter(t => t.persona === p.id)
      .map(t => ({ ...t, ini: Math.min(...t.dias), fin: Math.max(...t.dias) }))
      .sort((a, b) => a.ini - b.ini || b.fin - a.fin)
    // Carriles: cada tramo va al primer carril donde no se encima con otro
    const finCarril = []
    for (const it of items) {
      let c = finCarril.findIndex(fin => fin < it.ini)
      if (c === -1) { c = finCarril.length; finCarril.push(it.fin) } else finCarril[c] = it.fin
      it.carril = c
    }
    const actsSemana = actividades.filter(a => a.responsable_id === p.id && PASOS.includes(a.orden) && enSemana(a.fecha_programada))
    const vals = validacionesDe(p.id)
    return {
      persona: p,
      items,
      ausencias: dias.map(f => ausenciaDe(p.id, f)),
      carriles: Math.max(finCarril.length, 1),
      planeadas: actsSemana.length,
      hechas: actsSemana.filter(a => a.completada_en).length,
      atrasadas: actsSemana.filter(a => estadoPaso(a, hoy) === 'atrasada').length,
      valPlaneadas: vals.length,
      valHechas: vals.filter(a => a.completada_en).length,
    }
  })

  // Vista Carga: suma la carga de las UOs y la de las validaciones (el analista también digitaliza)
  const cargaTotal = [
    ...(datos.carga || []),
    ...(datos.cargaVal || []).map(c => ({ ...c, validacion: true })),
  ]
  const filasCarga = integrantes.map(p => {
    const celdas = dias.map(f => {
      const filas = cargaTotal.filter(c => c.responsable_id === p.id && c.fecha === f)
      const j = filas.reduce((s, c) => s + Number(c.jornadas), 0)
      const refs = filas
        .filter(c => uoPorId[c.uo_id])
        .map(c => uoPorId[c.uo_id].referencia_operativa + (c.validacion ? ' (val)' : ''))
      return { fecha: f, j, cap: capPersona(p.id, f), refs, ausencia: ausenciaDe(p.id, f), pasado: f < hoy }
    })
    const j = celdas.reduce((s, c) => s + c.j, 0)
    const cap = celdas.reduce((s, c) => s + c.cap, 0)
    // Libre y sobrecarga solo de hoy en adelante: lo libre de un día que ya pasó no se puede usar
    // y su carga ya no se puede mover. Los días pasados se siguen mostrando con su carga.
    const vigentes = celdas.filter(c => !c.pasado)
    const libre = vigentes.reduce((s, c) => s + Math.max(0, c.cap - c.j), 0)
    const sobrecarga = vigentes.reduce((s, c) => s + Math.max(0, c.j - c.cap), 0)
    return { persona: p, celdas, vigentes, j, cap, libre, sobrecarga }
  })

  const minimo = datos.parametros ? Number(vigente(datos.parametros, hoy)?.valor) : NaN
  const dondeAsignar = Number.isFinite(minimo) && minimo > 0
    ? filasCarga
        .map(f => ({
          persona: f.persona,
          libre: f.libre,
          diasLibres: f.vigentes.filter(c => c.cap - c.j > EPS).map(c => ({ fecha: c.fecha, libre: c.cap - c.j })),
          caben: f.vigentes.reduce((s, c) => s + Math.floor(Math.max(0, c.cap - c.j) / minimo + 1e-9), 0),
        }))
        .sort((a, b) => b.libre - a.libre)
    : null

  // Carga que quedó en un día de ausencia y ya no cabe (no se mueve sola: REPROGRAMAR).
  // Una fila por persona, día y UO; la validación se reprograma por su actividad.
  const cargaEnAusencia = filasCarga.flatMap(f => f.celdas
    .filter(c => c.ausencia && c.j > c.cap + EPS)
    .flatMap(c => cargaTotal
      .filter(r => r.responsable_id === f.persona.id && r.fecha === c.fecha && uoPorId[r.uo_id])
      .map(r => ({
        key: `${f.persona.id}|${c.fecha}|${r.uo_id}|${r.validacion ? 'v' : 'u'}`,
        persona: f.persona, fecha: c.fecha, ausencia: c.ausencia,
        uoId: r.uo_id, uo: uoPorId[r.uo_id], validacion: Boolean(r.validacion),
        actividadId: r.validacion ? r.actividad_id : null, jornadas: Number(r.jornadas),
      }))))

  // Atrasos (de cualquier semana) de los integrantes
  const atrasos = actividades
    .filter(a => ids.has(a.responsable_id) && estadoPaso(a, hoy) === 'atrasada')
    .map(a => ({ ...a, uo: uoPorId[a.uo_id], persona: integrantes.find(p => p.id === a.responsable_id) }))
    .sort((a, b) => (a.fecha_programada < b.fecha_programada ? -1 : 1))

  // KPIs: los pasos del digitalizador y las validaciones van aparte
  const planeadas = filasPlan.reduce((s, f) => s + f.planeadas, 0)
  const kpis = {
    hechas: filasPlan.reduce((s, f) => s + f.hechas, 0),
    planeadas,
    pendientesHoy: actividades.filter(a => ids.has(a.responsable_id) && PASOS.includes(a.orden) && a.fecha_programada === hoy && !a.completada_en).length,
    atrasadas: atrasos.filter(a => !esValidacion(a)).length,
    valHechas: filasPlan.reduce((s, f) => s + f.valHechas, 0),
    valPlaneadas: filasPlan.reduce((s, f) => s + f.valPlaneadas, 0),
    valAtrasadas: atrasos.filter(esValidacion).length,
    jornadas: filasCarga.reduce((s, f) => s + f.j, 0),
    capacidad: filasCarga.reduce((s, f) => s + f.cap, 0),
  }

  // UOs con alguna actividad pendiente y con fecha (se pueden reprogramar)
  const reprogramables = new Set(actividades.filter(a => !a.completada_en && a.fecha_programada).map(a => a.uo_id))
  const nombres = Object.fromEntries(integrantes.map(p => [p.id, p.nombre]))

  return { dias, capDia, etiquetaDia, uoPorId, pasosPorUo, filasPlan, filasCarga, dondeAsignar, cargaEnAusencia, atrasos, kpis, reprogramables, nombres, integrantes }
}

// Datos para generarPDFPlanSemanal / crearPDFPlanSemanal (lo mismo que arma
// el botón DESCARGAR PDF de la pantalla)
export function datosPDFPlanSemanal(datos, m, lunes, hoy) {
  const { okPlan, okCarga } = seccionesOk(datos)
  const esSemanaActual = lunes === lunesDe(hoy)
  return {
    semana: textoSemana(lunes),
    lunes,
    dias: m.dias.map((f, i) => ({ etiqueta: `${DIAS[i]} ${ddmm(f)}`, nota: m.etiquetaDia[f], esHoy: f === hoy })),
    kpis: okPlan ? [
      { label: 'ACTIVIDADES HECHAS', val: `${m.kpis.hechas} / ${m.kpis.planeadas}`, sub: 'Planeadas en la semana', tono: 'green' },
      esSemanaActual
        ? { label: 'PENDIENTES DE HOY', val: String(m.kpis.pendientesHoy), sub: 'Vencen el ' + ddmm(hoy), tono: 'orange' }
        : { label: 'PENDIENTES DE HOY', val: '-', sub: 'Solo en la semana actual', tono: 'dark' },
      { label: 'ATRASADAS', val: String(m.kpis.atrasadas), sub: 'De cualquier semana', tono: m.kpis.atrasadas > 0 ? 'red' : 'dark' },
      { label: 'VALIDACIONES', val: `${m.kpis.valHechas} / ${m.kpis.valPlaneadas}`,
        sub: m.kpis.valAtrasadas > 0 ? `${m.kpis.valAtrasadas} atrasada${m.kpis.valAtrasadas === 1 ? '' : 's'}` : 'Planeadas en la semana',
        tono: m.kpis.valAtrasadas > 0 ? 'red' : 'blue' },
      { label: 'JORNADAS PLANEADAS', val: `${fmt(m.kpis.jornadas)} / ${fmt(m.kpis.capacidad)}`, sub: 'Contra la capacidad de la semana', tono: 'blue' },
    ] : null,
    plan: okPlan ? m.filasPlan.map(f => ({
      nombre: f.persona.nombre,
      carriles: f.carriles,
      ausencias: f.ausencias.map(a => (a ? textoAusencia(a) : null)),
      hechas: f.hechas, planeadas: f.planeadas, atrasadas: f.atrasadas,
      items: f.items.map(it => {
        const uo = m.uoPorId[it.uoId]
        const base = { tipo: it.tipo, ini: it.ini, fin: it.fin, carril: it.carril, referencia: uo.referencia_operativa }
        if (it.tipo !== 'uo') return { ...base, nombre: it.act.nombre, estado: estadoPaso(it.act, hoy) }
        const r = resumenTarjeta(uo, m.pasosPorUo[it.uoId] || {}, hoy)
        return {
          ...base,
          km: sinKm(uo) ? 'SIN KM' : fmt(uo.km_teoricos) + ' km',
          nombre: uo.nombre,
          estados: r.estados,
          ajustada: r.ajustadas.length > 0,
          entrega: r.tarde ? 'ENTREGA ' + ddmm(uo.fecha_entrega_programada) : null,
          tono: r.tono,
        }
      }),
    })) : null,
    atrasos: okPlan ? m.atrasos.map(a => ({
      persona: a.persona?.nombre ?? '---',
      referencia: a.uo?.referencia_operativa ?? '',
      proyecto: a.uo?.nombre ?? '',
      actividad: a.nombre,
      fecha: ddmm(a.fecha_programada),
      dias: String(diasEntre(a.fecha_programada, hoy)),
    })) : null,
    carga: okCarga ? m.filasCarga.map(f => ({
      nombre: f.persona.nombre,
      celdas: f.celdas.map(c => {
        const e = estadoCarga(c.j, c.cap)
        return { texto: `${fmt(c.j)} / ${fmt(c.cap)}`, j: c.j, cap: c.cap, estado: e.txt, tono: e.tono, refs: c.refs,
          ausencia: c.ausencia ? textoAusencia(c.ausencia) : null }
      }),
      total: {
        texto: `${fmt(f.j)} / ${fmt(f.cap)}`, j: f.j, cap: f.cap, tono: estadoCarga(f.j, f.cap).tono,
        libre: 'Libre ' + fmt(f.libre),
        sobrecarga: f.sobrecarga > EPS ? 'Sobrecarga +' + fmt(f.sobrecarga) : null,
      },
    })) : null,
    dondeAsignar: okCarga && m.dondeAsignar ? m.dondeAsignar.map(d => ({
      nombre: d.persona.nombre,
      resumen: `Libre ${fmt(d.libre)} · caben ${d.caben} UO${d.caben === 1 ? '' : 's'} cortas`,
      dias: d.diasLibres.length > 0
        ? d.diasLibres.map(x => `${DIAS[m.dias.indexOf(x.fecha)]} ${fmt(x.libre)}`).join(' · ')
        : 'Sin espacio libre esta semana',
      tieneLibre: d.libre > EPS,
    })) : null,
  }
}
