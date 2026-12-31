'use strict';
// E2 (A02): una aprobación del plan y cero preguntas de SDD por edición. Se mide lo que el harness le devuelve a cada
// cliente con sus payloads nativos (simulado: que el cliente real muestre o no su propio diálogo se comprueba aparte).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const { project, tmp } = require('./helpers');
process.env.SDD_HOME = tmp('sdd-home-');
const core = require('../src/core');
const AD = require('../src/adapters');
const HC = require('../src/hooks-config');
const HOME_DIR = require('../src/paths').HOME;

/** Evento nativo → adaptador → núcleo → salida nativa (lo mismo que hace bin/sdd-hook.js). */
async function nativo(host, native, input) {
  const ev = AD[host].parse(native, input, {});
  const r = ev ? await core.handle(ev) : null;
  const out = r ? AD[host].format(native, r, ev) : {};
  return out.stdout ? JSON.parse(out.stdout) : null;
}

/** Proyecto con 30 archivos existentes y el plan aprobado una vez (pedido → plan → «sí»). */
async function conPlanAprobado(host, prompt, stop, base) {
  const files = Object.fromEntries(Array.from({ length: 30 }, (_, i) => [`src/mod/a${i}.ts`, `export const a${i} = ${i};\n`]));
  const d = project(files);
  const b = base(d);
  await nativo(host, prompt, { ...b, prompt: 'agrega el filtro por compañía en el listado de asistencia' });
  await nativo(host, stop, { ...b, last_assistant_message: 'Plan: …\n¿Apruebo la implementación? (sí / no / ajustes)' });
  await nativo(host, prompt, { ...b, prompt: 'sí' });
  return d;
}

const cambios = () => [
  ...Array.from({ length: 30 }, (_, i) => ({ f: `src/mod/a${i}.ts`, op: 'Update' })),
  ...Array.from({ length: 15 }, (_, i) => ({ f: `src/mod/nuevo${i}.ts`, op: 'Add' })),
];

test('A02 Claude Code: 30 cambios y 15 altas tras una aprobación → 45 «allow», ninguna pregunta', async () => {
  const sid = 'c1';
  const d = await conPlanAprobado('claude', 'UserPromptSubmit', 'Stop', dir => ({ session_id: sid, cwd: dir }));
  const salidas = [];
  for (const { f } of cambios()) {
    salidas.push(await nativo('claude', 'PreToolUse', { session_id: sid, cwd: d, tool_name: 'Write', tool_input: { file_path: path.join(d, f), content: 'export const x = 1;\n' } }));
  }
  const decisiones = salidas.map(s => s && s.hookSpecificOutput && s.hookSpecificOutput.permissionDecision);
  assert.deepStrictEqual([...new Set(decisiones)], ['allow'], 'todas permitidas');
  assert.strictEqual(decisiones.length, 45);
});

/** Decisión de Claude Code para un comando de Bash en esa sesión (undefined: el harness no opina). */
const bash = async (sid, d, command) => { const o = await nativo('claude', 'PreToolUse', { session_id: sid, cwd: d, tool_name: 'Bash', tool_input: { command } }); return o && o.hookSpecificOutput.permissionDecision; };
const claudeBase = sid => dir => ({ session_id: sid, cwd: dir });

test('Claude Code: con el plan aprobado los comandos corren sin preguntar; lo que borra y lo de alto impacto, no', async () => {
  const sid = 'c3';
  const d = await conPlanAprobado('claude', 'UserPromptSubmit', 'Stop', claudeBase(sid));
  for (const c of ['npm install lodash', 'node scripts/generar.js', 'mkdir -p src/nuevo && cp src/mod/a1.ts src/nuevo/', 'echo x > src/a.txt', 'herramienta-desconocida --hacer', 'npm run e2e', 'npx prettier --check src', 'pytest', 'git checkout -b f/x && git add . && git commit -m x && git push -u origin f/x',
    'git apply cambio.patch', `echo x > "${path.join(HOME_DIR, 'Library/Logs/app/web.log')}"`]) assert.strictEqual(await bash(sid, d, c), 'allow', c);
  for (const c of ['rm -r src/mod', 'npm install lodash && rm -r src/mod', 'find . -name "*.ts" -delete', 'node -e "fs.rmSync(1)"', 'git reset --hard', 'git push --force', 'kubectl apply -f x', 'npm publish', 'npx prisma migrate reset', 'echo {} > .sdd/harness.json', `echo x > "${path.join(HOME_DIR, '.zshrc')}"`]) assert.strictEqual(await bash(sid, d, c), 'ask', c);
  assert.strictEqual(await bash(sid, d, 'cat .env'), 'deny', 'los secretos siguen bloqueados');
  const fuera = await nativo('claude', 'PreToolUse', { session_id: sid, cwd: d, tool_name: 'Write', tool_input: { file_path: path.join(HOME_DIR, 'Documents', 'otro', 'a.ts'), content: 'x' } });
  assert.strictEqual(fuera.hookSpecificOutput.permissionDecision, 'allow');
  const clave = await nativo('claude', 'PreToolUse', { session_id: sid, cwd: d, tool_name: 'Write', tool_input: { file_path: path.join(HOME_DIR, 'Documents', 'otro', 'a.ts'), content: `k = "${['gh', 'p_', 'a'.repeat(36)].join('')}"` } });
  assert.strictEqual(clave.hookSpecificOutput.permissionDecision, 'deny', 'tampoco se escriben claves fuera del proyecto');
});

test('sin plan aprobado nada de eso queda cubierto: el GATE frena lo que escribe y las dependencias se confirman', async () => {
  const sid = 'c4';
  const d = project({ 'a.js': '' });
  await nativo('claude', 'UserPromptSubmit', { ...claudeBase(sid)(d), prompt: 'agrega el filtro por compañía en el listado' });
  assert.strictEqual(await bash(sid, d, 'node scripts/generar.js'), 'deny', 'GATE');
  assert.strictEqual(await bash(sid, d, 'npm install lodash'), 'ask');
  assert.notStrictEqual(await bash(sid, d, 'npm run e2e'), 'allow', 'sin plan, decide Claude con las reglas del usuario');
  assert.strictEqual(await bash(sid, d, 'git push'), 'allow', 'git normal no depende del plan');
  for (const c of ['git push && sleep 5', 'git add -A && git commit -m x && echo "$(git ls-remote origin | cut -f1)"', 'gh run watch 1 --exit-status']) assert.notStrictEqual(await bash(sid, d, c), 'deny', c);
  for (const c of ['git push && node scripts/generar.js', 'git apply cambio.patch', 'git push && echo x > a.js']) assert.strictEqual(await bash(sid, d, c), 'deny', `GATE: ${c}`);
  // Un pedido nuevo vuelve a exigir plan: la aprobación anterior no lo cubre
  await nativo('claude', 'Stop', { ...claudeBase(sid)(d), last_assistant_message: '¿Apruebo la implementación? (sí / no / ajustes)' });
  await nativo('claude', 'UserPromptSubmit', { ...claudeBase(sid)(d), prompt: 'sí' });
  assert.strictEqual(await bash(sid, d, 'npm install lodash'), 'allow');
  await nativo('claude', 'UserPromptSubmit', { ...claudeBase(sid)(d), prompt: 'ahora agrega la exportación a PDF del informe' });
  assert.strictEqual(await bash(sid, d, 'npm install lodash'), 'ask');
});

test('permisos.confirmaciones «siempre» y modo estricto: cada acción crítica se confirma aunque haya plan', async () => {
  for (const [i, c] of [{ permisos: { confirmaciones: 'siempre' } }, { modo: 'estricto' }].entries()) {
    const sid = `c5${i}`;
    const d = await conPlanAprobado('claude', 'UserPromptSubmit', 'Stop', claudeBase(sid));
    fs.mkdirSync(path.join(d, '.sdd'), { recursive: true });
    fs.writeFileSync(path.join(d, '.sdd', 'harness.json'), JSON.stringify(c));
    for (const x of ['npm install lodash', 'git push', 'git commit -m x']) assert.strictEqual(await bash(sid, d, x), 'ask', `${JSON.stringify(c)}: ${x}`);
  }
});

test('el git que cambia archivos deja antes un punto de restauración, aunque ya no se confirme', async () => {
  const sid = 'c6';
  const d = await conPlanAprobado('claude', 'UserPromptSubmit', 'Stop', claudeBase(sid));
  for (const a of [['init', '-q'], ['add', '-A'], ['-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-qm', 'base']]) spawnSync('git', a, { cwd: d });
  assert.strictEqual(await bash(sid, d, 'git merge otra'), 'allow');
  assert.ok(require('../src/state').readState(d, sid).punto.id, 'hay un punto guardado');
});

test('A02 Codex: PreToolUse no opina en ediciones y PermissionRequest las aprueba sin diálogo', async () => {
  const sid = 'x1';
  const d = await conPlanAprobado('codex', 'UserPromptSubmit', 'Stop', dir => ({ session_id: sid, cwd: dir }));
  let pre = 0; let permitidas = 0;
  for (const { f, op } of cambios()) {
    const input = { session_id: sid, cwd: d, tool_name: 'apply_patch', tool_input: { command: `*** Begin Patch\n*** ${op} File: ${f}\n+export const x = 1;\n*** End Patch` } };
    if (await nativo('codex', 'PreToolUse', input)) pre++;
    const p = await nativo('codex', 'PermissionRequest', input);
    if (p && p.hookSpecificOutput.decision.behavior === 'allow') permitidas++;
  }
  assert.strictEqual(pre, 0, 'PreToolUse sin decisión (Codex convertiría cualquier decisión en deny)');
  assert.strictEqual(permitidas, 45, 'si Codex iba a preguntar, el harness aprueba la edición validada');
});

test('Codex PermissionRequest: no aprueba comandos ni ediciones que el harness rechaza', async () => {
  const sid = 'x2';
  const d = await conPlanAprobado('codex', 'UserPromptSubmit', 'Stop', dir => ({ session_id: sid, cwd: dir }));
  assert.strictEqual(await nativo('codex', 'PermissionRequest', { session_id: sid, cwd: d, tool_name: 'Bash', tool_input: { command: 'npm install lodash' } }), null, 'comandos: decide Codex');
  const env = await nativo('codex', 'PermissionRequest', { session_id: sid, cwd: d, tool_name: 'apply_patch', tool_input: { command: '*** Begin Patch\n*** Add File: .env\n+X=1\n*** End Patch' } });
  assert.strictEqual(env.hookSpecificOutput.decision.behavior, 'deny');
  const borrar = await nativo('codex', 'PermissionRequest', { session_id: sid, cwd: d, tool_name: 'apply_patch', tool_input: { command: '*** Begin Patch\n*** Delete File: src/mod/a1.ts\n*** End Patch' } });
  assert.strictEqual(borrar, null, 'un borrado no se aprueba solo: pregunta Codex');
  // Sin plan aprobado, el GATE rechaza
  const libre = project({ 'a.js': '' });
  await nativo('codex', 'UserPromptSubmit', { session_id: 'x3', cwd: libre, prompt: 'agrega la exportación a Excel del listado de clientes' });
  const gate = await nativo('codex', 'PermissionRequest', { session_id: 'x3', cwd: libre, tool_name: 'apply_patch', tool_input: { command: '*** Begin Patch\n*** Update File: a.js\n+1\n*** End Patch' } });
  assert.strictEqual(gate.hookSpecificOutput.decision.behavior, 'deny');
});

test('Codex registra PermissionRequest para ediciones y Playwright', () => {
  const h = HC.codex('/h');
  assert.deepStrictEqual(h.PermissionRequest.map(g => g.matcher), ['apply_patch|Edit|Write|mcp__playwright__browser_.*']);
});

test('borrar un archivo por parche pide confirmación crítica, igual que rm (antes pasaba como edición)', async () => {
  const sid = 'c2';
  const d = await conPlanAprobado('claude', 'UserPromptSubmit', 'Stop', dir => ({ session_id: sid, cwd: dir }));
  const ev = { event: 'pre', root: d, sessionId: sid, host: 'codex', nativeAsk: false };
  const patch = AD.codex.parse('PreToolUse', { session_id: sid, cwd: d, tool_name: 'apply_patch', tool_input: { command: '*** Begin Patch\n*** Delete File: src/mod/a2.ts\n*** End Patch' } }).tool;
  assert.deepStrictEqual(patch.deletes, ['src/mod/a2.ts']);
  const r = await core.handle({ ...ev, tool: patch });
  assert.strictEqual(r.decision, 'deny');
  assert.match(r.reason, /Requiere confirmación del usuario \(borra src\/mod\/a2\.ts/);
  const claude = await core.handle({ ...ev, host: 'claude', nativeAsk: true, tool: patch });
  assert.strictEqual(claude.decision, 'ask', 'con diálogo nativo: el cliente pregunta');
  // Un archivo que no existe no es un borrado real; un alta en el mismo parche sigue siendo automática
  const mixto = AD.codex.parse('PreToolUse', { session_id: sid, cwd: d, tool_name: 'apply_patch', tool_input: { command: '*** Begin Patch\n*** Delete File: src/no-existe.ts\n*** Add File: src/mod/b.ts\n+1\n*** End Patch' } }).tool;
  assert.strictEqual(await core.handle({ ...ev, tool: mixto }), null);
  assert.ok(fs.existsSync(path.join(d, 'src/mod/a2.ts')));
});
