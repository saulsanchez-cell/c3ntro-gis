// API de los correos de SIGO (la llama el script SIGO correos de Apps Script).
//
// Encabezado obligatorio en todas: x-sigo-clave = el secreto SIGO_API_KEY de Edge Functions.
//
// GET  ?tipo=cierre|plan[&lunes=YYYY-MM-DD][&para=Nombre][&firma=Nombre]
//      { asunto, asuntoBorrador, texto, html, borrador, pdf: { nombre, base64 },
//      diaInhabil, pendientes, sinMotivo }. Usa las mismas funciones que la pantalla
//      Plan semanal (app/src/lib/modeloSemana.js) y el mismo PDF (crearPDFPlanSemanal),
//      así que las cifras son las de la pantalla. Solo lee.
//
// GET  ?tipo=conectividad
//      { envios: [{ id, referencia, asunto, destinatarios, solicitante, texto, html,
//      pdf: { nombre, base64 }, omitir }] }: los avisos a Conectividad pendientes
//      (envios_conectividad), con el PDF del botón AVISO CONECTIVIDAD. Solo lee.
//      omitir trae el motivo cuando ya no se debe mandar (la UO cambió de estado).
//
// POST ?tipo=conectividad  cuerpo { id, estado: 'enviado'|'prueba'|'error', enviadoA?, error? }
//      Marca un envío pendiente. Es la única escritura de la API.
//
// Lee con la llave de servicio que Supabase da a la función (no está en el
// repo), porque las tablas solo las lee un usuario con sesión.
// Ver docs/correos-programados.md y docs/aviso-conectividad.md.

import { createClient } from '@supabase/supabase-js'
import { encodeBase64 } from '@std/encoding/base64'
import { hoyMexico } from '../../../app/src/lib/fechas.js'
import { cargarSemana, construirModelo, datosPDFPlanSemanal, lunesDe } from '../../../app/src/lib/modeloSemana.js'
import { crearPDFPlanSemanal, crearCertificadoConectividad } from '../../../app/src/lib/certificado.js'
import { armarCorreoSemanal } from '../../../app/src/lib/correoSemanal.js'
import { armarCorreoConectividad, esCorreoC3ntro } from '../../../app/src/lib/correoConectividad.js'

const TIPOS = ['cierre', 'plan', 'conectividad']
const ESTADOS_MARCA = ['enviado', 'prueba', 'error']
const MAX_ENVIOS = 10  // por llamada; el script vuelve en 10 minutos

type Cliente = ReturnType<typeof createClient>

function json(cuerpo: unknown, status = 200) {
  return new Response(JSON.stringify(cuerpo), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  })
}

// Comparación en tiempo constante, para no dar pistas de la clave
function mismaClave(a: string, b: string) {
  const ea = new TextEncoder().encode(a), eb = new TextEncoder().encode(b)
  let diferencia = ea.length ^ eb.length
  for (let i = 0; i < Math.max(ea.length, eb.length); i++) diferencia |= (ea[i] ?? 0) ^ (eb[i] ?? 0)
  return diferencia === 0
}

// Nombre corto para el borrador: solo letras, espacios y puntos
function nombreCorto(v: string | null) {
  return (v ?? '').replace(/[^\p{L} .'-]/gu, '').trim().slice(0, 40)
}

// Avisos a Conectividad pendientes, con su correo y su PDF. Solo lee.
async function enviosPendientes(supabase: Cliente) {
  const { data: filas, error } = await supabase
    .from('envios_conectividad')
    .select('id, uo_id, resultado_id, no_revision, destinatarios, solicitado_en, solicitante:profiles!solicitado_por(nombre)')
    .eq('estado', 'pendiente')
    .order('solicitado_en', { ascending: true })
    .limit(MAX_ENVIOS)
  if (error) throw error

  const envios = []
  for (const f of filas || []) {
    const { data: uo } = await supabase
      .from('unidades_operativas')
      .select('*, digitalizador:profiles!digitalizador_id(nombre), analista_qa:profiles!analista_qa_id(nombre)')
      .eq('id', f.uo_id)
      .maybeSingle()
    const { data: resultado } = await supabase
      .from('checklist_resultados')
      .select('*')
      .eq('id', f.resultado_id)
      .maybeSingle()

    const destinatarios = (f.destinatarios || []).filter(esCorreoC3ntro)
    let omitir: string | null = null
    if (!uo || !resultado) omitir = 'Ya no existe la UO o su checklist'
    else if (!['Validada', 'Cerrada'].includes(uo.estado)) omitir = `La UO pasó a ${uo.estado} antes de enviarse`
    else if (destinatarios.length === 0) omitir = 'Sin destinatarios @c3ntro.com'
    if (omitir) {
      envios.push({ id: f.id, referencia: uo?.referencia_operativa ?? null, omitir })
      continue
    }

    // deno-lint-ignore no-explicit-any
    const solicitante = (f.solicitante as any)?.nombre ?? null
    const correo = armarCorreoConectividad({
      uo, resultado, noRevision: f.no_revision, solicitante, solicitadoEn: f.solicitado_en,
    })
    const { doc, nombre } = crearCertificadoConectividad({ uo, resultado })
    envios.push({
      id: f.id,
      referencia: uo.referencia_operativa,
      destinatarios,
      solicitante,
      ...correo,
      pdf: { nombre, base64: encodeBase64(new Uint8Array(doc.output('arraybuffer'))) },
      omitir: null,
    })
  }
  return { envios }
}

// Marca un aviso pendiente como enviado, prueba o error. Solo cambia filas
// pendientes, así que no reescribe un envío ya marcado ni uno cancelado.
async function marcarEnvio(supabase: Cliente, req: Request) {
  // deno-lint-ignore no-explicit-any
  let cuerpo: any = null
  try { cuerpo = await req.json() } catch { cuerpo = null }
  const id = String(cuerpo?.id ?? '')
  const estado = String(cuerpo?.estado ?? '')
  if (!/^[0-9a-f-]{36}$/i.test(id)) return json({ error: 'id inválido' }, 400)
  if (!ESTADOS_MARCA.includes(estado)) return json({ error: 'estado debe ser enviado, prueba o error' }, 400)
  const enviadoA = Array.isArray(cuerpo?.enviadoA)
    ? cuerpo.enviadoA.map((c: unknown) => String(c).toLowerCase().trim()).slice(0, 20)
    : null
  const error = cuerpo?.error ? String(cuerpo.error).slice(0, 500) : null

  const { data, error: errBase } = await supabase
    .from('envios_conectividad')
    .update({
      estado,
      enviado_en: estado === 'error' ? null : new Date().toISOString(),
      enviado_a: estado === 'error' ? null : enviadoA,
      error: estado === 'error' ? (error || 'Error sin detalle') : null,
    })
    .eq('id', id)
    .eq('estado', 'pendiente')
    .select('id')
  if (errBase) throw errBase
  if (!data || data.length === 0) return json({ error: 'El envío no existe o ya no está pendiente' }, 409)
  return json({ ok: true })
}

Deno.serve(async (req) => {
  if (req.method !== 'GET' && req.method !== 'POST') return json({ error: 'Usa GET o POST' }, 405)

  const clave = Deno.env.get('SIGO_API_KEY') ?? ''
  if (clave.length < 32) return json({ error: 'Falta configurar SIGO_API_KEY (32 caracteres o más)' }, 500)
  if (!mismaClave(req.headers.get('x-sigo-clave') ?? '', clave)) return json({ error: 'Clave incorrecta' }, 401)

  const url = new URL(req.url)
  const tipo = url.searchParams.get('tipo') ?? ''
  if (!TIPOS.includes(tipo)) return json({ error: 'tipo debe ser cierre, plan o conectividad' }, 400)
  if (req.method === 'POST' && tipo !== 'conectividad') return json({ error: 'POST solo con tipo=conectividad' }, 405)

  const supabase = createClient(
    Deno.env.get('SUPABASE_URL') ?? '',
    Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '',
    { auth: { persistSession: false, autoRefreshToken: false } },
  )

  if (tipo === 'conectividad') {
    try {
      return req.method === 'POST' ? await marcarEnvio(supabase, req) : json(await enviosPendientes(supabase))
    } catch (e) {
      console.error('sigo-api conectividad', e)
      return json({ error: 'Error con los avisos a Conectividad' }, 500)
    }
  }

  const hoy = hoyMexico()
  const pedido = url.searchParams.get('lunes')
  if (pedido && !/^\d{4}-\d{2}-\d{2}$/.test(pedido)) return json({ error: 'lunes debe ser YYYY-MM-DD' }, 400)
  const lunes = lunesDe(pedido ?? hoy)

  try {
    const datos = await cargarSemana(supabase, lunes, hoy)
    if (!datos.integrantes || !datos.actividades || !datos.uos) {
      return json({ error: 'No se pudo leer el plan de la semana' }, 502)
    }
    const m = construirModelo(datos, lunes, hoy)

    // Motivo más reciente de cada reprogramación de las actividades pendientes de
    // la semana (en bloques de 100 para no alargar demasiado la URL)
    const motivos: Record<string, string> = {}
    const ids = (datos.actividades || [])
      .filter((a: { fecha_programada: string | null, completada_en: string | null }) =>
        !a.completada_en && a.fecha_programada && a.fecha_programada >= lunes && a.fecha_programada <= m.dias[4])
      .map((a: { id: string }) => a.id)
    for (let i = 0; i < ids.length; i += 100) {
      const { data: eventos } = await supabase
        .from('actividades_uo_eventos')
        .select('actividad_id,motivo,created_at')
        .eq('evento', 'reprogramar')
        .in('actividad_id', ids.slice(i, i + 100))
        .not('motivo', 'is', null)
        .order('created_at', { ascending: true })
      for (const e of eventos || []) if (e.motivo) motivos[e.actividad_id] = e.motivo
    }

    const correo = armarCorreoSemanal({
      tipo, datos, m, lunes, hoy, motivos,
      para: nombreCorto(url.searchParams.get('para')),
      firma: nombreCorto(url.searchParams.get('firma')),
    })
    const { doc, nombre } = crearPDFPlanSemanal(datosPDFPlanSemanal(datos, m, lunes, hoy))
    const pdf = { nombre, base64: encodeBase64(new Uint8Array(doc.output('arraybuffer'))) }

    const inhabil = (datos.inhabiles || []).find((r: { fecha: string }) => r.fecha === hoy)
    return json({ ...correo, pdf, diaInhabil: inhabil ? inhabil.descripcion || 'Día inhábil' : null })
  } catch (e) {
    console.error('sigo-api', e)
    return json({ error: 'Error al armar el correo' }, 500)
  }
})
