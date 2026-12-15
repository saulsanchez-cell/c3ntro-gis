import { useEffect, useState } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { useAuth } from '../context/AuthContext'
import { hoyMexico } from '../lib/fechas'
import { ENTIDADES } from '../lib/entidades'
import { generarCertificado, generarCertificadoConectividad, generarPDFAsignacion, generarBitacoraUO } from '../lib/certificado'
import { fechaHoraMexico } from '../lib/correoConectividad'
import EnviarConectividad from '../components/EnviarConectividad'

const FASES = ['Preparacion','Carga parcial','Carga completa']
const PRIORIDADES = ['P1','P2','P3']
const USUARIO_AUTORIZADO_DISTANCIA = '7063db07-ed16-4ca5-8c98-53b63d128702'
// Mismo UUID fijo que es_coordinador() en la base. Deuda técnica v2.
const COORDINADOR_ACTIVIDADES = '7063db07-ed16-4ca5-8c98-53b63d128702'

// Instante -> texto 'YYYY-MM-DDTHH:mm' de <input type="datetime-local"> en hora
// de Ciudad de México, sin importar la zona del navegador.
const FORMATO_INPUT_MX = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/Mexico_City',
  year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
})
function aInputMexico(fecha) {
  const p = Object.fromEntries(FORMATO_INPUT_MX.formatToParts(new Date(fecha)).map(x => [x.type, x.value]))
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`
}

// "No empezar antes de": de hoy (Mexico) a hoy + 60 dias, con fechas puras (sin toISOString)
function rangoNoAntesDe() {
  const min = aInputMexico(new Date()).slice(0, 10)
  const [y, m, d] = min.split('-').map(Number)
  const f = new Date(Date.UTC(y, m - 1, d + 60))
  const max = `${f.getUTCFullYear()}-${String(f.getUTCMonth() + 1).padStart(2, '0')}-${String(f.getUTCDate()).padStart(2, '0')}`
  return { min, max }
}

function errorNoAntesDe(valor) {
  if (!valor) return ''
  const { min, max } = rangoNoAntesDe()
  if (valor < min) return `"No empezar antes de" no puede ser anterior a hoy (${min}).`
  if (valor > max) return `"No empezar antes de" no puede ser posterior a ${max} (hoy + 60 dias).`
  return ''
}

// Valor del input (hora de CDMX, sin horario de verano desde 2022) -> timestamptz con offset fijo
function conOffsetMexico(valorInput) {
  return valorInput + ':00-06:00'
}

function formatoHora(fecha) {
  return new Date(fecha).toLocaleString('es-MX', { timeZone: 'America/Mexico_City', day:'2-digit', month:'2-digit', year:'numeric', hour:'2-digit', minute:'2-digit' })
}

export default function FichaUO() {
  const { id } = useParams()
  const navigate = useNavigate()
  const { profile } = useAuth()
  const [ultimoChecklist, setUltimoChecklist] = useState(null)
  const [uo, setUo] = useState(null)
  const [logs, setLogs] = useState([])
  const [historial, setHistorial] = useState([])
  const [equipo, setEquipo] = useState([])
  const [transiciones, setTransiciones] = useState([])
  const [hallazgos, setHallazgos] = useState([])
  const [loading, setLoading] = useState(true)
  const [showLogForm, setShowLogForm] = useState(false)
  const [logForm, setLogForm] = useState({ porcentaje_avance: 0, fase: 'Preparacion', nota: '', comentario_entrega: '' })
  const [logError, setLogError] = useState('')
  const [savingLog, setSavingLog] = useState(false)
  const [cambioEstado, setCambioEstado] = useState('')
  const [saving, setSaving] = useState(false)
  const [showMotivoModal, setShowMotivoModal] = useState(false)
  const [motivoPendiente, setMotivoPendiente] = useState({ estado: '', motivo: '' })
  const [showCierreModal, setShowCierreModal] = useState(false)
  const [cierreData, setCierreData] = useState({
    confirmado: false,
    fecha: hoyMexico(),
    nota: '',
    tipo_validacion: 'checklist_qa',
    referencia_externa: ''
  })
  const [showDistanciaModal, setShowDistanciaModal] = useState(false)
  const [distanciaForm, setDistanciaForm] = useState({ valor: '', motivo: '' })
  const [savingDistancia, setSavingDistancia] = useState(false)
  const [distanciaError, setDistanciaError] = useState('')
  const [actividades, setActividades] = useState([])
  // Aviso a Conectividad: envíos de esta UO, si quien entra puede enviar y el modal
  const [enviosConectividad, setEnviosConectividad] = useState([])
  const [puedeEnviarConectividad, setPuedeEnviarConectividad] = useState(false)
  const [showEnvioConectividad, setShowEnvioConectividad] = useState(false)
  const [actividadError, setActividadError] = useState('')
  const [savingActividad, setSavingActividad] = useState(false)
  // modo: 'tarde' (marcar con hora anterior) | 'ajustar' (editar hora) | 'desmarcar'
  const [actividadModal, setActividadModal] = useState(null)
  const [asignacion, setAsignacion] = useState({
    digitalizador_id: '', analista_qa_id: '', prioridad: 'P3',
    link_archivos: '', observaciones: '', metodo_constructivo: '',
    latitud: '', longitud: '', fecha_entrega_programada: '', fecha_no_antes_de: '',
    entidad_federativa: '', proyecto_vetro: ''
  })

  useEffect(() => { fetchAll() }, [id])

  // Falla en silencio: si las tablas no existen (base sin la migración) o hay
  // cualquier error, la sección no se muestra y el resto de la ficha sigue igual.
  async function fetchActividades() {
    try {
      const { data, error } = await supabase
        .from('actividades_uo')
        .select('*, responsable:profiles!responsable_id(nombre,iniciales), completada_por_perfil:profiles!completada_por(nombre,iniciales), plantilla:plantillas_actividad(momento_creacion)')
        .eq('uo_id', id)
        .order('ronda', { ascending: true })
        .order('orden', { ascending: true })
      setActividades(error ? [] : (data || []))
    } catch {
      setActividades([])
    }
  }

  // Falla en silencio, como las actividades: sin las tablas del aviso (base sin
  // la migración) no se ve el botón ni el estado del envío.
  async function fetchEnviosConectividad() {
    try {
      const [{ data, error }, { data: puede, error: errPuede }] = await Promise.all([
        supabase
          .from('envios_conectividad')
          .select('id, estado, no_revision, solicitado_por, solicitado_en, enviado_en, enviado_a, error, solicitante:profiles!solicitado_por(nombre)')
          .eq('uo_id', id)
          .order('solicitado_en', { ascending: false })
          .limit(10),
        supabase.rpc('puede_enviar_conectividad'),
      ])
      setEnviosConectividad(error ? [] : (data || []))
      setPuedeEnviarConectividad(!errPuede && puede === true)
    } catch {
      setEnviosConectividad([])
      setPuedeEnviarConectividad(false)
    }
  }

  async function cancelarEnvioConectividad(envio) {
    if (!window.confirm('¿Cancelar el envío pendiente a Conectividad?')) return
    const { data, error } = await supabase
      .from('envios_conectividad')
      .update({ estado: 'cancelado', cancelado_por: profile.id })
      .eq('id', envio.id)
      .eq('estado', 'pendiente')
      .select('id')
    if (error) { alert('No se pudo cancelar: ' + error.message); return }
    if (!data || data.length === 0) alert('Ya no estaba pendiente: puede que ya se haya enviado.')
    fetchEnviosConectividad()
  }

  async function fetchAll() {
    fetchActividades()
    fetchEnviosConectividad()
    const [{ data: uoData }, { data: logsData }, { data: histData }, { data: equipoData }] = await Promise.all([
      supabase.from('unidades_operativas').select('*, digitalizador:profiles!digitalizador_id(id,nombre,iniciales), analista_qa:profiles!analista_qa_id(id,nombre,iniciales)').eq('id', id).single(),
      supabase.from('logs_actividad').select('*, usuario:profiles(nombre,iniciales)').eq('uo_id', id).order('created_at', { ascending: false }),
      supabase.from('historial_estados').select('*, usuario:profiles(nombre,iniciales)').eq('uo_id', id).order('created_at', { ascending: false }),
      supabase.from('profiles').select('*').eq('activo', true).neq('rol', 'coordinador'),
    ])

    const { data: transData } = await supabase
      .from('transiciones_permitidas')
      .select('*')
      .eq('estado_origen', uoData?.estado || '')

    if (uoData?.estado === 'En Correccion') {
      const { data: resData } = await supabase
        .from('checklist_resultados')
        .select('id')
        .eq('uo_id', id)
        .order('created_at', { ascending: false })
        .limit(1)
      if (resData && resData.length > 0) {
        const { data: hallazgosData } = await supabase
          .from('checklist_respuestas')
          .select('*, item:checklist_items(nombre, seccion, familia)')
          .eq('resultado_id', resData[0].id)
          .eq('resuelta_en_revision', false)
          .not('observacion_descripcion', 'is', null)
        setHallazgos(hallazgosData || [])
      } else {
        setHallazgos([])
      }
    } else {
      setHallazgos([])
    }

    if (uoData?.estado === 'Validada' || uoData?.estado === 'Cerrada') {
      const { data: resData2 } = await supabase
        .from('checklist_resultados')
        .select('*')
        .eq('uo_id', id)
        .order('created_at', { ascending: false })
        .limit(1)
      if (resData2 && resData2.length > 0) {
        const { data: respData } = await supabase
          .from('checklist_respuestas')
          .select('*, item:checklist_items(nombre, seccion, familia, peso)')
          .eq('resultado_id', resData2[0].id)
        setUltimoChecklist({ resultado: resData2[0], respuestas: respData || [] })
      } else {
        setUltimoChecklist(null)
      }
    } else {
      setUltimoChecklist(null)
    }

    setUo(uoData)
    setLogs(logsData || [])
    setHistorial(histData || [])
    setEquipo(equipoData || [])
    setTransiciones(transData || [])
    if (uoData) {
      setAsignacion({
        digitalizador_id: uoData.digitalizador_id || '',
        analista_qa_id: uoData.analista_qa_id || '',
        prioridad: uoData.prioridad || 'P3',
        link_archivos: uoData.link_archivos || '',
        observaciones: uoData.observaciones || '',
        metodo_constructivo: uoData.metodo_constructivo || '',
        latitud: uoData.latitud || '',
        longitud: uoData.longitud || '',
        fecha_entrega_programada: uoData.fecha_entrega_programada || '',
        fecha_no_antes_de: uoData.fecha_no_antes_de || '',
        entidad_federativa: uoData.entidad_federativa || '',
        proyecto_vetro: uoData.proyecto_vetro || '',
      })
    }
    setLoading(false)
  }

  async function guardarAsignacion() {
    if (!asignacion.metodo_constructivo) { alert('Selecciona el metodo constructivo antes de guardar.'); return }
    const errorFecha = asignacion.digitalizador_id && !uo.fecha_asignacion ? errorNoAntesDe(asignacion.fecha_no_antes_de) : ''
    if (errorFecha) { alert(errorFecha + ' Corrige la fecha o dejala vacia. No se guardo nada.'); return }
    // Nadie se autovalida. Solo si cambia alguno de los dos: hay UOs viejas con la misma persona
    // y se siguen guardando (la base hace lo mismo con trg_analista_distinto_update).
    const cambiaEquipo = (asignacion.digitalizador_id || null) !== (uo.digitalizador_id || null)
      || (asignacion.analista_qa_id || null) !== (uo.analista_qa_id || null)
    if (cambiaEquipo && asignacion.analista_qa_id && asignacion.analista_qa_id === asignacion.digitalizador_id) {
      alert('El analista QA no puede ser el mismo digitalizador. No se guardo nada.'); return
    }
    const fechaSinAsignar = !asignacion.digitalizador_id && !uo.fecha_asignacion && asignacion.fecha_no_antes_de
    setSaving(true)
    const updates = {
      digitalizador_id: asignacion.digitalizador_id || null,
      analista_qa_id: asignacion.analista_qa_id || null,
      prioridad: asignacion.prioridad,
      link_archivos: asignacion.link_archivos || null,
      observaciones: asignacion.observaciones || null,
      metodo_constructivo: asignacion.metodo_constructivo,
      latitud: asignacion.latitud ? parseFloat(asignacion.latitud) : null,
      longitud: asignacion.longitud ? parseFloat(asignacion.longitud) : null,
      fecha_entrega_programada: asignacion.fecha_entrega_programada || null,
      // Opcional: hay ordenes de trabajo sin entidad clara. Reporte KM agrupa por esta columna.
      entidad_federativa: asignacion.entidad_federativa || null,
      // Solo el coordinador ve este formulario; el certificado PDF imprime el valor guardado.
      proyecto_vetro: asignacion.proyecto_vetro.trim() || null,
    }
    const asignaAhora = asignacion.digitalizador_id && !uo.fecha_asignacion
    if (asignaAhora) {
      updates.fecha_asignacion = hoyMexico()
      updates.estado = 'Asignada'
      if (asignacion.fecha_no_antes_de) updates.fecha_no_antes_de = asignacion.fecha_no_antes_de
    }
    const { error } = await supabase.from('unidades_operativas').update(updates).eq('id', id)
    // El historial solo se escribe si la UO sí cambió
    if (!error && asignaAhora) {
      await supabase.from('historial_estados').insert({
        uo_id: id, usuario_id: profile.id,
        estado_anterior: uo.estado, estado_nuevo: 'Asignada', rol_responsable: 'coordinador'
      })
    }
    setSaving(false)
    if (error) alert('No se pudo guardar la asignacion: ' + error.message)
    else if (fechaSinAsignar) alert('La fecha solo se usa al asignar. Se guardaron los demas campos; "No empezar antes de" no se guardo.')
    fetchAll()
  }

  async function guardarLog() {
    setLogError('')
    const ultimoPct = logs[0]?.porcentaje_avance ?? 0
    const esPrimerLog = logs.length === 0
    const noAvanza = logForm.porcentaje_avance <= ultimoPct && logs.length > 0
    if (noAvanza && !logForm.nota.trim()) { setLogError('Explica por que el avance no progreso.'); return }
    if (logForm.fase === 'Carga completa' && (!logForm.comentario_entrega.trim() || logForm.comentario_entrega.trim().length < 20)) {
      setLogError('Agrega un comentario de entrega para el validador (minimo 20 caracteres).'); return
    }
    setSavingLog(true)
    const hoy = hoyMexico()
    const { error } = await supabase.from('logs_actividad').upsert({
      uo_id: id, usuario_id: profile.id, fecha: hoy,
      porcentaje_avance: logForm.porcentaje_avance, fase: logForm.fase, nota: logForm.nota,
    }, { onConflict: 'uo_id,fecha,usuario_id' })
    if (!error) {
      const updates = {}
      if (esPrimerLog && !uo.fecha_inicio_real) {
        updates.fecha_inicio_real = hoy
      }
      const fechaBase = uo.fecha_inicio_real || (esPrimerLog ? hoy : null)
      if (logForm.fase === 'Carga completa' && logForm.porcentaje_avance === 100) {
        updates.fecha_carga_final = hoy
        if (fechaBase) {
          const diff = Math.floor((new Date(hoy) - new Date(fechaBase)) / (1000 * 60 * 60 * 24))
          updates.dias_proceso = diff === 0 ? 0 : diff
        }
      } else if (!uo.dias_proceso && fechaBase) {
        const diff = Math.floor((new Date(hoy) - new Date(fechaBase)) / (1000 * 60 * 60 * 24))
        updates.dias_proceso = diff === 0 ? 0 : diff
      }
      if (Object.keys(updates).length > 0) await supabase.from('unidades_operativas').update(updates).eq('id', id)
      if (logForm.fase === 'Carga completa') {
        await supabase.from('historial_estados').insert({
          uo_id: id, usuario_id: profile.id, estado_anterior: uo.estado, estado_nuevo: 'Carga completa',
          motivo_texto: logForm.comentario_entrega.trim(), categoria_error: 'Comentario de entrega', rol_responsable: 'analista'
        })
      }
      setShowLogForm(false); setLogError(''); fetchAll()
    }
    setSavingLog(false)
  }

  async function confirmarCierre() {
    if (!cierreData.confirmado) return
    if (cierreData.tipo_validacion === 'conectividad_externa' && !cierreData.referencia_externa.trim()) return

    const estadoAnterior = uo.estado
    const esConectividad = cierreData.tipo_validacion === 'conectividad_externa'

    const updates = { estado: 'Cerrada', tipo_validacion: cierreData.tipo_validacion }
    if (esConectividad) {
      updates.referencia_externa = cierreData.referencia_externa.trim()
      updates.validado_por = profile.id
      updates.validado_en = new Date().toISOString()
    }

    const { error } = await supabase.from('unidades_operativas').update(updates).eq('id', id)
    if (error) {
      alert('No se pudo cerrar la UO: ' + error.message)
      return
    }
    await supabase.from('historial_estados').insert({
      uo_id: id, usuario_id: profile.id,
      estado_anterior: estadoAnterior, estado_nuevo: 'Cerrada',
      motivo_texto: esConectividad
        ? `Validacion de conectividad confirmada — ref. ${cierreData.referencia_externa.trim()}.${cierreData.nota ? ' Nota: ' + cierreData.nota : ''}`
        : `Operational confirmado en Vetro el ${cierreData.fecha}.${cierreData.nota ? ' Nota: ' + cierreData.nota : ''}`,
      categoria_error: esConectividad ? 'Cierre por conectividad externa' : 'Confirmacion cierre',
      rol_responsable: 'coordinador'
    })

    setShowCierreModal(false)
    setCierreData({ confirmado: false, fecha: hoyMexico(), nota: '', tipo_validacion: 'checklist_qa', referencia_externa: '' })
    setCambioEstado('')
    fetchAll()
  }

  async function cambiarEstado(nuevoEstado, motivo) {
    const estadoAnterior = uo.estado
    const updates = { estado: nuevoEstado }
    if (estadoAnterior === 'Cerrada' && nuevoEstado === 'En Proceso') {
      updates.no_revision = (uo.no_revision || 0) + 1
    }
    const { error } = await supabase.from('unidades_operativas').update(updates).eq('id', id)
    if (error) alert('No se pudo cambiar el estado: ' + error.message)
    else await supabase.from('historial_estados').insert({
      uo_id: id, usuario_id: profile.id, estado_anterior: estadoAnterior, estado_nuevo: nuevoEstado,
      motivo_texto: motivo || null,
      categoria_error: estadoAnterior === 'Cerrada' ? 'Reapertura' : null,
      rol_responsable: esCoordinador ? 'coordinador' : 'analista'
    })
    setCambioEstado(''); setShowMotivoModal(false); setMotivoPendiente({ estado: '', motivo: '' })
    fetchAll()
  }

  async function guardarDistancia() {
    setDistanciaError('')
    const valorNuevo = parseFloat(distanciaForm.valor)
    if (isNaN(valorNuevo) || valorNuevo <= 0) {
      setDistanciaError('Ingresa un valor numerico mayor a 0.')
      return
    }
    if (!distanciaForm.motivo.trim() || distanciaForm.motivo.trim().length < 10) {
      setDistanciaError('Explica el motivo de la correccion (minimo 10 caracteres).')
      return
    }
    setSavingDistancia(true)
    const valorAnterior = uo.km_teoricos ?? null

    const { error: updateError } = await supabase
      .from('unidades_operativas')
      .update({
        km_teoricos: valorNuevo,
        distancia_origen: 'manual',
        distancia_editada_por: profile.id,
        distancia_editada_en: new Date().toISOString(),
        distancia_conflicto: false,
      })
      .eq('id', id)

    if (updateError) {
      setDistanciaError('No se pudo guardar: ' + updateError.message)
      setSavingDistancia(false)
      return
    }

    await supabase.from('log_distancia').insert({
      uo_id: id,
      usuario_id: profile.id,
      valor_anterior: valorAnterior,
      valor_nuevo: valorNuevo,
      motivo: distanciaForm.motivo.trim(),
    })

    setSavingDistancia(false)
    setShowDistanciaModal(false)
    setDistanciaForm({ valor: '', motivo: '' })
    fetchAll()
  }

  async function marcarActividad(act) {
    setActividadError('')
    setSavingActividad(true)
    const { error } = await supabase.rpc('marcar_actividad', { p_actividad: act.id })
    setSavingActividad(false)
    if (error) { setActividadError('No se pudo marcar: ' + error.message); return }
    fetchActividades()
  }

  function abrirActividadModal(modo, act) {
    setActividadError('')
    setActividadModal({ modo, act, hora: aInputMexico(act.completada_en || new Date()), motivo: '' })
  }

  async function guardarActividadModal() {
    const { modo, act, hora, motivo } = actividadModal
    setActividadError('')
    if (motivo.trim().length < 10) { setActividadError('El motivo es obligatorio (minimo 10 caracteres).'); return }
    let horaMx = null
    if (modo !== 'desmarcar') {
      if (!hora) { setActividadError('Indica la hora.'); return }
      horaMx = conOffsetMexico(hora)
      // Solo para validar en el cliente; a la RPC va horaMx tal cual.
      const instante = new Date(horaMx)
      if (isNaN(instante)) { setActividadError('Indica la hora.'); return }
      if (instante > new Date()) { setActividadError('La hora no puede ser futura.'); return }
      if (instante < new Date(act.created_at)) { setActividadError('La hora no puede ser anterior a la asignacion (' + formatoHora(act.created_at) + ').'); return }
    }
    setSavingActividad(true)
    const { error } =
      modo === 'tarde'   ? await supabase.rpc('marcar_actividad', { p_actividad: act.id, p_hora_real: horaMx, p_motivo: motivo.trim() }) :
      modo === 'ajustar' ? await supabase.rpc('ajustar_hora_actividad', { p_actividad: act.id, p_hora: horaMx, p_motivo: motivo.trim() }) :
                           await supabase.rpc('desmarcar_actividad', { p_actividad: act.id, p_motivo: motivo.trim() })
    setSavingActividad(false)
    if (error) { setActividadError(error.message); return }
    setActividadModal(null)
    fetchActividades()
  }

  if (loading) return <div style={{ padding:'40px', fontFamily:'var(--mono)', fontSize:'11px', color:'var(--muted2)' }}>Cargando ficha...</div>
  if (!uo) return <div style={{ padding:'40px', fontFamily:'var(--mono)', fontSize:'11px', color:'var(--red)' }}>No encontrada</div>

  const esCoordinador = profile?.rol === 'coordinador'
  const esQA = profile?.id === uo.analista_qa_id
  // Quien puede cambiar el estado en la base (uo_update + proteger_columnas_uo)
  const puedeCambiarEstado = esCoordinador || esQA || profile?.id === uo.digitalizador_id
  const puedeEditarDistancia = profile?.id === USUARIO_AUTORIZADO_DISTANCIA
  const pctAvance = logs[0]?.porcentaje_avance ?? 0
  const avisoAprobado = (uo.estado === 'Validada' || uo.estado === 'Cerrada') && ultimoChecklist?.resultado?.resultado === 'Aprobado'
  const ultimoEnvio = enviosConectividad[0] || null
  const ultimoEnviado = enviosConectividad.find(e => e.estado === 'enviado') || null
  const envioPendiente = ultimoEnvio?.estado === 'pendiente' ? ultimoEnvio : null
  const ultimoPct = logs[0]?.porcentaje_avance ?? 0
  const noAvanza = logForm.porcentaje_avance <= ultimoPct && logs.length > 0

  return (
    <div style={{ display:'flex', flexDirection:'column' }}>
      <div style={{ display:'flex', alignItems:'center', gap:'6px', padding:'8px 20px', borderBottom:'0.5px solid var(--border2)', background:'var(--surface)' }}>
        <span onClick={() => navigate('/backlog')} style={{ fontFamily:'var(--mono)', fontSize:'9px', color:'var(--muted2)', cursor:'pointer' }}>Backlog</span>
        <span style={{ color:'var(--muted)', fontSize:'9px' }}>&gt;</span>
        <span style={{ fontFamily:'var(--mono)', fontSize:'9px', color:'var(--orange)' }}>{uo.referencia_operativa}</span>
      </div>

      <div style={{ padding:'16px 20px', borderBottom:'0.5px solid var(--border2)', background:'var(--surface)' }}>
        <div style={{ display:'flex', alignItems:'flex-start', justifyContent:'space-between', marginBottom:'12px' }}>
          <div>
            <div style={{ fontFamily:'var(--mono)', fontSize:'11px', color:'var(--orange)', letterSpacing:'0.06em', marginBottom:'4px' }}>REF · {uo.referencia_operativa}</div>
            <div style={{ fontWeight:'700', fontSize:'18px', marginBottom:'8px' }}>{uo.nombre}</div>
            <div style={{ display:'flex', gap:'6px', flexWrap:'wrap' }}>
              {[uo.tipo_proyecto, uo.tipo_infraestructura].filter(Boolean).map(t => (
                <span key={t} style={{ fontFamily:'var(--mono)', fontSize:'8px', padding:'2px 8px', borderRadius:'3px', background:'rgba(120,120,120,0.15)', color:'var(--muted2)' }}>{t}</span>
              ))}
              {uo.metodo_constructivo && <span style={{ fontFamily:'var(--mono)', fontSize:'8px', padding:'2px 8px', borderRadius:'3px', background:'rgba(59,130,246,0.1)', color:'var(--blue)' }}>{uo.metodo_constructivo}</span>}
              <span style={{ fontFamily:'var(--mono)', fontSize:'8px', padding:'2px 8px', borderRadius:'3px',
                background: uo.prioridad==='P1' ? 'rgba(249,115,22,0.18)' : 'rgba(120,120,120,0.1)',
                color: uo.prioridad==='P1' ? 'var(--orange)' : 'var(--muted2)' }}>{uo.prioridad}</span>
              <span title="Entidad federativa (Reporte KM agrupa por ella)" style={{ fontFamily:'var(--mono)', fontSize:'8px', padding:'2px 8px', borderRadius:'3px',
                background: uo.entidad_federativa ? 'rgba(120,120,120,0.15)' : 'rgba(239,68,68,0.1)',
                color: uo.entidad_federativa ? 'var(--muted2)' : 'var(--red)' }}>{uo.entidad_federativa || 'Sin entidad'}</span>
            </div>
          </div>
          <div style={{ display:'flex', gap:'6px', alignItems:'center' }}>
            {uo.estado === 'En Validacion' && (esQA || esCoordinador) && (
              <button onClick={() => navigate('/backlog/'+id+'/checklist')}
                style={{ padding:'6px 12px', borderRadius:'5px', border:'none', background:'var(--yellow)', color:'#080808', fontSize:'9px', fontFamily:'var(--mono)', fontWeight:500, cursor:'pointer' }}>
                INICIAR CHECKLIST
              </button>
            )}
            {(uo.estado === 'Validada' || uo.estado === 'Cerrada') && ultimoChecklist && (
              <button onClick={() => generarCertificado({ uo, resultado: ultimoChecklist.resultado, respuestas: ultimoChecklist.respuestas })}
                style={{ padding:'6px 12px', borderRadius:'5px', border:'0.5px solid rgba(34,197,94,0.3)', background:'rgba(34,197,94,0.08)', color:'var(--green)', fontSize:'9px', fontFamily:'var(--mono)', fontWeight:500, cursor:'pointer' }}>
                DESCARGAR CERTIFICADO
              </button>
            )}
            {(uo.estado === 'Validada' || uo.estado === 'Cerrada') && ultimoChecklist && (
              <button onClick={() => generarCertificadoConectividad({ uo, resultado: ultimoChecklist.resultado })}
                style={{ padding:'6px 12px', borderRadius:'5px', border:'0.5px solid rgba(59,130,246,0.3)', background:'rgba(59,130,246,0.08)', color:'var(--blue)', fontSize:'9px', fontFamily:'var(--mono)', fontWeight:500, cursor:'pointer' }}>
                AVISO CONECTIVIDAD
              </button>
            )}
            {avisoAprobado && puedeEnviarConectividad && (
              <button onClick={() => setShowEnvioConectividad(true)} disabled={!!envioPendiente}
                title={envioPendiente ? 'Ya hay un envío pendiente de esta UO' : 'Manda el aviso por correo a Conectividad'}
                style={{ padding:'6px 12px', borderRadius:'5px', border:'none', background:'var(--blue)', color:'#fff', fontSize:'9px', fontFamily:'var(--mono)', fontWeight:500, cursor: envioPendiente ? 'default' : 'pointer', opacity: envioPendiente ? 0.5 : 1 }}>
                ENVIAR A CONECTIVIDAD
              </button>
            )}
            {uo.fecha_asignacion && (
              <button onClick={() => generarPDFAsignacion({ uo })}
                style={{ padding:'6px 12px', borderRadius:'5px', border:'0.5px solid rgba(249,115,22,0.3)', background:'rgba(249,115,22,0.08)', color:'var(--orange)', fontSize:'9px', fontFamily:'var(--mono)', fontWeight:500, cursor:'pointer' }}>
                PDF ASIGNACION
              </button>
            )}
            {historial.length > 0 && (
              <button onClick={() => generarBitacoraUO({ uo, historial })}
                style={{ padding:'6px 12px', borderRadius:'5px', border:'0.5px solid var(--border2)', background:'none', color:'var(--muted2)', fontSize:'9px', fontFamily:'var(--mono)', fontWeight:500, cursor:'pointer' }}>
                BITACORA
              </button>
            )}
            {!puedeCambiarEstado ? null : transiciones.length > 0 ? (
              <div style={{ display:'flex', gap:'6px', alignItems:'center' }}>
                <select value={cambioEstado} onChange={e => setCambioEstado(e.target.value)} style={{ width:'160px', padding:'5px 8px', fontSize:'10px' }}>
                  <option value="">Cambiar estado...</option>
                  {transiciones.filter(t => !t.solo_coordinador || esCoordinador).map(t => <option key={t.estado_destino} value={t.estado_destino}>{t.estado_destino}</option>)}
                </select>
                <button onClick={() => {
                  if (!cambioEstado) return
                  const trans = transiciones.find(t => t.estado_destino === cambioEstado)
                  if (cambioEstado === 'Cerrada') {
                    setShowCierreModal(true)
                  } else if (trans?.requiere_motivo) {
                    setMotivoPendiente({ estado: cambioEstado, motivo: '' }); setShowMotivoModal(true)
                  } else {
                    cambiarEstado(cambioEstado, null)
                  }
                }} disabled={!cambioEstado}
                  style={{ padding:'6px 12px', borderRadius:'5px', border:'0.5px solid rgba(249,115,22,0.3)', background:'rgba(249,115,22,0.12)', color:'var(--orange)', fontSize:'9px', opacity: cambioEstado ? 1 : 0.4 }}>
                  APLICAR
                </button>
              </div>
            ) : (
              <div style={{ fontFamily:'var(--mono)', fontSize:'9px', color:'var(--muted)', padding:'6px 10px', border:'0.5px solid var(--border2)', borderRadius:'5px' }}>Sin transiciones disponibles</div>
            )}
          </div>
        </div>

        {ultimoEnvio && (
          <div style={{ display:'flex', alignItems:'center', gap:'8px', flexWrap:'wrap', marginBottom:'12px', fontFamily:'var(--mono)', fontSize:'9px',
            color: ultimoEnvio.estado === 'error' ? 'var(--red)' : ultimoEnvio.estado === 'enviado' ? 'var(--blue)' : 'var(--muted2)' }}>
            {ultimoEnvio.estado === 'pendiente' && <span>Envío a Conectividad pendiente · pedido el {fechaHoraMexico(ultimoEnvio.solicitado_en)} por {ultimoEnvio.solicitante?.nombre ?? '---'} · sale en los próximos 10 minutos</span>}
            {ultimoEnvio.estado === 'enviado' && <span>Enviado a Conectividad el {fechaHoraMexico(ultimoEnvio.enviado_en)} por {ultimoEnvio.solicitante?.nombre ?? '---'}{ultimoEnvio.no_revision ? ` (Rev ${ultimoEnvio.no_revision})` : ''}</span>}
            {ultimoEnvio.estado === 'prueba' && <span>Prueba enviada solo al coordinador el {fechaHoraMexico(ultimoEnvio.enviado_en)}; no llegó a Conectividad</span>}
            {ultimoEnvio.estado === 'error' && <span>No se pudo enviar a Conectividad ({ultimoEnvio.error ?? 'sin detalle'}). Se puede volver a enviar.</span>}
            {ultimoEnvio.estado === 'cancelado' && <span>Envío a Conectividad cancelado (pedido el {fechaHoraMexico(ultimoEnvio.solicitado_en)})</span>}
            {ultimoEnvio.estado !== 'enviado' && ultimoEnviado && <span style={{ color:'var(--muted2)' }}>· Último enviado: {fechaHoraMexico(ultimoEnviado.enviado_en)}</span>}
            {envioPendiente && (esCoordinador || envioPendiente.solicitado_por === profile?.id) && (
              <button onClick={() => cancelarEnvioConectividad(envioPendiente)}
                style={{ padding:'2px 8px', borderRadius:'4px', border:'0.5px solid var(--border2)', background:'none', color:'var(--muted2)', fontSize:'8px', fontFamily:'var(--mono)', cursor:'pointer' }}>
                CANCELAR ENVÍO
              </button>
            )}
          </div>
        )}

        <div className="ficha-stats-grid" style={{ border:'0.5px solid var(--border2)', borderRadius:'7px', overflow:'hidden' }}>
          <div style={{ padding:'9px 12px', borderRight:'0.5px solid var(--border2)' }}>
            <div style={{ fontFamily:'var(--mono)', fontSize:'8px', color:'var(--muted)', letterSpacing:'0.09em', marginBottom:'4px' }}>KM TEORICOS</div>
            <div style={{ display:'flex', alignItems:'center', gap:'6px' }}>
              <span style={{ fontFamily:'var(--mono)', fontSize:'11px', color:'var(--orange)' }}>
                {uo.km_teoricos ? uo.km_teoricos + ' km' : '---'}
              </span>
              {puedeEditarDistancia && (
                <button
                  onClick={() => { setDistanciaForm({ valor: uo.km_teoricos || '', motivo: '' }); setDistanciaError(''); setShowDistanciaModal(true) }}
                  title="Editar distancia"
                  style={{ width:'18px', height:'18px', padding:0, display:'flex', alignItems:'center', justifyContent:'center', border:'0.5px solid var(--border2)', borderRadius:'3px', background:'none', color:'var(--muted2)', cursor:'pointer', fontSize:'9px', lineHeight:1 }}>
                  ✎
                </button>
              )}
              {uo.distancia_origen === 'manual' && (
                <span title="Valor corregido manualmente" style={{ fontFamily:'var(--mono)', fontSize:'7px', padding:'1px 5px', borderRadius:'3px', background:'rgba(59,130,246,0.1)', color:'var(--blue)' }}>M</span>
              )}
            </div>
          </div>
          {[
            { label:'FECHA ASIGNACION', val: uo.fecha_asignacion ?? '---' },
            { label:'FECHA CARGA', val: uo.fecha_carga_final ?? '---' },
            { label:'DIAS PROCESO', val: uo.dias_proceso === 0 ? 'Mismo dia' : uo.dias_proceso ? uo.dias_proceso + 'd' : '---', color: uo.dias_proceso > 3 ? 'var(--red)' : undefined },
            { label:'SLA OBJETIVO', val: '3d habiles' },
            { label:'NO REVISION', val: uo.no_revision ?? 0 },
          ].map((m,i) => (
            <div key={i} style={{ padding:'9px 12px', borderRight: i < 4 ? '0.5px solid var(--border2)' : 'none' }}>
              <div style={{ fontFamily:'var(--mono)', fontSize:'8px', color:'var(--muted)', letterSpacing:'0.09em', marginBottom:'4px' }}>{m.label}</div>
              <div style={{ fontFamily:'var(--mono)', fontSize:'11px', color: m.color || 'var(--text)' }}>{m.val}</div>
            </div>
          ))}
        </div>
      </div>

      <div style={{ padding:'12px 20px', borderBottom:'0.5px solid var(--border2)', background:'var(--surface)' }}>
        <div style={{ display:'flex', justifyContent:'space-between', marginBottom:'5px' }}>
          <span style={{ fontFamily:'var(--mono)', fontSize:'9px', color:'var(--muted2)' }}>AVANCE DECLARADO</span>
          <span style={{ fontWeight:'700', fontSize:'14px', color:'var(--yellow)' }}>{pctAvance}%</span>
        </div>
        <div style={{ height:'6px', background:'var(--border2)', borderRadius:'3px', overflow:'hidden' }}>
          <div style={{ height:'100%', width: pctAvance+'%', borderRadius:'3px', background:'linear-gradient(90deg,var(--orange),var(--yellow))' }} />
        </div>
      </div>

      <div className="ficha-grid">
        <div style={{ borderRight:'0.5px solid var(--border2)' }}>

          {uo.estado === 'En Correccion' && hallazgos.length > 0 && (
            <div style={{ padding:'14px 20px', borderBottom:'0.5px solid var(--border2)', background:'rgba(239,68,68,0.03)' }}>
              <div style={{ fontFamily:'var(--mono)', fontSize:'8px', color:'var(--red)', letterSpacing:'0.12em', marginBottom:'10px' }}>
                CORRECCIONES PENDIENTES · {hallazgos.length} hallazgo(s)
              </div>
              <div style={{ display:'flex', flexDirection:'column', gap:'6px' }}>
                {hallazgos.map(h => (
                  <div key={h.id} style={{ background:'var(--surface2)', border:'0.5px solid rgba(239,68,68,0.2)', borderLeft:'2px solid var(--red)', borderRadius:'6px', padding:'10px 12px' }}>
                    <div style={{ display:'flex', alignItems:'center', gap:'6px', marginBottom:'4px' }}>
                      <span style={{ fontFamily:'var(--mono)', fontSize:'7px', padding:'1px 6px', borderRadius:'3px', background:'rgba(239,68,68,0.12)', color:'var(--red)' }}>{h.item?.seccion}</span>
                      <span style={{ fontFamily:'var(--mono)', fontSize:'7px', color:'var(--muted2)' }}>{h.item?.familia}</span>
                    </div>
                    <div style={{ fontSize:'11px', color:'var(--text)', marginBottom:'4px', fontWeight:'500' }}>{h.item?.nombre}</div>
                    {h.observacion_familia && (
                      <div style={{ fontFamily:'var(--mono)', fontSize:'9px', color:'var(--muted2)', marginBottom:'3px' }}>
                        {h.observacion_familia}{h.observacion_categoria ? ' · ' + h.observacion_categoria : ''}
                      </div>
                    )}
                    <div style={{ fontFamily:'var(--mono)', fontSize:'9px', color:'var(--red)', fontStyle:'italic' }}>"{h.observacion_descripcion}"</div>
                    <div style={{ fontFamily:'var(--mono)', fontSize:'8px', color:'var(--muted)', marginTop:'4px' }}>
                      Cumplimiento: {h.cumplimiento_porcentaje?.toFixed(1)}% · {h.puntos_conformes}/{h.puntos_esperados} conformes
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {actividades.length > 0 && (
            <div style={{ padding:'14px 20px', borderBottom:'0.5px solid var(--border2)' }}>
              <div style={{ fontFamily:'var(--mono)', fontSize:'8px', color:'var(--muted)', letterSpacing:'0.12em', marginBottom:'10px' }}>
                ACTIVIDADES · {actividades.filter(a => a.completada_en).length}/{actividades.length} completadas
              </div>
              {actividadError && !actividadModal && (
                <div style={{ fontFamily:'var(--mono)', fontSize:'10px', color:'var(--red)', background:'rgba(239,68,68,0.08)', border:'0.5px solid rgba(239,68,68,0.2)', borderRadius:'5px', padding:'8px 12px', marginBottom:'8px' }}>{actividadError}</div>
              )}
              <div style={{ display:'flex', flexDirection:'column', gap:'6px' }}>
                {actividades.map(act => {
                  const completada = !!act.completada_en
                  // La validación no se marca a mano: la base la completa al pasar la UO a Validada
                  const esValidacion = act.plantilla?.momento_creacion === 'validacion'
                  const puedeModificar = !esValidacion && (profile?.id === act.responsable_id || profile?.id === COORDINADOR_ACTIVIDADES)
                  return (
                    <div key={act.id} style={{ background:'var(--surface2)', border:'0.5px solid var(--border2)', borderLeft: '2px solid ' + (completada ? 'var(--green)' : 'var(--border2)'), borderRadius:'6px', padding:'10px 12px', display:'grid', gridTemplateColumns:'1fr auto', gap:'10px', alignItems:'center' }}>
                      <div>
                        <div style={{ display:'flex', alignItems:'center', gap:'6px', marginBottom:'3px' }}>
                          <span style={{ fontSize:'11px', color: completada ? 'var(--text)' : 'var(--muted2)', fontWeight:'500' }}>{act.orden}. {act.nombre}</span>
                          {act.registrada_tarde && (
                            <span title={act.motivo_ajuste || ''} style={{ fontFamily:'var(--mono)', fontSize:'7px', padding:'1px 5px', borderRadius:'3px', background:'rgba(234,179,8,0.12)', color:'var(--yellow)' }}>HORA AJUSTADA</span>
                          )}
                        </div>
                        <div style={{ fontFamily:'var(--mono)', fontSize:'8px', color:'var(--muted2)' }}>
                          {completada
                            ? <>Completada {formatoHora(act.completada_en)} · {act.completada_por_perfil?.nombre ?? '---'}</>
                            : <>Pendiente · {act.responsable?.nombre ?? 'Sin responsable'}</>}
                        </div>
                        {act.registrada_tarde && act.motivo_ajuste && (
                          <div style={{ fontFamily:'var(--mono)', fontSize:'8px', color:'var(--muted2)', fontStyle:'italic', marginTop:'3px' }}>"{act.motivo_ajuste}"</div>
                        )}
                      </div>
                      {puedeModificar && (
                        <div style={{ display:'flex', gap:'4px' }}>
                          {!completada ? (
                            <>
                              <button onClick={() => marcarActividad(act)} disabled={savingActividad}
                                style={{ fontFamily:'var(--mono)', fontSize:'8px', padding:'4px 8px', borderRadius:'4px', border:'0.5px solid rgba(34,197,94,0.3)', background:'rgba(34,197,94,0.08)', color:'var(--green)' }}>
                                MARCAR
                              </button>
                              <button onClick={() => abrirActividadModal('tarde', act)} disabled={savingActividad}
                                style={{ fontFamily:'var(--mono)', fontSize:'8px', padding:'4px 8px', borderRadius:'4px', border:'0.5px solid var(--border2)', background:'none', color:'var(--muted2)' }}>
                                CON HORA ANTERIOR
                              </button>
                            </>
                          ) : (
                            <>
                              <button onClick={() => abrirActividadModal('ajustar', act)} disabled={savingActividad}
                                style={{ fontFamily:'var(--mono)', fontSize:'8px', padding:'4px 8px', borderRadius:'4px', border:'0.5px solid var(--border2)', background:'none', color:'var(--muted2)' }}>
                                EDITAR HORA
                              </button>
                              <button onClick={() => abrirActividadModal('desmarcar', act)} disabled={savingActividad}
                                style={{ fontFamily:'var(--mono)', fontSize:'8px', padding:'4px 8px', borderRadius:'4px', border:'0.5px solid rgba(239,68,68,0.3)', background:'none', color:'var(--red)' }}>
                                DESMARCAR
                              </button>
                            </>
                          )}
                        </div>
                      )}
                      {esValidacion && !completada && (
                        <div style={{ fontFamily:'var(--mono)', fontSize:'8px', color:'var(--muted2)' }}>Se completa al validar en el checklist</div>
                      )}
                    </div>
                  )
                })}
              </div>
            </div>
          )}

          <div style={{ padding:'14px 20px', borderBottom:'0.5px solid var(--border2)' }}>
            <div style={{ display:'flex', justifyContent:'space-between', alignItems:'center', marginBottom:'10px' }}>
              <span style={{ fontFamily:'var(--mono)', fontSize:'8px', color:'var(--muted)', letterSpacing:'0.12em' }}>LOG DE AVANCE DIARIO</span>
              <button onClick={() => { setShowLogForm(!showLogForm); setLogError('') }}
                style={{ fontFamily:'var(--mono)', fontSize:'9px', padding:'4px 10px', borderRadius:'4px', border:'0.5px solid rgba(249,115,22,0.3)', background:'rgba(249,115,22,0.08)', color:'var(--orange)' }}>
                + REGISTRAR HOY
              </button>
            </div>
            {showLogForm && (
              <div style={{ background:'var(--surface2)', border:'0.5px solid rgba(249,115,22,0.2)', borderRadius:'7px', padding:'14px', marginBottom:'10px', display:'flex', flexDirection:'column', gap:'10px' }}>
                <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr', gap:'10px' }}>
                  <div>
                    <div style={{ fontFamily:'var(--mono)', fontSize:'8px', color:'var(--muted2)', marginBottom:'4px' }}>AVANCE (%)</div>
                    <div style={{ display:'flex', alignItems:'center', gap:'8px' }}>
                      <input type="range" min="0" max="100" step="5" value={logForm.porcentaje_avance}
                        onChange={e => setLogForm(f => ({ ...f, porcentaje_avance: parseInt(e.target.value) }))}
                        style={{ flex:1, background:'none', border:'none', padding:0, accentColor:'var(--orange)' }} />
                      <span style={{ fontWeight:'700', fontSize:'16px', color:'var(--yellow)', minWidth:'40px' }}>{logForm.porcentaje_avance}%</span>
                    </div>
                    {noAvanza && logs.length > 0 && <div style={{ fontFamily:'var(--mono)', fontSize:'8px', color:'var(--yellow)', marginTop:'4px' }}>Ultimo registro: {ultimoPct}% — nota obligatoria</div>}
                  </div>
                  <div>
                    <div style={{ fontFamily:'var(--mono)', fontSize:'8px', color:'var(--muted2)', marginBottom:'4px' }}>FASE</div>
                    <select value={logForm.fase} onChange={e => setLogForm(f => ({ ...f, fase: e.target.value }))}>
                      {FASES.map(f => <option key={f}>{f}</option>)}
                    </select>
                  </div>
                </div>
                <div>
                  <div style={{ fontFamily:'var(--mono)', fontSize:'8px', color: noAvanza ? 'var(--orange)' : 'var(--muted2)', marginBottom:'4px' }}>NOTA {noAvanza ? '* OBLIGATORIA' : '(opcional)'}</div>
                  <textarea rows={2} value={logForm.nota} onChange={e => setLogForm(f => ({ ...f, nota: e.target.value }))}
                    placeholder={noAvanza ? 'Explica por que el avance no progreso...' : 'Nota opcional...'}
                    style={{ resize:'vertical', fontSize:'11px' }} />
                </div>
                {logForm.fase === 'Carga completa' && (
                  <div>
                    <div style={{ fontFamily:'var(--mono)', fontSize:'8px', color:'var(--orange)', marginBottom:'4px' }}>COMENTARIO DE ENTREGA * OBLIGATORIO</div>
                    <textarea rows={3} value={logForm.comentario_entrega} onChange={e => setLogForm(f => ({ ...f, comentario_entrega: e.target.value }))}
                      placeholder="Que debe saber el validador antes de revisar esta UO?"
                      style={{ resize:'vertical', fontSize:'11px' }} />
                    <div style={{ fontFamily:'var(--mono)', fontSize:'8px', color: logForm.comentario_entrega.trim().length >= 20 ? 'var(--green)' : 'var(--muted2)', marginTop:'3px' }}>
                      {logForm.comentario_entrega.trim().length}/20 caracteres minimo
                    </div>
                  </div>
                )}
                {logError && <div style={{ fontFamily:'var(--mono)', fontSize:'10px', color:'var(--red)', background:'rgba(239,68,68,0.08)', border:'0.5px solid rgba(239,68,68,0.2)', borderRadius:'5px', padding:'8px 12px' }}>{logError}</div>}
                <div style={{ display:'flex', gap:'6px', justifyContent:'flex-end' }}>
                  <button onClick={() => { setShowLogForm(false); setLogError('') }} style={{ padding:'5px 12px', borderRadius:'4px', border:'0.5px solid var(--border)', background:'none', color:'var(--muted2)', fontSize:'9px' }}>CANCELAR</button>
                  <button onClick={guardarLog} disabled={savingLog} style={{ padding:'5px 12px', borderRadius:'4px', border:'none', background:'var(--orange)', color:'#080808', fontSize:'9px', fontWeight:'500' }}>
                    {savingLog ? 'GUARDANDO...' : 'GUARDAR'}
                  </button>
                </div>
              </div>
            )}
            <div style={{ display:'flex', flexDirection:'column', gap:'6px' }}>
              {logs.length === 0 && <div style={{ fontFamily:'var(--mono)', fontSize:'10px', color:'var(--muted)', padding:'12px 0' }}>Sin registros aun.</div>}
              {logs.map(log => (
                <div key={log.id} style={{ background:'var(--surface2)', border:'0.5px solid var(--border2)', borderRadius:'6px', padding:'10px 12px', display:'grid', gridTemplateColumns:'80px 1fr auto', gap:'10px' }}>
                  <div>
                    <div style={{ fontFamily:'var(--mono)', fontSize:'9px', color:'var(--muted2)' }}>{log.fecha}</div>
                    <div style={{ fontFamily:'var(--mono)', fontSize:'8px', color:'var(--muted2)', marginTop:'2px' }}>{log.usuario?.nombre}</div>
                  </div>
                  <div>
                    <div style={{ fontFamily:'var(--mono)', fontSize:'9px', color:'var(--muted2)', marginBottom:'3px' }}>Fase: <span style={{ color:'var(--yellow)' }}>{log.fase}</span></div>
                    {log.nota && <div style={{ fontSize:'10px', color:'var(--text)', lineHeight:'1.4' }}>{log.nota}</div>}
                  </div>
                  <div style={{ fontWeight:'700', fontSize:'18px', color:'var(--yellow)' }}>{log.porcentaje_avance}%</div>
                </div>
              ))}
            </div>
          </div>

          <div style={{ padding:'14px 20px' }}>
            <div style={{ fontFamily:'var(--mono)', fontSize:'8px', color:'var(--muted)', letterSpacing:'0.12em', marginBottom:'10px' }}>HISTORIAL DE ESTADOS</div>
            {historial.length === 0 && <div style={{ fontFamily:'var(--mono)', fontSize:'10px', color:'var(--muted)' }}>Sin cambios registrados.</div>}
            {historial.map((h, i) => (
              <div key={h.id} style={{ display:'grid', gridTemplateColumns:'16px 1fr', gap:'10px', paddingBottom:'10px' }}>
                <div style={{ display:'flex', flexDirection:'column', alignItems:'center' }}>
                  <div style={{ width:'8px', height:'8px', borderRadius:'50%', marginTop:'3px', background: i===0 ? 'var(--orange)' : 'var(--muted)' }} />
                  {i < historial.length-1 && <div style={{ width:'0.5px', flex:1, background:'var(--border2)', marginTop:'3px' }} />}
                </div>
                <div style={{ paddingBottom:'10px', borderBottom: i < historial.length-1 ? '0.5px solid var(--border2)' : 'none' }}>
                  <div style={{ fontSize:'10px', color: i===0 ? 'var(--orange)' : 'var(--text)', marginBottom:'2px' }}>
                    {h.estado_nuevo}{i===0 && <span style={{ fontFamily:'var(--mono)', fontSize:'8px', color:'var(--orange)', marginLeft:'6px' }}>ACTUAL</span>}
                  </div>
                  <div style={{ fontFamily:'var(--mono)', fontSize:'8px', color:'var(--muted2)', marginBottom: h.motivo_texto ? '4px' : '0' }}>
                    {h.usuario?.nombre} · {new Date(h.created_at).toLocaleDateString('es-MX')}
                  </div>
                  {h.motivo_texto && (
                    <div style={{ display:'flex', flexDirection:'column', gap:'3px' }}>
                      {h.categoria_error && <span style={{ fontFamily:'var(--mono)', fontSize:'7px', padding:'1px 6px', borderRadius:'3px', background:'rgba(249,115,22,0.12)', color:'var(--orange)', display:'inline-block', width:'fit-content' }}>{h.categoria_error}</span>}
                      <div style={{ fontFamily:'var(--mono)', fontSize:'9px', color:'var(--muted2)', fontStyle:'italic' }}>"{h.motivo_texto}"</div>
                    </div>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>

        <div style={{ background:'var(--surface)' }}>
          {esCoordinador && (
            <div style={{ padding:'14px 16px', borderBottom:'0.5px solid var(--border2)' }}>
              <div style={{ fontFamily:'var(--mono)', fontSize:'8px', color:'var(--muted)', letterSpacing:'0.12em', marginBottom:'10px' }}>ASIGNACION</div>
              <div style={{ display:'flex', flexDirection:'column', gap:'8px' }}>
                <div>
                  <div style={{ fontFamily:'var(--mono)', fontSize:'8px', color:'var(--muted2)', marginBottom:'4px' }}>METODO CONSTRUCTIVO *</div>
                  <select value={asignacion.metodo_constructivo} onChange={e => setAsignacion(a => ({ ...a, metodo_constructivo: e.target.value }))}
                    style={{ borderColor: !asignacion.metodo_constructivo ? 'rgba(239,68,68,0.4)' : undefined }}>
                    <option value="">Seleccionar...</option>
                    <option value="Aereo">Aereo</option>
                    <option value="Subterraneo">Subterraneo</option>
                    <option value="Mixto">Mixto</option>
                  </select>
                </div>
                <div>
                  <div style={{ fontFamily:'var(--mono)', fontSize:'8px', color:'var(--muted2)', marginBottom:'4px' }}>DIGITALIZADOR</div>
                  <select value={asignacion.digitalizador_id} onChange={e => setAsignacion(a => ({ ...a, digitalizador_id: e.target.value }))}>
                    <option value="">Sin asignar</option>
                    {equipo.map(p => <option key={p.id} value={p.id}>{p.nombre}</option>)}
                  </select>
                </div>
                <div>
                  <div style={{ fontFamily:'var(--mono)', fontSize:'8px', color:'var(--muted2)', marginBottom:'4px' }}>ANALISTA QA</div>
                  <select value={asignacion.analista_qa_id} onChange={e => setAsignacion(a => ({ ...a, analista_qa_id: e.target.value }))}>
                    <option value="">Sin asignar</option>
                    {/* Sin el digitalizador elegido, salvo que ya estuviera guardado así (UOs viejas) */}
                    {equipo.filter(p => p.id !== asignacion.digitalizador_id || p.id === uo.analista_qa_id)
                      .map(p => <option key={p.id} value={p.id}>{p.nombre}</option>)}
                  </select>
                </div>
                <div>
                  <div style={{ fontFamily:'var(--mono)', fontSize:'8px', color:'var(--muted2)', marginBottom:'4px' }}>ENTIDAD FEDERATIVA</div>
                  <select value={asignacion.entidad_federativa} onChange={e => setAsignacion(a => ({ ...a, entidad_federativa: e.target.value }))}>
                    <option value="">Sin entidad</option>
                    {/* Conserva un valor guardado que no esta en la lista (ej. Phoenix) */}
                    {uo.entidad_federativa && !ENTIDADES.includes(uo.entidad_federativa) && <option value={uo.entidad_federativa}>{uo.entidad_federativa}</option>}
                    {ENTIDADES.map(e => <option key={e} value={e}>{e}</option>)}
                  </select>
                </div>
                <div>
                  <div style={{ fontFamily:'var(--mono)', fontSize:'8px', color:'var(--muted2)', marginBottom:'4px' }}>PROYECTO VETRO</div>
                  <input value={asignacion.proyecto_vetro} onChange={e => setAsignacion(a => ({ ...a, proyecto_vetro: e.target.value }))} placeholder="Referencia en Vetro" />
                </div>
                <div>
                  <div style={{ fontFamily:'var(--mono)', fontSize:'8px', color:'var(--muted2)', marginBottom:'4px' }}>PRIORIDAD</div>
                  <select value={asignacion.prioridad} onChange={e => setAsignacion(a => ({ ...a, prioridad: e.target.value }))}>
                    {PRIORIDADES.map(p => <option key={p}>{p}</option>)}
                  </select>
                </div>
                <div>
                  <div style={{ fontFamily:'var(--mono)', fontSize:'8px', color:'var(--muted2)', marginBottom:'4px' }}>FECHA DE ENTREGA PROGRAMADA</div>
                  <input type="date" value={asignacion.fecha_entrega_programada || ''} onChange={e => setAsignacion(a => ({ ...a, fecha_entrega_programada: e.target.value }))} />
                </div>
                {!uo.fecha_asignacion ? (
                  <div>
                    <div style={{ fontFamily:'var(--mono)', fontSize:'8px', color:'var(--muted2)', marginBottom:'4px' }}>NO EMPEZAR ANTES DE (opcional)</div>
                    <input type="date" min={rangoNoAntesDe().min} max={rangoNoAntesDe().max} value={asignacion.fecha_no_antes_de || ''} onChange={e => setAsignacion(a => ({ ...a, fecha_no_antes_de: e.target.value }))} />
                    {errorNoAntesDe(asignacion.fecha_no_antes_de) && (
                      <div style={{ fontFamily:'var(--mono)', fontSize:'8px', color:'var(--red)', marginTop:'4px' }}>{errorNoAntesDe(asignacion.fecha_no_antes_de)} No se guardara.</div>
                    )}
                  </div>
                ) : uo.fecha_no_antes_de ? (
                  <div>
                    <div style={{ fontFamily:'var(--mono)', fontSize:'8px', color:'var(--muted2)', marginBottom:'4px' }}>NO EMPEZAR ANTES DE</div>
                    <div style={{ fontFamily:'var(--mono)', fontSize:'11px', color:'var(--text)' }}>{uo.fecha_no_antes_de}</div>
                    <div style={{ fontFamily:'var(--mono)', fontSize:'8px', color:'var(--muted2)', marginTop:'4px' }}>Para mover fechas usa REPROGRAMAR en Plan semanal</div>
                  </div>
                ) : null}
                <div>
                  <div style={{ fontFamily:'var(--mono)', fontSize:'8px', color:'var(--muted2)', marginBottom:'4px' }}>LINK DE ARCHIVOS</div>
                  <input value={asignacion.link_archivos || ''} onChange={e => setAsignacion(a => ({ ...a, link_archivos: e.target.value }))} placeholder="https://..." />
                </div>
                <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr', gap:'8px' }}>
                  <div>
                    <div style={{ fontFamily:'var(--mono)', fontSize:'8px', color:'var(--muted2)', marginBottom:'4px' }}>LATITUD</div>
                    <input type="number" step="0.0000001" value={asignacion.latitud || ''} onChange={e => setAsignacion(a => ({ ...a, latitud: e.target.value }))} placeholder="ej. 19.432608" />
                  </div>
                  <div>
                    <div style={{ fontFamily:'var(--mono)', fontSize:'8px', color:'var(--muted2)', marginBottom:'4px' }}>LONGITUD</div>
                    <input type="number" step="0.0000001" value={asignacion.longitud || ''} onChange={e => setAsignacion(a => ({ ...a, longitud: e.target.value }))} placeholder="ej. -99.133209" />
                  </div>
                </div>
                <div>
                  <div style={{ fontFamily:'var(--mono)', fontSize:'8px', color:'var(--muted2)', marginBottom:'4px' }}>OBSERVACIONES</div>
                  <textarea rows={3} value={asignacion.observaciones || ''} onChange={e => setAsignacion(a => ({ ...a, observaciones: e.target.value }))} placeholder="Instrucciones para el analista..." style={{ resize:'vertical', fontSize:'11px' }} />
                </div>
                <button onClick={guardarAsignacion} disabled={saving}
                  style={{ padding:'7px 0', borderRadius:'5px', border:'none', background:'var(--orange)', color:'#080808', fontFamily:'var(--mono)', fontSize:'10px', fontWeight:'500', marginTop:'4px' }}>
                  {saving ? 'GUARDANDO...' : 'GUARDAR ASIGNACION'}
                </button>
              </div>
            </div>
          )}

          <div style={{ padding:'14px 16px', borderBottom:'0.5px solid var(--border2)' }}>
            <div style={{ fontFamily:'var(--mono)', fontSize:'8px', color:'var(--muted)', letterSpacing:'0.12em', marginBottom:'10px' }}>EQUIPO ASIGNADO</div>
            <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr', gap:'8px' }}>
              {[
                { label:'DIGITALIZADOR', person: uo.digitalizador, color:'var(--green)' },
                { label:'ANALISTA QA', person: uo.analista_qa, color:'var(--orange)' },
              ].map(a => (
                <div key={a.label} style={{ background:'var(--surface2)', border:'0.5px solid var(--border2)', borderRadius:'6px', padding:'9px 11px' }}>
                  <div style={{ fontFamily:'var(--mono)', fontSize:'8px', color:'var(--muted)', marginBottom:'6px' }}>{a.label}</div>
                  {a.person
                    ? <div style={{ display:'flex', alignItems:'center', gap:'7px' }}>
                        <div style={{ width:'24px', height:'24px', borderRadius:'50%', background:'rgba(34,197,94,0.12)', color: a.color, display:'flex', alignItems:'center', justifyContent:'center', fontFamily:'var(--mono)', fontSize:'9px' }}>{a.person.iniciales}</div>
                        <div style={{ fontSize:'11px' }}>{a.person.nombre}</div>
                      </div>
                    : <div style={{ fontFamily:'var(--mono)', fontSize:'10px', color:'var(--muted)' }}>Sin asignar</div>
                  }
                </div>
              ))}
            </div>
          </div>

          <div style={{ padding:'14px 16px' }}>
            <div style={{ fontFamily:'var(--mono)', fontSize:'8px', color:'var(--muted)', letterSpacing:'0.12em', marginBottom:'8px' }}>DATOS VETRO</div>
            {[
              { label:'ID BASECAMP', val: uo.id_basecamp },
              { label:'PROYECTO VETRO', val: uo.proyecto_vetro },
              { label:'METODO CONST.', val: uo.metodo_constructivo },
              { label:'CHECKLIST', val: uo.resultado_checklist ? (uo.resultado_checklist*100).toFixed(1)+'%' : '---' },
              { label:'ESTADO', val: uo.estado },
            ].map(d => (
              <div key={d.label} style={{ display:'flex', justifyContent:'space-between', padding:'6px 0', borderBottom:'0.5px solid var(--border2)' }}>
                <span style={{ fontFamily:'var(--mono)', fontSize:'9px', color:'var(--muted2)' }}>{d.label}</span>
                <span style={{ fontFamily:'var(--mono)', fontSize:'9px', color:'var(--text)' }}>{d.val ?? '---'}</span>
              </div>
            ))}
          </div>
        </div>
      </div>

      {showEnvioConectividad && (
        <EnviarConectividad
          uo={uo}
          resultado={ultimoChecklist?.resultado}
          envios={enviosConectividad}
          esCoordinador={esCoordinador}
          onCerrar={() => setShowEnvioConectividad(false)}
          onPedido={() => { setShowEnvioConectividad(false); fetchEnviosConectividad() }}
        />
      )}

      {showCierreModal && (
        <div style={{ position:'fixed', inset:0, background:'rgba(0,0,0,0.7)', display:'flex', alignItems:'center', justifyContent:'center', zIndex:1000 }}>
          <div style={{ background:'var(--surface)', border:'0.5px solid var(--border)', borderRadius:'10px', padding:'24px', width:'440px', display:'flex', flexDirection:'column', gap:'14px' }}>
            <div style={{ fontWeight:'700', fontSize:'15px' }}>Confirmar cierre de UO</div>
            <div style={{ fontFamily:'var(--mono)', fontSize:'9px', color:'var(--muted2)' }}>
              REF · {uo.referencia_operativa} · {uo.nombre}
            </div>

            <div>
              <div style={{ fontFamily:'var(--mono)', fontSize:'8px', color:'var(--muted2)', marginBottom:'6px' }}>TIPO DE VALIDACION</div>
              <select value={cierreData.tipo_validacion} onChange={e => setCierreData(c => ({ ...c, tipo_validacion: e.target.value }))}>
                <option value="checklist_qa">Checklist QA (digitalizacion normal)</option>
                <option value="conectividad_externa">Conectividad externa (sin proyecto de planta)</option>
              </select>
            </div>

            {cierreData.tipo_validacion === 'conectividad_externa' && (
              <div>
                <div style={{ fontFamily:'var(--mono)', fontSize:'8px', color:'var(--muted2)', marginBottom:'6px' }}>REFERENCIA EXTERNA (SERVICE LOCATION) *</div>
                <input value={cierreData.referencia_externa} onChange={e => setCierreData(c => ({ ...c, referencia_externa: e.target.value }))} placeholder="ID de service location / empalme..." />
              </div>
            )}

            <div style={{ background:'rgba(34,197,94,0.05)', border:'0.5px solid rgba(34,197,94,0.2)', borderRadius:'7px', padding:'12px' }}>
              <label style={{ display:'flex', alignItems:'flex-start', gap:'10px', cursor:'pointer' }}>
                <input type="checkbox" checked={cierreData.confirmado} onChange={e => setCierreData(c => ({ ...c, confirmado: e.target.checked }))}
                  style={{ marginTop:'2px', accentColor:'var(--green)', width:'16px', height:'16px', flexShrink:0 }} />
                <span style={{ fontSize:'11px', color:'var(--text)', lineHeight:'1.4' }}>
                  Confirmo que el plan correspondiente a esta UO ya se encuentra en estatus <strong>Operational</strong> en Vetro FiberMap.
                </span>
              </label>
            </div>

            <div>
              <div style={{ fontFamily:'var(--mono)', fontSize:'8px', color:'var(--muted2)', marginBottom:'6px' }}>FECHA DE CONFIRMACION OPERATIONAL</div>
              <input type="date" value={cierreData.fecha} onChange={e => setCierreData(c => ({ ...c, fecha: e.target.value }))} />
            </div>

            <div>
              <div style={{ fontFamily:'var(--mono)', fontSize:'8px', color:'var(--muted2)', marginBottom:'6px' }}>NOTA (opcional)</div>
              <textarea rows={2} value={cierreData.nota} onChange={e => setCierreData(c => ({ ...c, nota: e.target.value }))}
                placeholder="Comentario adicional sobre el cierre..."
                style={{ resize:'vertical', fontSize:'11px' }} />
            </div>

            <div style={{ display:'flex', gap:'8px', justifyContent:'flex-end' }}>
              <button onClick={() => { setShowCierreModal(false); setCambioEstado(''); setCierreData({ confirmado: false, fecha: hoyMexico(), nota: '', tipo_validacion: 'checklist_qa', referencia_externa: '' }) }}
                style={{ padding:'7px 14px', borderRadius:'5px', border:'0.5px solid var(--border)', background:'none', color:'var(--muted2)', fontSize:'10px', fontFamily:'var(--mono)' }}>
                CANCELAR
              </button>
              <button onClick={confirmarCierre}
                disabled={!cierreData.confirmado || (cierreData.tipo_validacion === 'conectividad_externa' && !cierreData.referencia_externa.trim())}
                style={{ padding:'7px 14px', borderRadius:'5px', border:'none', background:'var(--green)', color:'#080808', fontSize:'10px', fontFamily:'var(--mono)', fontWeight:'500',
                  opacity: (cierreData.confirmado && !(cierreData.tipo_validacion === 'conectividad_externa' && !cierreData.referencia_externa.trim())) ? 1 : 0.4 }}>
                CONFIRMAR CIERRE
              </button>
            </div>
          </div>
        </div>
      )}

      {showMotivoModal && (
        <div style={{ position:'fixed', inset:0, background:'rgba(0,0,0,0.7)', display:'flex', alignItems:'center', justifyContent:'center', zIndex:1000 }}>
          <div style={{ background:'var(--surface)', border:'0.5px solid var(--border)', borderRadius:'10px', padding:'24px', width:'400px', display:'flex', flexDirection:'column', gap:'14px' }}>
            <div style={{ fontWeight:'700', fontSize:'14px' }}>Motivo requerido</div>
            <div style={{ fontFamily:'var(--mono)', fontSize:'9px', color:'var(--muted2)' }}>Transicion: {uo.estado} &gt; {motivoPendiente.estado}</div>
            <div>
              <div style={{ fontFamily:'var(--mono)', fontSize:'8px', color:'var(--muted2)', marginBottom:'6px' }}>MOTIVO *</div>
              <textarea rows={4} value={motivoPendiente.motivo} onChange={e => setMotivoPendiente(m => ({ ...m, motivo: e.target.value }))}
                placeholder="Describe el motivo de esta transicion..."
                style={{ resize:'vertical', fontSize:'11px' }} />
              <div style={{ fontFamily:'var(--mono)', fontSize:'8px', color: motivoPendiente.motivo.length >= 20 ? 'var(--green)' : 'var(--muted2)', marginTop:'3px' }}>
                {motivoPendiente.motivo.length}/20 caracteres minimo
              </div>
            </div>
            <div style={{ display:'flex', gap:'8px', justifyContent:'flex-end' }}>
              <button onClick={() => { setShowMotivoModal(false); setCambioEstado('') }}
                style={{ padding:'7px 14px', borderRadius:'5px', border:'0.5px solid var(--border)', background:'none', color:'var(--muted2)', fontSize:'10px', fontFamily:'var(--mono)' }}>CANCELAR</button>
              <button onClick={() => { if (motivoPendiente.motivo.trim().length < 20) return; cambiarEstado(motivoPendiente.estado, motivoPendiente.motivo.trim()) }}
                disabled={motivoPendiente.motivo.trim().length < 20}
                style={{ padding:'7px 14px', borderRadius:'5px', border:'none', background:'var(--orange)', color:'#080808', fontSize:'10px', fontFamily:'var(--mono)', fontWeight:'500', opacity: motivoPendiente.motivo.trim().length >= 20 ? 1 : 0.4 }}>
                CONFIRMAR
              </button>
            </div>
          </div>
        </div>
      )}

      {showDistanciaModal && (
        <div style={{ position:'fixed', inset:0, background:'rgba(0,0,0,0.7)', display:'flex', alignItems:'center', justifyContent:'center', zIndex:1000 }}>
          <div style={{ background:'var(--surface)', border:'0.5px solid var(--border)', borderRadius:'10px', padding:'24px', width:'400px', display:'flex', flexDirection:'column', gap:'14px' }}>
            <div style={{ fontWeight:'700', fontSize:'15px' }}>Editar distancia</div>
            <div style={{ fontFamily:'var(--mono)', fontSize:'9px', color:'var(--muted2)' }}>
              REF · {uo.referencia_operativa} · {uo.nombre}
            </div>

            <div>
              <div style={{ fontFamily:'var(--mono)', fontSize:'8px', color:'var(--muted2)', marginBottom:'6px' }}>VALOR ACTUAL</div>
              <div style={{ fontFamily:'var(--mono)', fontSize:'11px', color:'var(--muted2)' }}>
                {uo.km_teoricos ? uo.km_teoricos + ' km' : 'Sin dato'}
                {uo.distancia_origen && <span style={{ marginLeft:'8px', fontSize:'8px' }}>({uo.distancia_origen})</span>}
              </div>
            </div>

            <div>
              <div style={{ fontFamily:'var(--mono)', fontSize:'8px', color:'var(--muted2)', marginBottom:'6px' }}>NUEVA DISTANCIA (KM) *</div>
              <input type="number" step="0.01" value={distanciaForm.valor}
                onChange={e => setDistanciaForm(f => ({ ...f, valor: e.target.value }))}
                placeholder="ej. 3.45" />
            </div>

            <div>
              <div style={{ fontFamily:'var(--mono)', fontSize:'8px', color:'var(--muted2)', marginBottom:'6px' }}>MOTIVO DE LA CORRECCION *</div>
              <textarea rows={3} value={distanciaForm.motivo}
                onChange={e => setDistanciaForm(f => ({ ...f, motivo: e.target.value }))}
                placeholder="Bypass instalado, sin dato en Vetro..."
                style={{ resize:'vertical', fontSize:'11px' }} />
              <div style={{ fontFamily:'var(--mono)', fontSize:'8px', color: distanciaForm.motivo.trim().length >= 10 ? 'var(--green)' : 'var(--muted2)', marginTop:'3px' }}>
                {distanciaForm.motivo.trim().length}/10 caracteres minimo
              </div>
            </div>

            {distanciaError && (
              <div style={{ fontFamily:'var(--mono)', fontSize:'10px', color:'var(--red)', background:'rgba(239,68,68,0.08)', border:'0.5px solid rgba(239,68,68,0.2)', borderRadius:'5px', padding:'8px 12px' }}>
                {distanciaError}
              </div>
            )}

            <div style={{ display:'flex', gap:'8px', justifyContent:'flex-end' }}>
              <button onClick={() => { setShowDistanciaModal(false); setDistanciaError('') }}
                style={{ padding:'7px 14px', borderRadius:'5px', border:'0.5px solid var(--border)', background:'none', color:'var(--muted2)', fontSize:'10px', fontFamily:'var(--mono)' }}>
                CANCELAR
              </button>
              <button onClick={guardarDistancia} disabled={savingDistancia}
                style={{ padding:'7px 14px', borderRadius:'5px', border:'none', background:'var(--orange)', color:'#080808', fontSize:'10px', fontFamily:'var(--mono)', fontWeight:'500' }}>
                {savingDistancia ? 'GUARDANDO...' : 'GUARDAR DISTANCIA'}
              </button>
            </div>
          </div>
        </div>
      )}

      {actividadModal && (
        <div style={{ position:'fixed', inset:0, background:'rgba(0,0,0,0.7)', display:'flex', alignItems:'center', justifyContent:'center', zIndex:1000 }}>
          <div style={{ background:'var(--surface)', border:'0.5px solid var(--border)', borderRadius:'10px', padding:'24px', width:'400px', display:'flex', flexDirection:'column', gap:'14px' }}>
            <div style={{ fontWeight:'700', fontSize:'15px' }}>
              {actividadModal.modo === 'tarde' ? 'Marcar con hora anterior' : actividadModal.modo === 'ajustar' ? 'Editar hora' : 'Desmarcar actividad'}
            </div>
            <div style={{ fontFamily:'var(--mono)', fontSize:'9px', color:'var(--muted2)' }}>
              {actividadModal.act.orden}. {actividadModal.act.nombre}
            </div>

            {actividadModal.modo === 'ajustar' && (
              <div>
                <div style={{ fontFamily:'var(--mono)', fontSize:'8px', color:'var(--muted2)', marginBottom:'6px' }}>HORA ACTUAL</div>
                <div style={{ fontFamily:'var(--mono)', fontSize:'11px', color:'var(--muted2)' }}>{formatoHora(actividadModal.act.completada_en)}</div>
              </div>
            )}

            {actividadModal.modo !== 'desmarcar' && (
              <div>
                <div style={{ fontFamily:'var(--mono)', fontSize:'8px', color:'var(--muted2)', marginBottom:'6px' }}>
                  {actividadModal.modo === 'ajustar' ? 'NUEVA HORA *' : 'HORA REAL *'}
                </div>
                <input type="datetime-local" value={actividadModal.hora}
                  min={aInputMexico(actividadModal.act.created_at)} max={aInputMexico(new Date())}
                  onChange={e => setActividadModal(m => ({ ...m, hora: e.target.value }))} />
              </div>
            )}

            <div>
              <div style={{ fontFamily:'var(--mono)', fontSize:'8px', color:'var(--muted2)', marginBottom:'6px' }}>MOTIVO *</div>
              <textarea rows={3} value={actividadModal.motivo}
                onChange={e => setActividadModal(m => ({ ...m, motivo: e.target.value }))}
                placeholder={actividadModal.modo === 'desmarcar' ? 'Por que se desmarca...' : 'Por que se registra con otra hora...'}
                style={{ resize:'vertical', fontSize:'11px' }} />
              <div style={{ fontFamily:'var(--mono)', fontSize:'8px', color: actividadModal.motivo.trim().length >= 10 ? 'var(--green)' : 'var(--muted2)', marginTop:'3px' }}>
                {actividadModal.motivo.trim().length}/10 caracteres minimo
              </div>
            </div>

            {actividadError && (
              <div style={{ fontFamily:'var(--mono)', fontSize:'10px', color:'var(--red)', background:'rgba(239,68,68,0.08)', border:'0.5px solid rgba(239,68,68,0.2)', borderRadius:'5px', padding:'8px 12px' }}>
                {actividadError}
              </div>
            )}

            <div style={{ display:'flex', gap:'8px', justifyContent:'flex-end' }}>
              <button onClick={() => { setActividadModal(null); setActividadError('') }}
                style={{ padding:'7px 14px', borderRadius:'5px', border:'0.5px solid var(--border)', background:'none', color:'var(--muted2)', fontSize:'10px', fontFamily:'var(--mono)' }}>
                CANCELAR
              </button>
              <button onClick={guardarActividadModal} disabled={savingActividad}
                style={{ padding:'7px 14px', borderRadius:'5px', border:'none', background: actividadModal.modo === 'desmarcar' ? 'var(--red)' : 'var(--orange)', color:'#080808', fontSize:'10px', fontFamily:'var(--mono)', fontWeight:'500' }}>
                {savingActividad ? 'GUARDANDO...' : actividadModal.modo === 'desmarcar' ? 'DESMARCAR' : 'GUARDAR HORA'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
