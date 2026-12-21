'use strict';
// Política de permisos aplicada POR CÓDIGO (no por instrucciones al modelo).
// Precedencia: deny > ask > allow. "critical" marca las decisiones que el usuario siempre debe confirmar.
const fs = require('fs');
const os = require('os');
const path = require('path');
const R = require('./rules');
const { findAttribution } = require('./attribution');
const { HOME, SDD_HOME } = require('./paths');
const { isInside, relPosix } = require('./util');
const MD = require('./memdir');

/** Divide un comando compuesto en segmentos (&&, ||, ;, |, &, saltos de línea), respetando comillas. */
function splitSegments(cmd) {
  const out = [];
  let cur = '';
  let quote = null;
  for (let i = 0; i < cmd.length; i++) {
    const ch = cmd[i];
    if (quote) {
      cur += ch;
      if (ch === quote && cmd[i - 1] !== '\\') quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") { quote = ch; cur += ch; continue; }
    const two = cmd.slice(i, i + 2);
    if (two === '&&' || two === '||') { out.push(cur); cur = ''; i++; continue; }
    if (ch === ';' || ch === '|' || ch === '&' || ch === '\n' || ch === '\r') {
      if (ch === '&' && /[0-9]?>$/.test(cur)) { cur += ch; continue; } // 2>&1, >&2
      out.push(cur); cur = ''; continue;
    }
    cur += ch;
  }
  out.push(cur);
  return out.map(s => s.trim()).filter(Boolean);
}

/** Separa en tokens respetando comillas y las quita. */
function tokenize(s) {
  return (s.match(/"[^"]*"|'[^']*'|\S+/g) || []).map(t => t.replace(/^(["'])([\s\S]*)\1$/, '$2'));
}

const GIT_GLOBAL_WITH_VALUE = new Set(['-C', '-c', '--git-dir', '--work-tree', '--namespace', '--exec-path']);
const GIT_GLOBAL_FLAGS = new Set(['--no-pager', '-P', '--paginate', '--no-optional-locks', '--bare', '--literal-pathspecs', '--no-replace-objects']);

/**
 * Normaliza un segmento para compararlo con las reglas: quita variables de entorno iniciales,
 * ruta y extensión del ejecutable, comillas y opciones globales de git. Devuelve {inner} si es
 * un envoltorio de shell (cmd /c, powershell -c, bash -c) para evaluar su contenido.
 */
function normalizeSegment(seg) {
  let s = seg.trim().replace(/[ \t]+/g, ' ');
  const wrap = /^(?:cmd(?:\.exe)?\s+\/[cCkK]|(?:powershell|pwsh)(?:\.exe)?\s+(?:-noprofile\s+|-noninteractive\s+|-executionpolicy\s+\S+\s+)*-(?:c|command)|(?:ba|z|da)?sh\s+-l?c|wsl(?:\.exe)?(?:\s+-e)?)\s+([\s\S]+)$/i.exec(s);
  if (wrap) return { inner: wrap[1].replace(/^(["'])([\s\S]*)\1$/, '$2') };
  while (/^[A-Za-z_][A-Za-z0-9_]*=("[^"]*"|'[^']*'|\S*)\s/.test(s)) s = s.replace(/^[A-Za-z_][A-Za-z0-9_]*=("[^"]*"|'[^']*'|\S*)\s/, '');
  s = s.replace(/^(?:call|start(?:\s+\/b)?|&|exec|env|time|nohup)\s+/i, '');
  const tokens = tokenize(s);
  if (!tokens.length) return { norm: '', tokens };
  const rawExe = tokens[0];
  let exe = /^\.\//.test(rawExe) ? rawExe : rawExe.split(/[\\/]/).pop();
  exe = exe.replace(/\.(exe|cmd|bat|ps1|com)$/i, '');
  // «sdd …» es el comando corto del harness: se evalúa exactamente como «node <SDD_HOME>/bin/sdd-harness.js …»
  if (exe.toLowerCase() === 'sdd') {
    const t = ['node', `${String(SDD_HOME).replace(/\\/g, '/')}/bin/sdd-harness.js`, ...tokens.slice(1)];
    return { norm: t.join(' ').replace(/\\/g, '/').toLowerCase().trim(), tokens: t };
  }
  if (/^(\.\/)?gradlew$/i.test(exe) && /\.bat$/i.test(rawExe)) exe = 'gradlew.bat';
  let rest = tokens.slice(1);
  if (exe.toLowerCase() === 'git') {
    const cleaned = [];
    for (let i = 0; i < rest.length; i++) {
      const t = rest[i];
      if (cleaned.length === 0 && GIT_GLOBAL_WITH_VALUE.has(t)) { i++; continue; }
      if (cleaned.length === 0 && (/^--(git-dir|work-tree|namespace|exec-path)=/.test(t) || GIT_GLOBAL_FLAGS.has(t) || /^-c\S/.test(t))) continue;
      cleaned.push(t);
    }
    rest = cleaned;
  }
  const norm = [exe, ...rest].join(' ').replace(/\\/g, '/').toLowerCase().trim();
  return { norm, tokens: [exe, ...rest] };
}

/** Coincidencia con una regla: exacta, prefijo + espacio, prefijo + ":" (scripts npm) o comodín final "*". */
function matchPattern(norm, pattern) {
  const q = String(pattern).toLowerCase().replace(/\\/g, '/').trim();
  if (!q) return false;
  if (q.endsWith('*')) return norm.startsWith(q.slice(0, -1));
  return norm === q || norm.startsWith(q + ' ') || norm.startsWith(q + ':');
}
const matchesAny = (norm, list) => list.some(p => matchPattern(norm, p));

const SEARCH_TOOLS = new Set(['grep', 'egrep', 'fgrep', 'rg', 'ag', 'ack', 'findstr', 'select-string', 'sls']);

/** ¿El comando usa un archivo con secretos? (.env, claves, credenciales). El patrón de búsqueda de grep/rg no cuenta. */
function secretReference(raw) {
  const isSecret = t => !R.SECRET_EXCEPTIONS.some(re => re.test(t)) && R.SECRET_FILES.some(re => re.test(t));
  for (const seg of splitSegments(String(raw))) {
    const tokens = tokenize(seg.replace(/[<>]+/g, ' '));
    let start = 1;
    const exe = (tokens[0] || '').split(/[\\/]/).pop().replace(/\.(exe|cmd)$/i, '').toLowerCase();
    if (exe === 'git' && (tokens[1] || '').toLowerCase() === 'grep') start = 2;
    const search = SEARCH_TOOLS.has(exe) || start === 2;
    let patternSkipped = !search;
    for (let i = start; i < tokens.length; i++) {
      const t = tokens[i];
      if (/^-/.test(t)) {
        if (search && /^(-e|--regexp|-f|--file|-g|--glob|--iglob|-t|--type|-m|--max-count|-A|-B|-C)$/.test(t)) {
          i++;
          if (/^(-f|--file)$/.test(t) && isSecret(tokens[i] || '')) return tokens[i]; // patrones leídos desde un archivo
          if (/^(-e|--regexp|-f|--file)$/.test(t)) patternSkipped = true;
        }
        const v = t.includes('=') ? t.slice(t.indexOf('=') + 1) : '';
        if (v && isSecret(v)) return v;
        continue;
      }
      if (!patternSkipped) { patternSkipped = true; continue; }
      for (const part of t.split(/[=,;()]+/).filter(Boolean)) if (isSecret(part)) return part;
    }
  }
  return null;
}

// Operaciones del orquestador que cambian el proyecto o la configuración del usuario: antes del «sí» el agente
// anuncia en una o dos líneas qué va a hacer y por qué, no solo pide permiso. Un diálogo sin contexto obliga al
// usuario a reconstruir de qué se trata para poder decidir.
const ANUNCIA = 'Antes del sí, dile en una o dos líneas qué vas a hacer y por qué ahora.';

// Scripts propios del orquestador (estado, memoria, diagnóstico): siempre permitidos, también antes del GATE.
const OWN_SCRIPT = /(^|\/)\.sdd-orquestador\/bin\/(sdd-harness|sdd-status|sdd-memory|sdd-context|sdd-workspace|sdd-improve|to-md|new-change|sdd-state)\.js$/;
// También con un SDD_HOME propio (otra carpeta que ~/.sdd-orquestador)
const OWN_HOME = `${String(SDD_HOME).replace(/\\/g, '/').toLowerCase()}/bin/`;
const ownScript = tokens => {
  if ((tokens[0] || '').toLowerCase() !== 'node') return false;
  const f = String(tokens[1] || '').replace(/\\/g, '/').toLowerCase();
  return OWN_SCRIPT.test(f) || (f.startsWith(OWN_HOME) && /^(sdd-harness|sdd-status|sdd-memory|sdd-context|sdd-workspace|sdd-improve|to-md|new-change|sdd-state)\.js$/.test(f.slice(OWN_HOME.length)));
};
// Decisiones que solo toma el usuario (desde su terminal o en el chat): aprobar el plan, autorizar excepciones,
// aceptar el trabajo. El agente no puede ejecutarlas por él.
const approvesGate = tokens => {
  const script = String(tokens[1] || '');
  const sub = String(tokens[2] || '').toLowerCase();
  if (/sdd-harness\.js$/i.test(script)) return /^(aprobar|directo|liberar|excepcion|excepción|apagar|encender)$/.test(sub) || (sub === 'trabajo' && /^(aceptar|descartar)$/i.test(String(tokens[3] || '')));
  return /sdd-state\.js$/i.test(script) && tokens.some(t => /^--(approve|accept-exception)$/i.test(String(t)));
};

/** sed y find solo son de lectura en ciertas formas. */
function readOnlyVariant(norm, tokens) {
  if (norm.startsWith('sed ')) return tokens.includes('-n') && !tokens.some(t => /^(-i|--in-place)/.test(t));
  if (norm.startsWith('find ')) return !tokens.some(t => /^-(delete|exec|execdir|ok|okdir|fprint|fprint0|fprintf|fls)$/.test(t));
  return false;
}

/**
 * Comandos que ejecutan OTRO comando (xargs, find -exec) o el texto que reciben (… | sh): se clasifica lo que de
 * verdad se ejecuta. Antes «ls | xargs rm» o «find . -delete» quedaban como «no reconocido» y no como borrado.
 * Devuelve null si el segmento no es de este tipo.
 */
const XARGS_WITH_VALUE = /^-(?:I|L|n|P|s|d|E|a|i)$/;
const STOP_EXEC = new Set([';', '\\;', '+']);
function indirectCommand(tokens, extra) {
  const exe = String(tokens[0] || '').toLowerCase();
  const sub = inner => {
    if (!inner.length) return null;
    const r = classifyCommand(inner.join(' '), extra);
    return r.decision === 'allow' ? { decision: 'allow' } : { ...r, gitRule: false };
  };
  if (exe === 'xargs') {
    let i = 1;
    while (i < tokens.length && /^-/.test(tokens[i])) i += XARGS_WITH_VALUE.test(tokens[i]) ? 2 : 1;
    return sub(tokens.slice(i)) || { decision: 'allow' }; // xargs sin comando = echo
  }
  if (exe === 'find') {
    if (tokens.some(t => /^-delete$/i.test(t))) return { decision: 'ask', critical: true, reason: 'borra archivos o datos (find -delete; decisión crítica)' };
    let worst = null; let exec = false;
    for (let i = 1; i < tokens.length; i++) {
      if (!/^-(?:exec|execdir|ok|okdir)$/i.test(tokens[i])) continue;
      exec = true;
      let j = i + 1;
      while (j < tokens.length && !STOP_EXEC.has(tokens[j])) j++;
      const r = sub(tokens.slice(i + 1, j).filter(t => t !== '{}'));
      if (r && r.decision !== 'allow' && (!worst || rank(r) > rank(worst))) worst = r;
      i = j;
    }
    return worst || (exec ? { decision: 'allow' } : null);
  }
  // «… | sh»: el texto que llega por la tubería se ejecuta como comandos, sin que nadie lo haya visto
  if (/^(?:sh|bash|zsh|dash|ksh|fish|pwsh|powershell|cmd)$/.test(exe) && (tokens.length === 1 || /^(?:-s|-|-i)$/.test(tokens[1] || ''))) {
    return { decision: 'ask', critical: true, reason: 'ejecuta como comandos el texto que recibe (por ejemplo «… | sh»): muéstrale al usuario qué se ejecutará (decisión crítica)' };
  }
  return null;
}
const rank = r => (r.decision === 'deny' ? 3 : r.decision === 'ask' && r.critical ? 2 : r.decision === 'ask' ? 1 : 0);

function classifySegment(seg, extra) {
  const n = normalizeSegment(seg);
  if (n.inner) {
    // Dentro de un envoltorio (cmd /c, bash -lc…) las reglas nativas por prefijo no ven el comando: confirma el harness.
    const r = classifyCommand(n.inner, extra);
    return r.gitRule ? { ...r, gitRule: false } : r;
  }
  const norm = n.norm;
  if (!norm) return { decision: 'allow' };
  const indirect = indirectCommand(n.tokens, extra);
  if (indirect) return indirect;
  if (matchesAny(norm, extra.deny)) return { decision: 'deny', reason: `bloqueado por configuración: "${norm}"` };
  if (/sdd-salida\.js$/i.test(String(n.tokens[1] || ''))) {
    // Comando envuelto por el compactador de salidas: se evalúa el comando real
    let inner = '';
    try { inner = Buffer.from(String(n.tokens[2] || ''), 'base64').toString('utf8'); } catch { /* inválido */ }
    if (!inner.trim()) return { decision: 'deny', reason: 'comando envuelto inválido' };
    const r = classifyCommand(inner, extra);
    return r.gitRule ? { ...r, gitRule: false } : r;
  }
  if (/sdd-harness\.js$/i.test(String(n.tokens[1] || '')) && /^deshacer$/i.test(String(n.tokens[2] || '')) && n.tokens.some(t => /^--confirmar$/i.test(t))) {
    return { decision: 'ask', critical: true, reason: `vuelve los archivos del proyecto a un punto de restauración (decisión del usuario). Muéstrale antes la vista previa. ${ANUNCIA}` };
  }
  if (/sdd-harness\.js$/i.test(String(n.tokens[1] || '')) && /^workspace$/i.test(String(n.tokens[2] || '')) && n.tokens.some(t => /^--aplicar$/i.test(t))) {
    return { decision: 'ask', critical: true, reason: `cambia la configuración de la herramienta de IA (carpetas con acceso): decisión del usuario. ${ANUNCIA}` };
  }
  if (/sdd-harness\.js$/i.test(String(n.tokens[1] || '')) && /^perfil$/i.test(String(n.tokens[2] || '')) && n.tokens.some(t => /^--confirmar$/i.test(t))) {
    return { decision: 'ask', critical: true, reason: `aplica un perfil del harness al proyecto: reemplaza CLAUDE.md, archivos de .claude/ y la configuración del harness (.sdd/harness.json) por los del perfil (decisión del usuario). Muéstrale antes la vista previa, que es el mismo comando sin --confirmar. ${ANUNCIA}` };
  }
  // Worktrees: «listar» y las vistas previas son lectura; crear, mezclar y quitar tocan ramas y carpetas, así que
  // valen lo mismo que el git equivalente (que ya es crítico) aunque se pidan por el script propio.
  if (/sdd-harness\.js$/i.test(String(n.tokens[1] || '')) && /^worktree$/i.test(String(n.tokens[2] || ''))) {
    const sub = String(n.tokens[3] || '').toLowerCase();
    const arg = String(n.tokens[4] || '').replace(/^--.*/, '');
    const confirma = n.tokens.some(t => /^--confirmar$/i.test(t));
    if (sub === 'nuevo') return { decision: 'ask', critical: true, reason: `crea la rama${arg ? ` «${arg}»` : ''} y una carpeta de trabajo nueva, nacida de la rama base (decisión del usuario). ${ANUNCIA}` };
    if (sub === 'sincronizar' && confirma) return { decision: 'ask', critical: true, reason: `mezcla la rama base en la rama de este worktree (decisión del usuario). Muéstrale primero la vista previa, que es «sincronizar» sin --confirmar: qué commits entran, qué archivos cambian y dónde habría conflicto. ${ANUNCIA}` };
    if (sub === 'cerrar' && confirma) return { decision: 'ask', critical: true, reason: `quita la carpeta de trabajo${arg ? ` de «${arg}»` : ''} (decisión del usuario; la rama se conserva). ${ANUNCIA}` };
    if (confirma) return { decision: 'ask', critical: true, reason: `operación de worktree que modifica el proyecto (decisión del usuario). ${ANUNCIA}` };
  }
  if (approvesGate(n.tokens)) return { decision: 'deny', reason: 'solo el usuario aprueba el plan, autoriza excepciones, acepta el trabajo o apaga y enciende el harness (en el chat o desde su terminal); el agente no puede hacerlo' };
  const isGit = norm.startsWith('git ');
  const gitSub = isGit ? norm.slice(4) : '';
  if (isGit && matchesAny(gitSub, R.GIT_COMMIT)) {
    // El mensaje puede traer saltos de línea reales o "\n" literales (-m "feat: x\n\nCo-Authored-By: …")
    // (cada -m es un párrafo: se revisan también por separado)
    const msgs = [];
    for (let i = 2; i < n.tokens.length; i++) {
      const t = String(n.tokens[i]);
      if (t === '--message' || /^-[a-z]*m$/i.test(t)) msgs.push(String(n.tokens[++i] || ''));
      else if (/^--message=/.test(t)) msgs.push(t.slice(10));
      else if (/^-m./.test(t)) msgs.push(t.slice(2));
    }
    const attribution = findAttribution([seg, ...msgs].join('\n').replace(/(?:\\r)?\\n/g, '\n'));
    if (attribution) return { decision: 'deny', reason: `quita la línea de atribución "${attribution}" del mensaje de commit (el usuario no quiere atribuciones de IA en sus commits)` };
    const raw = ['git', ...n.tokens.slice(1)].join(' ');
    const destructive = R.GIT_DESTRUCTIVE.some(re => re.test(raw));
    return { decision: 'ask', critical: true, git: true, gitRule: !destructive, reason: destructive
      ? 'git: reescribe el último commit (--amend; si ya se publicó, obliga a reescribir el remoto). Muestra al usuario el mensaje y qué cambia antes de confirmar (decisión crítica)'
      : 'git: crea un commit (decisión crítica). Muestra al usuario el mensaje de commit y los archivos que incluye antes de confirmar' };
  }
  if (isGit && /alias\./i.test(seg) && /commit/i.test(seg)) {
    return { decision: 'ask', critical: true, git: true, reason: 'git: crea un commit mediante un alias (decisión crítica). Muestra al usuario el comando real, el mensaje y el efecto antes de confirmar' };
  }
  if (matchesAny(norm, R.COMMIT_TOOLS)) {
    return { decision: 'ask', critical: true, git: true, gitRule: true, reason: 'crea commits (y quizá tags o una versión) con una herramienta de versionado (decisión crítica). Muestra al usuario qué commit, versión y tags creará antes de confirmar' };
  }
  // Git local y recuperable (add, fetch, stash push, worktree add, crear una rama): sin confirmación
  if (isGit && (matchesAny(gitSub, R.GIT_LOCAL) || gitSub === 'stash' || /^branch [^\s-]\S*(?: [^\s-]\S*)?$/.test(gitSub))) return { decision: 'allow' };
  if (isGit && matchesAny(gitSub, R.GIT_WRITE)) {
    const raw = ['git', ...n.tokens.slice(1)].join(' ');
    const destructive = R.GIT_DESTRUCTIVE.some(re => re.test(raw));
    // gitRule: la herramienta tiene su propia aprobación nativa para este prefijo (reglas de Codex, permisos de OpenCode)
    return { decision: 'ask', critical: true, git: true, gitRule: !destructive && matchesAny(gitSub, R.GIT_WRITE), reason: destructive
      ? 'git: esta acción descarta cambios o reescribe el remoto y no se puede deshacer fácilmente. Explica al usuario qué se pierde antes de confirmar (decisión crítica)'
      : 'git: modifica el repositorio (decisión crítica). Explica al usuario qué hará el comando' };
  }
  if (R.MCP_READ.test(norm)) return { decision: 'allow' };
  if (R.MCP_MANAGE.test(norm)) return { decision: 'ask', critical: true, reason: 'configura un servidor MCP (agregar, quitar o autenticar): decisión del usuario' };
  if (matchesAny(norm, R.FORGE_WRITE)) return { decision: 'deny', reason: 'escritura en GitHub/GitLab bloqueada (PR, issues, comentarios, releases). Sugiérelo al usuario como texto.' };
  if (/^(sudo|runas|doas|su)\b/.test(norm)) return { decision: 'ask', critical: true, reason: 'requiere privilegios elevados' };
  if (matchesAny(norm, R.INFRA_ASK)) return { decision: 'ask', critical: true, reason: 'comando contra infraestructura, bases de datos o entornos reales (decisión crítica)' };
  if (R.DB_DESTRUCTIVE.some(re => re.test(norm))) return { decision: 'ask', critical: true, reason: 'borra, reinicia o revierte datos de una base de datos (decisión crítica). Explica al usuario qué base y qué datos se pierden antes de confirmar' };
  if (matchesAny(norm, R.DELETE_ASK)) return { decision: 'ask', critical: true, reason: 'borra archivos o datos (decisión crítica)' };
  if (matchesAny(norm, R.DEPS_ASK)) return { decision: 'ask', critical: true, reason: 'agrega o modifica dependencias (decisión crítica)' };
  if (matchesAny(norm, extra.ask)) return { decision: 'ask', critical: true, reason: 'requiere aprobación por configuración' };
  // Redirecciones que escriben archivos (no cuentan 2>&1 ni descartes a null)
  const redirect = seg.replace(/"[^"]*"|'[^']*'/g, '').replace(/\d?>&\d|\d?>>?\s*(\/dev\/null|nul|\$null)\b/gi, '');
  if (/>/.test(redirect)) return { decision: 'ask', reason: 'redirige la salida a un archivo (escritura)' };
  if (isGit && (matchesAny(gitSub, R.GIT_READ) || gitSub === 'branch' || gitSub === 'remote' || gitSub === '--version' || gitSub === 'version')) return { decision: 'allow' };
  if (isGit) return { decision: 'ask', critical: true, git: true, reason: 'git: subcomando que no es de lectura (decisión crítica). Explica al usuario qué hará el comando' };
  if (matchesAny(norm, R.FORGE_READ) || matchesAny(norm, R.SAFE_COMMANDS) || matchesAny(norm, extra.allow) || readOnlyVariant(norm, n.tokens) || ownScript(n.tokens)) return { decision: 'allow' };
  return { decision: extra.fallback, reason: 'comando no reconocido como seguro' };
}

// ---------- ¿El comando puede escribir archivos? (lo que el GATE frena antes de la aprobación) ----------
// Antes de aprobar el plan, la IA debe poder EXPLORAR libremente (leer, buscar, listar, inspeccionar, correr tests):
// solo se frenan los comandos que pueden modificar archivos del proyecto.
const WRITE_TOOLS = new Set(['cp', 'mv', 'mkdir', 'touch', 'tee', 'ln', 'chmod', 'chown', 'truncate', 'install', 'patch', 'dd', 'unzip', 'rsync',
  'set-content', 'add-content', 'out-file', 'new-item', 'copy-item', 'move-item', 'rename-item', 'expand-archive', 'ni', 'sc', 'ac', 'cpi', 'mi', 'rni', 'copy', 'move', 'ren', 'rename', 'xcopy', 'robocopy', 'mklink',
  'vim', 'vi', 'nano', 'code', 'notepad', 'emacs']);
const RUNNERS = new Set(['npm', 'npx', 'pnpm', 'yarn', 'bun', 'bunx', 'make', 'gradle', 'gradlew', './gradlew', 'gradlew.bat', 'mvn', './mvnw', 'mvnw', 'dotnet', 'cargo', 'go', 'ng', 'nest', 'composer', 'flutter', 'dart', 'pod', 'swift', 'deno']);
const INTERPRETERS = new Set(['node', 'python', 'python3', 'py', 'ruby', 'perl', 'php', 'bash', 'sh', 'zsh', 'pwsh', 'powershell', 'cmd', 'osascript', 'deno', 'bun', 'tsx', 'ts-node']);

function segmentMayWrite(seg, extra) {
  const n = normalizeSegment(seg);
  if (n.inner) return mayWrite(n.inner, extra);
  const toks = n.tokens.map(t => String(t).toLowerCase());
  if (!toks.length) return false;
  const redirect = seg.replace(/"[^"]*"|'[^']*'/g, '').replace(/\d?>&\d|\d?>>?\s*(\/dev\/null|nul|\$null)\b/gi, '');
  if (/>/.test(redirect)) return true;
  // xargs / find -exec ejecutan otro comando: se evalúa ese
  const xi = toks.findIndex(t => t === 'xargs' || t === '-exec' || t === '-execdir' || t === '-ok');
  if (xi >= 0 && toks.slice(xi + 1).some(t => WRITE_TOOLS.has(t) || INTERPRETERS.has(t) || /^(sed|perl|rm|del)$/.test(t))) return true;
  const exe = toks[0].replace(/^.*[\\/]/, '').replace(/\.(exe|cmd|bat)$/, '');
  if (exe === 'find' && toks.includes('-delete')) return true;
  // «… | sh»: ejecuta texto como comandos (puede escribir cualquier cosa)
  if (/^(?:sh|bash|zsh|dash|ksh|fish|pwsh|powershell|cmd)$/.test(exe) && (toks.length === 1 || /^(?:-s|-|-i)$/.test(toks[1] || ''))) return true;
  // Linters y tests que corrigen o reescriben archivos (eslint --fix, prettier --write, jest -u…)
  if (toks.some(t => /^(--fix|--write|-w|--fix-type|-u|--updatesnapshot|--update-snapshots?|--update)$/.test(t))) return true;
  if (matchesAny(n.norm, R.SAFE_COMMANDS) || readOnlyVariant(n.norm, n.tokens) || ownScript(n.tokens)) return false;
  if (WRITE_TOOLS.has(exe)) return true;
  if (exe === 'sed') return toks.some(t => /^(-i|--in-place)/.test(t));
  if (/^g?awk$/.test(exe)) return toks.some(t => /inplace/.test(t));
  if (exe === 'git' || /^(gh|glab)$/.test(exe)) return !matchesAny(n.norm.slice(exe.length + 1), R.GIT_READ) && !matchesAny(n.norm, R.FORGE_READ);
  if (RUNNERS.has(exe) || RUNNERS.has(toks[0])) {
    // Versiones, listados e información: lectura. El resto (scripts, generadores, formateadores) puede escribir.
    return !toks.slice(1).every(t => /^(-v|--version|version|-version|--help|-h|help|list|ls|outdated|view|info|why|env|doctor|config|get|show|tree|--info)$/.test(t) || t.startsWith('-'));
  }
  if (INTERPRETERS.has(exe)) return !toks.slice(1).every(t => /^(-v|--version|-V|version|--help|-h)$/.test(t));
  return false; // lectura, búsqueda e inspección (jq, awk, fd, tree, file, du, ps, Get-Item, Test-Path…)
}

// Variables de entorno que apuntan a una carpeta del usuario y que el shell expande (path.resolve no).
const ENV_PATHS = new Set(['TMPDIR', 'TEMP', 'TMP', 'APPDATA', 'LOCALAPPDATA', 'XDG_CONFIG_HOME']);
const HOME_PREFIX = /^(?:~|\$(\w+)|\$\{(\w+)\}|%(\w+)%|\$env:(\w+))(?=$|[\\/])/i;
const UNRESOLVED = /[$`*?%]/;

/**
 * Expande al inicio de una ruta lo que el shell sí expande y `path.resolve` no: "~" y las variables de home,
 * temporal o configuración del usuario. Sin esto "~/.claude/settings.json" se resuelve como un archivo DENTRO
 * del proyecto llamado "~" y se salta las protecciones de rutas (ver checkPath).
 * @returns {string|null} la ruta expandida, o null si el destino no se puede resolver aquí (variable
 *   desconocida o comodín): quien la use debe fallar cerrada, no darla por interna.
 */
function expandPath(target) {
  let t = String(target || '').trim().replace(/^(["'])([\s\S]*)\1$/, '$2');
  const m = HOME_PREFIX.exec(t);
  if (m) {
    const name = (m[1] || m[2] || m[3] || m[4] || 'HOME').toUpperCase();
    const value = m[0] === '~' || name === 'HOME' || name === 'USERPROFILE' ? HOME : (ENV_PATHS.has(name) ? process.env[name] : null);
    if (!value) return null;
    t = path.join(value, t.slice(m[0].length));
  }
  return UNRESOLVED.test(t) ? null : t;
}
/** Variables que el propio comando define («SP=/tmp/x; …», «export X=…»), con su valor sin comillas. */
function assignments(cmd) {
  const vars = {};
  for (const m of String(cmd || '').matchAll(/(?:^|[;&|\n(]\s*|\bexport\s+|\blocal\s+)([A-Za-z_]\w*)=("[^"]*"|'[^']*'|[^\s;&|)]*)/g)) {
    vars[m[1]] = m[2].replace(/^(["'])([\s\S]*)\1$/, '$2');
  }
  return vars;
}

/**
 * Variables de bucles «for V in a b c; do …»: su lista de valores si todos son literales, o null si alguno es
 * dinámico ($x, comodines, sustituciones), en cuyo caso el destino que la use no se resuelve.
 */
function loopVars(cmd) {
  const vars = {};
  for (const m of String(cmd || '').matchAll(/(?:^|[;&|\n(]\s*)for\s+([A-Za-z_]\w*)\s+in\s+([^;\n]*?)\s*(?:;|\n)\s*do\b/g)) {
    const vals = tokenize(m[2]);
    vars[m[1]] = vals.length && vals.every(v => !/[$`*?[\]{}]/.test(v)) ? vals : null;
  }
  return vars;
}

/** Un destino por cada valor de las variables de bucle que usa (máximo 64; si son más, queda sin expandir). */
function expandLoops(target, loops) {
  let out = [target];
  for (const [v, vals] of Object.entries(loops)) {
    if (!vals) continue;
    const re = new RegExp(`\\$\\{${v}\\}|\\$${v}(?!\\w)`, 'g');
    out = out.flatMap(t => (t.search(re) >= 0 ? vals.map(x => t.replace(re, () => x)) : [t]));
    if (out.length > 64) return [target];
  }
  return out;
}

/**
 * Quita el cuerpo de los heredocs cuando lo recibe solo cat o tee (es texto que va a un archivo, no comandos):
 * así «cat > a.ts <<EOF … (x) => x > 0 … EOF» no se lee como comandos ni redirecciones. Si el texto termina en un
 * intérprete, en git o en una sustitución ($(cat <<EOF …)), el cuerpo se sigue analizando.
 */
function stripHeredocs(cmd) {
  const lines = String(cmd || '').split('\n');
  const out = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    out.push(line);
    const m = /(?:^|[^<])<<-?\s*(["']?)([A-Za-z_][\w-]*)\1/.exec(line);
    if (!m) continue;
    const head = line.slice(0, m.index + 1);
    if (/\$\(|`/.test(head)) continue;
    const pipeline = line.replace(/"[^"]*"|'[^']*'/g, '').split(/&&|\|\||;/).find(s => /<</.test(s)) || '';
    const onlyData = pipeline.split('|').every(s => {
      const t = normalizeSegment(s).tokens || [];
      return /^(cat|tee)$/i.test(String(t[0] || '').replace(/^.*[\\/]/, ''));
    });
    if (!onlyData) continue;
    const end = lines.findIndex((l, j) => j > i && l.trim() === m[2]);
    if (end < 0) continue;
    out.push(lines[end]);
    i = end;
  }
  return out.join('\n');
}

/** Reemplaza $X y ${X} por los valores que el mismo comando les dio (hasta 3 pasadas, por variables encadenadas). */
function substitute(target, vars) {
  let t = String(target || '');
  for (let i = 0; i < 3; i++) {
    const next = t.replace(/\$\{(\w+)\}|\$(\w+)/g, (all, a, b) => (Object.hasOwn(vars, a || b) && !/[`]|\$\(/.test(vars[a || b]) ? vars[a || b] : all));
    if (next === t) break;
    t = next;
  }
  return t;
}

/**
 * Resuelve un destino de escritura de un comando: expande las variables definidas en el mismo comando y, si lo único
 * que queda sin resolver es el nombre del archivo (p. ej. «$SP/respaldo_$r.patch»), lo juzga por su carpeta. Una
 * variable en el nombre no cambia de carpeta salvo que traiga separadores: si el comando le da uno, no se resuelve.
 * @returns {string|null} la ruta (o una ruta representativa dentro de su carpeta), o null si no se puede saber.
 */
function resolveTarget(target, vars = {}) {
  const t = substitute(String(target || '').trim().replace(/^(["'])([\s\S]*)\1$/, '$2'), vars);
  const full = expandPath(t);
  if (full) return full;
  const cut = Math.max(t.lastIndexOf('/'), t.lastIndexOf('\\'));
  const name = t.slice(cut + 1);
  // Sin carpeta («> $OUT») la variable puede ser cualquier ruta: no se adivina
  if (cut < 0 || !name || name === '..' || !/\$/.test(name) || /[`*?%]/.test(name)) return null;
  const used = [...name.matchAll(/\$\{(\w+)\}|\$(\w+)/g)].map(m => m[1] || m[2]);
  if (used.some(v => Object.hasOwn(vars, v) && /[\\/]|\.\./.test(vars[v]))) return null;
  const dir = expandPath(t.slice(0, cut) || '/');
  return dir ? path.join(dir, name.replace(/[^\w.-]/g, '_')) : null;
}

/** Destinos de redirecciones (> y >>) fuera de comillas, sin descartes (/dev/null, nul) ni duplicaciones (>&2). */
function redirectTargets(seg) {
  const out = [];
  let q = null;
  for (let i = 0; i < seg.length; i++) {
    const ch = seg[i];
    if (q) { if (ch === q) q = null; continue; }
    if (ch === '"' || ch === "'") { q = ch; continue; }
    if (ch !== '>') continue;
    if (seg[i + 1] === '&') { i++; continue; }
    if (seg[i + 1] === '>') i++;
    let j = i + 1;
    while (seg[j] === ' ' || seg[j] === '\t') j++;
    let t = '';
    if (seg[j] === '"' || seg[j] === "'") { const e = seg.indexOf(seg[j], j + 1); t = seg.slice(j + 1, e < 0 ? undefined : e); i = e < 0 ? seg.length : e; } else {
      const m = /^[^\s;&|<>]+/.exec(seg.slice(j)); t = m ? m[0] : ''; i = j + t.length - 1;
    }
    if (t && !/^(\/dev\/null|nul|\$null)$/i.test(t)) out.push(t);
  }
  return out;
}

const PS_PATH_FLAG = /^-(path|literalpath|filepath|destination)$/i;
/**
 * Rutas que un comando escribe de forma reconocible: redirecciones, sed/perl -i, cp/mv/install/ln, tee/touch/truncate,
 * dd of=, cmdlets de PowerShell. Es de mejor esfuerzo (no es un sandbox): sirve para que Bash no se salte las
 * protecciones que sí tienen las ediciones (.git, configuración del harness y de los hooks, fuera del proyecto).
 */
function writeTargets(cmd) {
  const out = [];
  for (const seg of splitSegments(String(cmd || ''))) {
    const n = normalizeSegment(seg);
    if (n.inner) { out.push(...writeTargets(n.inner)); continue; }
    out.push(...redirectTargets(seg));
    // Los argumentos de la herramienta, sin las redirecciones (ya contadas arriba)
    const bare = normalizeSegment(seg.replace(/\d?>&\d|\d?>>?\s*("[^"]*"|'[^']*'|[^\s;&|<>]+)/g, ' '));
    const toks = bare.tokens || [];
    const exe = String(toks[0] || '').toLowerCase();
    const args = toks.slice(1);
    const plain = args.filter(t => !/^-/.test(t));
    if ((exe === 'sed' || exe === 'perl') && args.some(t => /^(--in-place|-[a-zA-Z]*i)/.test(t))) {
      // Archivos = argumentos sueltos, salvo el script (el primero, si no vino con -e/-f) y los valores de -e/-f
      let script = !args.some(t => /^(-e|--expression|-f|--file)$/.test(t));
      for (let i = 0; i < args.length; i++) {
        if (/^(-e|--expression|-f|--file)$/.test(args[i])) { i++; continue; }
        if (/^-/.test(args[i])) continue;
        if (script) { script = false; continue; }
        out.push(args[i]);
      }
    } else if (['cp', 'mv', 'install', 'ln', 'rsync', 'copy', 'move', 'xcopy', 'copy-item', 'move-item', 'cpi', 'mi', 'rename-item', 'rni', 'ren', 'rename'].includes(exe)) {
      const flagged = args.findIndex(t => PS_PATH_FLAG.test(t) && /destination/i.test(t));
      if (flagged >= 0 && args[flagged + 1]) out.push(args[flagged + 1]);
      else if (plain.length) out.push(plain[plain.length - 1]);
    } else if (['tee', 'touch', 'truncate', 'mkdir'].includes(exe)) out.push(...plain);
    else if (exe === 'robocopy' && plain[1]) out.push(plain[1]);
    else if (exe === 'dd') out.push(...args.filter(t => /^of=/.test(t)).map(t => t.slice(3)));
    else if (['set-content', 'add-content', 'out-file', 'new-item', 'sc', 'ac', 'ni'].includes(exe)) {
      const flagged = args.findIndex(t => PS_PATH_FLAG.test(t));
      if (flagged >= 0 && args[flagged + 1]) out.push(args[flagged + 1]);
      else if (plain.length) out.push(plain[0]);
    }
  }
  return [...new Set(out.filter(Boolean))];
}

/** ¿Puede el comando modificar archivos? (para el GATE: antes de aprobar, explorar sí, escribir no) */
function mayWrite(cmd, extra = {}) {
  const raw = stripHeredocs(String(cmd || ''));
  // Sustituciones simples $(…): se evalúa lo de adentro ($(grep …) lee; $(sed -i …) escribe). Las anidadas o con
  // comillas invertidas no se analizan: se tratan como escritura.
  const SUB = /\$\(([^()]*)\)/g;
  const outer = raw.replace(SUB, 'SUSTITUCION');
  if (/\$\(|`/.test(outer)) return true;
  if ([...raw.matchAll(SUB)].some(m => mayWrite(m[1], extra))) return true;
  return splitSegments(outer).some(seg => segmentMayWrite(seg, extra));
}

/** Clasifica un comando completo (posiblemente compuesto). El peor segmento decide. */
function classifyCommand(cmd, extra) {
  const raw = String(cmd || '');
  for (const re of R.DANGEROUS) if (re.test(raw)) return { decision: 'deny', reason: 'comando destructivo bloqueado' };
  if (!extra.allowSecrets) {
    const ref = secretReference(raw);
    if (ref) return { decision: 'deny', reason: `el comando usa un archivo con secretos (${ref}): los secretos no se leen ni se escriben` };
  }
  if (/\.sdd-orquestador[\\/]+estado\b/i.test(raw)) return { decision: 'deny', reason: 'el estado del harness solo lo modifica el propio harness' };
  const hasSubst = /\$\(|`/.test(raw);
  let result = { decision: 'allow' };
  if (hasSubst) {
    // Sustitución de comandos: se evalúa el interior; como mínimo se pregunta.
    const inner = [...raw.matchAll(/\$\(([^)]*)\)|`([^`]*)`/g)].map(m => m[1] || m[2] || '');
    const results = inner.map(i => classifyCommand(i, extra));
    const worst = results.find(r => r.decision === 'deny');
    if (worst) return worst;
    // Una decisión crítica escondida en la sustitución (p. ej. $(git commit …)) sigue siendo crítica y no se
    // delega en la aprobación nativa de la herramienta (sus reglas por prefijo no la ven).
    const crit = results.find(r => r.decision === 'ask' && r.critical);
    if (crit) result = { ...crit, gitRule: false };
  }
  for (const seg of splitSegments(raw)) {
    const r = classifySegment(seg, extra);
    if (r.decision === 'deny') return r;
    if (r.decision === 'ask' && (result.decision !== 'ask' || (r.critical && !result.critical))) result = r;
  }
  if (hasSubst && result.decision === 'allow') return { decision: 'ask', reason: 'contiene sustitución de comandos' };
  return result;
}

// Carpeta temporal del sistema en sus distintas formas (en Windows puede venir con nombre corto 8.3; en macOS, /private).
const TMP_DIRS = (() => {
  const base = [os.tmpdir(), process.env.TEMP, process.env.TMP, process.env.TMPDIR].filter(Boolean);
  const out = [];
  for (const d of base) {
    out.push(path.resolve(d));
    try { out.push(fs.realpathSync(d)); } catch { /* no existe */ }
    try { out.push(fs.realpathSync.native(d)); } catch { /* no existe */ }
  }
  return [...new Set(out)];
})();

// Configuración que protege al propio agente: cambiarla es decisión del usuario.
const AGENT_CONFIG_FILES = ['.claude/settings.json', '.claude/settings.local.json', '.codex/hooks.json', '.codex/config.toml',
  '.gemini/settings.json', '.cursor/hooks.json', '.config/opencode/opencode.json'];
const AGENT_CONFIG_DIRS = ['.codex/rules', '.copilot/hooks', '.copilot/session-state', '.codex/sessions', '.codex/archived_sessions', '.claude/projects', '.github/hooks', '.config/opencode/plugins', '.config/opencode/plugin', '.opencode/plugins', '.opencode/plugin'];

// Configuración de servidores MCP: el agente puede conectarlos, pero siempre con confirmación del usuario.
const MCP_CONFIG_FILES = ['.claude.json', '.mcp.json', '.cursor/mcp.json', '.vscode/mcp.json', '.copilot/mcp-config.json', '.gemini/settings.json',
  '.codex/config.toml', '.config/opencode/opencode.json', 'opencode.json', '.config/Code/User/mcp.json', 'AppData/Roaming/Code/User/mcp.json',
  'Library/Application Support/Code/User/mcp.json'];

class Policy {
  /**
   * @param {object} o
   * @param {string} o.root raíz del proyecto
   * @param {object} [o.config] sección "permisos" de la configuración del harness
   */
  constructor({ root, config = {}, folders = [], repos = [] }) {
    this.root = path.resolve(root);
    // Carpetas del espacio de trabajo (workspace multi-raíz o declarado): cuentan como "dentro"
    this.folders = [this.root, ...folders.map(f => path.resolve(f)).filter(f => !isInside(this.root, f))];
    // Repositorios cuyos worktrees también cuentan como "dentro" (la raíz, las carpetas y los proyectos del espacio)
    this.repos = [...new Set([...this.folders, ...repos.map(f => path.resolve(f))])];
    this._worktrees = null;
    this.extra = {
      allow: config.permitir || [],
      ask: config.preguntar || [],
      deny: config.denegar || [],
      fallback: config.porDefecto === 'deny' ? 'deny' : 'ask',
      allowSecrets: !!config.permitirSecretos,
    };
    const inHome = rel => path.join(HOME, rel);
    this.protectedFiles = [...AGENT_CONFIG_FILES.map(inHome), ...AGENT_CONFIG_FILES.map(f => path.join(this.root, f)), path.join(this.root, '.sdd', 'harness.json')];
    this.protectedDirs = [SDD_HOME, ...AGENT_CONFIG_DIRS.map(inHome), ...AGENT_CONFIG_DIRS.map(d => path.join(this.root, d))];
    this.stateDir = path.join(SDD_HOME, 'estado');
    this.mcpFiles = [...MCP_CONFIG_FILES.map(inHome), ...MCP_CONFIG_FILES.map(f => path.join(this.root, f))];
  }

  /** Worktrees de los repositorios del proyecto que quedan fuera de sus carpetas (se calcula una vez, solo si hace falta). */
  worktrees() {
    if (!this._worktrees) {
      const W = require('./worktree');
      const all = this.repos.flatMap(r => { try { return W.family(r); } catch { return []; } });
      this._worktrees = [...new Set(all.map(d => path.resolve(d)))].filter(d => !this.folders.some(f => isInside(f, d)));
    }
    return this._worktrees;
  }

  isSecret(abs) {
    if (this.extra.allowSecrets) return false;
    if (R.SECRET_EXCEPTIONS.some(re => re.test(abs))) return false;
    return R.SECRET_FILES.some(re => re.test(abs));
  }

  /**
   * Decide si un comando de shell puede ejecutarse.
   * @returns {{decision:'allow'|'ask'|'deny', reason?:string, critical?:boolean}}
   */
  checkCommand(command) {
    // El cuerpo de un heredoc que va a un archivo (cat/tee) es contenido, no comandos
    const cmd = stripHeredocs(command);
    const r = classifyCommand(cmd, this.extra);
    if (r.decision === 'deny') return r;
    // Lo que el comando escribe de forma reconocible pasa por las mismas protecciones que una edición
    const vars = assignments(cmd);
    const loops = loopVars(cmd);
    for (const target of writeTargets(cmd)) {
      for (const t of expandLoops(target, loops)) {
        const resolved = resolveTarget(t, vars);
        // Sin poder resolver el destino, es crear o modificar archivos: lo cubre el plan aprobado (el GATE lo frena
        // antes de aprobar). Lo que sí se resuelve pasa por las protecciones (.git, configuración, fuera del proyecto).
        if (!resolved) continue;
        const p = this.checkPath(resolved, 'write');
        if (p.decision === 'deny') return { decision: 'deny', reason: `${p.reason} (tampoco por comandos)` };
        if (p.decision === 'ask' && p.critical && !(r.decision === 'ask' && r.critical)) {
          return { decision: 'ask', critical: true, reason: `${p.reason} — el comando escribe ${p.inside ? p.rel : p.abs}` };
        }
      }
    }
    return r;
  }

  /**
   * Decide si una ruta puede leerse o escribirse.
   * @param {string} p ruta (relativa a la raíz o absoluta)
   * @param {'read'|'write'} mode
   */
  checkPath(p, mode) {
    const abs = path.resolve(this.root, expandPath(p) || String(p || '.'));
    const rel = relPosix(this.root, abs);
    let inside = this.folders.some(f => isInside(f, abs));
    // Un worktree del mismo repositorio (p. ej. ../api-29563, creado para una tarea) es parte del proyecto
    const worktree = !inside && this.worktrees().find(d => isInside(d, abs));
    if (worktree) inside = true;
    if (this.isSecret(abs)) return { decision: 'deny', abs, rel, inside, reason: `archivo con secretos (${path.basename(abs)}): no se lee ni se escribe` };
    // Memoria de los proyectos (~/.sdd-orquestador/proyectos/<id>/memoria/): la del agente, fuera del repo. Se lee y
    // se escribe sin preguntar, sin secretos (lo revisa quien recibe memoriaAgente).
    if (MD.isMemoryPath(abs)) return { decision: 'allow', abs, rel, inside, memoriaAgente: true };
    // La memoria ya no va en el repositorio: una escritura en .sdd/memoria se redirige a su carpeta.
    if (mode === 'write' && inside && /(^|\/)\.sdd\/memoria(\/|$)/.test(rel)) {
      return { decision: 'deny', abs, rel, inside, reason: `la memoria del proyecto ya no se guarda en el repositorio: escríbela en ${MD.dir(abs.split(/[\\/]\.sdd[\\/]memoria(?:[\\/]|$)/)[0]).replace(/\\/g, '/')}` };
    }
    if (mode === 'read') return { decision: inside ? 'allow' : 'ask', abs, rel, inside, reason: inside ? undefined : 'lectura fuera del proyecto' };
    if (isInside(this.stateDir, abs)) return { decision: 'deny', abs, rel, inside, reason: 'el estado del harness solo lo modifica el propio harness' };
    // Memoria automática de Claude Code (~/.claude/projects/<proyecto>/memory/): notas del propio agente, no su
    // configuración ni sus transcripciones (esas siguen protegidas). Quien la usa revisa que no lleve secretos.
    if (/^\.claude\/projects\/[^/]+\/memory(\/|$)/.test(relPosix(HOME, abs))) return { decision: 'allow', abs, rel, inside, memoriaAgente: true };
    if (worktree) {
      // Las mismas protecciones de configuración que en la raíz, ahora relativas al worktree
      const wrel = relPosix(worktree, abs);
      if (AGENT_CONFIG_FILES.includes(wrel) || AGENT_CONFIG_DIRS.some(d => wrel === d || wrel.startsWith(d + '/'))) {
        return { decision: 'ask', critical: true, abs, rel, inside, reason: 'modifica la configuración del harness o de los hooks del agente (el agente no cambia sus propias protecciones sin permiso del usuario)' };
      }
    }
    if (this.mcpFiles.some(f => isInside(f, abs)) && !this.protectedDirs.some(d => isInside(d, abs))) {
      return { decision: 'ask', critical: true, abs, rel, inside, reason: 'configura servidores MCP o la herramienta de IA (decisión del usuario). Muéstrale el cambio exacto' };
    }
    if (this.protectedFiles.some(f => isInside(f, abs)) || this.protectedDirs.some(d => isInside(d, abs))) {
      return { decision: 'ask', critical: true, abs, rel, inside, reason: 'modifica la configuración del harness o de los hooks del agente (el agente no cambia sus propias protecciones sin permiso del usuario)' };
    }
    if (inside && /(^|\/)\.git(\/|$)/.test(rel)) return { decision: 'deny', abs, rel, inside, reason: 'no se edita .git a mano: usa comandos git (piden confirmación)' };
    // La configuración del harness de CUALQUIER proyecto del espacio (no solo la de la raíz)
    if (inside && /(^|\/)\.sdd\/harness\.json$/.test(rel)) return { decision: 'ask', critical: true, abs, rel, inside, reason: 'modifica la configuración del harness de un proyecto (el agente no cambia sus propias protecciones sin permiso del usuario)' };
    if (!inside) {
      // Archivos temporales del sistema (borradores, salidas de pruebas): libres. El resto, decisión del usuario.
      if (TMP_DIRS.some(d => isInside(d, abs))) return { decision: 'allow', abs, rel, inside, temporal: true };
      return { decision: 'ask', critical: true, abs, rel, inside, reason: 'escribe fuera del proyecto (decisión del usuario). Muéstrale la ruta exacta' };
    }
    return { decision: 'allow', abs, rel, inside };
  }
}

module.exports = { Policy, splitSegments, normalizeSegment, classifyCommand, matchPattern, tokenize, secretReference, mayWrite, writeTargets, expandPath, resolveTarget, assignments, loopVars, stripHeredocs };
