'use strict';
// Interruptor del harness por proyecto (sdd-harness apagar / encender): niveles flujo y todo, dónde se guarda,
// qué sigue activo y qué no, el aviso a la IA y el CLI. Cada prueba contrasta con el mismo proyecto encendido.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const { project, tmp, REPO, memFile } = require('./helpers');
process.env.SDD_HOME = tmp('sdd-home-');
const core = require('../src/core');
const S = require('../src/state');
const Ap = require('../src/apagado');
const { loadConfig } = require('../src/config');

const NODE = process.execPath;
const CLI = path.join(REPO, 'bin', 'sdd-harness.js');
const cli = (cwd, ...args) => spawnSync(NODE, [CLI, ...args], { cwd, encoding: 'utf8', env: process.env });
const E = (root, event, extra = {}) => core.handle({ event, root, sessionId: 's', host: 'claude', nativeAsk: true, ...extra });
const shell = command => ({ tool: { kind: 'shell', name: 'Bash', command, paths: [] } });
const edit = (p, contents = ['x']) => ({ tool: { kind: 'edit', name: 'Write', paths: [p], contents } });
const falla = `"${NODE}" -e "require('fs').appendFileSync('corridas.txt','x');process.exit(1)"`;
const corridas = d => { try { return fs.readFileSync(path.join(d, 'corridas.txt'), 'utf8').length; } catch { return 0; } };
const conCfg = (extra = {}) => project({ 'a.js': '1', '.sdd/harness.json': JSON.stringify({ sensores: { alTerminar: ['tests'], comandos: { tests: falla } }, ...extra }) });

// ---------- configuración efectiva ----------

test('flujo: sin GATE, sensores ni tope de sub-agentes; permisos, seguridad y deshacer no se tocan', () => {
  const d = project({ 'a.js': '' });
  const normal = loadConfig(d);
  assert.strictEqual(normal.apagado, false);
  assert.strictEqual(normal.gate, 'auto');
  Ap.apagar(d, 'flujo');
  const c = loadConfig(d);
  assert.strictEqual(c.apagado, 'flujo');
  assert.strictEqual(c.apagadoOrigen, 'local');
  assert.strictEqual(c.gate, 'nunca');
  assert.deepStrictEqual(c.sensores.alTerminar, []);
  assert.deepStrictEqual(c.sensores.obligatorios, []);
  assert.strictEqual(c.sensores.alEditar, false);
  assert.strictEqual(c.presupuesto.modo, 'libre');
  assert.deepStrictEqual(c.seguridad, normal.seguridad);
  assert.deepStrictEqual(c.deshacer, normal.deshacer);
  assert.deepStrictEqual(c.permisos, normal.permisos);
  assert.strictEqual(Ap.encender(d), true);
  assert.strictEqual(loadConfig(d).gate, 'auto', 'al encender vuelve lo de antes');
  assert.strictEqual(Ap.encender(d), false, 'encender dos veces no falla');
});

test('la clave «apagado» de .sdd/harness.json apaga para el equipo; el interruptor local manda sobre ella', () => {
  const d = project({ '.sdd/harness.json': JSON.stringify({ apagado: 'todo' }) });
  assert.strictEqual(loadConfig(d).apagado, 'todo');
  assert.strictEqual(loadConfig(d).apagadoOrigen, 'configuración');
  const t = project({ '.sdd/harness.json': JSON.stringify({ apagado: true }) });
  assert.strictEqual(loadConfig(t).apagado, 'flujo', 'true equivale a flujo');
  const x = project({ '.sdd/harness.json': JSON.stringify({ apagado: 'cualquier-cosa' }) });
  assert.strictEqual(loadConfig(x).apagado, false, 'un valor desconocido no apaga nada');
  Ap.apagar(d, 'flujo');
  assert.strictEqual(loadConfig(d).apagado, 'flujo');
  assert.strictEqual(loadConfig(d).apagadoOrigen, 'local');
});

test('el interruptor vive fuera del repositorio y un archivo ilegible deja el harness encendido', () => {
  const d = project({ 'a.js': '' });
  const file = Ap.apagar(d, 'todo');
  assert.ok(!path.resolve(file).toLowerCase().startsWith(path.resolve(d).toLowerCase()), 'no se escribe nada dentro del proyecto');
  assert.ok(!fs.existsSync(path.join(d, '.sdd')), 'el repo queda intacto');
  fs.writeFileSync(file, '{ esto no es json');
  assert.strictEqual(loadConfig(d).apagado, false, 'ilegible: el harness no se apaga por error');
});

// ---------- nivel flujo ----------

test('flujo: ya no pide plan, pero borrar y los secretos siguen controlados (y encendido sí los pide)', async () => {
  const d = project({ 'a.js': '1' });
  await E(d, 'prompt', { prompt: 'agrega la exportación a Excel en el listado de clientes' });
  assert.ok((await E(d, 'pre', edit('a.js'))).decision, 'encendido: el GATE frena la edición sin plan aprobado');
  Ap.apagar(d, 'flujo');
  assert.strictEqual((await E(d, 'pre', edit('a.js'))).decision, 'allow', 'flujo: edita directo (sin el diálogo nativo)');
  assert.strictEqual((await E(d, 'pre', shell('rm -r src'))).decision, 'ask', 'borrar sigue pidiendo confirmación');
  assert.strictEqual((await E(d, 'pre', shell('npm install x'))).decision, 'ask', 'sin GATE no hay plan que cubra las dependencias');
  assert.ok((await E(d, 'pre', edit(path.join(d, '.env'), ['K=1']))).decision, 'los archivos de secretos siguen protegidos');
});

test('flujo: al terminar no verifica ni exige nada, y no escribe sesion.md en el repo', async () => {
  const on = conCfg();
  await E(on, 'post', edit('a.js'));
  assert.ok((await E(on, 'stop', { lastMessage: 'Listo.' })).block, 'encendido: el test que falla bloquea el fin del turno');
  assert.strictEqual(corridas(on), 1, 'encendido: el sensor corrió');
  assert.ok(fs.existsSync(memFile(process.env.SDD_HOME, on, 'sesion.md')), 'encendido: se guarda el contexto de la sesión, fuera del repo');
  assert.ok(!fs.existsSync(path.join(on, '.sdd/memoria')), 'encendido: nada de memoria dentro del repo');
  const off = conCfg();
  Ap.apagar(off, 'flujo');
  await E(off, 'post', edit('a.js'));
  const r = await E(off, 'stop', { lastMessage: 'Listo.' });
  assert.ok(!r || (!r.block && !r.notice), 'sin bloqueo ni aviso de «no verificado»');
  assert.strictEqual(corridas(off), 0, 'no se corrió ningún sensor');
  assert.ok(!fs.existsSync(path.join(off, '.sdd/memoria/sesion.md')), 'no se escribe en el repo mientras está apagado');
  assert.ok(!fs.existsSync(memFile(process.env.SDD_HOME, off, 'sesion.md')), 'ni en la memoria externa');
});

test('flujo: la IA recibe el aviso al iniciar la sesión y, si ya estaba abierta, una sola vez en el siguiente mensaje', async () => {
  const d = project({ 'a.js': '' });
  Ap.apagar(d, 'flujo');
  const ctx = async (event, extra) => { const r = await E(d, event, extra); return String((r && r.context) || ''); };
  assert.match(await ctx('session', { source: 'startup', sessionId: 'nueva' }), /APAGÓ el flujo del harness.*sdd-harness\.js apagar.*encender/s);
  assert.doesNotMatch(await ctx('prompt', { sessionId: 'nueva', prompt: 'hola' }), /APAGÓ/, 'no se repite: ya iba en el contexto de inicio');
  Ap.encender(d);
  await ctx('session', { source: 'startup', sessionId: 'abierta' });
  Ap.apagar(d, 'flujo');
  assert.match(await ctx('prompt', { sessionId: 'abierta', prompt: 'dame una mano con esto' }), /APAGÓ el flujo del harness/);
  assert.doesNotMatch(await ctx('prompt', { sessionId: 'abierta', prompt: 'sigue con lo mismo' }), /APAGÓ/, 'una sola vez por sesión');
  Ap.encender(d);
  assert.match(await ctx('prompt', { sessionId: 'abierta', prompt: 'listo, seguimos' }), /volvió a encender el harness/);
});

// ---------- nivel todo ----------

test('todo: el harness no decide nada y solo avisa al iniciar la sesión', async () => {
  const d = conCfg();
  Ap.apagar(d, 'todo');
  assert.strictEqual(await E(d, 'pre', shell('rm -r src')), null);
  assert.strictEqual(await E(d, 'pre', edit(path.join(d, '.env'), ['K=1'])), null, 'tampoco protege secretos');
  assert.strictEqual(await E(d, 'prompt', { prompt: 'agrega un botón de exportar' }), null);
  assert.strictEqual(await E(d, 'post', edit('a.js')), null);
  assert.strictEqual(await E(d, 'stop', { lastMessage: 'Listo.' }), null);
  assert.strictEqual(corridas(d), 0);
  assert.match((await E(d, 'session', { source: 'startup' })).context, /APAGÓ el harness por completo/);
});

test('todo: si el usuario enciende con la sesión abierta, la IA se entera en el siguiente mensaje', async () => {
  const d = project({ 'a.js': '' });
  Ap.apagar(d, 'todo');
  await E(d, 'session', { source: 'startup', sessionId: 'viva' });
  Ap.encender(d);
  assert.match((await E(d, 'prompt', { sessionId: 'viva', prompt: 'seguimos' })).context, /volvió a encender el harness/);
  assert.strictEqual((await E(d, 'pre', shell('rm -r src'))).decision, 'ask', 'las protecciones vuelven');
});

// ---------- la IA no puede apagar su propio control ----------

test('la IA no puede apagar ni encender el harness: lo deniega la política y lo bloquea el hook', () => {
  const { Policy } = require('../src/policy');
  const p = new Policy({ root: project({}) });
  const script = 'C:/Users/Alguien/.sdd-orquestador/bin/sdd-harness.js';
  for (const c of ['apagar', 'apagar --todo --confirmar', 'encender'])
    assert.strictEqual(p.checkCommand(`node "${script}" ${c}`).decision, 'deny', c);
  const d = project({ 'a.js': '' });
  const r = spawnSync(NODE, [path.join(REPO, 'bin', 'sdd-hook.js'), 'claude', 'PreToolUse'], { input: JSON.stringify({ session_id: 'h1', cwd: d, tool_name: 'Bash', tool_input: { command: `node "${script}" apagar --todo --confirmar` } }), encoding: 'utf8', env: process.env });
  assert.strictEqual(JSON.parse(r.stdout).hookSpecificOutput.permissionDecision, 'deny');
  assert.strictEqual(Ap.leer(d), null, 'no quedó apagado');
});

test('el agente tampoco puede crear el interruptor a mano en el estado del harness', () => {
  const { Policy } = require('../src/policy');
  const d = project({});
  const p = new Policy({ root: d });
  assert.strictEqual(p.checkPath(Ap.archivo(d), 'write').decision, 'deny');
});

// ---------- CLI ----------

test('CLI: apagar (flujo) aplica de inmediato, estado lo muestra y encender lo restablece', () => {
  const d = project({ 'a.js': '' });
  const a = cli(d, 'apagar');
  assert.strictEqual(a.status, 0, a.stderr);
  assert.match(a.stdout, /Harness APAGADO \(flujo\)/);
  assert.strictEqual(Ap.leer(d).nivel, 'flujo');
  assert.match(cli(d, 'estado').stdout, /Harness: APAGADO \(flujo/);
  assert.match(cli(d, 'apagar').stdout, /ya está apagado/);
  const e = cli(d, 'encender');
  assert.strictEqual(e.status, 0, e.stderr);
  assert.match(e.stdout, /Harness ENCENDIDO/);
  assert.strictEqual(Ap.leer(d), null);
  assert.doesNotMatch(cli(d, 'estado').stdout, /APAGADO/);
  assert.match(cli(d, 'encender').stdout, /ya estaba encendido/);
});

test('CLI: apagar --todo muestra la vista previa y solo se aplica con --confirmar', () => {
  const d = project({ 'a.js': '' });
  const previa = cli(d, 'apagar', '--todo');
  assert.match(previa.stdout, /Vista previa: apagar el harness POR COMPLETO/);
  assert.match(previa.stdout, /--todo --confirmar/);
  assert.strictEqual(Ap.leer(d), null, 'la vista previa no escribe nada');
  const ok = cli(d, 'apagar', '--todo', '--confirmar');
  assert.match(ok.stdout, /APAGADO por completo/);
  assert.strictEqual(Ap.leer(d).nivel, 'todo');
});

test('CLI: encender avisa si el proyecto sigue apagado por la clave de .sdd/harness.json', () => {
  const d = project({ '.sdd/harness.json': JSON.stringify({ apagado: 'flujo' }) });
  cli(d, 'apagar', '--todo', '--confirmar');
  const r = cli(d, 'encender');
  assert.strictEqual(r.status, 1);
  assert.match(r.stdout, /Quité el interruptor local, pero el proyecto sigue apagado \(flujo\)/);
  assert.match(r.stdout, /\.sdd\/harness\.json/);
});

test('CLI: el cambio de estado queda en el registro de eventos del proyecto', () => {
  const d = project({ 'a.js': '' });
  cli(d, 'apagar');
  cli(d, 'encender');
  const reg = cli(d, 'registro').stdout;
  assert.match(reg, /interruptor/);
  assert.match(reg, /apagado \(flujo\)/);
  assert.match(reg, /encendido/);
});
