'use strict';
// Modelo de trabajo verificable por proyecto (en el estado del harness, fuera del repo, donde el agente no escribe):
// objetivo y alcance, requisitos con criterios de aceptación, tareas con dependencias y responsables, intentos,
// evidencias, decisiones y excepciones. La memoria narrativa ayuda al agente; ESTE estado decide qué está hecho:
//  - el agente registra el plan antes del GATE; el «sí» del usuario lo congela (los criterios ya no se pueden rebajar:
//    un plan nuevo queda como propuesta hasta la siguiente aprobación);
//  - una tarea pasa a «verificada» solo con evidencia producida por el harness (sensores o comandos de aceptación)
//    sobre el contenido actual de sus archivos; si el contenido cambia, la evidencia vence y la tarea se reverifica;
//  - el objetivo queda «técnicamente completo» cuando todo lo automático tiene evidencia vigente; «aceptado» (la
//    aceptación funcional) lo marca solo el usuario;
//  - N intentos seguidos con el mismo error dejan la tarea bloqueada «sin progreso» (criterio explícito).
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const S = require('./state');
const quality = require('./quality');
const { canonical } = require('./aprobaciones');
const { fingerprint } = require('./verificacion');
const { runSensors, CODE_EXT } = require('./sensors');
const { runShell } = require('./proc');
const { combinar, verificado, ETIQUETA } = require('./resultado');
const { shortHash, truncateMiddle } = require('./util');
const { redact } = require('./secrets');
const { harnessCmd } = require('./paths');

const VERSION = 1;
const now = () => new Date().toISOString();
const newId = () => crypto.randomBytes(4).toString('hex');

// ---------- Varios trabajos por proyecto ----------
// Cada trabajo vive en <estado>/trabajos/<id>.json y cada sesión queda vinculada al suyo (trabajos/sesiones.json).
// Antes había un único trabajo.json por raíz: dos conversaciones en el mismo repo pisaban el mismo trabajo y los
// sensores de una contaban como intentos de la otra.
//  - Una sesión vinculada usa su trabajo.
//  - Una sesión sin vínculo adopta el único trabajo abierto que no sea de otra sesión.
//  - Si el único abierto es de otra sesión (tras /clear, o una conversación en paralelo), se MUESTRA para no perder
//    el contexto, pero no se modifica ni recibe los resultados de esta sesión hasta vincularlo con «trabajo usar <id>».
//  - Con varios abiertos no se elige ninguno: se listan.
//  - Sin sesión (llamadas antiguas y pruebas): el trabajo abierto más reciente, como antes.
//  - «trabajo plan» desde una sesión sin trabajo propio crea uno nuevo, no una propuesta sobre el de otra.
const dirOf = root => path.join(S.projectDir(root), 'trabajos');
const safeId = id => String(id || '').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 40);
const fileOf = (root, id) => path.join(dirOf(root), `${safeId(id)}.json`);
const indexFile = root => path.join(dirOf(root), 'sesiones.json');
const legacyFile = root => path.join(S.projectDir(root), 'trabajo.json');
const LEGACY_ID = '_antiguo'; // trabajo.json antiguo que no se pudo migrar (dañado): se informa, nunca se da por bueno
const fileFor = (root, id) => (id === LEGACY_ID ? legacyFile(root) : fileOf(root, id));

function parse(raw) {
  try {
    const t = JSON.parse(raw);
    if ((t.v || 1) > VERSION) return { trabajo: null, problema: `versión más nueva del harness (v${t.v})` };
    return { trabajo: t, problema: null };
  } catch (e) { return { trabajo: null, problema: `archivo dañado (${e.message.slice(0, 60)})` }; }
}
function readFile(f) {
  let raw;
  try { raw = fs.readFileSync(f, 'utf8'); } catch (e) { return { trabajo: null, problema: e.code === 'ENOENT' ? null : `no se pudo leer (${e.code})` }; }
  return parse(raw);
}

/** El trabajo.json único de versiones anteriores pasa a trabajos/<id>.json (sin vínculo: lo adopta quien siga). */
function migrateLegacy(root) {
  const old = legacyFile(root);
  if (!fs.existsSync(old)) return;
  try {
    const { trabajo } = readFile(old);
    if (!trabajo || !trabajo.id) return; // dañado: se deja donde está para revisarlo a mano
    fs.mkdirSync(dirOf(root), { recursive: true });
    const dst = fileOf(root, trabajo.id);
    if (!fs.existsSync(dst)) S.writeAtomic(dst, JSON.stringify(trabajo, null, 1));
    fs.renameSync(old, `${old}.migrado`);
  } catch { /* se reintenta la próxima vez */ }
}

const readIndex = root => { try { return JSON.parse(fs.readFileSync(indexFile(root), 'utf8')) || {}; } catch { return {}; } };
/** Vincula la sesión a un trabajo (bajo candado). */
function bind(root, sesion, id) {
  if (!sesion || !id) return;
  const f = indexFile(root);
  fs.mkdirSync(path.dirname(f), { recursive: true });
  S.withLock(f, () => {
    const idx = readIndex(root);
    if (idx[sesion] === id) return;
    idx[sesion] = id;
    const keys = Object.keys(idx);
    for (const k of keys.slice(0, Math.max(0, keys.length - 200))) delete idx[k];
    S.writeAtomic(f, JSON.stringify(idx, null, 1));
  });
}

/** Todos los trabajos del proyecto, del más reciente al más antiguo. */
function list(root) {
  migrateLegacy(root);
  let names = [];
  try { names = fs.readdirSync(dirOf(root)).filter(n => n.endsWith('.json') && n !== 'sesiones.json'); } catch { names = []; }
  const idx = readIndex(root);
  const owners = {};
  const extra = fs.existsSync(legacyFile(root)) ? [{ id: LEGACY_ID, ...readFile(legacyFile(root)), sesiones: [] }] : [];
  if (extra.length && !extra[0].problema) extra[0].problema = 'trabajo.json antiguo sin migrar';
  for (const [ses, id] of Object.entries(idx)) (owners[id] = owners[id] || []).push(ses);
  // Un trabajo.json antiguo dañado va primero: nunca se pasa por alto
  return [...extra, ...names.map(n => {
    const id = n.slice(0, -5);
    const r = readFile(path.join(dirOf(root), n));
    return { id, ...r, sesiones: owners[id] || [] };
  }).sort((a, b) => String((b.trabajo || {}).actualizado || (b.trabajo || {}).creado || '').localeCompare(String((a.trabajo || {}).actualizado || (a.trabajo || {}).creado || '')))];
}
const abierto = e => e.problema || (e.trabajo && e.trabajo.estado !== 'cerrado');

/**
 * Qué trabajo corresponde: {id, otros}. sel = {sesion, trabajo}. `trabajo` (id explícito) manda; si no, el vínculo
 * de la sesión; si no, la adopción descrita arriba.
 */
function resolve(root, sel = {}) {
  const all = list(root);
  if (sel.trabajo) {
    const e = all.find(x => x.id === safeId(sel.trabajo));
    if (!e) throw new Error(`no existe el trabajo ${sel.trabajo} (trabajos: ${all.map(x => x.id).join(', ') || 'ninguno'})`);
    return { id: e.id, otros: [] };
  }
  if (sel.sesion) {
    const b = readIndex(root)[sel.sesion];
    if (b && all.some(x => x.id === b)) return { id: b, otros: [] };
    const open = all.filter(abierto);
    const libres = open.filter(x => !x.sesiones.some(s => s !== sel.sesion));
    if (libres.length === 1 && open.length === 1) return { id: libres[0].id, otros: [], adoptar: true };
    if (open.length === 1) return { id: open[0].id, otros: [], ajeno: true };
    return { id: null, otros: open };
  }
  const open = all.filter(abierto);
  if (open.length) return { id: open[0].id, otros: [] };
  return { id: all.length ? all[0].id : null, otros: [] };
}

/** Trabajo que corresponde: {trabajo, problema, id, otros}. Un archivo dañado nunca se interpreta como trabajo completo. */
function load(root, sel = {}) {
  const r = resolve(root, sel);
  if (!r.id) return { trabajo: null, problema: null, id: null, otros: r.otros };
  return { ...readFile(fileFor(root, r.id)), id: r.id, otros: r.otros, ajeno: !!r.ajeno };
}

/** Modifica el trabajo bajo candado (escritura atómica). fn devuelve el resultado de la operación. */
function update(root, fn, sel = {}) {
  let r = resolve(root, sel);
  if (r.ajeno) {
    // El trabajo de otra conversación no se toca desde aquí. Un plan nuevo crea el trabajo propio de esta sesión.
    if (!sel.nuevo) throw new Error(`el trabajo ${r.id} es de otra conversación: si esta continúa esa tarea, vincúlala con «trabajo usar ${r.id}»; si es otra tarea, registra su propio plan`);
    r = { id: null, otros: [] };
  }
  if (r.id === LEGACY_ID) throw new Error('el trabajo guardado no se puede usar: trabajo.json antiguo dañado. Revísalo con «sdd-harness trabajo» (el usuario puede descartarlo).');
  fs.mkdirSync(dirOf(root), { recursive: true });
  const lockFile = r.id ? fileOf(root, r.id) : path.join(dirOf(root), '_nuevo');
  return S.withLock(lockFile, () => {
    const { trabajo, problema } = r.id ? readFile(fileFor(root, r.id)) : { trabajo: null, problema: null };
    if (problema) throw new Error(`el trabajo guardado no se puede usar: ${problema}. Revísalo con «sdd-harness trabajo» (el usuario puede descartarlo).`);
    const out = fn(trabajo);
    const t = out && out.trabajo !== undefined ? out.trabajo : trabajo;
    if (t) {
      t.v = VERSION; t.actualizado = now();
      S.writeAtomic(fileOf(root, t.id), JSON.stringify(t, null, 1));
      // La sesión queda vinculada al trabajo que modificó (también a uno nuevo que reemplaza a uno cerrado)
      if (sel.sesion && (r.adoptar || t.id !== r.id || !r.id)) bind(root, sel.sesion, t.id);
    }
    return out;
  });
}

/** La sesión pasa a trabajar en un trabajo existente (por ejemplo, tras /clear o en otra conversación). */
function use(root, id, { sesion } = {}) {
  if (!sesion) throw new Error('no hay una sesión del harness en este proyecto todavía');
  const e = list(root).find(x => x.id === safeId(id));
  if (!e) throw new Error(`no existe el trabajo ${id}`);
  bind(root, sesion, e.id);
  return e;
}

// ---------- Plan ----------

const pad = (p, n) => `${p}-${String(n).padStart(2, '0')}`;
/**
 * Valida y normaliza un plan. Devuelve {plan, errores}.
 * Con `root`, además exige que el plan esté cruzado con el proyecto: cada tarea dice qué archivos toca y al menos
 * uno de los declarados ya existe. Un plan armado solo con el ticket y el diseño no nombra ningún archivo real, y
 * eso se nota acá y no al verificar, cuando ya se aprobó y se desarrolló. `sinBase` es la salida para lo que de
 * verdad empieza de cero: pide un motivo, que queda registrado.
 */
function normalizePlan(p, { root = null, sinBase = '' } = {}) {
  const errores = [];
  let nota = '';
  if (!p || typeof p !== 'object') return { plan: null, errores: ['el plan debe ser un objeto JSON'] };
  if (!String(p.objetivo || '').trim()) errores.push('falta «objetivo»');
  const reqs = Array.isArray(p.requisitos) ? p.requisitos : [];
  const tasks = Array.isArray(p.tareas) ? p.tareas : [];
  if (!reqs.length) errores.push('falta al menos un requisito en «requisitos»');
  if (!tasks.length) errores.push('falta al menos una tarea en «tareas»');
  let nc = 0;
  const requisitos = reqs.map((r, i) => {
    const id = String(r.id || pad('REQ', i + 1));
    const crits = Array.isArray(r.criterios) ? r.criterios : [];
    if (!String(r.texto || '').trim()) errores.push(`${id}: falta «texto»`);
    if (!crits.length) errores.push(`${id}: necesita al menos un criterio de aceptación`);
    return {
      id, texto: redact(String(r.texto || '')).slice(0, 400),
      criterios: crits.map(c => {
        const cid = String(c.id || pad('CA', ++nc));
        const kinds = ['control', 'comando', 'manual'].filter(k => c[k]);
        if (kinds.length !== 1) errores.push(`${cid}: indica exactamente uno de «control» (lint/tipos/tests…), «comando» (comando de aceptación) o «manual»: true`);
        return { id: cid, texto: redact(String(c.texto || '')).slice(0, 400), ...(c.control ? { control: String(c.control) } : {}), ...(c.comando ? { comando: String(c.comando) } : {}), ...(c.manual ? { manual: true } : {}) };
      }),
    };
  });
  const reqIds = new Set(requisitos.map(r => r.id));
  const tareas = tasks.map((x, i) => {
    const id = String(x.id || pad('T', i + 1));
    const rs = (Array.isArray(x.requisitos) ? x.requisitos : []).map(String);
    if (!String(x.titulo || '').trim()) errores.push(`${id}: falta «titulo»`);
    if (!rs.length) errores.push(`${id}: indica qué requisitos cubre («requisitos»)`);
    if (!(Array.isArray(x.archivos) ? x.archivos : []).filter(f => String(f).trim()).length) errores.push(`${id}: indica los archivos que toca («archivos»). El plan tiene que decir dónde va cada cosa en ESTE proyecto, no solo qué pide el ticket.`);
    for (const r of rs) if (!reqIds.has(r)) errores.push(`${id}: el requisito ${r} no existe`);
    return { id, titulo: redact(String(x.titulo || '')).slice(0, 200), requisitos: rs, depende: (Array.isArray(x.depende) ? x.depende : []).map(String), archivos: (Array.isArray(x.archivos) ? x.archivos : []).map(f => String(f).replace(/\\/g, '/')), responsable: x.responsable ? String(x.responsable) : null };
  });
  // Evidencia reproducible por tarea visual, congelada junto con el plan.
  for (const [i, x] of tareas.entries()) {
    if (!tasks[i].ui && !x.archivos.some(quality.isUI)) continue;
    const id = 'UI-' + x.id;
    x.requisitos.push(id);
    requisitos.push({ id, texto: 'Calidad de interfaz · ' + x.titulo,
      criterios: quality.controls.map(control => ({ id: id + '-' + control, texto: control, control })) });
  }
  const taskIds = new Set(tareas.map(t => t.id));
  for (const t of tareas) for (const d of t.depende) if (!taskIds.has(d)) errores.push(`${t.id}: depende de ${d}, que no existe`);
  for (const r of requisitos) if (!tareas.some(t => t.requisitos.includes(r.id))) errores.push(`${r.id}: ninguna tarea lo cubre`);
  // Dependencias sin ciclos
  const seen = new Map();
  const visit = (id, stack) => {
    if (seen.get(id) === 'listo') return;
    if (stack.includes(id)) { errores.push(`dependencias en ciclo: ${[...stack, id].join(' → ')}`); return; }
    const t = tareas.find(x => x.id === id);
    for (const d of (t ? t.depende : [])) visit(d, [...stack, id]);
    seen.set(id, 'listo');
  };
  for (const t of tareas) visit(t.id, []);
  // Cruce con el proyecto: si NINGUNO de los archivos declarados existe, el plan se armó sin mirar el código.
  if (root && tareas.length) {
    const decl = [...new Set(tareas.flatMap(t => t.archivos))];
    const existen = decl.filter(f => { try { return fs.existsSync(path.resolve(root, f)); } catch { return false; } });
    if (decl.length && !existen.length) {
      if (String(sinBase || '').trim()) nota = `sin base en el proyecto: ${redact(String(sinBase)).slice(0, 300)}`;
      else errores.push('ninguno de los archivos del plan existe todavía: no se cruzó con el proyecto. Lee el código que ya está y nombra los archivos reales que se tocan. Si de verdad arranca de cero, repite con --sin-base "motivo".');
    }
  }
  const dup = list => list.find((x, i) => list.indexOf(x) !== i);
  const ids = requisitos.flatMap(r => r.criterios.map(c => c.id));
  if (dup(ids)) errores.push('id de criterio repetido: ' + dup(ids));
  if (dup(requisitos.map(r => r.id))) errores.push(`id de requisito repetido: ${dup(requisitos.map(r => r.id))}`);
  if (dup(tareas.map(t => t.id))) errores.push(`id de tarea repetido: ${dup(tareas.map(t => t.id))}`);
  return { plan: { objetivo: redact(String(p.objetivo || '')).slice(0, 400), alcance: redact(String(p.alcance || '')).slice(0, 600), requisitos, tareas, ...(nota ? { nota } : {}) }, errores };
}

/** Huella de lo que el usuario aprueba: requisitos, criterios y tareas (no los estados). */
const planHash = t => shortHash(canonical({ o: t.objetivo, a: t.alcance, r: t.requisitos, t: t.tareas.map(x => ({ id: x.id, r: x.requisitos, d: x.depende, f: x.archivos })) }));

/**
 * Registra el plan. Antes de la aprobación lo reemplaza; ya aprobado, queda como PROPUESTA hasta que el usuario
 * vuelva a aprobar (así el agente no puede cambiar ni rebajar los criterios aprobados por su cuenta).
 */
function setPlan(root, raw, { sesion, sinBase = '', trabajo } = {}) {
  const { plan, errores } = normalizePlan(raw, { root, sinBase });
  if (errores.length) return { ok: false, errores };
  return update(root, t => {
    if (t && t.congelado && t.estado !== 'cerrado') {
      t.propuesta = { ...plan, en: now(), sesion };
      t.historial = [...(t.historial || []), { en: now(), evento: 'propuesta', detalle: 'plan nuevo pendiente de aprobación' }].slice(-100);
      return { trabajo: t, ok: true, propuesta: true };
    }
    const fresh = { v: VERSION, id: t && !t.congelado && t.estado !== 'cerrado' ? t.id : newId(), creado: now(), estado: 'borrador', congelado: null, ...plan,
      tareas: plan.tareas.map(x => ({ ...x, estado: 'pendiente', motivo: '', intentos: [], evidencias: [] })),
      evidencias: [], decisiones: (t && t.estado !== 'cerrado' && t.decisiones) || [], excepciones: [], historial: [{ en: now(), evento: 'plan', detalle: `registrado (${sesion || 'sin sesión'})` }] };
    return { trabajo: fresh, ok: true, propuesta: false };
  }, { sesion, trabajo, nuevo: true });
}

/** El usuario aprobó el plan (GATE): se congela; si había una propuesta, la reemplaza conservando lo ya hecho. */
function freeze(root, { sesion, via = 'chat', trabajo: tid } = {}) {
  const sel = { sesion, trabajo: tid };
  const { trabajo, ajeno } = load(root, sel);
  if (!trabajo || ajeno || trabajo.estado === 'cerrado' || (trabajo.congelado && !trabajo.propuesta)) return null;
  return update(root, t => {
    if (t.propuesta) {
      // Cambiar criterios deja obsoletas las evidencias y la aceptación del plan anterior.
      t.evidencias = [];
      delete t.aceptado;
      t.estado = 'en_curso';
      const p = t.propuesta;
      Object.assign(t, { objetivo: p.objetivo, alcance: p.alcance, requisitos: p.requisitos,
        tareas: p.tareas.map(x => ({ ...x, estado: 'pendiente', motivo: '', intentos: [], evidencias: [] })) });
      delete t.propuesta;
    }
    t.congelado = { huella: planHash(t), en: now(), sesion, via };
    if (t.estado === 'borrador') t.estado = 'en_curso';
    t.historial = [...(t.historial || []), { en: now(), evento: 'aprobado', detalle: `plan congelado (${via})` }].slice(-100);
    return { trabajo: t, congelado: t.congelado };
  }, sel);
}

// ---------- Evidencias y estado calculado ----------

/** ¿La evidencia sigue valiendo para el contenido actual de sus archivos? */
const vigente = (root, ev) => !!ev && fingerprint(root, ev.archivos || []) === ev.huella &&
  (!ev.dependencias || ev.dependencias.huella === fingerprint(root,ev.dependencias.archivos));

/**
 * Evidencias que aprobaron la tarea (su última verificación). Las de fin de turno mientras estaba en curso son
 * historial: se tomaron con el trabajo a medias y no deciden si la verificación sigue vigente.
 */
function aprobadaCon(t, x) {
  const byId = id => t.evidencias.find(e => e.id === id);
  if (x.verificadaCon) return x.verificadaCon.map(byId).filter(Boolean);
  const propias = (x.evidencias || []).map(byId).filter(e => e && e.origen === `trabajo verificar ${x.id}`);
  const ultima = propias.length ? propias[propias.length - 1].en : null;
  return propias.filter(e => e.en === ultima);
}

/** Estado de un criterio: {ok, motivo, evidencia?}. */
function criterion(root, t, req, c) {
  if (c.manual) return { ok: !!t.aceptado, manual: true, motivo: t.aceptado ? 'aceptado por el usuario' : 'requiere la aceptación del usuario' };
  const tasks = t.tareas.filter(x => x.requisitos.includes(req.id));
  const evs = t.evidencias.filter(e => tasks.some(x => (x.evidencias || []).includes(e.id))).reverse();
  const match = c.control
    ? evs.find(e => e.tipo === 'sensores' && (e.resumen || []).some(r => r.nombre === c.control && verificado(r.estado)))
    : evs.find(e => e.tipo === 'comando' && e.criterio === c.id && verificado(e.estado));
  if (!match) return { ok: false, motivo: c.control ? `sin evidencia del control «${c.control}»` : 'sin evidencia del comando de aceptación' };
  if (!vigente(root, match)) return { ok: false, motivo: `la evidencia ${match.id} venció: los archivos cambiaron (reverificar)` };
  return { ok: true, evidencia: match.id, motivo: `evidencia ${match.id}` };
}

/** Vista calculada: qué falta y por qué. */
function status(root, sel = {}) {
  const { trabajo: t, problema, otros, ajeno } = load(root, sel);
  if (problema) return { problema };
  if (!t) return otros && otros.length ? { sinVinculo: true, otros: otros.map(o => ({ id: o.id, objetivo: o.trabajo ? o.trabajo.objetivo : `(${o.problema})`, sesiones: o.sesiones })) } : null;
  const tareas = t.tareas.map(x => {
    const evidence = aprobadaCon(t, x);
    const reverify = x.estado === 'verificada' && (!evidence.length || evidence.some(e => !vigente(root, e)));
    return { ...x, estado: reverify ? 'por_reverificar' : x.estado, motivo: reverify ? 'sus archivos cambiaron después de verificarla' : x.motivo };
  });
  // Invalidación transitiva aunque las tareas se hayan declarado fuera de orden.
  const changed = new Set(tareas.filter(x => x.estado !== 'verificada').map(x => x.id));
  for (let size = -1; changed.size !== size;) {
    size = changed.size;
    for (const x of tareas) if (x.estado === 'verificada' && x.depende.some(d => changed.has(d))) {
      x.estado = 'por_reverificar';
      x.motivo = 'una dependencia necesita verificación';
      changed.add(x.id);
    }
  }
  const requisitos = t.requisitos.map(r => {
    const crits = r.criterios.map(c => ({ ...c, ...criterion(root, t, r, c) }));
    return { ...r, criterios: crits, tecnico: crits.filter(c => !c.manual).every(c => c.ok), completo: crits.every(c => c.ok) };
  });
  const preguntas = t.preguntas || [];
  const abiertas = preguntas.filter(q => q.estado === 'abierta');
  const tecnico = !!t.congelado && !t.propuesta && !abiertas.length && requisitos.every(r => r.tecnico) && tareas.every(x => x.estado === 'verificada');
  const estado = t.estado === 'cerrado' || t.estado === 'aceptado' ? t.estado : !t.congelado ? 'borrador' : tareas.some(x => x.estado === 'bloqueada') ? 'bloqueado' : tecnico ? 'tecnicamente_completo' : 'en_curso';
  const faltan = [];
  if (!t.congelado) faltan.push('el plan no está aprobado por el usuario');
  if (t.propuesta) faltan.push('hay un plan nuevo propuesto: necesita la aprobación del usuario');
  for (const r of requisitos) for (const c of r.criterios) if (!c.ok) faltan.push(`${r.id}/${c.id}: ${c.motivo}`);
  for (const x of tareas) if (x.estado !== 'verificada') faltan.push(`${x.id} ${ETAREA[x.estado] || x.estado}${x.motivo ? `: ${x.motivo}` : ''}`);
  for (const q of abiertas) faltan.push(`pregunta ${q.id} sin responder${q.para ? ` (${q.para})` : ''}: ${q.texto}`);
  return { trabajo: t, estado, tecnico, requisitos, tareas, preguntas, abiertas, faltan, ajeno };
}

const ETAREA = { pendiente: 'pendiente', en_curso: 'en curso', bloqueada: 'bloqueada', verificada: 'verificada', por_reverificar: 'por reverificar' };
const ETRABAJO = { borrador: 'plan sin aprobar', en_curso: 'en curso', bloqueado: 'bloqueado', tecnicamente_completo: 'técnicamente completo (falta la aceptación del usuario)', aceptado: 'aceptado por el usuario', cerrado: 'cerrado' };

/** Resumen corto para el contexto del agente (al iniciar y tras compactar) y para la terminal. */
function summary(root, { max = 8, ...sel } = {}) {
  const s = status(root, sel);
  if (!s) return '';
  if (s.sinVinculo) return `Trabajos abiertos en este proyecto, de otras conversaciones (ninguno es de esta): ${s.otros.map(o => `${o.id} «${o.objetivo}»`).join(' · ')}. Si el usuario quiere continuar uno, vincúlalo con «${harnessCmd('trabajo usar <id>')}»; si es un pedido nuevo, registra su propio plan.`;
  if (s.problema) return `Trabajo del proyecto: no se puede leer (${s.problema}); nada se da por completado hasta revisarlo.`;
  if (s.estado === 'cerrado') return '';
  const lines = [`Trabajo en curso: ${s.trabajo.objetivo} — ${ETRABAJO[s.estado]}`];
  if (s.ajeno) lines.push(`Es el trabajo ${s.trabajo.id} de otra conversación. Si esta continúa esa tarea, vincúlalo con «${harnessCmd(`trabajo usar ${s.trabajo.id}`)}» antes de seguir; si es un pedido nuevo, registra su propio plan.`);
  lines.push(`Requisitos: ${s.requisitos.filter(r => r.tecnico).length}/${s.requisitos.length} con evidencia vigente · Tareas: ${s.tareas.map(x => `${x.id} ${ETAREA[x.estado]}${x.responsable ? ` (${x.responsable})` : ''}`).join(' · ')}`);
  if (s.trabajo.nota) lines.push(`Aviso del plan: ${s.trabajo.nota}. El plan no se apoya en archivos que ya existan: antes de implementar, confirma dónde va cada cosa en este proyecto.`);
  if (s.faltan.length) lines.push(`Falta: ${s.faltan.slice(0, max).join(' · ')}${s.faltan.length > max ? ` (+${s.faltan.length - max} más)` : ''}`);
  // Las preguntas sobreviven a la compactación acá: en el chat se perderían y se volverían a plantear de cero
  for (const q of (s.abiertas || []).slice(0, 5)) lines.push(`Pregunta abierta ${q.id}${q.para ? ` para ${q.para}` : ''}${q.donde ? ` en ${q.donde}` : ''}: ${q.texto} — no la respondas tú ni la des por resuelta.`);
  const resp = (s.preguntas || []).filter(q => q.estado === 'respondida').slice(-3);
  for (const q of resp) lines.push(`Pregunta ${q.id} ya respondida: ${q.texto} → ${q.respuesta}`);
  lines.push(`Estado verificable (trabajo ${s.trabajo.id}): «${harnessCmd('trabajo')}». Decir «terminé» no completa nada: cada tarea se verifica con «trabajo verificar <tarea>».`);
  return lines.join('\n');
}

// ---------- Transiciones de tareas ----------

function taskOf(t, id) {
  const x = t.tareas.find(y => y.id === id);
  if (!x) throw new Error(`no existe la tarea ${id} (tareas: ${t.tareas.map(y => y.id).join(', ')})`);
  return x;
}
const requireFrozen = t => { if (!t) throw new Error('no hay un trabajo registrado («trabajo plan»)'); if (!t.congelado) throw new Error('el plan aún no está aprobado por el usuario: preséntalo y espera su «sí»'); };

/** Empieza una tarea (sus dependencias deben estar verificadas). Un responsable no pisa a otro sin --tomar. */
function startTask(root, id, { responsable = null, tomar = false, ...sel } = {}) {
  return update(root, t => {
    requireFrozen(t);
    const x = taskOf(t, id);
    if (t.estado === 'cerrado' || t.propuesta) throw Error('Trabajo cerrado o con un plan pendiente de aprobación.');
    if (openQuestions(t).some(q => q.tarea === id)) throw Error('Responde la pregunta pendiente de ' + id);
    const current = x.depende.length && status(root,sel);
    const pend = x.depende.filter(d => current.tareas.find(y => y.id === d)?.estado !== 'verificada');
    if (pend.length) throw new Error(`${id} depende de ${pend.join(', ')}, que aún no están verificadas`);
    if (x.estado === 'en_curso' && x.responsable && responsable && x.responsable !== responsable && !tomar) throw new Error(`${id} ya la trabaja «${x.responsable}» (usa --tomar si de verdad corresponde)`);
    x.estado = 'en_curso'; x.motivo = ''; x.iniciada = x.iniciada || now(); if (responsable) x.responsable = responsable;
    return { trabajo: t, tarea: x };
  }, sel);
}

function blockTask(root, id, motivo, sel = {}) {
  if (!String(motivo || '').trim()) throw new Error('indica el motivo del bloqueo (--motivo "…")');
  return update(root, t => { requireFrozen(t); const x = taskOf(t, id); x.estado = 'bloqueada'; x.motivo = redact(String(motivo)).slice(0, 300); return { trabajo: t, tarea: x }; }, sel);
}

/** Registra un intento y aplica el criterio de «sin progreso». */
function addAttempt(x, resultado, firma, limit) {
  x.intentos = [...(x.intentos || []), { n: (x.intentos || []).length + 1, en: now(), resultado, firma }].slice(-20);
  const last = x.intentos.slice(-limit);
  if (last.length === limit && last.every(i => !verificado(i.resultado) && i.firma && i.firma === last[0].firma)) {
    x.estado = 'bloqueada';
    x.motivo = `sin progreso: ${limit} intentos seguidos con el mismo resultado (${ETIQUETA[last[0].resultado] || last[0].resultado}). Aísla esta tarea y continúa con las independientes`;
    return true;
  }
  return false;
}

/**
 * Verifica una tarea: corre los controles de sus criterios (sensores) y sus comandos de aceptación sobre sus archivos
 * y guarda la evidencia. Solo con todo verificado (o con excepción del usuario para esa huella) pasa a «verificada».
 */
async function verifyTask(root, id, { cfg, sesion, excepciones = [], cambios = [], trabajo: tid } = {}) {
  const sel = { sesion, trabajo: tid };
  const { trabajo: t0, problema, ajeno } = load(root, sel);
  if (problema) throw new Error(`el trabajo guardado no se puede usar: ${problema}`);
  if (ajeno) throw new Error(`el trabajo ${t0.id} es de otra conversación: vincúlalo con «trabajo usar ${t0.id}» antes de verificar`);
  requireFrozen(t0);
  const x0 = taskOf(t0, id);
  if (t0.estado === 'cerrado' || t0.propuesta) throw Error('Trabajo cerrado o con un plan pendiente de aprobación.');
  const current = x0.depende.length && status(root,sel);
  const pend = x0.depende.filter(d => current.tareas.find(y => y.id === d)?.estado !== 'verificada');
  if (pend.length) throw new Error(`${id} depende de ${pend.join(', ')}, que aún no están verificadas`);
  const archivos = [...new Set((x0.archivos.length ? x0.archivos : cambios).filter(f => !/(^|\/)\.sdd\//.test(f)))];
  // Guardar también la versión de las dependencias. Reverificar la base no
  // hace vigente por sí sola una integración probada contra su versión anterior.
  const deps = new Set(x0.depende);
  for (const dep of deps) for (const d of taskOf(t0,dep).depende) deps.add(d);
  const paths = [...new Set([...deps].flatMap(d => taskOf(t0,d).archivos))];
  const dependencias = paths.length ? { archivos: paths, huella: fingerprint(root, paths) } : null;
  const crits = t0.requisitos.filter(r => x0.requisitos.includes(r.id)).flatMap(r => r.criterios);
  const controls = [...new Set(crits.filter(c => c.control).map(c => c.control))];
  const huella = fingerprint(root, archivos);
  const evs = [];
  const controles = [];
  if (!archivos.length) controles.push({ nombre: 'archivos', estado: 'no_verificado', obligatorio: true, motivo: 'la tarea no declara archivos y no hay cambios en la sesión' });
  else {
    const code = archivos.filter(f => CODE_EXT.test(f) && fs.existsSync(path.resolve(root, f)));
    const comandos = quality.commands(root, cfg.sensores.comandos, controls);
    const sc = { ...cfg.sensores, comandos, alTerminar: [...new Set([...cfg.sensores.alTerminar, ...controls])], obligatorios: [...new Set([...(cfg.sensores.obligatorios || []), ...controls])] };
    const ui = x0.requisitos.includes('UI-' + x0.id);
    const run = code.length || ui ? await runSensors(root, code.length ? code : archivos, { ...cfg, sensores: sc }) : { ran: false, results: [] };
    const found = new Set(run.results.map(r => r.nombre));
    // En una tarea sin código los controles de código no la bloquean: los cubren las tareas con código del mismo
    // requisito, y el estado del requisito sigue exigiendo esa evidencia.
    for (const c of controls) if (!found.has(c)) controles.push({ nombre: c, estado: 'no_verificado', obligatorio: code.length > 0 || ui, motivo: code.length || ui ? `no hay un comando para «${c}» en este proyecto (configura sensores.comandos.${c})` : 'la tarea no tiene archivos de código: lo cubren las tareas con código del requisito' });
    controles.push(...run.results.map(r => ({ nombre: r.nombre, modulo: r.modulo, estado: r.estado, obligatorio: r.obligatorio, motivo: r.motivo, firma: r.firma })));
    if (run.results.length) evs.push({ tipo: 'sensores', estado: combinar(run.results, { excepciones, huella }).estado, resumen: run.results.map(r => ({ nombre: r.nombre, modulo: r.modulo, estado: r.estado })) });
    // Tarea sin código (documentación, textos de skills): no hay sensores que correr. Sin esto combinar([]) daba
    // «no verificado» para siempre, aunque el usuario hubiera aceptado. Se comprueba que existan los archivos
    // declarados y que los criterios manuales estén aceptados por el usuario.
    // También con código cuyos sensores no produjeron nada (un .json cuenta como código y ningún control lo revisa):
    // sin esto la tarea quedaba con cero controles y «no verificado» para siempre, aunque el usuario aceptara.
    if (!code.length || !run.results.length || code.length !== archivos.length) {
      const faltan = archivos.filter(f => !fs.existsSync(path.resolve(root, f)));
      const estado = faltan.length ? 'fallido' : 'aprobado';
      controles.push({ nombre: 'archivos', estado, obligatorio: true, motivo: faltan.length ? `no existen: ${faltan.join(', ')}` : '', firma: faltan.length ? shortHash(faltan.sort().join('|')) : undefined });
      evs.push({ tipo: 'archivos', estado, motivo: faltan.length ? `no existen: ${faltan.join(', ')}` : `${archivos.length} archivo(s) presentes` });
    }
    // Los criterios manuales de la tarea se revisan siempre, tenga o no código.
    for (const c of crits.filter(k => k.manual)) {
      controles.push({ nombre: `aceptación ${c.id}`, estado: t0.aceptado ? 'aprobado' : 'no_verificado', obligatorio: true, motivo: t0.aceptado ? 'aceptado por el usuario' : 'requiere la aceptación del usuario' });
    }
    for (const c of crits.filter(k => k.comando)) {
      const r = await runShell(c.comando, { cwd: root, timeoutMs: (cfg.sensores.timeoutSeg || 240) * 1000 });
      const estado = r.timedOut ? 'no_verificado' : r.code === 0 ? 'aprobado' : 'fallido';
      const motivo = r.timedOut ? `excedió ${Math.round(r.ms / 1000)} s` : r.code === 0 ? '' : `código ${r.code}: ${truncateMiddle(redact(r.output.trim().split('\n').slice(-6).join(' | ')), 300)}`;
      controles.push({ nombre: `aceptación ${c.id}`, estado, obligatorio: true, motivo, firma: estado === 'fallido' ? shortHash(r.output.slice(-2000)) : undefined });
      evs.push({ tipo: 'comando', criterio: c.id, estado, motivo });
    }
  }
  const res = combinar(controles, { excepciones, huella });
  const firma = verificado(res.estado) ? null : shortHash(controles.filter(c => !verificado(c.estado)).map(c => `${c.nombre}:${c.estado}:${c.firma || c.motivo}`).sort().join('|'));
  const limit = Number((cfg.trabajo || {}).maxIntentosSinProgreso) || 3;
  return update(root, t => {
    const x = taskOf(t, id);
    if (t.estado === 'cerrado' || t.propuesta || t.congelado.huella !== t0.congelado.huella || !vigente(root, { archivos, huella, dependencias })) throw Error('El plan o los archivos cambiaron durante la verificación. Vuelve a verificar.');
    delete x.verificarPendiente;
    x.diagnostico = redact(controles.filter(c => !verificado(c.estado)).map(c => c.nombre + ' ' + (c.motivo || c.estado)).join(' · ')).slice(0, 500);
    const ids = evs.map(e => { const ev = { id: `EV-${newId()}`, ...e, huella, archivos, dependencias, en: now(), sesion, origen: `trabajo verificar ${id}` }; t.evidencias.push(ev); return ev.id; });
    t.evidencias = t.evidencias.slice(-300);
    x.evidencias = [...(x.evidencias || []), ...ids].slice(-30);
    let sinProgreso = false;
    x.esperaAceptacion = controles.some(c => c.nombre.startsWith('aceptación ') && c.motivo === 'requiere la aceptación del usuario') &&
      controles.every(c => verificado(c.estado) || c.motivo === 'requiere la aceptación del usuario' || (!c.obligatorio && c.estado === 'no_verificado'));
    if (verificado(res.estado)) { x.estado = 'verificada'; x.verificadaCon = ids; x.motivo = res.estado === 'excepcion' ? res.motivo : ''; x.intentos = [...(x.intentos || []), { n: (x.intentos || []).length + 1, en: now(), resultado: res.estado }].slice(-20); } else {
      if (x.estado !== 'bloqueada') x.estado = 'en_curso';
      if (!x.esperaAceptacion) sinProgreso = addAttempt(x, res.estado, firma, limit);
    }
    return { trabajo: t, tarea: x, resultado: res, controles, evidencias: ids, sinProgreso };
  }, sel);
}

/**
 * Fin de turno con un trabajo aprobado: la verificación de los sensores queda como evidencia, cuenta como intento de
 * las tareas en curso (para detectar falta de progreso) y vence las tareas verificadas cuyos archivos cambiaron.
 * @returns {string[]} avisos para el agente
 */
function recordRun(root, { sesion, sensores, archivos, cfg, trabajo: tid }) {
  const sel = { sesion, trabajo: tid };
  const { trabajo, ajeno } = load(root, sel);
  if (!trabajo || ajeno || !trabajo.congelado || trabajo.estado === 'cerrado' || !sensores || !sensores.estado) return [];
  const limit = Number(((cfg || {}).trabajo || {}).maxIntentosSinProgreso) || 3;
  const notes = [];
  update(root, t => {
    const ev = { id: `EV-${newId()}`, tipo: 'sensores', estado: sensores.estado, resumen: (sensores.resumen || []).map(r => ({ nombre: r.nombre, modulo: r.modulo, estado: r.estado })), huella: fingerprint(root, archivos), archivos, en: now(), sesion, origen: 'fin de turno' };
    t.evidencias = [...t.evidencias, ev].slice(-300);
    const owners = t.tareas.filter(y => y.estado === 'en_curso' && y.archivos.some(f => archivos.includes(f)));
    const firma = verificado(sensores.estado) ? null : shortHash((sensores.resumen || []).filter(r => !verificado(r.estado)).map(r => `${r.nombre}:${r.estado}:${r.firma || r.motivo}`).sort().join('|'));
    for (const x of t.tareas) {
      if (x.estado === 'en_curso' && x.archivos.some(f => archivos.includes(f))) {
        x.evidencias = [...(x.evidencias || []), ev.id].slice(-30);
        // Una suite global no atribuye su error a tareas independientes.
        if (owners.length === 1 && archivos.every(f => x.archivos.includes(f)) && addAttempt(x, sensores.estado, firma, limit)) notes.push(`${x.id} quedó BLOQUEADA: ${x.motivo}.`);
      } else if (x.estado === 'verificada') {
        if (aprobadaCon(t, x).some(e => !vigente(root, e))) { x.estado = 'por_reverificar'; x.motivo = 'sus archivos cambiaron después de verificarla'; notes.push(`${x.id} vuelve a «por reverificar»: sus archivos cambiaron.`); }
      }
    }
    return { trabajo: t };
  }, sel);
  return notes;
}

/**
 * Aceptación funcional (solo el usuario: desde su terminal, o con su mensaje en el chat que lee el hook; el agente
 * no puede ejecutarla). via: 'terminal' | 'chat'.
 */
function accept(root, { motivo = '', via = 'terminal', ...sel } = {}) {
  return update(root, t => {
    requireFrozen(t);
    t.aceptado = { en: now(), via, motivo: redact(String(motivo)).slice(0, 300) };
    t.estado = 'aceptado';
    t.historial = [...(t.historial || []), { en: now(), evento: 'aceptado', detalle: `aceptación funcional del usuario (${via})` }].slice(-100);
    return { trabajo: t };
  }, sel);
}

/**
 * ¿Se puede aceptar con un mensaje en el chat? Solo cuando lo único que falta es la aceptación: plan congelado,
 * sin plan nuevo propuesto ni preguntas abiertas, todos los criterios automáticos con evidencia vigente y al
 * menos un criterio manual pendiente. Desde la terminal la aceptación no exige esto (decide el usuario a sabiendas).
 * @returns {{ok: boolean, motivo?: string, criterios?: string[]}}
 */
function acceptableInChat(root, sel = {}) {
  const s = status(root, sel);
  if (!s || s.sinVinculo) return { ok: false, motivo: 'no hay un trabajo registrado' };
  if (s.ajeno) return { ok: false, motivo: `el trabajo ${s.trabajo.id} es de otra conversación (vincúlalo con «trabajo usar ${s.trabajo.id}»)` };
  if (s.problema) return { ok: false, motivo: `el estado del trabajo no se pudo leer (${s.problema})` };
  if (!s.trabajo.congelado) return { ok: false, motivo: 'el plan aún no está aprobado' };
  if (['aceptado', 'cerrado'].includes(s.estado)) return { ok: false, motivo: 'el trabajo ya está aceptado' };
  if (s.trabajo.propuesta) return { ok: false, motivo: 'hay un plan nuevo propuesto que espera aprobación: primero se aprueba o se descarta' };
  if (s.abiertas.length) return { ok: false, motivo: `hay preguntas abiertas (${s.abiertas.map(q => q.id).join(', ')})` };
  const crits = s.requisitos.flatMap(r => r.criterios.map(c => ({ ...c, req: r.id })));
  const auto = crits.filter(c => !c.manual && !c.ok);
  if (auto.length) return { ok: false, motivo: `faltan criterios automáticos con evidencia: ${auto.map(c => `${c.req}/${c.id} (${c.motivo})`).join('; ')}` };
  const manuales = crits.filter(c => c.manual && !c.ok);
  if (!manuales.length) return { ok: false, motivo: 'no hay criterios manuales que aceptar' };
  return { ok: true, criterios: manuales.map(c => c.id) };
}

/** Cierra (aceptado) o descarta (solo el usuario) el trabajo actual. */
function close(root, { descartar = false, ...sel } = {}) {
  return update(root, t => {
    if (!t) throw new Error('no hay un trabajo registrado');
    if (!descartar && t.estado !== 'aceptado') throw new Error('solo se cierra un trabajo aceptado por el usuario (o lo descarta el usuario: «trabajo descartar»)');
    t.estado = 'cerrado'; t.cerrado = { en: now(), descartado: descartar };
    return { trabajo: t };
  }, sel);
}

// ---------- Preguntas abiertas ----------
// Una duda que el agente no puede resolver solo vive acá, no en el chat: al compactar, el chat se pierde y la
// duda se vuelve a plantear desde cero. Cada pregunta lleva a quién va dirigida, dónde se publica (un work item,
// una página, el chat) y su respuesta cuando llega. El harness no publica nada: la pregunta queda lista para que
// el usuario la copie. Una pregunta abierta nunca deja el trabajo por terminado.
const EPREGUNTA = { abierta: 'abierta', respondida: 'respondida', descartada: 'descartada' };
const corto = (s, n = 300) => redact(String(s || '')).trim().slice(0, n);

const questionOf = (t, id) => {
  const q = (t.preguntas || []).find(x => x.id === id);
  if (!q) throw new Error(`no existe la pregunta ${id} (abiertas: ${(t.preguntas || []).filter(x => x.estado === 'abierta').map(x => x.id).join(', ') || 'ninguna'})`);
  return q;
};

/**
 * Registra una duda. Con «tarea», esa tarea queda bloqueada esperando la respuesta, así que el trabajo no avanza
 * sobre lo que depende de ella y el resto sí puede seguir.
 */
function addQuestion(root, texto, { para = '', donde = '', tarea = null, ...sel } = {}) {
  if (!corto(texto)) throw new Error('indica la pregunta: trabajo preguntar "¿…?" --para "quién responde" --donde "AB#1234"');
  return update(root, t => {
    if (!t) throw new Error('no hay un trabajo registrado («trabajo plan»). Si todavía no hay plan, pregúntale al usuario en el chat.');
    const q = { id: newId(), en: now(), estado: 'abierta', texto: corto(texto, 500), para: corto(para, 80), donde: corto(donde, 120), tarea: tarea || null, respuesta: '', respondida: null };
    t.preguntas = [...(t.preguntas || []), q].slice(-50);
    let x = null;
    if (tarea) {
      x = taskOf(t, tarea);
      x.estado = 'bloqueada';
      x.motivo = corto(`espera respuesta${q.para ? ` de ${q.para}` : ''} [${q.id}]: ${q.texto}`);
    }
    return { trabajo: t, pregunta: q, tarea: x };
  }, sel);
}

/** Llegó la respuesta. Devuelve las tareas que la esperaban: el agente informa y las retoma con «trabajo iniciar». */
function answerQuestion(root, id, respuesta, sel = {}) {
  if (!corto(respuesta)) throw new Error('indica la respuesta: trabajo responder <id> --respuesta "…"');
  return update(root, t => {
    if (!t) throw new Error('no hay un trabajo registrado');
    const q = questionOf(t, id);
    if (q.estado !== 'abierta') throw new Error(`la pregunta ${id} ya está ${EPREGUNTA[q.estado]}`);
    q.estado = 'respondida'; q.respuesta = corto(respuesta, 500); q.respondida = now();
    const liberadas = t.tareas.filter(x => x.estado === 'bloqueada' && String(x.motivo || '').includes(`[${q.id}]`));
    for (const x of liberadas) x.motivo = corto(`respondida [${q.id}]: ${q.respuesta}. Retomar con «trabajo iniciar ${x.id}».`);
    return { trabajo: t, pregunta: q, liberadas };
  }, sel);
}

/** La duda dejó de aplicar (cambió el alcance, se resolvió leyendo el código). Queda registrada con su motivo. */
function dropQuestion(root, id, motivo, sel = {}) {
  if (!corto(motivo)) throw new Error('indica por qué se descarta: trabajo descartar-pregunta <id> --motivo "…"');
  return update(root, t => {
    if (!t) throw new Error('no hay un trabajo registrado');
    const q = questionOf(t, id);
    if (q.estado !== 'abierta') throw new Error(`la pregunta ${id} ya está ${EPREGUNTA[q.estado]}`);
    q.estado = 'descartada'; q.respuesta = corto(motivo, 300); q.respondida = now();
    return { trabajo: t, pregunta: q };
  }, sel);
}

/** Preguntas abiertas, de la más antigua a la más nueva. */
const openQuestions = t => (t && t.preguntas || []).filter(q => q.estado === 'abierta');

function addDecision(root, texto, motivo, sel = {}) {  if (!String(texto || '').trim() || !String(motivo || '').trim()) throw new Error('indica la decisión y su motivo: trabajo decision "texto" --motivo "por qué"');
  return update(root, t => { if (!t) throw new Error('no hay un trabajo registrado'); t.decisiones = [...(t.decisiones || []), { en: now(), texto: redact(String(texto)).slice(0, 300), motivo: redact(String(motivo)).slice(0, 300) }].slice(-50); return { trabajo: t }; }, sel);
}

function claim(root, sel) {
  return update(root, t => {
    requireFrozen(t);
    if (t.ejecutor) {
      try { process.kill(t.ejecutor.pid, 0); throw Error('Ya hay un ejecutor activo.'); }
      catch (e) { if (e.code !== 'ESRCH') throw e; }
    }
    t.ejecutor = { pid: process.pid, token: newId() };
    return t.ejecutor.token;
  }, sel);
}
function release(root, token, sel) {
  update(root, t => { if (t.ejecutor?.token === token) delete t.ejecutor; }, sel);
}
function awaitVerification(root,id,token,sel) {
  update(root,t => {
    if (t.ejecutor?.token !== token || t.propuesta || t.estado === 'cerrado') throw Error('Cambió la ejecución.');
    const x = taskOf(t,id);
    if (x.estado === 'en_curso') x.verificarPendiente = true;
  },sel);
}
function failedStep(root, id, reason, cfg, sel) {
  update(root, t => {
    const x = taskOf(t, id);
    x.diagnostico = reason;
    addAttempt(x, 'fallido', shortHash(reason), cfg.trabajo.maxIntentosSinProgreso || 3);
  }, sel);
}
function reopenCI(root, sel, id, reason, hash) {
  update(root, t => {
    requireFrozen(t);
    if (t.propuesta || t.ejecutor || t.estado === 'cerrado' || t.congelado.huella !== hash) throw Error('El trabajo cambió durante CI.');
    const x = taskOf(t,id);
    if (x.estado !== 'verificada') throw Error('CI requiere una tarea verificada.');
    x.estado = 'en_curso';
    x.diagnostico = redact(reason).slice(-500);
    x.motivo = 'Fallo de integración';
    x.intentos.push({ en:now(), n:x.intentos.length+1, resultado:'fallido', firma:shortHash(reason) });
    delete t.aceptado;
    t.estado = 'en_curso';
  },sel);
}
module.exports = { reopenCI, awaitVerification, claim, release, failedStep, load, list, use, status, summary, normalizePlan, setPlan, freeze, startTask, blockTask, verifyTask, recordRun, accept, acceptableInChat, close, addDecision, addQuestion, answerQuestion, dropQuestion, openQuestions, planHash, ETAREA, ETRABAJO, EPREGUNTA };
