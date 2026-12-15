import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { asuntoConectividad, esCorreoC3ntro, fechaHoraMexico } from '../lib/correoConectividad'

// Confirmación de ENVIAR A CONECTIVIDAD y, para el coordinador, la configuración
// de destinatarios y de quién puede enviar. El correo no sale desde aquí: el
// botón deja la UO en la cola (envios_conectividad) y el script SIGO correos la
// manda desde la cuenta del coordinador en los siguientes 10 minutos.
// Ver docs/aviso-conectividad.md.

const etiqueta = { fontFamily:'var(--mono)', fontSize:'8px', color:'var(--muted2)', marginBottom:'6px' }
const botonQuieto = { padding:'7px 14px', borderRadius:'5px', border:'0.5px solid var(--border)', background:'none', color:'var(--muted2)', fontSize:'10px', fontFamily:'var(--mono)' }
function leerDestinatarios() {
  return supabase
    .from('destinatarios_correo')
    .select('id, correo, nombre, activo')
    .eq('tipo', 'conectividad')
    .order('correo')
}

function leerEnviadores() {
  return Promise.all([
    supabase.from('enviadores_conectividad').select('profile_id, perfil:profiles!profile_id(nombre, activo)'),
    supabase.from('profiles').select('id, nombre').eq('activo', true).order('nombre'),
  ])
}

const botonChico = { padding:'3px 8px', borderRadius:'4px', border:'0.5px solid var(--border)', background:'none', color:'var(--muted2)', fontSize:'9px', fontFamily:'var(--mono)', cursor:'pointer' }

export default function EnviarConectividad({ uo, resultado, envios, esCoordinador, onCerrar, onPedido }) {
  const [destinatarios, setDestinatarios] = useState([])
  const [cargando, setCargando] = useState(true)
  const [error, setError] = useState('')
  const [enviando, setEnviando] = useState(false)
  const [reenviarOk, setReenviarOk] = useState(false)
  const [configurar, setConfigurar] = useState(false)

  const noRevision = resultado?.no_revision_al_momento ?? null
  const yaEnviado = (envios || []).find(e => e.estado === 'enviado' && e.no_revision === noRevision)
  const activos = destinatarios.filter(d => d.activo)

  function aplicarDestinatarios({ data, error: err }) {
    if (err) setError('No se pudieron leer los destinatarios: ' + err.message)
    setDestinatarios(data || [])
    setCargando(false)
  }

  async function cargarDestinatarios() {
    aplicarDestinatarios(await leerDestinatarios())
  }

  useEffect(() => {
    let vivo = true
    leerDestinatarios().then(r => { if (vivo) aplicarDestinatarios(r) })
    return () => { vivo = false }
  }, [])

  async function pedirEnvio() {
    setError('')
    setEnviando(true)
    // El trigger fija quién lo pide, los destinatarios activos y la revisión
    const { error: err } = await supabase.from('envios_conectividad').insert({ uo_id: uo.id })
    setEnviando(false)
    if (err) { setError('No se pudo dejar en la cola: ' + err.message); return }
    onPedido()
  }

  const puedeEnviar = !cargando && activos.length > 0 && (!yaEnviado || reenviarOk) && !enviando

  return (
    <div style={{ position:'fixed', inset:0, background:'rgba(0,0,0,0.7)', display:'flex', alignItems:'center', justifyContent:'center', zIndex:1000 }}>
      <div style={{ background:'var(--surface)', border:'0.5px solid var(--border)', borderRadius:'10px', padding:'24px', width:'480px', maxHeight:'90vh', overflowY:'auto', display:'flex', flexDirection:'column', gap:'14px' }}>
        <div style={{ fontWeight:'700', fontSize:'15px' }}>Enviar aviso a Conectividad</div>
        <div style={{ fontFamily:'var(--mono)', fontSize:'9px', color:'var(--muted2)' }}>REF · {uo.referencia_operativa} · {uo.nombre}</div>

        <div>
          <div style={etiqueta}>PARA</div>
          {cargando
            ? <div style={{ fontFamily:'var(--mono)', fontSize:'10px', color:'var(--muted2)' }}>Cargando...</div>
            : activos.length === 0
              ? <div style={{ fontSize:'11px', color:'var(--red)' }}>No hay destinatarios activos.{esCoordinador ? ' Agrégalos en CONFIGURAR.' : ' Pídele al coordinador que los agregue.'}</div>
              : activos.map(d => (
                  <div key={d.id} style={{ fontSize:'11px', padding:'2px 0' }}>{d.nombre ? `${d.nombre} · ` : ''}<span style={{ fontFamily:'var(--mono)' }}>{d.correo}</span></div>
                ))}
        </div>

        <div>
          <div style={etiqueta}>ASUNTO</div>
          <div style={{ fontSize:'11px' }}>{asuntoConectividad({ referencia: uo.referencia_operativa, noRevision })}</div>
        </div>

        <div>
          <div style={etiqueta}>ADJUNTO</div>
          <div style={{ fontFamily:'var(--mono)', fontSize:'10px' }}>Aviso_Conectividad_{uo.referencia_operativa}.pdf</div>
          <div style={{ fontSize:'10px', color:'var(--muted2)', marginTop:'2px' }}>El mismo PDF del botón AVISO CONECTIVIDAD.</div>
        </div>

        <div style={{ fontSize:'11px', color:'var(--muted2)', lineHeight:'1.4' }}>
          Sale desde el correo del coordinador en los próximos 10 minutos. El correo dice que tú lo pediste.
        </div>

        {yaEnviado && (
          <div style={{ background:'rgba(250,204,21,0.06)', border:'0.5px solid rgba(250,204,21,0.3)', borderRadius:'7px', padding:'12px' }}>
            <div style={{ fontSize:'11px', marginBottom:'8px' }}>
              Esta revisión ya se envió el {fechaHoraMexico(yaEnviado.enviado_en)} ({yaEnviado.solicitante?.nombre ?? '---'}).
            </div>
            <label style={{ display:'flex', alignItems:'center', gap:'8px', cursor:'pointer', fontSize:'11px' }}>
              <input type="checkbox" checked={reenviarOk} onChange={e => setReenviarOk(e.target.checked)} style={{ accentColor:'var(--yellow)' }} />
              Sí, enviarla otra vez
            </label>
          </div>
        )}

        {error && <div style={{ fontSize:'11px', color:'var(--red)' }}>{error}</div>}

        {esCoordinador && configurar && <Configuracion onCambio={cargarDestinatarios} destinatarios={destinatarios} />}

        <div style={{ display:'flex', gap:'8px', justifyContent:'space-between', alignItems:'center' }}>
          <div>
            {esCoordinador && (
              <button onClick={() => setConfigurar(c => !c)} style={botonQuieto}>
                {configurar ? 'OCULTAR CONFIGURACIÓN' : 'CONFIGURAR'}
              </button>
            )}
          </div>
          <div style={{ display:'flex', gap:'8px' }}>
            <button onClick={onCerrar} style={botonQuieto}>CANCELAR</button>
            <button onClick={pedirEnvio} disabled={!puedeEnviar}
              style={{ padding:'7px 14px', borderRadius:'5px', border:'none', background:'var(--blue)', color:'#fff', fontSize:'10px', fontFamily:'var(--mono)', fontWeight:'500', opacity: puedeEnviar ? 1 : 0.4 }}>
              {enviando ? 'ENVIANDO...' : yaEnviado ? 'REENVIAR' : 'ENVIAR'}
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}

// Solo el coordinador: destinatarios de Conectividad y quién puede enviar.
// La base revisa lo mismo (es_coordinador(), solo @c3ntro.com).
function Configuracion({ destinatarios, onCambio }) {
  const [correo, setCorreo] = useState('')
  const [nombre, setNombre] = useState('')
  const [enviadores, setEnviadores] = useState([])
  const [perfiles, setPerfiles] = useState([])
  const [nuevoEnviador, setNuevoEnviador] = useState('')
  const [error, setError] = useState('')

  function aplicarEnviadores([{ data: env }, { data: perf }]) {
    setEnviadores(env || [])
    setPerfiles(perf || [])
  }

  async function cargarEnviadores() {
    aplicarEnviadores(await leerEnviadores())
  }

  useEffect(() => {
    let vivo = true
    leerEnviadores().then(r => { if (vivo) aplicarEnviadores(r) })
    return () => { vivo = false }
  }, [])

  async function agregarDestinatario() {
    setError('')
    const c = correo.trim().toLowerCase()
    if (!esCorreoC3ntro(c)) { setError('Solo correos @c3ntro.com.'); return }
    const { error: err } = await supabase.from('destinatarios_correo').insert({ tipo: 'conectividad', correo: c, nombre: nombre.trim() || null })
    if (err) { setError(err.message); return }
    setCorreo(''); setNombre('')
    onCambio()
  }

  async function cambiarActivo(d) {
    setError('')
    const { error: err } = await supabase.from('destinatarios_correo').update({ activo: !d.activo }).eq('id', d.id)
    if (err) { setError(err.message); return }
    onCambio()
  }

  async function quitarDestinatario(d) {
    if (!window.confirm(`¿Quitar ${d.correo} de los destinatarios?`)) return
    setError('')
    const { error: err } = await supabase.from('destinatarios_correo').delete().eq('id', d.id)
    if (err) { setError(err.message); return }
    onCambio()
  }

  async function agregarEnviador() {
    if (!nuevoEnviador) return
    setError('')
    const { error: err } = await supabase.from('enviadores_conectividad').insert({ profile_id: nuevoEnviador })
    if (err) { setError(err.message); return }
    setNuevoEnviador('')
    cargarEnviadores()
  }

  async function quitarEnviador(e) {
    if (!window.confirm(`¿Quitar a ${e.perfil?.nombre ?? 'esta persona'} de quienes pueden enviar?`)) return
    setError('')
    const { error: err } = await supabase.from('enviadores_conectividad').delete().eq('profile_id', e.profile_id)
    if (err) { setError(err.message); return }
    cargarEnviadores()
  }

  const yaEnLista = new Set(enviadores.map(e => e.profile_id))

  return (
    <div style={{ border:'0.5px solid var(--border2)', borderRadius:'7px', padding:'12px', display:'flex', flexDirection:'column', gap:'12px' }}>
      <div>
        <div style={etiqueta}>DESTINATARIOS DE CONECTIVIDAD (SOLO @C3NTRO.COM)</div>
        {destinatarios.length === 0 && <div style={{ fontSize:'10px', color:'var(--muted2)' }}>Sin destinatarios.</div>}
        {destinatarios.map(d => (
          <div key={d.id} style={{ display:'flex', alignItems:'center', gap:'6px', padding:'3px 0', opacity: d.activo ? 1 : 0.5 }}>
            <span style={{ flex:1, fontSize:'10px' }}>{d.nombre ? `${d.nombre} · ` : ''}<span style={{ fontFamily:'var(--mono)' }}>{d.correo}</span></span>
            <button onClick={() => cambiarActivo(d)} style={botonChico}>{d.activo ? 'PAUSAR' : 'ACTIVAR'}</button>
            <button onClick={() => quitarDestinatario(d)} style={{ ...botonChico, color:'var(--red)' }}>QUITAR</button>
          </div>
        ))}
        <div style={{ display:'flex', gap:'6px', marginTop:'6px' }}>
          <input value={correo} onChange={e => setCorreo(e.target.value)} placeholder="correo@c3ntro.com" style={{ flex:2, fontSize:'10px' }} />
          <input value={nombre} onChange={e => setNombre(e.target.value)} placeholder="Nombre o área (opcional)" maxLength={80} style={{ flex:2, fontSize:'10px' }} />
          <button onClick={agregarDestinatario} style={botonChico}>AGREGAR</button>
        </div>
      </div>

      <div>
        <div style={etiqueta}>QUIÉN PUEDE PRESIONAR ENVIAR (EL CORREO SALE DE TU CUENTA)</div>
        {enviadores.length === 0 && <div style={{ fontSize:'10px', color:'var(--muted2)' }}>Nadie.</div>}
        {enviadores.map(e => (
          <div key={e.profile_id} style={{ display:'flex', alignItems:'center', gap:'6px', padding:'3px 0' }}>
            <span style={{ flex:1, fontSize:'10px' }}>{e.perfil?.nombre ?? e.profile_id}{e.perfil?.activo === false ? ' (inactivo)' : ''}</span>
            <button onClick={() => quitarEnviador(e)} style={{ ...botonChico, color:'var(--red)' }}>QUITAR</button>
          </div>
        ))}
        <div style={{ display:'flex', gap:'6px', marginTop:'6px' }}>
          <select value={nuevoEnviador} onChange={e => setNuevoEnviador(e.target.value)} style={{ flex:1, fontSize:'10px' }}>
            <option value="">Agregar persona...</option>
            {perfiles.filter(p => !yaEnLista.has(p.id)).map(p => <option key={p.id} value={p.id}>{p.nombre}</option>)}
          </select>
          <button onClick={agregarEnviador} disabled={!nuevoEnviador} style={botonChico}>AGREGAR</button>
        </div>
      </div>

      {error && <div style={{ fontSize:'10px', color:'var(--red)' }}>{error}</div>}
    </div>
  )
}
