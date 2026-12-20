'use strict';
// Memoria del proyecto (fuera del repo, ver memdir.js): bloque de contexto para inyectar al iniciar o tras compactar,
// y checkpoint determinista de la sesión (bloque automático en sesion.md) para retomar sin pérdida.
// Aislada por proyecto: solo se lee la memoria del repositorio actual (y la del workspace multi-repo
// únicamente si ese workspace lista este repositorio).
const fs = require('fs');
const path = require('path');
const { fwd } = require('./paths');
const { redact } = require('./secrets');
const { ETIQUETA, SIMBOLO, idControl, verificado } = require('./resultado');
const SP = require('./skills-proyecto');
const MD = require('./memdir');

const MAX_CHARS = 9000; // los hooks de contexto admiten ~10.000 caracteres
const MAX_LINES = { 'MEMORIA.md': 80, 'sesion.md': 60 };
const AUTO_START = '<!-- harness:inicio (bloque automático del harness; no editar) -->';
const AUTO_END = '<!-- harness:fin -->';

function readCapped(file, maxLines) {
  try {
    const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/);
    const out = lines.slice(0, maxLines).join('\n').trim();
    return lines.length > maxLines ? `${out}\n[… ${lines.length - maxLines} líneas más en ${path.basename(file)}]` : out;
  } catch { return null; }
}

function memoryBlock(dir, label) {
  const mem = MD.dir(dir);
  if (!fs.existsSync(mem)) return '';
  const parts = [];
  const idx = readCapped(path.join(mem, 'MEMORIA.md'), MAX_LINES['MEMORIA.md']);
  if (idx) parts.push(idx);
  const sesFile = path.join(mem, 'sesion.md');
  const ses = readCapped(sesFile, MAX_LINES['sesion.md']);
  if (ses) {
    const days = Math.round((Date.now() - fs.statSync(sesFile).mtimeMs) / 86400000);
    parts.push(`## Sesión de trabajo (actualizada hace ${days} día(s)${days > 14 ? ' — verificar si sigue vigente' : ''})\n${ses}`);
  }
  const tdir = path.join(mem, 'temas');
  if (fs.existsSync(tdir)) {
    const temas = fs.readdirSync(tdir).filter(f => f.endsWith('.md'));
    if (temas.length) parts.push(`Temas disponibles (leer solo si aplican): ${temas.map(t => `${fwd(mem)}/temas/${t}`).join(', ')}`);
  }
  return parts.length ? `### ${label}\nCarpeta de esta memoria (fuera del repositorio; edítala ahí, nunca en .sdd/memoria): ${fwd(mem)}\n${parts.join('\n\n')}` : '';
}

/** Skills que trae el proyecto (nombre y ruta). Informativo: si algo falla, el contexto sigue sin ellas. */
function skillsBlock(root, home) {
  try { return SP.bloque(SP.descubrir(root, home ? { home } : {})); } catch { return ''; }
}

function workspaceBlock(root) {
  let d = path.dirname(root);
  while (true) {
    const ws = path.join(d, '.sdd', 'workspace.json');
    if (fs.existsSync(ws)) {
      try {
        const w = JSON.parse(fs.readFileSync(ws, 'utf8'));
        const included = (w.repos || []).some(r => path.resolve(d, r.ruta) === path.resolve(root));
        if (included) return memoryBlock(d, `Memoria del workspace "${w.nombre || path.basename(d)}" (transversal a sus repos)`);
      } catch { /* workspace inválido */ }
      return '';
    }
    const up = path.dirname(d);
    if (up === d) return '';
    d = up;
  }
}

/** Índice de la memoria de un proyecto del espacio (para cargarla cuando se trabaja en él). */
function projectMemoryBlock(dir, name) {
  const mem = MD.dir(dir);
  const idx = readCapped(path.join(mem, 'MEMORIA.md'), 40);
  if (!idx) return '';
  return `### Memoria del proyecto ${name || path.basename(dir)} (\`${fwd(dir)}\`)\nSolo aplica a ese proyecto. Más detalle: ${fwd(mem)}/sesion.md y temas/.\n${idx}`.slice(0, 3000);
}

/**
 * Contexto al iniciar o tras compactar: memoria de la raíz, mapa del espacio de trabajo (si hay varios proyectos),
 * memoria del espacio y, tras compactar, la de los proyectos en que ya se estaba trabajando.
 * `home` solo se pasa en pruebas (dónde buscar las skills globales con que comparar las del proyecto).
 * @param {{source?: string, mapa?: string, espacio?: string|null, proyectos?: {ruta:string, nombre:string}[], home?: string}} [o]
 */
function contextBlock(root, { source, mapa = '', espacio = null, proyectos = [], home } = {}) {
  const own = memoryBlock(root, `Memoria del proyecto ${path.basename(root)}`);
  const ws = [workspaceBlock(root), espacio ? memoryBlock(espacio, `Memoria del espacio de trabajo (${path.basename(espacio)}): lo transversal a sus proyectos`) : ''].filter(Boolean).join('\n\n');
  const extra = proyectos.map(p => projectMemoryBlock(p.ruta, p.nombre)).filter(Boolean).join('\n\n').slice(0, 4000);
  const skills = skillsBlock(root, home);
  if (!own && !ws && !mapa && !extra && !skills) return '';
  const hayMemoria = !!(own || ws || extra);
  const header = [
    `## Contexto SDD del proyecto: ${fwd(root)}`,
    source === 'compact' ? 'La conversación se acaba de compactar: retoma el trabajo desde aquí (objetivo, plan aprobado, estado y próximos pasos de la sesión).' : (hayMemoria || mapa ? 'Memoria cargada automáticamente al iniciar.' : 'Contexto cargado automáticamente al iniciar.'),
    ...(!hayMemoria && !mapa ? [] : [mapa
      ? 'Cada memoria pertenece SOLO a su proyecto (o al espacio, si es la de la raíz): no la apliques a otros proyectos ni mezcles información entre ellos. Si el código la contradice, manda el código y corrige la memoria.'
      : 'Esta memoria pertenece SOLO a este proyecto. No la apliques a otros proyectos ni mezcles información entre proyectos. Si el código la contradice, manda el código y corrige la memoria.']),
  ].join('\n');
  // El mapa va primero (es lo que evita "perder la onda" en carpetas con varios proyectos); las skills del proyecto
  // (con su propio tope) van antes de la memoria, que se recorta antes que ellas
  let out = [header, mapa, skills, own, ws, extra].filter(Boolean).join('\n\n');
  if (out.length > MAX_CHARS) out = `${out.slice(0, MAX_CHARS)}\n[… memoria recortada en ${MAX_CHARS} caracteres: lee MEMORIA.md y sesion.md (${fwd(MD.dir(root))}) si necesitas más, y avísale al usuario que conviene acortarlos (lo terminado va a historial.md)]`;
  return out;
}

/**
 * Tamaño del contexto que se reinyecta y qué quedó fuera. Para que el recorte no sea invisible: el agente lo ve
 * en el propio texto y el usuario, en «sdd-harness doctor». Un sesion.md que crece sin parar es la causa típica
 * de que el agente reciba contexto viejo y se ponga a releer el proyecto completo.
 */
function contextStats(root) {
  const mem = MD.dir(root);
  const archivos = Object.entries(MAX_LINES).map(([nombre, max]) => {
    let lineas;
    try { lineas = fs.readFileSync(path.join(mem, nombre), 'utf8').split(/\r?\n/).length; } catch { return null; }
    return { nombre, lineas, max, recortado: lineas > max };
  }).filter(Boolean);
  let texto = '';
  try { texto = contextBlock(root, { source: 'compact' }); } catch (e) { return { error: e.message, archivos }; }
  return { chars: texto.length, max: MAX_CHARS, recortado: texto.includes('memoria recortada'), archivos };
}

const GATE_LABEL = { inicial: 'sin cambio en curso', requerido: 'pedido de cambio, plan sin presentar', pendiente: 'plan presentado, esperando aprobación', aprobado: 'aprobado', libre: 'directo (sin plan)' };

/** Escribe el bloque automático de sesion.md (crea la memoria mínima si no existe). */
function checkpoint(root, state, host) {
  const mem = MD.dir(root);
  const file = path.join(mem, 'sesion.md');
  const files = state.cambios.filter(f => !f.startsWith('.sdd/'));
  const shown = files.slice(-15);
  const s = state.sensores;
  const sens = !s ? 'sin ejecutar' : s.estado
    ? `${ETIQUETA[s.estado]}${(s.resumen || []).length ? ` — ${s.resumen.map(r => `${SIMBOLO[r.estado] || '•'} ${idControl(r)}`).join(' · ')}` : ''}${verificado(s.estado) ? '' : ' (pendiente)'}`
    : (s.resumen || []).map(r => `${r.omitido ? '•' : r.ok ? '✓' : '✗'} ${r.nombre}`).join(' · ') + (s.ok ? '' : ' (con errores)');
  const stamp = new Date().toISOString().replace('T', ' ').slice(0, 16);
  const block = [
    AUTO_START,
    `Última actividad: ${stamp} (${host || 'agente'}) · Plan: ${GATE_LABEL[state.gate.estado] || state.gate.estado}`,
    ...(state.objetivo ? [`Pedido en curso: ${redact(state.objetivo)}`] : []),
    `Archivos modificados en la sesión: ${shown.length ? shown.join(', ') : '—'}${files.length > shown.length ? ` (+${files.length - shown.length} más)` : ''}`,
    `Sensores: ${sens}`,
    AUTO_END,
  ].join('\n');
  let text;
  try { text = fs.readFileSync(file, 'utf8'); } catch { text = null; }
  if (text === null) text = `Proyecto: ${fwd(root)}\n`;
  const eol = text.includes('\r\n') ? '\r\n' : '\n';
  const re = new RegExp(`${AUTO_START.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}[\\s\\S]*?${AUTO_END}\\r?\\n?`);
  if (re.test(text)) text = text.replace(re, block.split('\n').join(eol) + eol);
  else {
    const lines = text.split(/\r?\n/);
    const at = /^Proyecto:/i.test(lines[0] || '') ? 1 : 0;
    lines.splice(at, 0, ...block.split('\n'));
    text = lines.join(eol);
  }
  MD.ensure(root);
  fs.writeFileSync(file, text);
}

/** ¿sesion.md tiene el bloque automático? (el agente pudo reescribir el archivo completo) */
function hasAutoBlock(root) {
  try { return fs.readFileSync(path.join(MD.dir(root), 'sesion.md'), 'utf8').includes(AUTO_START); } catch { return false; }
}

module.exports = { contextBlock, contextStats, projectMemoryBlock, checkpoint, hasAutoBlock, MAX_CHARS, MAX_LINES, AUTO_START, AUTO_END };
