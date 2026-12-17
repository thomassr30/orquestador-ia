'use strict';
// Ediciones automáticas: una edición dentro del proyecto que pasó todos los controles del harness se permite sin el
// diálogo nativo de Claude Code o Copilot (que si no pregunta por cada archivo). Lo demás no cambia.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { project, tmp } = require('./helpers');
process.env.SDD_HOME = tmp('sdd-home-');
const core = require('../src/core');
const { HOME } = require('../src/paths');

const E = (root, event, extra = {}) => core.handle({ event, root, sessionId: 's', host: 'claude', nativeAsk: true, ...extra });
const edit = (p, contents = ['x']) => ({ tool: { kind: 'edit', name: 'Write', paths: [p], contents } });

test('edición validada: allow con diálogo nativo; sin él (Codex y otros) el harness no opina', async () => {
  const d = project({ 'a.js': '1', '.sdd/harness.json': JSON.stringify({ gate: 'nunca' }) });
  const r = await E(d, 'pre', edit('a.js'));
  assert.strictEqual(r.decision, 'allow');
  assert.match(r.reason, /edición validada/);
  assert.strictEqual(await E(d, 'pre', { host: 'codex', nativeAsk: false, ...edit('a.js') }), null, 'Codex: sin decisión, como antes');
});

test('lo que no pasa los controles no se permite: GATE pendiente, secretos, fuera del proyecto, configuración protegida', async () => {
  const d = project({ 'a.js': '1' });
  await E(d, 'prompt', { prompt: 'agrega la exportación a Excel en el listado de clientes' });
  assert.strictEqual((await E(d, 'pre', edit('a.js'))).decision, 'deny', 'GATE pendiente');
  const libre = project({ 'a.js': '1', '.sdd/harness.json': JSON.stringify({ gate: 'nunca' }) });
  assert.strictEqual((await E(libre, 'pre', edit('src/conf.ts', [`const k = "AKIA${'ABCDEFGHIJKLMNOP'}";`]))).decision, 'deny', 'secreto en el código');
  assert.strictEqual((await E(libre, 'pre', edit('.env'))).decision, 'deny', 'archivo de secretos');
  assert.strictEqual((await E(libre, 'pre', edit('.sdd/harness.json', ['{}']))).decision, 'ask', 'configuración del harness: confirmación');
  assert.notStrictEqual((await E(libre, 'pre', edit(path.join(HOME, 'fuera-del-proyecto.txt'))) || {}).decision, 'allow', 'fuera del proyecto no se permite solo');
});

test('se apaga con permisos.edicionesAutomaticas: false', async () => {
  const d = project({ 'a.js': '1', '.sdd/harness.json': JSON.stringify({ gate: 'nunca', permisos: { edicionesAutomaticas: false } }) });
  assert.strictEqual(await E(d, 'pre', edit('a.js')), null);
});

test('memoria automática de Claude: sin confirmación, pero sin secretos', async () => {
  const d = project({ 'a.js': '1', '.sdd/harness.json': JSON.stringify({ gate: 'nunca' }) });
  const mem = path.join(HOME, '.claude', 'projects', 'c--x', 'memory', 'nota.md');
  assert.strictEqual((await E(d, 'pre', edit(mem, ['el build usa vitest']))).decision, 'allow');
  assert.strictEqual((await E(d, 'pre', edit(mem, ['token: ghp_' + 'a'.repeat(36)]))).decision, 'deny');
  assert.ok(!fs.existsSync(mem), 'la prueba no escribe en el home real');
});
