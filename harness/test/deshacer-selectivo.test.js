'use strict';
// A08: deshacer solo lo que hizo la IA (por tarea o por rutas) sin perder lo que el usuario editó después.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const { project, tmp, REPO } = require('./helpers');

const SDD_HOME = tmp('sdd-home-');
process.env.SDD_HOME = SDD_HOME;
const C = require('../src/checkpoints');

const hook = (host, ev, input) => {
  const r = spawnSync(process.execPath, [path.join(REPO, 'bin', 'sdd-hook.js'), host, ev], { input: JSON.stringify(input), encoding: 'utf8', env: { ...process.env, SDD_HOME } });
  return r.stdout.trim() ? JSON.parse(r.stdout) : null;
};
const cli = (cwd, ...args) => spawnSync(process.execPath, [path.join(REPO, 'bin', 'sdd-harness.js'), ...args], { cwd, encoding: 'utf8', env: { ...process.env, SDD_HOME, CI: '1' } });
const read = (dir, f) => fs.readFileSync(path.join(dir, f), 'utf8');
const LINES = ['uno', 'dos', 'tres', 'cuatro', 'cinco', 'seis', 'siete', 'ocho'].join('\n') + '\n';

/** Un turno de la IA por hooks: punto antes, cambios, Stop (guarda el "después"). */
function turno(dir, sesion, prompt, cambios) {
  const base = { session_id: sesion, cwd: dir };
  hook('claude', 'UserPromptSubmit', { ...base, prompt });
  for (const [f, content] of Object.entries(cambios)) {
    hook('claude', 'PreToolUse', { ...base, tool_name: 'Write', tool_input: { file_path: path.join(dir, f), content } });
    if (content === null) fs.unlinkSync(path.join(dir, f)); else fs.writeFileSync(path.join(dir, f), content);
  }
  hook('claude', 'Stop', { ...base, stop_hook_active: false });
}

test('deshacer --solo quita lo de la IA y conserva lo editado a mano después', () => {
  const dir = project({ 'a.txt': LINES, 'otro.txt': 'x\n' });
  turno(dir, 's1', 'cambia la primera línea y crea b, directo', { 'a.txt': LINES.replace('uno', 'UNO-IA'), 'b.txt': 'nuevo\n', 'otro.txt': 'x-ia\n' });
  fs.writeFileSync(path.join(dir, 'a.txt'), read(dir, 'a.txt').replace('ocho', 'ocho-manual'));
  const pv = cli(dir, 'deshacer', '--solo', 'a.txt,b.txt');
  assert.match(pv.stdout, /⇄ a\.txt .*tus cambios se conservan/, pv.stdout + pv.stderr);
  assert.match(pv.stdout, /✗ b\.txt/);
  assert.doesNotMatch(pv.stdout, /otro\.txt/, 'fuera de --solo no se toca');
  assert.match(read(dir, 'a.txt'), /UNO-IA/, 'sin --confirmar solo muestra');
  const r = cli(dir, 'deshacer', '--solo', 'a.txt,b.txt', '--confirmar');
  assert.match(r.stdout, /✓ 2 archivo/, r.stdout + r.stderr);
  assert.strictEqual(read(dir, 'a.txt'), LINES.replace('ocho', 'ocho-manual'));
  assert.ok(!fs.existsSync(path.join(dir, 'b.txt')));
  assert.strictEqual(read(dir, 'otro.txt'), 'x-ia\n');
  // rehacer vuelve al estado anterior al deshacer
  const id = (r.stdout.match(/deshacer (\S+) --confirmar/) || [])[1];
  assert.ok(id, r.stdout);
  cli(dir, 'deshacer', id, '--confirmar');
  assert.match(read(dir, 'a.txt'), /UNO-IA[\s\S]*ocho-manual/);
});

test('si tus cambios pisan las mismas líneas que la IA, ese archivo no se toca y se informa', () => {
  const dir = project({ 'a.txt': LINES, 'c.txt': 'c0\n' });
  turno(dir, 's2', 'cambia la primera línea, directo', { 'a.txt': LINES.replace('uno', 'UNO-IA'), 'c.txt': 'c-ia\n' });
  fs.writeFileSync(path.join(dir, 'a.txt'), read(dir, 'a.txt').replace('UNO-IA', 'UNO-MANUAL'));
  const r = cli(dir, 'deshacer', '--solo', '.', '--confirmar');
  assert.match(r.stdout, /! a\.txt: no se toca \(tus cambios y los de la IA tocan las mismas líneas\)/, r.stdout);
  assert.match(read(dir, 'a.txt'), /UNO-MANUAL/);
  assert.strictEqual(read(dir, 'c.txt'), 'c0\n', 'el resto sí se deshace');
});

test('varios turnos se deshacen en orden inverso; sin registro "después" se explica', () => {
  const dir = project({ 'a.txt': LINES });
  turno(dir, 's3', 'turno 1, directo', { 'a.txt': LINES.replace('uno', 'UNO') });
  turno(dir, 's3', 'turno 2, directo', { 'a.txt': LINES.replace('uno', 'UNO').replace('cinco', 'CINCO') });
  fs.writeFileSync(path.join(dir, 'a.txt'), read(dir, 'a.txt').replace('tres', 'tres-manual'));
  const plan = C.planSelective(C.units({ raiz: dir, carpetas: [dir], proyectos: [] }), { rutas: ['a.txt'] }, dir);
  assert.strictEqual(plan.turnos, 2);
  const c = plan.repos[0].cambios[0];
  assert.strictEqual(c.accion, 'fusionar');
  assert.strictEqual(c.contenido.toString(), LINES.replace('tres', 'tres-manual'));

  const viejo = project({ 'a.txt': 'v0\n' });
  C.snapshot(viejo, 'punto sin después');
  const sin = C.planSelective(C.units({ raiz: viejo, carpetas: [viejo], proyectos: [] }), { rutas: ['a.txt'] }, viejo);
  assert.match(sin.error, /no tienen registro de cómo quedaron/);
});

test('deshacer --tarea con una tarea inexistente lo dice', () => {
  const dir = project({ 'a.txt': 'v0\n' });
  const r = cli(dir, 'deshacer', '--tarea', 'T-99');
  assert.match(r.stdout, /no existe la tarea T-99/);
});
