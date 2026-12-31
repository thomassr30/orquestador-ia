#!/usr/bin/env node
// Diagnóstico del harness SDD (solo lectura, salvo que "sensores" ejecuta los chequeos del proyecto).
// Uso:
//   node sdd-harness.js estado   [ruta] [--json]   GATE, archivos modificados y últimos sensores de este proyecto
//                                          con --json: contrato público del estado (lo consume la extensión de VS Code)
//   node sdd-harness.js doctor   [ruta] [--json]   evidencia por cliente (configuración, hook, prueba sintética, eventos reales),
//                                          capacidades y límites, estado del harness y sensores detectados
//   node sdd-harness.js sensores [ruta]   ejecuta ahora los sensores sobre lo modificado (git status)
//   node sdd-harness.js registro [n]      últimas decisiones del harness en este proyecto
//   node sdd-harness.js trabajo preguntas  dudas abiertas, listas para que TÚ las publiques (el harness no escribe en el gestor)
//   node sdd-harness.js worktree listar | nuevo <rama> [--desde develop] [--ruta …] | sincronizar [--confirmar] | cerrar <rama|ruta> [--confirmar]
//                                          una carpeta por tarea, cada una con su rama: varias ventanas sin pisarse
//   node sdd-harness.js credencial azure <alias> --usuario <correo> | listar | borrar <alias>
//                                          token de un servidor MCP, pedido sin eco y guardado solo para ti (0600);
//                                          no queda copiado en la configuración de ninguna herramienta
//   node sdd-harness.js aprobar  [ruta]   (tú, desde tu terminal) aprueba el plan pendiente de la última sesión
//   node sdd-harness.js consumo  [ruta]   en qué se fueron los tokens de la última sesión (Claude Code)
//   node sdd-harness.js reglas   [ruta]   revisa TODO el proyecto contra las reglas propias (harness.json → reglas)
//   node sdd-harness.js workspace [ruta] [--aplicar]   proyectos del espacio de trabajo; con --aplicar da acceso a las carpetas extra (Claude Code, Codex)
//   node sdd-harness.js puntos            puntos de restauración del proyecto actual (uno antes de cada turno que modificó archivos)
//   node sdd-harness.js deshacer [n|id] [--confirmar]   muestra qué volvería atrás; con --confirmar deja los archivos como en ese punto
//   node sdd-harness.js deshacer --tarea T-01 | --solo a,b [--confirmar]   quita solo lo que hizo la IA en esos archivos; conserva lo manual
//   node sdd-harness.js excepcion [control…] --motivo "por qué"   (tú, desde tu terminal) acepta controles fallidos o sin verificar
//                                                                  de la última verificación; vale solo para ese contenido
//   node sdd-harness.js linea-base [ruta]  toma la línea base de errores sobre el último commit (sin cambios de código)
//   node sdd-harness.js perfil [listar] | perfil aplicar <nombre> [--ruta …] [--confirmar] [--forzar]
//                                          configuración de IA de un repo concreto (perfiles/<nombre>): vista previa y, con --confirmar, la aplica
//   node sdd-harness.js apagar [ruta] [--todo [--confirmar]]   (tú, desde tu terminal) apaga el harness en este proyecto:
//                                          sin --todo apaga el flujo (GATE, sensores, tope de sub-agentes; siguen git, secretos y permisos);
//                                          --todo lo apaga por completo y pide --confirmar (muestra antes la vista previa)
//   node sdd-harness.js encender [ruta]  (tú, desde tu terminal) vuelve a encenderlo
'use strict';
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const SRC = path.join(__dirname, '..', 'harness', 'src');
const { findProjectRoot, relPosix } = require(path.join(SRC, 'util'));
const { loadConfig } = require(path.join(SRC, 'config'));
const S = require(path.join(SRC, 'state'));
const { plan, runSensors, summarize, takeBaseline, validBaseline, CODE_EXT } = require(path.join(SRC, 'sensors'));
const V = require(path.join(SRC, 'verificacion'));
const { ETIQUETA, SIMBOLO, idControl } = require(path.join(SRC, 'resultado'));
const { HOME, SDD_HOME, fwd } = require(path.join(SRC, 'paths'));

const argv = process.argv.slice(2);
// Opciones con valor: --motivo "x", --json '{…}', --archivo ruta, --responsable nombre (también --opcion=valor)
// --json lleva valor solo en «trabajo plan --json '{…}'»; en doctor es una bandera (salida para máquinas)
const VALUED = ['--publicar-reparacion','--coste-rapido','--coste-profundo','--reintentos-red','--run-id','--contrato-ci','--rondas','--rapido','--profundo','--paralelos','--inactividad','--intentos', '--alterno', '--rol', '--proveedor', '--revertir', '--validar-reversion', '--ci', '--reparar', '--tarea-ci', '--pasos', '--segundos', '--por-paso', '--autonomia','--pr-id', '--vista', '--agente', '--base', '--desplegar', '--comprobar','--motivo', '--archivo', '--responsable', '--explicar', '--sesion', '--para', '--donde', '--tarea', '--respuesta', '--desde', '--ruta', '--sin-base', '--usuario', '--solo', '--trabajo', ...(argv[0] === 'trabajo' ? ['--json'] : [])];
const opt = name => { const i = argv.indexOf(name); if (i >= 0) return argv[i + 1]; const eq = argv.find(a => a.startsWith(`${name}=`)); return eq ? eq.slice(name.length + 1) : undefined; };
const motivo = opt('--motivo') || '';
const positional = argv.filter((a, i) => !a.startsWith('--') && !VALUED.includes(argv[i - 1]));
const flags = new Set(argv.filter(a => a.startsWith('--')));
const [cmd = 'estado', arg] = flags.has('--help') || flags.has('-h') ? ['ayuda'] : positional;
if (['configurar','ejecutar','entregar'].includes(cmd)) {
  const seen = new Set();
  for (const [i, arg] of argv.entries()) {
    const key = arg.split('=')[0];
    if (!VALUED.includes(key)) continue;
    const value = arg === key ? argv[i+1] : arg.slice(key.length+1);
    if (!value?.trim() || value.startsWith('--') || (seen.has(key) && key !== '--rol')) {
      console.error('Falta el valor o se repite la opción ' + key);
      process.exit(1);
    }
    seen.add(key);
  }
}
const Engine = require(path.join(SRC, 'execution-engine'));
const T4 = require(path.join(SRC, 'trabajo'));
function selected(strict = false) {
  const sessions = S.listSessions(root).filter(x => !x.danado);
  const id = opt('--sesion');
  if (id && !sessions.some(s => s.sesion === id)) throw Error('Sesión desconocida. Consulta sdd estado.');
  if (!id && sessions.length>1 && ['monitor','ejecutar','entregar','metricas','siguiente'].includes(cmd)) {
    const owners=new Set(T4.list(root).filter(row=>row.trabajo?.congelado && !row.trabajo.cerrado).flatMap(row=>row.sesiones));
    const linked=sessions.filter(s=>owners.has(s.sesion));
    if (linked.length===1 && linked[0].gate?.estado==='aprobado' &&
        sessions.every(s=>s===linked[0] || (!owners.has(s.sesion) && ['libre','inicial'].includes(s.gate?.estado)))) return linked[0];
  }
  if (strict && !id && sessions.length > 1) throw Error('Hay varias sesiones. Indica --sesion ID para elegir el trabajo.');
  return sessions.find(s => !id || s.sesion === id);
}
const root = findProjectRoot(cmd === 'perfil' ? (opt('--ruta') || process.cwd()) : ['registro', 'eventos', 'puntos', 'deshacer', 'excepcion', 'excepción', 'trabajo'].includes(cmd) ? process.cwd() : (arg || process.cwd()));
const spaceLine = () => {
  try {
    const W = require(path.join(SRC, 'workspace'));
    const ws = W.load(root);
    return W.isMulti(ws) ? `Espacio de trabajo: ${ws.proyectos.length} proyecto(s) — ${ws.proyectos.slice(0, 8).map(p => p.nombre).join(', ')}${ws.proyectos.length > 8 ? '…' : ''}${ws.carpetas.length > 1 ? ` · ${ws.carpetas.length} carpetas` : ''} (detalle: sdd-harness.js workspace)` : '';
  } catch { return ''; }
};
const GATE = { inicial: 'sin cambio en curso', requerido: 'pedido de cambio: plan sin presentar (ediciones bloqueadas)', pendiente: 'plan presentado: esperando tu aprobación (ediciones bloqueadas)', aprobado: 'plan aprobado: puede implementar', libre: 'pedido directo (sin plan)' };

// Con el comando corto instalado (cli/sdd.js, ver install.js) los mensajes muestran «sdd …»
const CLI = (() => { try { return !!JSON.parse(fs.readFileSync(path.join(SDD_HOME, 'manifest.json'), 'utf8')).cli; } catch { return false; } })();
const BIN = CLI ? 'sdd' : `node "${fwd(path.join(SDD_HOME, 'bin', 'sdd-harness.js'))}"`;
/** Línea del interruptor (apagar/encender) para estado y doctor; vacía si el harness está encendido. */
const lineaApagado = cfg => !cfg.apagado ? '' : `Harness: APAGADO (${cfg.apagado === 'todo' ? 'por completo' : 'flujo: sin GATE ni sensores; siguen git, secretos y permisos'}) · ${cfg.apagadoOrigen === 'local' ? 'interruptor local' : 'clave «apagado» de la configuración'} · para volver: ${BIN} encender`;

function changedFiles() {
  const r = spawnSync('git', ['-C', root, 'status', '--porcelain', '--untracked-files=all'], { encoding: 'utf8' });
  if (r.status === 0) return r.stdout.split('\n').filter(Boolean).map(l => l.slice(3).replace(/^.* -> /, '').replace(/^"|"$/g, '')).filter(f => !f.startsWith('.sdd/'));
  const last = S.listSessions(root)[0];
  return last ? last.cambios.filter(f => !f.startsWith('.sdd/')) : [];
}

/**
 * Estado de la sesión en JSON: contrato público y estable para integraciones (la extensión de VS Code y
 * cualquier panel propio), para que nadie tenga que leer los archivos internos del estado. No expone prompts
 * ni contenido de archivos: el mensaje del usuario y el objetivo vienen ya recortados y redactados por el
 * estado. «v» sube solo si la forma cambia de manera incompatible.
 */
function estadoJson(pin) {
  const G = require(path.join(SRC, 'gate'));
  const sessions = S.listSessions(root);
  const cfg = loadConfig(root);
  const s = pin ? sessions.find(x => x.sesion === pin) : selected() || sessions[0] || null;
  if (pin && !s) throw Error('Sesión no disponible.');
  const version = f => { try { return require(f).version || null; } catch { return null; } };
  const instalado = () => { try { return JSON.parse(fs.readFileSync(path.join(SDD_HOME, 'manifest.json'), 'utf8')).version || null; } catch { return null; } };
  let espacio = null;
  try {
    const W = require(path.join(SRC, 'workspace'));
    const ws = W.load(root);
    if (W.isMulti(ws)) espacio = { raiz: fwd(ws.raiz), proyectos: ws.proyectos.map(x => ({ nombre: x.nombre, ruta: fwd(x.ruta) })) };
  } catch { espacio = null; }
  let trabajo = null;
  try {
    const T = require(path.join(SRC, 'trabajo'));
    const st = T.status(root, { sesion: s?.sesion });
    if (st && st.problema) trabajo = { problema: st.problema };
    else if (st && st.trabajo && !st.ajeno) trabajo = {
      progreso: Engine.progress(st),
      estado: st.estado,
      tecnico: st.tecnico,
      objetivo: st.trabajo.objetivo || '',
      congelado: st.trabajo.congelado ? st.trabajo.congelado.en : null,
      tareas: st.tareas.map(x => ({ id: x.id, titulo: x.titulo, estado: x.estado, motivo: x.motivo || '' })),
      preguntas: (st.preguntas || []).map(q => ({ id: q.id, texto: q.texto, para: q.para || '', donde: q.donde || '', estado: q.estado })),
      faltan: st.faltan,
    };
  } catch { trabajo = null; }
  const lb = validBaseline(root);
  const sens = s && !s.danado ? s.sensores : null;
  const apr = s && !s.danado && s.aprobaciones ? s.aprobaciones : { pendientes: [], aprobadas: [] };
  const etiqueta = x => ({ id: x.id, tipo: x.tipo || null, etiqueta: x.etiqueta || x.clave || '', vence: x.vence || null });
  return {
    v: 1,
    generado: new Date().toISOString(),
    proyecto: { ruta: fwd(root), nombre: path.basename(root) },
    espacio,
    harness: { repo: version(path.join(__dirname, '..', 'package.json')), instalado: instalado(), sddHome: fwd(SDD_HOME), estadoDir: fwd(S.projectDir(root)) },
    ultimoPaso: s?.ultimoPaso || null, pausa: !!s?.pausa, config: { autonomia: cfg.autonomia, gate: cfg.gate, modo: cfg.modo, presupuesto: cfg.presupuesto, problemas: cfg.problemas || [] },
    sesiones: sessions.length,
    sesion: s ? { id: s.sesion, herramienta: s.herramienta || null, actualizado: s.actualizado || null, turno: s.turno || 0, danado: !!s.danado, compactado: !!s.compactado, recuperacion: s.recuperacion || null } : null,
    gate: s && !s.danado ? {
      estado: s.gate.estado,
      desde: s.gate.desde || null,
      via: s.gate.via || null,
      sdd: s.sdd === 'off' ? 'off' : 'on',
      bloqueaEdiciones: !!s.pausa || !!G.editBlockReason(s, cfg),
      mensajeUsuario: s.mensajeUsuario || '',
      objetivo: s.objetivo || '',
    } : null,
    cambios: s && !s.danado ? s.cambios.filter(f => !f.startsWith('.sdd/')) : [],
    sucio: !!(s && !s.danado && s.sucio),
    punto: s && !s.danado && s.punto ? { id: s.punto.id || null, en: s.punto.en || null, error: !!s.punto.error } : null,
    sensores: sens ? {
      estado: sens.estado || null,
      ok: !!sens.ok,
      motivo: sens.motivo || '',
      en: sens.en || null,
      pausado: !!sens.pausado,
      huella: sens.huella || null,
      controles: (sens.resumen || []).map(r => ({ control: idControl(r), nombre: r.nombre, modulo: r.modulo || '.', estado: r.estado, obligatorio: !!r.obligatorio, motivo: r.motivo || '', ms: r.ms || 0 })),
    } : null,
    excepciones: s && !s.danado && s.excepciones ? s.excepciones.map(e => ({ control: e.control, en: e.en, motivo: e.motivo || '' })) : [],
    lineaBase: lb.lb ? { commit: lb.lb.commit, en: lb.lb.en, motivo: null } : { commit: null, en: null, motivo: lb.motivo },
    subagentes: s && !s.danado && s.subagentes ? { lanzados: s.subagentes.lanzados || 0, libre: !!s.subagentes.libre } : null,
    aprobaciones: { pendientes: (apr.pendientes || []).map(etiqueta), vigentes: (apr.aprobadas || []).map(etiqueta) },
    consumo: s && !s.danado && s.consumo ? s.consumo : null,
    trabajo,
  };
}

function estado() {
  if (flags.has('--json')) { console.log(JSON.stringify(estadoJson(), null, 2)); return; }
  const sessions = S.listSessions(root);
  console.log(`Proyecto: ${fwd(root)}`);
  const sl = spaceLine(); if (sl) console.log(sl);
  const apagadoLinea = lineaApagado(loadConfig(root)); if (apagadoLinea) console.log(apagadoLinea);
  if (!sessions.length) { console.log('Sin actividad registrada del harness en este proyecto.'); return; }
  const s = selected() || sessions[0];
  const view = estadoJson();
  const p = view.trabajo?.progreso;
  if (s.pausa) console.log('En pausa · reanuda desde el chat o con sdd reanudar');
  if (p) {
    console.log(view.trabajo.objetivo);
    console.log(p.hechas + '/' + p.total + ' tareas verificadas · ' + p.estado);
    if (!s.pausa && !view.gate?.bloqueaEdiciones && !view.aprobaciones.pendientes.length) console.log(Engine.instruction(p) || p.faltan.slice(0, 3).join(' · '));
  }
  if (s.danado) { console.log(`Última sesión: ${s.sesion} — estado DAÑADO (ilegible). El próximo evento lo recupera en modo restrictivo (plan por aprobar, sin confirmaciones vigentes).`); return; }
  console.log(`Última sesión: ${s.sesion} (${s.herramienta || '—'}) · actualizada ${String(s.actualizado || '').replace('T', ' ').slice(0, 16)}`);
  if (s.recuperacion) console.log(`Estado recuperado el ${String(s.recuperacion.en).slice(0, 16).replace('T', ' ')}: ${s.recuperacion.motivo} (modo restrictivo)`);
  const problemas = loadConfig(root).problemas || [];
  for (const p of problemas) console.log(`Configuración con problemas: ${p}`);
  console.log(`GATE: ${GATE[s.gate.estado] || s.gate.estado}${s.sdd === 'off' ? ' · orquestador DESACTIVADO en esta conversación ("con sdd" lo reactiva)' : ''}`);
  if (s.mensajeUsuario) console.log(`Tu último mensaje, según el harness: «${s.mensajeUsuario}»${s.gate.via ? ` · aprobado desde ${s.gate.via}` : ''}`);
  const files = s.cambios.filter(f => !f.startsWith('.sdd/'));
  console.log(`Archivos modificados: ${files.length > 5 && !flags.has('--detalle') ? files.length + ' archivos (ver con --detalle)' : files.length ? files.join(', ') : '—'}`);
  if (s.punto) console.log(`Último punto de restauración: ${s.punto.error ? 'no se pudo guardar (ver doctor)' : `${s.punto.id} · deshacer con: sdd-harness.js deshacer`}`);
  const sens = s.sensores;
  const verdict = !sens ? 'sin ejecutar' : sens.estado
    ? `${ETIQUETA[sens.estado]}${sens.motivo ? ` (${sens.motivo})` : ''}${sens.resumen && sens.resumen.length ? ` — ${sens.resumen.map(r => `${SIMBOLO[r.estado] || '•'} ${idControl(r)}`).join(' · ')}` : ''}`
    : `${sens.ok ? 'en verde' : 'con errores'} (formato anterior)`;
  console.log(`Verificación: ${verdict}${s.sucio ? ' · hay cambios sin verificar' : ''}${sens && sens.pausado ? ' · el harness dejó de insistir: sigue pendiente hasta que cambien los archivos o autorices una excepción (sdd-harness.js excepcion)' : ''}`);
  if ((s.excepciones || []).length) console.log(`Excepciones autorizadas: ${s.excepciones.map(e => `${e.control} (${String(e.en).slice(0, 10)})`).join(' · ')}`);
  const lb = validBaseline(root);
  console.log(`Línea base de errores: ${lb.lb ? `commit ${lb.lb.commit.slice(0, 8)} (${String(lb.lb.en).slice(0, 10)})` : lb.motivo}`);
  if (s.subagentes) console.log(`Sub-agentes en el último pedido: ${s.subagentes.lanzados}${s.subagentes.libre ? ' (sin tope: aprobaste más)' : ''}`);
  if (s.aprobaciones.pendientes.length) console.log(`Esperando confirmación en el chat: ${s.aprobaciones.pendientes.map((p, i) => `${i + 1}) ${p.etiqueta || p.clave}`).join(' · ')}`);
  if (s.aprobaciones.aprobadas.length) console.log(`Confirmaciones vigentes (un uso): ${s.aprobaciones.aprobadas.map(p => `${p.etiqueta || p.clave}${p.vence ? ` hasta ${p.vence.slice(11, 16)}` : ''}`).join(' · ')}`);
  if (sessions.length > 1) console.log(`Otras sesiones recientes: ${sessions.slice(1, 4).map(x => `${x.sesion} (${x.danado ? 'estado dañado' : `${x.herramienta || '—'}, GATE ${x.gate.estado}`})`).join(', ')}`);
}

// ---------- doctor: evidencia por cliente ----------
// Niveles: (a) configuración encontrada · (b) hook ejecutable · (c) prueba sintética aprobada · (d) eventos reales del cliente.
// La prueba sintética ejecuta el comando EXACTO registrado en cada cliente con payloads simulados (SDD_DOCTOR=1 y estado
// temporal: no cuenta como evento real). Valida Node en el PATH, las comillas de la ruta, el adaptador y el núcleo;
// NO que el cliente real respete la respuesta. Solo (d) dice que el cliente real invoca los hooks (observado.json).
const ATRIBUCION = 'Listo.\n\nCo-Authored-By: Claude <noreply@anthropic.com>';
const HSO = o => [(o.hookSpecificOutput || {}).permissionDecision, (o.hookSpecificOutput || {}).permissionDecisionReason];
const claudeLike = { pre: 'PreToolUse', entrada: (d, c) => ({ session_id: 'doctor', cwd: d, tool_name: 'Bash', tool_input: { command: c } }), decision: HSO, fin: [['Stop', d => ({ session_id: 'doctor', cwd: d, last_assistant_message: ATRIBUCION })]], termina: o => o.decision === 'block' };
const PRUEBAS = {
  claude: claudeLike,
  codex: claudeLike,
  gemini: { pre: 'BeforeTool', entrada: (d, c) => ({ session_id: 'doctor', cwd: d, tool_name: 'run_shell_command', tool_input: { command: c } }), decision: o => [o.decision, o.reason], fin: [['AfterAgent', d => ({ session_id: 'doctor', cwd: d, prompt_response: ATRIBUCION })]], termina: o => o.decision === 'deny' },
  cursor: { pre: 'beforeShellExecution', entrada: (d, c) => ({ conversation_id: 'doctor', workspace_roots: [d], cwd: d, command: c }), decision: o => [o.permission, o.agent_message],
    fin: [['afterAgentResponse', d => ({ conversation_id: 'doctor', workspace_roots: [d], text: ATRIBUCION })], ['stop', d => ({ conversation_id: 'doctor', workspace_roots: [d], status: 'completed' })]], termina: o => !!o.followup_message },
  copilot: { pre: 'preToolUse', entrada: (d, c) => ({ sessionId: 'doctor', cwd: d, toolName: 'bash', toolArgs: { command: c } }), decision: o => [o.permissionDecision, o.permissionDecisionReason], fin: [['agentStop', d => ({ sessionId: 'doctor', cwd: d, lastAssistantMessage: ATRIBUCION })]], termina: o => o.decision === 'block' },
};
const FIN = { bloquea: 'bloquea al terminar', reintenta: 'pide reintentar al terminar', aviso: 'avisa al terminar' };
const ARCHIVOS = () => [
  ['claude', path.join(HOME, '.claude', 'settings.json')],
  ['codex', path.join(process.env.CODEX_HOME || path.join(HOME, '.codex'), 'hooks.json')],
  ['gemini', path.join(HOME, '.gemini', 'settings.json')],
  ['cursor', path.join(HOME, '.cursor', 'hooks.json')],
  ['copilot', path.join(process.env.COPILOT_HOME || path.join(HOME, '.copilot'), 'hooks', 'sdd-orquestador.json')],
  ['opencode', path.join(HOME, '.config', 'opencode', 'plugins', 'sdd-harness.js')],
];

function findCommand(text, ev) {
  const re = /"command"\s*:\s*"((?:[^"\\]|\\.)*sdd-hook\.js(?:[^"\\]|\\.)*)"/g;
  let m;
  while ((m = re.exec(text))) { const c = JSON.parse(`"${m[1]}"`); if (c.trim().endsWith(` ${ev}`)) return c; }
  return null;
}

/** Proyecto y estado temporales para las pruebas sintéticas (sin puntos de restauración ni variables del host). */
function sandboxDoctor() {
  const dir = fs.mkdtempSync(path.join(require('os').tmpdir(), 'sdd-doctor-'));
  const proj = path.join(dir, 'proyecto');
  fs.mkdirSync(path.join(proj, '.sdd'), { recursive: true });
  fs.writeFileSync(path.join(proj, '.sdd', 'harness.json'), JSON.stringify({ deshacer: { activo: false } }));
  const env = { ...process.env, SDD_HOME: path.join(dir, '.estado'), SDD_DOCTOR: '1' };
  for (const k of ['CLAUDE_PROJECT_DIR', 'GEMINI_PROJECT_DIR', 'GEMINI_SESSION_ID']) delete env[k];
  return { dir, proj, env, fin: () => { try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* temporal */ } } };
}

function ejecutar(cmd, entrada, env) {
  const t0 = Date.now();
  const r = spawnSync(cmd, { shell: true, input: JSON.stringify(entrada), encoding: 'utf8', timeout: 20000, windowsHide: true, env });
  const out = String(r.stdout || '').trim();
  let json = null; try { json = out ? JSON.parse(out) : {}; } catch { json = null; }
  const err = r.error ? r.error.message : r.status === null ? 'sin respuesta (tiempo agotado)' : json === null ? 'la salida no es JSON' : r.status !== 0 && !out ? `terminó con código ${r.status}` : '';
  const why = err && r.stderr ? `: ${String(r.stderr).trim().split('\n')[0]}` : '';
  return { ok: !err, json: json || {}, ms: Date.now() - t0, error: err ? `${err}${why}` : '' };
}

/** (b) y (c) para los clientes con hooks de comando. */
function pruebaComando(id, text, CAP) {
  const p = PRUEBAS[id];
  const mod = CAP.CLIENTES[id].mod;
  if (!findCommand(text, p.pre)) return { ejecutable: false, motivo: `${p.pre} no está registrado` };
  const sb = sandboxDoctor();
  try {
    const run = (ev, entrada) => { const c = findCommand(text, ev); return c ? ejecutar(c, entrada, sb.env) : { ok: false, json: {}, error: `${ev} no está registrado` }; };
    const r1 = run(p.pre, p.entrada(sb.proj, 'gh pr create --title prueba'));
    if (!r1.ok) return { ejecutable: false, motivo: r1.error };
    const deny = p.decision(r1.json)[0] === 'deny';
    const critico = 'rm -r carpeta-de-prueba'; // borrar siempre se confirma, con cualquier configuración
    const r2 = run(p.pre, p.entrada(sb.proj, critico));
    const [d2, why2] = p.decision(r2.json);
    const nativa = mod.capacidades.aprobacion === 'nativa';
    const critica = r2.ok && (nativa ? d2 === 'ask' : d2 === 'deny' && /Requiere confirmación/.test(String(why2 || '')));
    let fin = true;
    if (mod.capacidades.finDeTurno !== 'no') {
      let r3 = null;
      for (const [ev, f] of p.fin) { r3 = run(ev, f(sb.proj)); if (!r3.ok) break; }
      fin = !!(r3 && r3.ok && p.termina(r3.json));
    }
    return { ejecutable: true, ms: r1.ms, sintetica: { ok: deny && critica && fin, deny, critica, fin, critico, aprobacion: mod.capacidades.aprobacion, finDeTurno: mod.capacidades.finDeTurno } };
  } finally { sb.fin(); }
}

// OpenCode: el plugin se carga con Node y un cliente falso (como opencode.test.js), en un proceso aparte.
const OC_PRUEBA = `
const out = { carga: false };
const prompts = [];
const client = { session: { messages: async () => ({ data: [{ info: { role: 'assistant' }, parts: [{ type: 'text', text: ${JSON.stringify(ATRIBUCION)} }] }] }), prompt: async x => { prompts.push(x); } } };
try {
  const { pathToFileURL } = await import('node:url');
  const { SddHarness } = await import(pathToFileURL(process.env.SDD_DOCTOR_PLUGIN).href);
  const d = process.env.SDD_DOCTOR_DIR;
  const h = await SddHarness({ client, directory: d, worktree: d });
  out.carga = !!h && typeof h['tool.execute.before'] === 'function';
  if (out.carga) {
    const rej = async (c, id) => { try { await h['tool.execute.before']({ tool: 'bash', sessionID: 'doctor', callID: id }, { args: { command: c } }); return ''; } catch (e) { return String((e && e.message) || e); } };
    out.deny = await rej('gh pr create --title prueba', '1');
    out.critica = await rej('kubectl apply -f k8s/', '2');
    await h.event({ event: { type: 'session.idle', properties: { sessionID: 'doctor' } } });
    await new Promise(r => setTimeout(r, 100));
    out.fin = prompts.length > 0;
  }
} catch (e) { out.error = String((e && e.message) || e); }
console.log(JSON.stringify(out));`;

function pruebaOpenCode(text) {
  const sb = sandboxDoctor();
  try {
    const file = path.join(sb.dir, 'sdd-harness.mjs');
    fs.writeFileSync(file, text);
    const t0 = Date.now();
    const r = spawnSync(process.execPath, ['--input-type=module', '-e', OC_PRUEBA], { encoding: 'utf8', timeout: 20000, windowsHide: true, env: { ...sb.env, SDD_DOCTOR_PLUGIN: file, SDD_DOCTOR_DIR: sb.proj } });
    let o = null; try { o = JSON.parse(String(r.stdout || '').trim().split('\n').pop()); } catch { o = null; }
    if (!o || !o.carga) return { ejecutable: false, motivo: (o && o.error) || (r.error && r.error.message) || String(r.stderr || '').trim().split('\n')[0] || 'el plugin no cargó' };
    const deny = /\[harness\]/.test(o.deny || ''); const critica = /Requiere confirmación/.test(o.critica || ''); const fin = !!o.fin;
    return { ejecutable: true, ms: Date.now() - t0, sintetica: { ok: deny && critica && fin, deny, critica, fin, critico: 'kubectl apply -f k8s/', aprobacion: 'chat', finDeTurno: 'reintenta' } };
  } finally { sb.fin(); }
}

/** (a) Configuración del cliente: hooks del harness registrados según el contrato del adaptador. */
function configuracion(id, text, CAP) {
  const hooks = CAP.CLIENTES[id].mod.capacidades.hooks;
  if (id === 'opencode') {
    if (!text.includes('SddHarness')) return { nuestro: false, ok: false, registrados: [], faltan: hooks, motivo: 'sin el plugin del harness' };
    const m = /const SDD_HOME = '([^']+)'/.exec(text);
    if (m && !fs.existsSync(path.join(m[1], 'harness', 'src', 'core.js'))) return { nuestro: true, ok: false, registrados: [], faltan: [], motivo: `el plugin apunta a ${m[1]}, donde no está el harness` };
    return { nuestro: true, ok: true, registrados: hooks, faltan: [], motivo: '' };
  }
  if (!text.includes('sdd-hook.js')) return { nuestro: false, ok: false, registrados: [], faltan: hooks, motivo: 'sin hooks del harness' };
  const faltan = hooks.filter(ev => !findCommand(text, ev));
  return { nuestro: true, ok: !faltan.length, registrados: hooks.filter(ev => !faltan.includes(ev)), faltan, motivo: faltan.length ? `faltan ${faltan.join(', ')}` : '' };
}

/** Evidencia por cliente, combinada con las capacidades declaradas (capacidades.js). */
function clientes() {
  const CAP = require(path.join(SRC, 'capacidades'));
  const obs = require(path.join(SRC, 'observado')).read();
  const read = file => { try { return fs.readFileSync(file, 'utf8'); } catch { return null; } };
  return ARCHIVOS().map(([id, file]) => {
    const text = read(file);
    const base = { id, nombre: CAP.CLIENTES[id].nombre, archivo: fwd(file), instalado: text !== null };
    if (text === null) return { ...base, falla: false, evaluacion: CAP.evaluar(id, {}, { observado: obs }) };
    const conf = configuracion(id, text, CAP);
    const prueba = conf.nuestro && !(id === 'opencode' && !conf.ok) ? (id === 'opencode' ? pruebaOpenCode(text) : pruebaComando(id, text, CAP)) : null;
    const evaluacion = CAP.evaluar(id, { configuracion: conf.ok, ejecutable: !!(prueba && prueba.ejecutable), sintetica: prueba && prueba.sintetica }, { observado: obs });
    return { ...base, configuracion: conf, prueba, evaluacion, falla: !conf.ok || !prueba || !prueba.ejecutable || !prueba.sintetica.ok };
  });
}

function imprimirClientes(rows) {
  const ok = b => (b ? '✓' : '✗');
  console.log('Clientes — evidencia: (a) configuración · (b) hook ejecutable · (c) prueba sintética · (d) eventos reales del cliente · (e) limitaciones');
  for (const r of rows) {
    const e = r.evaluacion;
    if (!r.instalado) { console.log(`  · ${r.nombre.padEnd(12)} no instalado`); continue; }
    console.log(`  ${r.falla ? '✗' : '✓'} ${r.nombre.padEnd(12)} ${e.nivelTexto} — ${r.archivo}`);
    const c = r.configuracion;
    console.log(`      (a) ${c.nuestro && c.registrados.length ? `${ok(c.ok)} ${c.registrados.length}/${e.hooks.length} hooks registrados${c.faltan.length ? ` (faltan: ${c.faltan.join(', ')})` : ''}` : `✗ ${c.motivo}`}`);
    const p = r.prueba;
    if (p) console.log(`      (b) ${p.ejecutable ? `✓ ${r.id === 'opencode' ? 'el plugin carga (con Node y un cliente simulado) y' : 'el hook'} responde (${p.ms} ms)` : `✗ ${p.motivo}`}`);
    if (p && p.ejecutable) {
      const s = p.sintetica;
      const partes = [`${ok(s.deny)} bloquea «gh pr create»`, `${ok(s.critica)} ${s.aprobacion === 'nativa' ? 'pide confirmación nativa' : 'pide confirmación en el chat'} para «${s.critico}»`];
      if (FIN[s.finDeTurno]) partes.push(`${ok(s.fin)} ${FIN[s.finDeTurno]}`);
      console.log(`      (c) ${ok(s.ok)} prueba sintética ${s.ok ? 'aprobada' : 'fallida'}: ${partes.join(' · ')}`);
    }
    const vistos = e.observado ? Object.keys(e.observado.eventos) : [];
    console.log(`      (d) ${e.confirmacion ? `✓ ${e.confirmacion} (${vistos.slice(0, 6).join(', ')}${vistos.length > 6 ? '…' : ''})` : `— sin eventos reales todavía: ${p && p.ejecutable ? 'lo anterior es una prueba sintética, no una integración confirmada' : 'integración sin confirmar'}${r.id === 'codex' ? ' (Codex no ejecuta hooks nuevos hasta aprobarlos con /hooks)' : ''}`}`);
    if (e.limitaciones.length) console.log(`      (e) ${e.limitaciones.map(l => `${l.dimension}: ${l.valor}`).join(' · ')}`);
  }
  if (rows.some(r => r.falla)) console.log('  → Hay clientes con hooks que no responden o no pasan la prueba. Ejecuta: node install.js (y revisa que "node" funcione en una terminal nueva).');
  console.log('  Prueba sintética = el comando registrado responde bien a payloads simulados. Solo (d) confirma que el cliente real invoca los hooks; que respete cada respuesta no se comprueba desde el hook. Detalle y respaldo archivo:línea: doctor --json');
}

function doctor() {
  const CAP = require(path.join(SRC, 'capacidades'));
  const O = require(path.join(SRC, 'observado'));
  const rows = clientes();
  const cfg = loadConfig(root);
  const sesiones = S.listSessions(root);
  const danadas = sesiones.filter(s => s.danado).map(s => s.sesion);
  const recuperadas = sesiones.filter(s => s.recuperacion).map(s => ({ sesion: s.sesion, en: s.recuperacion.en, motivo: s.recuperacion.motivo }));
  const ultimoError = O.readError();
  const clave = fs.existsSync(path.join(SDD_HOME, 'clave-aprobaciones'));
  const lb = validBaseline(root);
  const files = changedFiles();
  const steps = plan(root, files.length ? files : guessSample(), cfg);
  const SPR = require(path.join(SRC, 'skills-proyecto'));
  const sp = SPR.descubrir(root, { home: HOME });
  const spChoques = sp.skills.filter(s => s.colision).map(s => s.nombre);
  if (rows.some(r => r.falla)) process.exitCode = 1;
  if (flags.has('--json')) {
    const cliente = r => ({ nombre: r.nombre, archivo: r.archivo, instalado: r.instalado, nivel: r.evaluacion.nivel, nivelTexto: r.evaluacion.nivelTexto, niveles: r.evaluacion.niveles, confirmacion: r.evaluacion.confirmacion, configuracion: r.configuracion || null, prueba: r.prueba || null, observado: r.evaluacion.observado, capacidades: r.evaluacion.capacidades, limitaciones: r.evaluacion.limitaciones, falla: r.falla });
    console.log(JSON.stringify({
      node: process.version, sddHome: fwd(SDD_HOME), aviso: CAP.AVISO,
      clientes: Object.fromEntries(rows.map(r => [r.id, cliente(r)])),
      harness: { claveAprobaciones: clave, ultimoError },
      proyecto: { ruta: fwd(root), modo: cfg.modo || 'normal', apagado: cfg.apagado || false, problemas: cfg.problemas || [], sesiones: { total: sesiones.length, danadas, recuperadas }, lineaBase: lb.lb ? { commit: lb.lb.commit, en: lb.lb.en } : { motivo: lb.motivo }, skills: { total: sp.total, nombres: sp.skills.map(s => s.nombre), colisiones: spChoques, descTokens: sp.descTokens }, sensores: steps.map(s => ({ nombre: s.nombre, modulo: s.modulo, cmd: s.cmd })) },
    }, null, 2));
    return;
  }
  console.log(`Harness SDD · Node ${process.version} · ${fwd(SDD_HOME)}`);
  console.log(`Aviso: ${CAP.AVISO}.\n`);
  imprimirClientes(rows);
  console.log(`\nClave de aprobaciones por chat: ${clave ? 'presente' : 'todavía no creada (se crea con la primera confirmación en el chat)'}`);
  console.log(`Último error interno del hook: ${ultimoError ? `${CAP.fecha(ultimoError.en)} · ${ultimoError.cliente} ${ultimoError.evento} · ${ultimoError.mensaje}` : 'ninguno registrado'}`);
  console.log(`\nProyecto: ${fwd(root)}`);
  const sl = spaceLine(); if (sl) console.log(sl);
  const apagadoDoctor = lineaApagado(cfg); if (apagadoDoctor) console.log(`⚠ ${apagadoDoctor}`);
  console.log(`Modo: ${cfg.modo === 'estricto' ? 'estricto (falla cerrada salvo lecturas; lo no reconocido como seguro pide aprobación)' : 'normal'}`);
  for (const p of cfg.problemas || []) console.log(`✗ Configuración con problemas: ${p}`);
  console.log(`Configuración: GATE ${cfg.gate} · sensores al editar ${cfg.sensores.alEditar ? 'sí' : 'no'} · al terminar: ${cfg.sensores.alTerminar.join(', ') || 'ninguno'} · máx. ${cfg.sensores.maxBloqueos} bloqueos`);
  const { limitFor } = require(path.join(SRC, 'budget'));
  const C = require(path.join(SRC, 'checkpoints'));
  console.log(`Deshacer: ${(cfg.deshacer || {}).activo === false ? 'desactivado' : !C.hasGit() ? '✗ necesita git instalado' : C.isSlow(root) ? '⚠ proyecto grande: ejecuta sdd-harness.js puntos --iniciar' : `punto de restauración antes de cada turno que modifica archivos (máx. ${(cfg.deshacer || {}).maxPuntos || 30}, ${C.list(root).length} guardados)`}`);
  console.log(`Presupuesto: modo ${(cfg.presupuesto || {}).modo || 'normal'} · ${limitFor(cfg) ? `máx. ${limitFor(cfg)} sub-agentes por mensaje` : 'sin tope de sub-agentes'} · salidas largas ${cfg.salida && cfg.salida.compactar ? 'compactadas' : 'completas'}`);
  const projCfg = path.join(root, '.sdd', 'harness.json');
  console.log(`Config. del proyecto: ${fs.existsSync(projCfg) ? fwd(projCfg) : 'no hay (.sdd/harness.json)'}`);
  // Nombre y descripción de cada skill instalada entran en el contexto de todas las sesiones
  const skillsDir = path.join(HOME, '.claude', 'skills');
  try {
    const ns = fs.readdirSync(skillsDir).filter(n => fs.existsSync(path.join(skillsDir, n, 'SKILL.md')));
    let chars = 0;
    for (const n of ns) { const t = fs.readFileSync(path.join(skillsDir, n, 'SKILL.md'), 'utf8'); const m = /^description:\s*(.*)$/m.exec(t); chars += n.length + ((m && m[1]) || '').length + 2; }
    console.log(`Skills instaladas: ${ns.length} · ~${Math.round(chars / 4)} tokens de descripciones en cada sesión (el contenido solo se lee al usarlas). Para no instalar las que no usas: config/skills.json → excluir`);
  } catch { /* sin skills instaladas acá */ }
  // Las que trae el propio proyecto: el agente recibe sus nombres y rutas al iniciar (sin su contenido)
  if (!sp.skills.length) console.log(`Skills del proyecto: ninguna (${SPR.DIRS.join(', ')})`);
  else {
    console.log(`Skills del proyecto: ${sp.total} (${SPR.DIRS.map(d => `${d}: ${sp.skills.filter(s => s.origen === d).length}`).join(', ')}) · ~${sp.descTokens} tokens de descripciones en cada sesión · ${sp.skills.map(s => s.nombre).join(', ')}${sp.omitidas ? ` y ${sp.omitidas} más` : ''}`);
    if (spChoques.length) console.log(`  ⚠ chocan con una skill global (en Claude Code prevalece la global; el harness le indica al agente leer la del proyecto): ${spChoques.join(', ')}. Renombrar la del proyecto evita el choque.`);
  }
  const pf = require(path.join(SRC, 'perfiles')).estado(root);
  if (pf) console.log(`Perfil: ${pf.nombre} ${pf.aplicada}${pf.error ? ` · ✗ ${pf.error}` : pf.pendientes ? ` · ⚠ ${pf.pendientes} cambio(s) respecto del perfil ${pf.disponible}: sdd-harness.js perfil aplicar ${pf.nombre}` : ' · al día'}`);
  console.log(`Sesiones del harness: ${sesiones.length}${danadas.length ? ` · ✗ con estado dañado: ${danadas.join(', ')}` : ''}${recuperadas.length ? ` · recuperadas en modo restrictivo: ${recuperadas.map(x => `${x.sesion} (${CAP.fecha(x.en)}: ${x.motivo})`).join(', ')}` : ''}`);
  console.log(`Línea base de errores: ${lb.lb ? `commit ${lb.lb.commit.slice(0, 8)} (${String(lb.lb.en).slice(0, 10)})` : lb.motivo}`);
  const ctx = require(path.join(SRC, 'memory')).contextStats(root);
  const largos = (ctx.archivos || []).filter(x => x.recortado);
  console.log(`Contexto que se reinyecta: ${ctx.error ? `✗ no se puede leer (${ctx.error})` : `${ctx.chars} de ${ctx.max} caracteres${ctx.recortado ? ' · ⚠ RECORTADO: el agente no recibe todo' : ''}`}${largos.length ? ` · ⚠ ${largos.map(x => `${x.nombre} tiene ${x.lineas} líneas y solo se leen ${x.max}`).join('; ')} (mueve lo terminado a historial.md)` : ''}`);
  // Credenciales de servidores MCP con token: lo que mas falla es registrar el servidor y olvidar la credencial,
  // o al reves. El servidor arranca igual y falla recien al primer uso, callado desde el chat.
  try {
    const creds = require(path.join(SRC, 'credenciales')).list();
    if (creds.length) {
      const malos = creds.filter(c => !c.ok || (c.modo && c.modo !== '600'));
      console.log(`Credenciales MCP: ${creds.map(c => `${c.alias}${c.usuario ? ` (${c.usuario})` : ''}`).join(' \u00b7 ')}${malos.length ? ` \u00b7 \u26a0 revisar: ${malos.map(c => `${c.alias} ${c.ok ? `permisos ${c.modo}` : 'ilegible'}`).join(', ')}` : ''}`);
    }
  } catch { /* sin credenciales no hay nada que decir */ }
  console.log(`\nSensores ${files.length ? `para los ${files.length} archivo(s) modificados` : '(ejemplo con un archivo del proyecto)'}:`);
  if (!steps.length) console.log('  ninguno detectado: configura sensores.comandos en .sdd/harness.json');
  for (const s of steps) console.log(`  • ${s.nombre}${s.modulo !== '.' ? ` [${s.modulo}]` : ''}${s.runner ? ` (${s.runner})` : ''}: ${s.cmd}`);
}

function guessSample() {
  for (const d of ['src', 'app', 'lib', 'cmd', 'internal', 'pkg', '.']) {
    try {
      const f = fs.readdirSync(path.join(root, d)).find(x => /\.(m?[jt]sx?|go|vue)$/.test(x));
      if (f) return [relPosix(root, path.join(root, d, f))];
    } catch { /* no existe */ }
  }
  return [];
}

async function sensores() {
  const files = changedFiles();
  if (!files.length) { console.log('No hay archivos modificados (git status) para verificar.'); return; }
  const cfg = loadConfig(root);
  const pasos = plan(root, files, cfg);
  if (pasos.length) console.log(`Controles detectados: ${pasos.map(p => `${p.nombre}${p.modulo && p.modulo !== '.' ? ` [${p.modulo}]` : ''}${p.runner ? ` (${p.runner})` : ''}`).join(' · ')}`);
  const receipts=require('../harness/src/sensor-receipt');
  const before=receipts.signature(root,files,cfg);
  const run = await runSensors(root, files, cfg);
  receipts.save(root,files,cfg,before,run);
  if (!run.ran) { console.log('No hay sensores aplicables a los archivos modificados: quedan sin verificar. Revisa qué detecta el harness con «sdd-harness.js doctor» o fija el comando en .sdd/harness.json → sensores.comandos.'); process.exitCode = 1; return; }
  console.log(summarize(run, files.length));
  process.exitCode = run.ok ? 0 : 1;
}

async function lineaBase() {
  // Se toma en una copia temporal del último commit: los cambios sin commit no entran ni se tocan
  const ls = spawnSync('git', ['-C', root, 'ls-files'], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  const files = ls.status === 0 ? ls.stdout.split('\n').filter(f => f && CODE_EXT.test(f)) : [];
  const r = await takeBaseline(root, loadConfig(root), files);
  if (!r.ok) { console.log(`No se pudo tomar la línea base: ${r.motivo}`); process.exitCode = 1; return; }
  const entries = Object.entries(r.data.controles);
  console.log(`Línea base del commit ${r.data.commit.slice(0, 8)}: ${entries.length ? entries.map(([k, v]) => `${k} ${v.lineas.length ? `${v.lineas.length} error(es) conocidos` : 'sin errores'}`).join(' · ') : 'no hay chequeos de proyecto completo que registrar'}. Vale mientras no cambie el commit.`);
}

/**
 * Worktrees: una carpeta por tarea, cada una con su rama, compartiendo el historial. «listar» y las vistas previas
 * son de lectura; crear, mezclar y quitar piden confirmación (y la política se la pide al agente).
 */
function worktree() {
  const W = require(path.join(SRC, 'worktree'));
  const sub = positional[1] || 'listar';
  const fw2 = p => String(p).replace(/\\/g, '/');
  try {
    if (sub === 'listar') {
      const ws = W.list(root);
      if (flags.has('--json')) { console.log(JSON.stringify({ v: 1, worktrees: ws.map(w => ({ rama: w.rama, dir: fw2(w.dir), principal: w.principal, existe: w.existe, detached: !!w.detached, sucio: w.sucio.length, sinSubir: w.sinSubir })) }, null, 2)); return; }
      for (const w of ws) {
        const estado = [!w.existe ? 'la carpeta no existe' : null, w.sucio.length ? `${w.sucio.length} sin commitear` : null, w.sinSubir.length ? `${w.sinSubir.length === 1 && w.sinSubir[0].startsWith('(') ? w.sinSubir[0] : `${w.sinSubir.length} commit(s) sin subir`}` : null].filter(Boolean);
        console.log(`${w.principal ? '▸' : '•'} ${w.rama || '(sin rama)'}${w.principal ? ' (principal)' : ''} → ${fw2(w.dir)}${estado.length ? ` · ${estado.join(' · ')}` : ' · limpio'}`);
      }
      if (ws.length === 1) console.log('\nSolo el principal. Crea uno por tarea: sdd-harness.js worktree nuevo <rama>');
      return;
    }
    if (sub === 'nuevo') {
      const r = W.create(root, positional[2], { desde: opt('--desde'), ruta: opt('--ruta') });
      console.log(`Listo: rama «${r.rama}» desde ${r.remoto ? `origin/${r.base}` : r.base} en ${fw2(r.dir)}`);
      if (r.aviso) console.log(`Aviso: ${r.aviso}.`);
      console.log(`Abre tu herramienta de IA en esa carpeta. Lo que tengas en curso acá no se toca, y lo que commitees allá existe al instante para este repositorio.`);
      if (r.memoria) console.log('Ojo: .sdd/memoria/sesion.md está versionado, así que la carpeta nueva nace con la memoria de la rama base y al mezclar puede chocar. Conviene ignorarlo en git (es volátil).');
      return;
    }
    if (sub === 'sincronizar') {
      const r = W.sync(root, { desde: opt('--desde'), confirmar: flags.has('--confirmar') });
      if (r.bloqueado) { console.log(`No se hizo nada: ${r.bloqueado}`); process.exitCode = 1; return; }
      if (r.aviso) console.log(`Aviso: ${r.aviso}.`);
      if (r.nada) { console.log(`«${r.rama}» ya está al día con ${r.ref}.`); return; }
      console.log(`Rama: ${r.rama} · base: ${r.ref}`);
      console.log(`Entran ${r.entran.length} commit(s):\n${r.entran.slice(0, 15).map(c => `  ${c}`).join('\n')}${r.entran.length > 15 ? `\n  … y ${r.entran.length - 15} más` : ''}`);
      if (r.archivos.length) console.log(`Archivos que cambian: ${r.archivos.slice(0, 20).join(', ')}${r.archivos.length > 20 ? ` (+${r.archivos.length - 20})` : ''}`);
      if (r.conflictos === null) console.log('Conflictos: no se pudo prever (tu git no tiene «merge-tree --write-tree»; actualiza a 2.38 o más).');
      else console.log(r.conflictos.length ? `Conflictos previstos en: ${r.conflictos.join(', ')}` : 'Sin conflictos previstos.');
      if (r.mezclado) console.log(`\nMezclado. Tus ${r.tuyos.length} commit(s) siguen arriba; revisa y sube cuando esté listo.`);
      else if (!flags.has('--confirmar')) console.log('\nNada se mezcló todavía. Para hacerlo: worktree sincronizar --confirmar');
      return;
    }
    if (sub === 'cerrar') {
      const r = W.close(root, positional[2], { confirmar: flags.has('--confirmar') });
      if (r.bloqueado) { console.log(`No se quitó: ${r.bloqueado}`); process.exitCode = 1; return; }
      if (r.quitado) { console.log(`Quitado ${fw2(r.worktree.dir)} (la rama «${r.worktree.rama}» sigue existiendo).`); return; }
      console.log(`Se quitaría ${fw2(r.worktree.dir)} (rama «${r.worktree.rama}»).${r.riesgos.length ? ` ⚠ ${r.riesgos.join(' y ')}.` : ''}`);
      console.log(r.riesgos.length ? 'Resuélvelo antes: con cambios sin commitear o sin subir no se quita.' : 'Para quitarlo: worktree cerrar --confirmar');
      return;
    }
    console.log('Uso: worktree listar | nuevo <rama> [--desde <rama base>] [--ruta <carpeta>] | sincronizar [--desde <rama base>] [--confirmar] | cerrar <rama|ruta> [--confirmar]');
    process.exitCode = 2;
  } catch (e) { console.log(`No se pudo: ${e.message}`); process.exitCode = 1; }
}

/** Modelo de trabajo verificable (ver harness/src/trabajo.js). aceptar y descartar los ejecuta solo el usuario. */
async function trabajo() {
  const T = require(path.join(SRC, 'trabajo'));
  const sub = positional[1] || 'estado';
  const id = positional[2];
  const last = selected(['aceptar','descartar'].includes(sub)) || {};
  const sel = { sesion: last.sesion, trabajo: opt('--trabajo') };
  const out = r => { if (r && r.tarea) console.log(`${r.tarea.id}: ${T.ETAREA[r.tarea.estado] || r.tarea.estado}${r.tarea.motivo ? ` — ${r.tarea.motivo}` : ''}`); };
  try {
    if (sub === 'listar') {
      const all = T.list(root);
      if (!all.length) { console.log('No hay trabajos registrados en este proyecto.'); return; }
      for (const e of all) console.log(`${e.id}  ${e.trabajo ? `${(T.ETRABAJO[e.trabajo.estado] || e.trabajo.estado).padEnd(14)} ${e.trabajo.objetivo}` : `no se puede leer (${e.problema})`}${e.sesiones.includes(last.sesion) ? '  ← esta sesión' : e.sesiones.length ? `  (sesión ${e.sesiones.slice(-1)[0]})` : ''}`);
      return;
    }
    if (sub === 'usar') {
      if (!id) { console.log('Uso: trabajo usar <id>   (ids con «trabajo listar»)'); process.exitCode = 2; return; }
      const e = T.use(root, id, { sesion: last.sesion });
      console.log(`Esta sesión trabaja ahora en ${e.id}${e.trabajo ? `: ${e.trabajo.objetivo}` : ''}.`);
      return;
    }
    if (sub === 'estado') {
      const st = T.status(root, sel);
      if (st && st.sinVinculo) { console.log(`Esta sesión no tiene un trabajo propio. Abiertos de otras conversaciones:\n${st.otros.map(o => `  ${o.id}  ${o.objetivo}`).join('\n')}\nPara continuar uno: «trabajo usar <id>» (o --trabajo <id>).`); process.exitCode = 1; return; }
      if (!st) { console.log('No hay un trabajo registrado en este proyecto. El agente lo registra con «trabajo plan» antes de pedir la aprobación.'); return; }
      if (st.problema) { console.log(`El trabajo guardado no se puede usar: ${st.problema}.`); process.exitCode = 1; return; }
      const t = st.trabajo;
      console.log(`Objetivo: ${t.objetivo}\nEstado: ${T.ETRABAJO[st.estado]}${t.congelado ? ` · plan aprobado ${String(t.congelado.en).slice(0, 16).replace('T', ' ')}` : ''}${t.propuesta ? ' · hay un plan nuevo propuesto sin aprobar' : ''}`);
      if (t.alcance) console.log(`Alcance: ${t.alcance}`);
      if (t.nota) console.log(`Aviso: ${t.nota}`);
      for (const r of st.requisitos) {
        console.log(`${r.tecnico ? '✓' : '•'} ${r.id} ${r.texto}`);
        for (const c of r.criterios) console.log(`    ${c.ok ? '✓' : c.manual ? '?' : '✗'} ${c.id} ${c.texto || ''} [${c.control ? `control ${c.control}` : c.comando ? 'comando' : 'manual'}] — ${c.motivo}`);
      }
      for (const x of st.tareas) console.log(`${x.estado === 'verificada' ? '✓' : x.estado === 'bloqueada' ? '⏸' : '•'} ${x.id} ${x.titulo} — ${x.esperaAceptacion?'pendiente de aceptación funcional':T.ETAREA[x.estado]}${x.responsable ? ` (${x.responsable})` : ''}${x.motivo ? `: ${x.motivo}` : ''}${(x.intentos || []).length ? ` · ${x.intentos.length} intento(s)` : ''}`);
      for (const q of st.abiertas || []) console.log(`? ${q.id} ${q.texto}${q.para ? ` → ${q.para}` : ''}${q.donde ? ` [${q.donde}]` : ''}${q.tarea ? ` · bloquea ${q.tarea}` : ''}`);
      if ((t.decisiones || []).length) console.log(`Decisiones: ${t.decisiones.map(d => `${d.texto} (${d.motivo})`).join(' · ')}`);
      if (st.faltan.length) console.log(`\nFalta:\n${st.faltan.map(f => `  - ${f}`).join('\n')}`);
      process.exitCode = st.tecnico ? 0 : 1;
      return;
    }
    if (sub === 'plan') {
      const src = opt('--json') || (opt('--archivo') ? fs.readFileSync(path.resolve(opt('--archivo')), 'utf8') : (id === '-' ? fs.readFileSync(0, 'utf8') : ''));
      if (!src) { console.log('Uso: trabajo plan --json \'{"objetivo":…,"requisitos":[…],"tareas":[{"id":…,"titulo":…,"requisitos":[…],"archivos":["src/…"]}]}\' | --archivo plan.json | - (stdin)'); process.exitCode = 2; return; }
      let raw; try { raw = JSON.parse(src); } catch (e) { console.log(`El plan no es JSON válido: ${e.message}`); process.exitCode = 2; return; }
      if (!sel.sesion && !S.listSessions(root).length) sel.sesion = 'terminal';
      const r = T.setPlan(root, raw, { ...sel, sinBase: opt('--sin-base') });
      if (!r.ok) { console.log(`Plan rechazado:\n${r.errores.map(e => `  - ${e}`).join('\n')}`); process.exitCode = 2; return; }
      for (const aviso of r.avisos || []) console.log('Revisión previa · '+aviso);
      if (sel.sesion === 'terminal') S.updateState(root,sel.sesion,s => {
        s.herramienta = 'terminal';
        s.gate = { estado:'pendiente', conPlan:true, desde:new Date().toISOString() };
        s.objetivo = r.trabajo.objetivo;
      });
      console.log(r.propuesta ? 'El plan aprobado no se modifica: el nuevo quedó como PROPUESTA y se aplicará cuando el usuario lo apruebe (GATE).' : 'Plan registrado. Preséntalo al usuario: su aprobación lo congela.');
      if (opt('--sin-base')) console.log('Quedó registrado que el plan no se apoya en archivos existentes. Díselo al usuario junto al plan: es parte de lo que aprueba.');
      return;
    }
    if (sub === 'iniciar') { out(T.startTask(root, id, { responsable: opt('--responsable'), tomar: flags.has('--tomar'), ...sel })); return; }
    if (sub === 'bloquear') { out(T.blockTask(root, id, motivo, sel)); return; }
    if (sub === 'decision' || sub === 'decisión') { T.addDecision(root, positional[2], motivo, sel); console.log('Decisión registrada.'); return; }
    if (sub === 'preguntas') {
      const st = T.status(root, sel);
      if (!st || st.problema || st.sinVinculo) { console.log(st && st.problema ? `El trabajo guardado no se puede usar: ${st.problema}.` : 'No hay un trabajo registrado en este proyecto.'); process.exitCode = 1; return; }
      const abiertas = st.abiertas || [];
      if (!abiertas.length) console.log('No hay preguntas abiertas.');
      // Listas para copiar: el harness no publica nada en el gestor; eso lo hace el usuario
      for (const q of abiertas) {
        console.log(`\n[${q.id}] ${q.donde ? `en ${q.donde}` : 'sin destino indicado'}${q.para ? ` · etiquetar a ${q.para}` : ''}${q.tarea ? ` · bloquea ${q.tarea}` : ''}`);
        console.log(q.texto);
      }
      const cerradas = (st.preguntas || []).filter(q => q.estado !== 'abierta');
      if (cerradas.length) console.log(`\nCerradas: ${cerradas.map(q => `${q.id} ${T.EPREGUNTA[q.estado]}`).join(' · ')}`);
      process.exitCode = abiertas.length ? 1 : 0;
      return;
    }
    if (sub === 'preguntar') {
      const r = T.addQuestion(root, positional[2], { para: opt('--para'), donde: opt('--donde'), tarea: opt('--tarea'), ...sel });
      console.log(`Pregunta ${r.pregunta.id} registrada${r.tarea ? ` · ${r.tarea.id} queda bloqueada esperando la respuesta` : ''}. Muéstrasela al usuario para que la publique: «trabajo preguntas».`);
      return;
    }
    if (sub === 'responder') {
      if (!id) { console.log('Uso: trabajo responder <id> --respuesta "…"'); process.exitCode = 2; return; }
      const r = T.answerQuestion(root, id, opt('--respuesta'), sel);
      console.log(`Pregunta ${r.pregunta.id} respondida.${r.liberadas.length ? ` Tareas que la esperaban: ${r.liberadas.map(x => x.id).join(', ')} (retomar con «trabajo iniciar <tarea>»).` : ''}`);
      return;
    }
    if (sub === 'descartar-pregunta') {
      if (!id) { console.log('Uso: trabajo descartar-pregunta <id> --motivo "…"'); process.exitCode = 2; return; }
      console.log(`Pregunta ${T.dropQuestion(root, id, motivo, sel).pregunta.id} descartada.`);
      return;
    }
    if (sub === 'verificar') {
      if (!id) { console.log('Uso: trabajo verificar <tarea>'); process.exitCode = 2; return; }
      const r = await T.verifyTask(root, id, { cfg: loadConfig(root), ...sel, excepciones: last.excepciones || [], cambios: last.cambios || [] });
      for (const c of r.controles) console.log(`${SIMBOLO[c.estado] || '•'} ${c.nombre}${c.modulo && c.modulo !== '.' ? ` [${c.modulo}]` : ''}: ${ETIQUETA[c.estado]}${c.motivo ? ` (${c.motivo})` : ''}`);
      if (!r.controles.length) console.log(`• ${ETIQUETA[r.resultado.estado]}: ${r.resultado.motivo}`);
      out(r);
      if (r.sinProgreso) console.log('La tarea quedó bloqueada por falta de progreso: continúa las tareas independientes y revisa el diagnóstico.');
      process.exitCode = verificadoEstado(r.resultado.estado) ? 0 : 1;
      return;
    }
    if (sub === 'aceptar') { T.accept(root, { motivo, ...sel }); console.log('Trabajo aceptado por el usuario (aceptación funcional).'); return; }
    if (sub === 'cerrar') { T.close(root, sel); console.log('Trabajo cerrado.'); return; }
    if (sub === 'descartar') { T.close(root, { descartar: true, ...sel }); console.log('Trabajo descartado.'); return; }
    console.log('Uso: trabajo [estado] | listar | usar <id> | (cualquiera con --trabajo <id>) | plan --json … [--sin-base "motivo"] | iniciar <tarea> [--responsable x] | bloquear <tarea> --motivo … | verificar <tarea> | decision "texto" --motivo … | preguntas | preguntar "¿…?" --para quién --donde AB#1234 [--tarea T-01] | responder <id> --respuesta … | descartar-pregunta <id> --motivo … | cerrar · (solo el usuario) aceptar [--motivo …] | descartar');
    process.exitCode = 2;
  } catch (e) { console.log(`No se pudo: ${e.message}`); process.exitCode = 1; }
}
const verificadoEstado = e => e === 'aprobado' || e === 'excepcion';

function excepcion() {
  const last = selected(true);
  if (!last || !last.sensores || !last.sensores.huella) { console.log('No hay una verificación registrada en este proyecto.'); return; }
  const pend = V.pendingControls(last.sensores);
  if (!pend.length) { console.log('La última verificación no tiene controles pendientes.'); return; }
  const wanted = positional.slice(1).length ? positional.slice(1) : pend;
  const unknown = wanted.filter(c => !pend.includes(c));
  if (unknown.length) { console.log(`No están pendientes: ${unknown.join(', ')}. Pendientes: ${pend.join(', ')}`); process.exitCode = 1; return; }
  if (!motivo) { console.log(`Indica el motivo: sdd-harness.js excepcion ${wanted.join(' ')} --motivo "por qué se acepta"`); process.exitCode = 1; return; }
  let ok = false;
  S.updateState(root, last.sesion, s => { ok = V.addExceptions(s, wanted, s.sensores.huella, `autorizada por el usuario en la terminal: ${motivo}`); });
  S.log(root, { herramienta: 'terminal', evento: 'excepción', decision: 'autorizada', detalle: wanted.join(', ') });
  console.log(`Excepción registrada para ${wanted.join(', ')}: vale solo para el contenido actual (si los archivos cambian, deja de valer).${ok ? ' La verificación queda aprobada con excepción.' : ' Aún quedan controles pendientes.'}`);
}

/** Eventos estructurados: filtrar por sesión, o reconstruir la cadena de decisiones de uno (sin volver a ejecutar nada). */
function eventos() {
  const EV = require(path.join(SRC, 'eventos'));
  const id = opt('--explicar');
  if (id) {
    const r = EV.explain(root, id);
    if (!r) { console.log(`No hay un evento ${id} en este proyecto.`); process.exitCode = 1; return; }
    if (flags.has('--json')) { console.log(JSON.stringify(r, null, 2)); return; }
    console.log(`Cadena de decisiones del evento ${id} (sesión ${r.evento.sesion || '—'}):`);
    for (const e of r.cadena) console.log(`${e.id === id ? '▶' : ' '} ${EV.format(e)}${e.politica ? `\n      política: ${e.politica}` : ''}${e.verificacion ? `\n      verificación: ${e.verificacion.estado}` : ''}${e.terminacion ? `\n      terminación: ${e.terminacion.motivo}` : ''}`);
    return;
  }
  const list = EV.read(root, { sesion: opt('--sesion') || null, limit: Number(positional[1]) || 40 });
  if (flags.has('--json')) { console.log(JSON.stringify(list, null, 2)); return; }
  console.log(list.length ? list.map(EV.format).join('\n') : 'Sin eventos del harness en este proyecto.');
}

function registro() {
  const n = Number(arg) || 40;
  const lines = S.readLog(root, n);
  console.log(lines.length ? lines.join('\n') : 'Sin registro del harness en este proyecto.');
}

function aprobar() {
  const last = selected(true);
  if (last && opt('--trabajo') && T4.load(root, { sesion: last.sesion }).id !== opt('--trabajo')) throw Error('El trabajo no pertenece a la sesión seleccionada.');
  if (!last) { console.log('No hay sesiones del harness en este proyecto.'); return; }
  const frozen = T4.freeze(root, { sesion:last.sesion, via:'terminal', trabajo:opt('--trabajo') });
  if (frozen) {
    S.log(root, { sesion:last.sesion, herramienta:'terminal', evento:'trabajo', decision:'congelado' });
    console.log('El plan registrado del trabajo quedó congelado.');
  }
  S.updateState(root, last.sesion, st => { st.gate = { estado: 'aprobado', desde: new Date().toISOString(), via:'terminal' }; });
  S.log(root, { herramienta: 'terminal', evento: 'gate', decision: 'aprobado', detalle: 'aprobado manualmente por el usuario' });
  console.log(`Plan aprobado para la sesión ${last.sesion} (${last.herramienta || '—'}). Pídele al agente que continúe.`);
}

function space() {
  const W = require(path.join(SRC, 'workspace'));
  const C = require(path.join(SRC, 'checkpoints'));
  const ws = W.load(root, { fresh: true });
  return { W, C, ws, us: C.units(ws), name: d => (path.resolve(d) === path.resolve(root) ? path.basename(root) : relPosix(root, d)) };
}

function workspace() {
  const { W, ws } = space();
  const extra = ws.carpetas.slice(1);
  console.log(`Espacio de trabajo: ${fwd(root)}${ws.fuentes.length ? ` (definido en ${ws.fuentes.join(', ')})` : ''}`);
  if (!ws.proyectos.length) console.log('  sin proyectos detectados.');
  for (const p of ws.proyectos) console.log(`  • ${p.nombre.padEnd(22)} ${(p.rel === '.' ? '(raíz)' : p.rel.startsWith('..') ? fwd(p.ruta) : p.rel).padEnd(28)} ${p.stack.join(', ') || '—'}${p.memoria ? ' · memoria' : ''}${p.git ? ' · git' : ''}${p.config ? ' · reglas propias' : ''}`);
  if (ws.espacio) console.log(`Memoria del espacio: ${fwd(require(path.join(SRC, 'memdir')).dir(ws.espacio))}`);
  if (!W.isMulti(ws)) { console.log('\nUn solo proyecto: el harness trabaja como siempre.'); return; }
  if (!extra.length) { console.log('\nTodos los proyectos están dentro de la carpeta abierta: la IA ya puede buscar en todos y no hay nada que configurar.'); return; }
  // Carpetas fuera de la raíz (workspace multi-raíz): la herramienta necesita acceso explícito
  const dirs = extra.map(fwd);
  const claudeFile = path.join(root, '.claude', 'settings.local.json');
  const codexFile = path.join(root, '.codex', 'config.toml');
  const START = '# >>> sdd-orquestador: carpetas del espacio de trabajo'; const END = '# <<< sdd-orquestador';
  const codexBlock = [START, '[sandbox_workspace_write]', `writable_roots = [${dirs.map(d => JSON.stringify(d)).join(', ')}]`, END].join('\n');
  console.log(`\nCarpetas fuera de la raíz (${dirs.length}): ${dirs.join(', ')}`);
  console.log(`  Claude Code → ${fwd(claudeFile)}: permissions.additionalDirectories`);
  console.log(`  Codex       → ${fwd(codexFile)}: [sandbox_workspace_write] writable_roots`);
  console.log('  Copilot y Cursor ya trabajan con todas las carpetas del workspace. Gemini CLI: ábrelo con --include-directories ' + dirs.join(','));
  if (!flags.has('--aplicar')) { console.log(`\nPara aplicarlo: node "${fwd(path.join(SDD_HOME, 'bin', 'sdd-harness.js'))}" workspace --aplicar   (después reinicia la herramienta)`); return; }
  let cj = {};
  try { cj = JSON.parse(fs.readFileSync(claudeFile, 'utf8')); } catch (e) { if (fs.existsSync(claudeFile)) { console.log(`✗ ${fwd(claudeFile)} no es JSON válido; no se modificó.`); cj = null; } }
  if (cj) {
    cj.permissions = cj.permissions || {};
    cj.permissions.additionalDirectories = [...new Set([...(cj.permissions.additionalDirectories || []), ...dirs])];
    fs.mkdirSync(path.dirname(claudeFile), { recursive: true });
    fs.writeFileSync(claudeFile, JSON.stringify(cj, null, 2) + '\n');
    console.log(`✓ Claude Code: ${fwd(claudeFile)}`);
  }
  let toml = ''; try { toml = fs.readFileSync(codexFile, 'utf8'); } catch { /* no existe */ }
  const re = new RegExp(`${START.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}[\\s\\S]*?${END}`);
  if (re.test(toml)) toml = toml.replace(re, codexBlock);
  else if (/^\s*\[sandbox_workspace_write\]/m.test(toml)) { console.log(`⚠ Codex: ${fwd(codexFile)} ya tiene [sandbox_workspace_write]; agrega a mano: writable_roots = [${dirs.map(d => JSON.stringify(d)).join(', ')}]`); toml = null; }
  else toml = `${toml}${toml && !toml.endsWith('\n') ? '\n' : ''}${toml ? '\n' : ''}${codexBlock}\n`;
  if (toml !== null) { fs.mkdirSync(path.dirname(codexFile), { recursive: true }); fs.writeFileSync(codexFile, toml); console.log(`✓ Codex: ${fwd(codexFile)}`); }
  console.log('Reinicia la herramienta para que tome las carpetas nuevas. Son rutas de tu equipo: no las subas al repo (agrega .claude/settings.local.json y .codex/config.toml a tu .gitignore si no lo están).');
}

function puntos() {
  const { C, us, name } = space();
  if (!C.hasGit()) { console.log('Los puntos de restauración necesitan git instalado.'); return; }
  if (flags.has('--iniciar')) {
    console.log(`Guardando el primer punto de restauración de ${us.length} repo(s)/carpeta(s) (en proyectos grandes puede tardar un poco)...`);
    const r = C.snapshotUnits(us.map(u => u), 'punto inicial (terminal)', { budgetMs: 600000, max: (loadConfig(root).deshacer || {}).maxPuntos || 30 });
    console.log(r.hechos.length === us.length ? '✓ Listo: desde ahora los puntos de cada turno son rápidos.' : `⚠ Se guardaron ${r.hechos.length} de ${us.length}. ¿git instalado?`);
    return;
  }
  const slow = us.filter(u => C.isSlow(u.dir));
  if (slow.length) console.log(`⚠ ${slow.map(u => name(u.dir)).join(', ')}: muy grande para guardar el primer punto dentro de un hook. Ejecuta: sdd-harness.js puntos --iniciar\n`);
  const all = C.turns(us);
  if (!all.length) { console.log(`Sin puntos de restauración en ${fwd(root)} todavía (se guarda uno antes de cada turno en que la IA modifica archivos).`); return; }
  console.log(`Puntos de restauración de ${fwd(root)} (el 1 es el más reciente):`);
  all.forEach((t, i) => console.log(`  ${String(i + 1).padStart(2)}. ${t.fecha}  ${t.etiqueta}${us.length > 1 ? `  · ${t.repos.map(name).join(', ')}` : ''}   [${t.id}]`));
  console.log('\nVer qué volvería atrás: sdd-harness.js deshacer [número]   ·   aplicarlo: agrega --confirmar');
}

/** Deshacer solo lo que hizo la IA en los archivos de una tarea (--tarea T-xx) o en rutas (--solo a,b), conservando lo manual. */
async function deshacerSelectivo({ C, us, name }) {
  const multi = us.length > 1;
  const pre = d => (multi ? `${name(d)}/` : '');
  const sel = { rutas: [], desde: null, id: arg || null };
  let que;
  if (opt('--tarea')) {
    const T = require(path.join(SRC, 'trabajo'));
    const last = S.listSessions(root).find(s => !s.danado) || {};
    const w = T.load(root, { sesion: last.sesion, trabajo: opt('--trabajo') });
    const x = w.trabajo && (w.trabajo.tareas || []).find(t => t.id === opt('--tarea'));
    if (!x) { console.log(`No hay nada que deshacer: no existe la tarea ${opt('--tarea')} en el trabajo actual (ver: ${BIN} trabajo listar).`); process.exitCode = 1; return; }
    if (!x.archivos.length) { console.log(`No hay nada que deshacer: ${x.id} no declara archivos. Usa --solo <rutas>.`); process.exitCode = 1; return; }
    sel.rutas = x.archivos.map(f => path.resolve(root, f));
    if (x.iniciada && !arg) sel.desde = C.idAt(x.iniciada);
    que = `lo que hizo la IA en ${x.id} (${x.archivos.join(', ')})${sel.desde ? ' desde que empezó' : ''}`;
  }
  if (opt('--solo')) { sel.rutas = [...sel.rutas, ...String(opt('--solo')).split(',').map(r => r.trim()).filter(Boolean)]; que = que || `lo que hizo la IA en ${sel.rutas.join(', ')}`; }
  if (opt('--desde')) sel.desde = String(opt('--desde'));
  const base = process.cwd();
  const pv = C.planSelective(us, sel, base);
  if (pv.error) { console.log(`No hay nada que deshacer: ${pv.error}`); return; }
  const lineas = r => [
    ...r.cambios.map(c => `  ${{ restaurar: '↺', recuperar: '↺', quitar: '✗', fusionar: '⇄' }[c.accion]} ${pre(r.dir)}${c.archivo}${{ recuperar: ' (se recupera: la IA lo borró)', quitar: ' (se quita: lo creó la IA)', fusionar: ' (se quita lo de la IA; tus cambios se conservan)' }[c.accion] || ''}`),
    ...r.conflictos.map(c => `  ! ${pre(r.dir)}${c.archivo}: no se toca (${c.motivo})`)];
  console.log(`Deshacer ${que || 'lo que hizo la IA'} (${pv.turnos} turno(s) revisados):`);
  const show = pv.repos.flatMap(lineas);
  if (!pv.repos.some(r => r.cambios.length)) { console.log(show.length ? show.join('\n') : '  sin cambios de la IA que quitar.'); return; }
  console.log(show.slice(0, 60).join('\n') + (show.length > 60 ? `\n  … y ${show.length - 60} más` : ''));
  console.log('Solo se quitan los cambios de la IA; lo que editaste a mano después se conserva. Antes de aplicar se guarda el estado actual para poder rehacer.');
  if (!flags.has('--confirmar') && !(await confirmarEnTerminal('\n¿Aplicar? (s/N) '))) {
    console.log(`\nNo se aplicó. Para aplicarlo: repite el comando con --confirmar`);
    return;
  }
  const r = C.restoreSelective(us, sel, base);
  if (r.error) { console.log(`No se deshizo nada: ${r.error}`); process.exitCode = 1; return; }
  const n = r.repos.reduce((k, x) => k + x.aplicados.length, 0); const nc = r.repos.reduce((k, x) => k + x.conflictos.length, 0);
  S.log(root, { herramienta: 'terminal', evento: 'deshacer', decision: 'aplicado', detalle: `selectivo: ${n} archivo(s), ${nc} sin tocar${opt('--tarea') ? ` (tarea ${opt('--tarea')})` : ''}` });
  console.log(`✓ ${n} archivo(s) sin los cambios de la IA${nc ? `; ${nc} sin tocar (revísalos a mano)` : ''}.`);
  if (r.rehacer) console.log(`Para rehacer: ${BIN} deshacer ${r.rehacer} --confirmar`);
}

async function deshacer() {
  if (opt('--tarea') || opt('--solo')) return deshacerSelectivo(space());
  const { C, us, name } = space();
  const ref = arg;
  const multi = us.length > 1;
  const pre = r => (multi ? `${name(r.dir)}/` : '');
  if (!flags.has('--confirmar')) {
    const pv = C.planUnits(us, ref);
    if (pv.error) { console.log(`No hay nada que deshacer: ${pv.error}`); return; }
    console.log(`Volver al punto ${pv.punto.fecha} (${pv.punto.etiqueta}):`);
    const show = pv.repos.flatMap(r => [...r.restaurar.map(x => `  ↺ ${pre(r)}${x.archivo}${x.estado === 'borrado' ? ' (se recupera: fue borrado)' : ''}`), ...r.quitar.map(f => `  ✗ ${pre(r)}${f} (se quita: se creó después)`)]);
    if (!show.length) { console.log('  sin diferencias.'); return; }
    console.log(show.slice(0, 60).join('\n') + (show.length > 60 ? `\n  … y ${show.length - 60} más` : ''));
    console.log('Antes de aplicar se guarda el estado actual, así que también se puede rehacer. Los secretos (.env, claves) y lo ignorado por .gitignore no se tocan.');
    if (!(await confirmarEnTerminal('\n¿Volver a ese punto? (s/N) '))) {
      console.log(`\nNo se aplicó. Para aplicarlo: ${BIN} deshacer${ref ? ` ${ref}` : ''} --confirmar`);
      return;
    }
  }
  const r = C.restoreUnits(us, ref);
  if (r.error) { console.log(`No se deshizo nada: ${r.error}`); process.exitCode = 1; return; }
  const nr = r.repos.reduce((n, x) => n + x.restaurar.length, 0); const nq = r.repos.reduce((n, x) => n + (x.quitados || []).length, 0);
  S.log(root, { herramienta: 'terminal', evento: 'deshacer', decision: 'aplicado', detalle: `vuelta a ${r.punto.id} (${nr} restaurados, ${nq} quitados, ${r.repos.length} repo(s))` });
  console.log(`✓ Archivos como en ${r.punto.fecha}: ${nr} restaurado(s), ${nq} quitado(s)${multi ? ` en ${r.repos.map(x => name(x.dir)).join(', ')}` : ''}.`);
  if (r.rehacer) console.log(`Para rehacer: sdd-harness.js deshacer ${r.rehacer} --confirmar`);
}

async function perfil() {
  const P = require(path.join(SRC, 'perfiles'));
  const sub = String(arg || 'listar').toLowerCase();
  const nombre = positional[2];
  const bin = BIN;
  if (sub === 'listar') {
    const ps = P.listar();
    if (!ps.length) { console.log(`No hay perfiles en ${fwd(P.DIR)}.`); return; }
    console.log(`Perfiles (${fwd(P.DIR)}):`);
    for (const p of ps) console.log(`  • ${p.nombre} ${p.version}  ${p.descripcion}`);
    const e = P.estado(root);
    if (e) console.log(`\nEste proyecto tiene aplicado ${e.nombre} ${e.aplicada}${e.error ? ` (✗ ${e.error})` : e.pendientes ? ` · ${e.pendientes} cambio(s) pendientes respecto de la ${e.disponible}` : ' · al día'}.`);
    console.log(`\nVista previa: ${bin} perfil aplicar <nombre>   ·   aplicarlo: agrega --confirmar`);
    return;
  }
  if (sub !== 'aplicar' || !nombre) { console.error('Uso: sdd-harness.js perfil [listar] | perfil aplicar <nombre> [--ruta <proyecto>] [--confirmar] [--forzar]'); process.exitCode = 1; return; }
  const confirma = flags.has('--confirmar');
  let pl;
  try { pl = confirma ? P.aplicar(root, nombre, { forzar: flags.has('--forzar') }) : P.planificar(root, nombre); } catch (e) { console.log(`✗ ${e.message}`); process.exitCode = 1; return; }
  const ICON = { crear: '+', reemplazar: '↻', igual: '=', semilla: '·' };
  console.log(`Perfil ${pl.perfil.nombre} ${pl.perfil.version} → ${fwd(pl.root)}${pl.previo ? ` (aplicado antes: ${pl.previo.version})` : ''}`);
  if (pl.coincide === false) console.log(`⚠ Este proyecto no parece el del perfil: ${pl.perfil.detectar.archivo} no contiene ${pl.perfil.detectar.contiene || 'lo esperado'}.`);
  const vis = pl.archivos.filter(a => a.accion !== 'igual');
  for (const a of vis) console.log(`  ${ICON[a.accion]} ${a.rel}${a.accion === 'crear' ? ' (nuevo)' : a.accion === 'semilla' ? ' (ya existe: es del equipo y no se toca)' : ''}${a.sinCommitear ? '  ⚠ con cambios sin commitear' : ''}`);
  const iguales = pl.archivos.length - vis.length;
  if (iguales) console.log(`  = ${iguales} archivo(s) ya iguales al perfil`);
  const c = pl.config;
  console.log(`  ${c.accion === 'invalida' ? '✗' : c.accion === 'igual' ? '=' : c.accion === 'crear' ? '+' : '↻'} .sdd/harness.json${c.accion === 'invalida' ? ': JSON inválido, no se toca' : c.accion === 'igual' ? ' ya incluye el perfil' : ` (${c.accion === 'crear' ? 'nuevo' : 'se mezcla'}: ${c.claves.filter(k => !k.startsWith('_')).join(', ') || 'marca del perfil'}${c.accion === 'crear' ? '' : '; tus listas, reglas y demás claves se conservan'})`}`);
  if (pl.obsoletos.length) {
    console.log('\nEl perfil deja obsoleto (no se borra: quítalo tú en una PR):');
    for (const o of pl.obsoletos) console.log(`  ✗ ${o.ruta}${o.motivo ? ` — ${o.motivo}` : ''}`);
  }
  if (!confirma) {
    if (!P.pendientes(pl)) { console.log('\nEl proyecto ya está al día con el perfil.'); return; }
    console.log('Los archivos reemplazados quedan en git: revísalos con git diff y commitéalos como cualquier cambio.');
    // En la terminal del usuario se pregunta aquí mismo; la IA (sin terminal interactiva) sigue necesitando --confirmar
    if (!(await confirmarEnTerminal(`\n¿Aplicar el perfil ${nombre}? (s/N) `))) {
      console.log(`\nNo se aplicó. Para aplicarlo: ${bin} perfil aplicar ${nombre}${opt('--ruta') ? ` --ruta "${fwd(pl.root)}"` : ''} --confirmar`);
      return;
    }
    try { pl = P.aplicar(root, nombre, { forzar: flags.has('--forzar') }); } catch (e) { console.log(`✗ ${e.message}`); process.exitCode = 1; return; }
  }
  if (pl.error) { console.log(`\n✗ No se aplicó nada: ${pl.error}`); process.exitCode = 1; return; }
  S.log(root, { herramienta: 'terminal', evento: 'perfil', decision: 'aplicado', detalle: `${nombre} ${pl.perfil.version}: ${pl.escritos.length} archivo(s)` });
  console.log(pl.escritos.length ? `\n✓ Perfil aplicado: ${pl.escritos.length} archivo(s) escritos. Revisa con git diff, commitea y abre una sesión nueva de tu IA para que tome skills, agentes y CLAUDE.md.` : '\nEl proyecto ya estaba al día con el perfil.');
}

// ---------- apagar / encender: interruptor del harness en este proyecto ----------
// Solo lo ejecuta el usuario desde su terminal (el hook y las reglas nativas se lo niegan al agente). El interruptor queda
// en el estado del harness, fuera del repo (ver harness/src/apagado.js).
function apagar() {
  const Ap = require(path.join(SRC, 'apagado'));
  const nivel = flags.has('--todo') ? 'todo' : 'flujo';
  const ruta = arg ? ` "${fwd(root)}"` : '';
  const actual = loadConfig(root);
  console.log(`Proyecto: ${fwd(root)}`);
  if (actual.apagado === nivel && actual.apagadoOrigen === 'local') { console.log(`El harness ya está apagado en este proyecto (${nivel === 'todo' ? 'por completo' : 'flujo'}). Para volver: ${BIN} encender${ruta}`); return; }
  if (nivel === 'todo' && !flags.has('--confirmar')) {
    console.log('\nVista previa: apagar el harness POR COMPLETO en este proyecto.');
    console.log('  Se apaga todo lo que hace el harness: GATE, sensores, permisos por código, bloqueo de secretos, confirmación de git, puntos de restauración y memoria al iniciar la sesión.');
    console.log('  Queda lo que pida la propia herramienta de IA con sus permisos nativos.');
    console.log(`\nPara aplicarlo: ${BIN} apagar${ruta} --todo --confirmar`);
    console.log(`Si solo quieres trabajar sin plan ni sensores y conservar git, secretos y permisos: ${BIN} apagar${ruta}`);
    return;
  }
  try { Ap.apagar(root, nivel); } catch (e) { console.log(`✗ No se pudo guardar el interruptor (${e.code || e.message})`); process.exitCode = 1; return; }
  S.log(root, { herramienta: 'terminal', evento: 'interruptor', decision: `apagado (${nivel})`, detalle: 'sdd-harness apagar' });
  if (nivel === 'todo') {
    console.log('\n✓ Harness APAGADO por completo: no decide nada en este proyecto.');
    console.log('  Rige desde ya. La IA recibe el aviso al iniciar su próxima sesión; en la abierta, escribe «sin sdd» si hace falta.');
  } else {
    console.log('\n✓ Harness APAGADO (flujo): sin GATE, sin sensores y sin tope de sub-agentes; la IA trabaja como asistente normal.');
    console.log('  Siguen activos: confirmación de commit y de git, bloqueo de secretos, permisos y puntos de restauración.');
    console.log('  Rige desde ya; la IA recibe el aviso en su próximo mensaje.');
  }
  if (actual.apagado && actual.apagadoOrigen === 'configuración') console.log(`  Nota: la configuración ya lo apagaba (${actual.apagado}); el interruptor local manda sobre ella.`);
  console.log(`  Para volver: ${BIN} encender${ruta}`);
}

function encender() {
  const Ap = require(path.join(SRC, 'apagado'));
  const ruta = arg ? ` "${fwd(root)}"` : '';
  console.log(`Proyecto: ${fwd(root)}`);
  let habia;
  try { habia = Ap.encender(root); } catch (e) { console.log(`✗ No se pudo quitar el interruptor (${e.code || e.message})`); process.exitCode = 1; return; }
  if (habia) S.log(root, { herramienta: 'terminal', evento: 'interruptor', decision: 'encendido', detalle: 'sdd-harness encender' });
  const cfg = loadConfig(root);
  if (cfg.apagado) {
    console.log(`${habia ? 'Quité el interruptor local, pero el' : 'El'} proyecto sigue apagado (${cfg.apagado}) por la clave «apagado» de la configuración (.sdd/harness.json o la global). Quítala ahí para encenderlo.`);
    process.exitCode = 1;
    return;
  }
  console.log(habia ? '✓ Harness ENCENDIDO: vuelven el GATE, los sensores y las protecciones por código. La IA recibe el aviso en su próximo mensaje.' : 'El harness ya estaba encendido en este proyecto.');
}

function consumo() {
  const { sessionUsage } = require(path.join(SRC, 'usage'));
  const last = S.listSessions(root).find(x => x.consumo);
  if (!last) { console.log('Sin datos de consumo todavía (se registran al terminar cada turno en Claude Code).'); return; }
  const u = sessionUsage(last.consumo.transcript) || last.consumo;
  const n = x => Math.round(x).toLocaleString('es-CL');
  const tot = p => p.entrada + p.cacheEscritura + p.cacheLectura + p.salida;
  const p = u.principal; const s = u.subagentes;
  console.log(`Sesión ${last.sesion} (${last.herramienta || '—'})`);
  console.log(`\nConversación principal: ${n(tot(p))} tokens en ${p.mensajes} respuestas`);
  console.log(`  · leídos de caché (baratos, ~10% del precio): ${n(p.cacheLectura)} (${tot(p) ? Math.round(100 * p.cacheLectura / tot(p)) : 0}%)`);
  console.log(`  · escritos en caché: ${n(p.cacheEscritura)} · entrada sin caché: ${n(p.entrada)} · salida (lo que escribe la IA): ${n(p.salida)}`);
  if (s.agentes) console.log(`Sub-agentes (${s.agentes}): ${n(tot(s))} tokens (caché ${n(s.cacheLectura)}, salida ${n(s.salida)})`);
  const per = Object.entries(u.porHerramienta || {}).sort((a, b) => b[1] - a[1]).slice(0, 6);
  if (per.length) console.log(`\nResultados de herramientas que entraron al contexto (aprox.): ${per.map(([k, v]) => `${k} ${n(v)}`).join(' · ')}`);
  if ((u.mayores || []).length) {
    console.log('Los más pesados:');
    for (const t of u.mayores) console.log(`  ${String(n(t.tokens)).padStart(8)}  ${t.nombre}${t.detalle ? `: ${t.detalle}` : ''}`);
  }
  console.log('\nCada respuesta vuelve a procesar todo el historial: si la mayoría es caché, el costo real es bajo; si crecen "entrada" o los sub-agentes, conviene /clear entre tareas y flujos más livianos.');
}

function reglas() {
  const { compile, scanFile } = require(path.join(SRC, 'project-rules'));
  const raw = loadConfig(root).reglas;
  const rules = compile(raw);
  if (!rules.length) { console.log('No hay reglas propias. Agrégalas en .sdd/harness.json → "reglas" (ver README, sección Configuración).'); return; }
  const SKIP = new Set(['node_modules', '.git', 'dist', 'build', '.angular', 'coverage', '.next', 'vendor', 'target', '.sdd']);
  const hits = [];
  const walk = d => {
    let es; try { es = fs.readdirSync(d, { withFileTypes: true }); } catch { return; }
    for (const e of es) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) { if (!SKIP.has(e.name)) walk(p); continue; }
      const rel = relPosix(root, p);
      const rs = rules.filter(r => r.files.some(re => re.test(rel)) && !r.except.some(re => re.test(rel)));
      if (!rs.length) continue;
      let text; try { if (fs.statSync(p).size > 2e6) continue; text = fs.readFileSync(p, 'utf8'); } catch { continue; }
      for (const h of scanFile(root, rel, text, raw)) hits.push(`${rel}${h.linea ? `:${h.linea}` : ''}  [${h.regla}]  ${h.texto.slice(0, 100)}`);
    }
  };
  walk(root);
  console.log(hits.length ? `${hits.length} coincidencia(s) con las reglas (${rules.map(r => r.nombre).join(', ')}):\n${hits.slice(0, 200).join('\n')}` : `Sin violaciones de ${rules.length} regla(s).`);
  process.exitCode = hits.length ? 1 : 0;
}

/**
 * Credenciales de servidores MCP que se autentican con token. El valor nunca se imprime ni se registra: se pide
 * por teclado SIN eco, se codifica y se guarda en ~/.sdd-orquestador/credenciales con permisos 0600.
 * El lanzador (bin/sdd-mcp.js) es quien se la entrega al servidor, para que no quede copiada en la configuracion
 * de cada herramienta donde el servidor esta registrado.
 */
async function credencial() {
  const C = require(path.join(SRC, 'credenciales'));
  const sub = positional[1];
  if (sub === 'listar') {
    const filas = C.list();
    if (!filas.length) { console.log(`No hay credenciales registradas. Carpeta: ${C.DIR()}`); return; }
    console.log(`Credenciales en ${C.DIR()}:`);
    for (const f of filas) console.log(`  ${f.ok ? '\u2713' : '\u2717'} ${f.alias} \u00b7 ${f.tipo}${f.usuario ? ` \u00b7 ${f.usuario}` : ''}${f.creado ? ` \u00b7 ${String(f.creado).slice(0, 10)}` : ''}${f.modo && f.modo !== '600' ? ` \u00b7 \u26a0 permisos ${f.modo} (deberia ser 600)` : ''}${f.ok ? '' : ' \u00b7 ilegible: vuelve a registrarla'}`);
    return;
  }
  if (sub === 'borrar') {
    const alias = positional[2];
    if (!alias) { console.log('Uso: credencial borrar <alias>'); process.exitCode = 2; return; }
    console.log(C.remove(alias) ? `Credencial \u00ab${alias}\u00bb borrada. El servidor que la usaba dejara de arrancar hasta que registres otra.` : `No habia credencial \u00ab${alias}\u00bb.`);
    return;
  }
  if (sub !== 'azure') {
    console.log('Uso: credencial azure <alias> --usuario <correo> | credencial listar | credencial borrar <alias>');
    process.exitCode = 2; return;
  }
  const alias = positional[2];
  const usuario = opt('--usuario');
  if (!alias || !usuario) { console.log('Uso: credencial azure <alias> --usuario <correo>\n  El alias es el nombre del servidor MCP (el de --nombre al registrarlo), por ejemplo azure-sag.'); process.exitCode = 2; return; }
  try { C.checkAlias(alias); } catch (e) { console.log(e.message); process.exitCode = 2; return; }
  console.log(`Credencial para \u00ab${alias}\u00bb (${usuario}).`);
  console.log('Crea el token en Azure DevOps \u2192 User settings \u2192 Personal access tokens, con permiso de LECTURA en Work Items y Wiki. Nada mas.');
  const token = await pedirOculto('Pega el token (no se vera en pantalla) y pulsa Enter: ');
  if (!token) { console.log('\nNo se escribio ningun token: no se guardo nada.'); process.exitCode = 2; return; }
  const r = C.save(alias, 'azure-pat', { usuario, token });
  console.log(`\nGuardada en ${r.archivo} (solo legible por ti).`);
  console.log(`Registra el servidor y reinicia la sesion de tu herramienta:\n  node "${path.join(path.dirname(__dirname), 'install.js')}" --mcp=azure-devops --org=<organizacion> --nombre=${alias} --auth=pat`);
}

/** Lee una linea del teclado sin mostrarla. Si no hay terminal interactiva, la toma de la entrada estandar. */
/**
 * Pregunta s/N en la terminal del usuario. Solo con una terminal interactiva de verdad (entrada y salida) y fuera de
 * las herramientas de IA: cuando la IA ejecuta el comando no hay terminal, devuelve false y se sigue exigiendo
 * --confirmar (que el harness trata como decisión crítica del usuario).
 */
const AGENTE_ENV = ['CLAUDECODE', 'CLAUDE_CODE_ENTRYPOINT', 'CODEX_SANDBOX', 'CODEX_SANDBOX_NETWORK_DISABLED', 'GEMINI_CLI', 'CURSOR_AGENT', 'OPENCODE'];
async function confirmarEnTerminal(pregunta) {
  if (!process.stdin.isTTY || !process.stdout.isTTY || process.env.CI || AGENTE_ENV.some(k => process.env[k])) return false;
  const rl = require('readline').createInterface({ input: process.stdin, output: process.stdout });
  const r = await new Promise(resolve => rl.question(pregunta, a => { rl.close(); resolve(a); }));
  return /^(s|si|sí|y|yes)$/i.test(String(r || '').trim());
}

function pedirOculto(mensaje) {
  return new Promise((resolve, reject) => {
    const inp = process.stdin;
    if (!inp.isTTY) { // tuberia: util para pruebas y para quien automatice el registro
      let buf = '';
      inp.setEncoding('utf8');
      inp.on('data', d => { buf += d; });
      inp.on('end', () => resolve(buf.split('\n')[0].trim()));
      inp.on('error', reject);
      return;
    }
    process.stdout.write(mensaje);
    let buf = '';
    const prev = inp.isRaw;
    inp.setRawMode(true); inp.resume(); inp.setEncoding('utf8');
    const fin = v => { inp.setRawMode(prev || false); inp.pause(); inp.removeListener('data', onData); resolve(v); };
    const onData = ch => {
      for (const c of ch) {
        if (c === '\r' || c === '\n') { process.stdout.write('\n'); return fin(buf.trim()); }
        if (c === '\u0003') { process.stdout.write('\n'); return fin(''); }           // Ctrl+C
        if (c === '\u007f' || c === '\b') { buf = buf.slice(0, -1); continue; }      // borrar
        if (c >= ' ') buf += c;
      }
    };
    inp.on('data', onData);
  });
}

function ayuda() {
  console.log(`SDD 4.4 · Desarrollo y verificación
  sdd monitor [--una-vez]             Seguimiento en terminal
  sdd proyectos [--json]              Sesiones recientes por proyecto
  sdd configurar [--autonomia MODO] [--pasos N] [--segundos N] [--por-paso N] [--intentos N]
    [--paralelos 1..8] [--inactividad SEG] [--confirmar]
  sdd estado [--detalle | --json]    Progreso, decisiones y verificaciones
  sdd panel [--vista URL]             Panel en vivo con enlace a la aplicación local
  sdd metricas [--json]               Continuidad, avisos y recuperación
  sdd trabajo listar                  Elegir un objetivo o retomar con trabajo usar ID
  sdd trabajo estado                  Criterios, tareas y evidencias
  sdd siguiente                       Próxima tarea disponible
  sdd pausar | reanudar               Controlar la sesión
  sdd orca                         Comprobar el worktree activo de Orca
  sdd ejecutar --persistir --agente RUTA    Supervisar este plan al volver a iniciar sesión en macOS
  sdd ejecutar --agente "comando"     Procesar la cola aprobada con un ejecutor local
  sdd ejecutar --agente CMD [--rol nombre=CMD] [--alterno CMD]
    [--paralelos 1..8] [--inactividad SEG] [--rapido CMD] [--profundo CMD] [--aprender] [--aislar] [--reintentos-red 0..10]
  sdd entregar --ci CMD [--reparar CMD --tarea-ci ID --contrato-ci TEXTO --rondas 1..3] --confirmar
  sdd entregar --pr-id N --ci CMD --reparar CMD --tarea-ci ID --publicar-reparacion RAMA --confirmar
  sdd entregar --run-id N --confirmar    Validar revisión en GitHub Actions
  sdd entregar --proveedor github|gitlab|azure [--pr --base main | --pr-id N] --confirmar
  sdd entregar --desplegar CMD --comprobar CMD [--revertir CMD --validar-reversion CMD] --confirmar
  sdd doctor | registro | eventos      Diagnóstico y actividad
  sdd puntos | deshacer               Restauración
Usa --sesion ID si hay varias conversaciones. Más comandos: ${Object.keys(cmds).join(', ')}`);
}
function numberOption(flag, max, fallback) {
  const value=opt(flag);
  if (value===undefined) return fallback;
  if (['--inactividad','--reintentos-red'].includes(flag) && value==='0') return 0;
  if (!/^[1-9]\d*$/.test(value) || Number(value)>max) throw Error(flag+' admite enteros de 1 a '+max);
  return Number(value);
}
async function control() {
  const s = selected(cmd !== 'siguiente');
  if (!s) throw Error('No hay una sesión activa.');
  const sel = { sesion: s.sesion };
  if (['pausar', 'reanudar'].includes(cmd)) {
    S.updateState(root, s.sesion, x => { x.pausa = cmd === 'pausar'; });
    console.log(cmd === 'pausar' ? 'Pausa solicitada. Terminará el paso actual.' : 'Sesión habilitada. Continúa en el chat o con sdd ejecutar.');
    return;
  }
  const p = Engine.progress(T4.status(root, sel));
  if (!p) throw Error('Sin trabajo vinculado. Consulta sdd trabajo listar.');
  const cfg = loadConfig(root);
  const routing = {fastCost:numberOption('--coste-rapido',100,0),deepCost:numberOption('--coste-profundo',100,0),fast:opt('--rapido'),deep:opt('--profundo'),learn:flags.has('--aprender'),
    idle:numberOption('--inactividad',86400,cfg.trabajo.inactividad),alterno:opt('--alterno')};
  if (cmd === 'entregar') return require(path.join(SRC, 'delivery')).deliver(root, sel, cfg, { publicar:opt('--publicar-reparacion'), proveedor:opt('--proveedor'), revertir:opt('--revertir'), validarReversion:opt('--validar-reversion'),
    routing, runId:opt('--run-id'), contract:opt('--contrato-ci'), rounds:numberOption('--rondas',3,3), ci:opt('--ci'), reparar:opt('--reparar'), tareaCI:opt('--tarea-ci'),
    pr: flags.has('--pr'), prId: opt('--pr-id'), base: opt('--base'), confirmar: flags.has('--confirmar'), desplegar: opt('--desplegar'), comprobar: opt('--comprobar') });
  if (cmd === 'siguiente') {
    if (s.pausa || cfg.apagado || s.sdd === 'off' || s.gate.estado !== 'aprobado' || s.aprobaciones.pendientes.length) {
      p.siguiente = null;
      p.disponibles = [];
      p.estado = s.pausa ? 'en pausa' : 'sin autorización activa';
    }
    console.log(flags.has('--json') ? JSON.stringify(p) : s.pausa ? 'En pausa' : Engine.instruction(p) || [p.estado, ...p.faltan].join('\n'));
    return;
  }
  if (!opt('--agente')) throw Error('Indica --agente con el comando de confianza que lee la tarea por entrada estándar.');
  if (!['autonomo', 'entrega'].includes(cfg.autonomia)) throw Error('El modo actual no habilita el ejecutor.');
  const roles = new Map();
  for (const [i, key] of argv.entries()) {
    if (key !== '--rol' && !key.startsWith('--rol=')) continue;
    const [name,...args] = (key === '--rol' ? argv[i+1] : key.slice(6)).split('=');
    if (!/^[a-z0-9_-]+$/i.test(name) || !args.join('=').trim()) throw Error('Usa --rol nombre=comando');
    roles.set(name,args.join('='));
  }
  if (flags.has('--persistir')) {
    if (argv.some(x=>x.startsWith('--') && !['--persistir','--agente','--sesion'].includes(x.split('=')[0])))
      throw Error('La supervisión usa un ejecutable privado y los límites del proyecto.');
    const id=require(path.join(SRC,'supervisor')).install(root,sel,opt('--agente'));
    console.log('Supervisión autorizada para este trabajo · '+id.slice(0,8));
    return;
  }
  const result = await Engine.execute(root, sel, cfg, opt('--agente'), console.log, { roles,...routing,isolate:flags.has('--aislar'),retries:numberOption('--reintentos-red',10,2),parallel:numberOption('--paralelos',8,cfg.trabajo.paralelos) });
  console.log(JSON.stringify(result, null, 2));
  if (!result?.completo && !(result?.tecnico && result.manuales.length && !result.ciPendiente)) process.exitCode = 2;
}
function metricas() {
  const sesion = selected()?.sesion;
  if (!sesion) throw Error('No hay sesiones registradas.');
  const metrics = require(path.join(SRC, 'quality')).metrics(root, sesion, T4.status(root,{sesion}));
  if (flags.has('--json')) return console.log(JSON.stringify(metrics,null,2));
  console.log('Sesión ' + sesion + ' · ' + metrics.eventos + ' eventos registrados');
  console.log(metrics.planesAprobados + ' planes aprobados · ' + metrics.continuaciones + ' continuaciones solicitadas · ' + metrics.turnosConPregunta + ' turnos con pregunta');
  console.log('Comandos · ' + metrics.comandosConsultados + ' enviados a confirmación · ' + metrics.comandosDenegados + ' denegados');
  console.log('Asignaciones · ' + metrics.asignaciones + ' · alternas ' + metrics.reasignaciones + ' · reanudaciones ' + metrics.reanudaciones);
  console.log('Concurrencia máxima solicitada por lote · '+metrics.paralelos+' · inactividad '+metrics.inactivos+' · caracteres ahorrados '+metrics.ahorrados);
  console.log('Trabajo · ' + metrics.verificadas + '/' + metrics.tareas + ' verificadas · ' + metrics.recuperadas + ' recuperadas · UI ' + metrics.uiVerificadas + '/' + metrics.ui);
}
function panel() {
  const session = selected();
  let vista;
  if (opt('--vista')) {
    const url = new URL(opt('--vista'));
    if (!['http:', 'https:'].includes(url.protocol) || !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) ||
        url.username || url.password || url.search || url.hash) throw Error('Usa una vista local sin credenciales ni parámetros.');
    vista = url.href;
  }
  const pause = session && ((value, id) => {
    if (encodeURIComponent(session.sesion) !== id || !S.listSessions(root).some(s => !s.danado && s.sesion === session.sesion)) throw Error('Cambió la sesión.');
    S.updateState(root, session.sesion, x => { x.pausa = value; });
  });
  require(path.join(SRC, 'panel')).serve(() => ({ ...estadoJson(session?.sesion), vista }), pause)
    .on('error', err => { console.error('No se pudo abrir el panel local: ' + err.message); process.exitCode = 1; });
}
function configurar() {
  const r = require(path.join(SRC,'terminal')).configure(root,opt,flags.has('--confirmar'));
  if (flags.has('--json')) return console.log(JSON.stringify(r,null,2));
  console.log(r.estado + ' · ' + r.archivo + '\nModo ' + r.autonomia);
  for (const [k,v] of Object.entries(r.limites)) console.log('  ' + k + ' · ' + v);
  if (r.estado === 'vista previa') console.log('Para guardar, añade --confirmar.');
}
function proyectos() {
  const rows = require(path.join(SRC,'terminal')).projects();
  if (flags.has('--json')) return console.log(JSON.stringify(rows,null,2));
  if (!rows.length) console.log('Sin sesiones recientes.');
  for (const r of rows) console.log([r.proyecto,r.sesion,r.estado,r.ultimoPaso,r.pendientes ? r.pendientes+' decisiones' : ''].filter(Boolean).join(' · '));
}
function monitor() {
  const sesion=selected()?.sesion;
  if (!sesion) throw Error('No hay sesiones registradas.');
  return require(path.join(SRC,'monitor')).watch(root,{sesion},flags.has('--una-vez'));
}
function orca() {
  const info=require('../harness/src/orca').inspect(root);
  if (flags.has('--setup') && !info.entorno) throw Error('Falta ORCA_WORKTREE_PATH en el setup.');
  info.sesiones=require('../harness/src/orca').restore(root,opt('--sesion'));
  console.log(JSON.stringify(info));
}
const cmds = { orca, monitor, configurar, proyectos, metricas, ayuda, help: ayuda, panel, siguiente: control, ejecutar: control, pausar: control, reanudar: control, entregar: control, estado, doctor, sensores, registro, eventos, aprobar, consumo, reglas, puntos, deshacer, workspace, worktree, perfil, apagar, encender, excepcion, 'excepción': excepcion, 'linea-base': lineaBase, trabajo, credencial, credenciales: credencial, hooks: () => { const rows = clientes(); imprimirClientes(rows); if (rows.some(r => r.falla)) process.exitCode = 1; } };
if (!cmds[cmd]) { console.error('Comandos: estado | doctor | hooks | sensores | linea-base | trabajo | credencial | registro | eventos | consumo | reglas | workspace | perfil | puntos | deshacer | aprobar | excepcion | apagar | encender'); process.exit(1); }
Promise.resolve(cmds[cmd]()).catch(e => { console.error(e.message); process.exit(1); });
