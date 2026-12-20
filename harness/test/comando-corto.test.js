'use strict';
// Comando corto «sdd …»: mismo trato que «node <SDD_HOME>/bin/sdd-harness.js …» en la política y en los permisos.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const { tmp, project, REPO } = require('./helpers');
process.env.SDD_HOME = tmp('sdd-home-');
const { Policy } = require('../src/policy');
const HC = require('../src/hooks-config');

test('política: «sdd» se evalúa igual que el comando largo', () => {
  const p = new Policy({ root: project({}) });
  const largo = `node "${process.env.SDD_HOME.replace(/\\/g, '/')}/bin/sdd-harness.js"`;
  for (const sub of ['doctor', 'trabajo listar', 'perfil aplicar web', 'perfil aplicar web --confirmar', 'deshacer --confirmar', 'aprobar', 'apagar', 'trabajo aceptar', 'worktree nuevo fix/x']) {
    const a = p.checkCommand(`sdd ${sub}`); const b = p.checkCommand(`${largo} ${sub}`);
    assert.strictEqual(a.decision, b.decision, sub);
    assert.strictEqual(!!a.critical, !!b.critical, sub);
  }
  assert.strictEqual(p.checkCommand('sdd.cmd perfil aplicar web --confirmar').critical, true, 'Windows: sdd.cmd');
  assert.strictEqual(p.checkCommand('sdd aprobar').decision, 'deny', 'lo que decide el usuario sigue negado a la IA');
  assert.strictEqual(p.checkCommand('sdd doctor').decision, 'allow');
});

test('permisos nativos: «sdd» permitido, y lo del usuario sigue preguntando', () => {
  const perms = HC.ownScriptPerms('/u/.sdd-orquestador');
  assert.ok(perms.claude.allow.includes('Bash(sdd:*)'));
  assert.ok(perms.claude.ask.includes('Bash(sdd aprobar:*)'));
  assert.ok(perms.claude.ask.includes('Bash(sdd trabajo aceptar:*)'));
  assert.ok(perms.codex.allow.some(r => r[0] === 'sdd'));
  assert.ok(perms.codex.prompt.some(r => r[0] === 'sdd' && r[1] === 'apagar'));
  const oc = perms.opencode.map(r => r.join(' '));
  assert.ok(oc.indexOf('sdd apagar* ask') > oc.indexOf('sdd * allow'), 'OpenCode: la regla del usuario va después (gana la última)');
});

test('el lanzador ejecuta la copia instalada con los mismos argumentos', () => {
  const home = tmp('sdd-inst-');
  fs.cpSync(path.join(REPO, 'bin'), path.join(home, 'bin'), { recursive: true });
  fs.cpSync(path.join(REPO, 'harness', 'src'), path.join(home, 'harness', 'src'), { recursive: true });
  fs.cpSync(path.join(REPO, 'cli'), path.join(home, 'cli'), { recursive: true });
  const d = project({});
  const r = spawnSync(process.execPath, [path.join(home, 'cli', 'sdd.js'), 'trabajo', 'listar'], { cwd: d, encoding: 'utf8', env: { ...process.env, SDD_HOME: home } });
  assert.strictEqual(r.status, 0, r.stderr);
  assert.match(r.stdout, /No hay trabajos registrados/);
  const pkg = JSON.parse(fs.readFileSync(path.join(REPO, 'cli', 'package.json'), 'utf8'));
  assert.deepStrictEqual(pkg.bin, { sdd: 'sdd.js' });
  assert.match(fs.readFileSync(path.join(REPO, 'cli', 'sdd.js'), 'utf8'), /^#!\/usr\/bin\/env node/);
});

test('sin terminal interactiva (la IA) la vista previa no aplica nada y pide --confirmar', () => {
  const d = project({});
  const r = spawnSync(process.execPath, [path.join(REPO, 'bin', 'sdd-harness.js'), 'deshacer'], { cwd: d, encoding: 'utf8', input: 's\n', env: process.env });
  assert.doesNotMatch(r.stdout, /✓ Archivos como en/);
});
