'use strict';
// E2 (A02): una aprobación del plan y cero preguntas de SDD por edición. Se mide lo que el harness le devuelve a cada
// cliente con sus payloads nativos (simulado: que el cliente real muestre o no su propio diálogo se comprueba aparte).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { project, tmp } = require('./helpers');
process.env.SDD_HOME = tmp('sdd-home-');
const core = require('../src/core');
const AD = require('../src/adapters');
const HC = require('../src/hooks-config');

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

test('Codex registra PermissionRequest solo para ediciones', () => {
  const h = HC.codex('/h');
  assert.deepStrictEqual(h.PermissionRequest.map(g => g.matcher), ['apply_patch|Edit|Write']);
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
