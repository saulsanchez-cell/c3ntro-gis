// API de solo lectura para los correos programados de SIGO.
//
// GET /functions/v1/sigo-api?tipo=cierre|plan[&lunes=YYYY-MM-DD][&para=Nombre][&firma=Nombre]
// Encabezado obligatorio: x-sigo-clave = el secreto SIGO_API_KEY de Edge Functions.
//
// Devuelve JSON: { asunto, asuntoBorrador, texto, html, borrador, pdf: { nombre, base64 },
// diaInhabil, pendientes, sinMotivo }. Usa las mismas funciones que la pantalla
// Plan semanal (app/src/lib/modeloSemana.js) y el mismo PDF (crearPDFPlanSemanal),
// así que las cifras son las de la pantalla.
//
// Solo lee: no escribe en ninguna tabla. Lee con la llave de servicio que
// Supabase da a la función (no está en el repo), porque las tablas solo las lee
// un usuario con sesión. Ver docs/correos-programados.md.

import { createClient } from '@supabase/supabase-js'
import { encodeBase64 } from '@std/encoding/base64'
import { hoyMexico } from '../../../app/src/lib/fechas.js'
import { cargarSemana, construirModelo, datosPDFPlanSemanal, lunesDe } from '../../../app/src/lib/modeloSemana.js'
import { crearPDFPlanSemanal } from '../../../app/src/lib/certificado.js'
import { armarCorreoSemanal } from '../../../app/src/lib/correoSemanal.js'

const TIPOS = ['cierre', 'plan']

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

Deno.serve(async (req) => {
  if (req.method !== 'GET') return json({ error: 'Usa GET' }, 405)

  const clave = Deno.env.get('SIGO_API_KEY') ?? ''
  if (clave.length < 32) return json({ error: 'Falta configurar SIGO_API_KEY (32 caracteres o más)' }, 500)
  if (!mismaClave(req.headers.get('x-sigo-clave') ?? '', clave)) return json({ error: 'Clave incorrecta' }, 401)

  const url = new URL(req.url)
  const tipo = url.searchParams.get('tipo') ?? ''
  if (!TIPOS.includes(tipo)) return json({ error: 'tipo debe ser cierre o plan' }, 400)

  const hoy = hoyMexico()
  const pedido = url.searchParams.get('lunes')
  if (pedido && !/^\d{4}-\d{2}-\d{2}$/.test(pedido)) return json({ error: 'lunes debe ser YYYY-MM-DD' }, 400)
  const lunes = lunesDe(pedido ?? hoy)

  const supabase = createClient(
    Deno.env.get('SUPABASE_URL') ?? '',
    Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '',
    { auth: { persistSession: false, autoRefreshToken: false } },
  )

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
