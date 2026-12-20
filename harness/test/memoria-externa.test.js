'use strict';
// E1: la memoria del proyecto vive fuera del repositorio (~/.sdd-orquestador/proyectos/<id>/memoria).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { project, tmp, memFile } = require('./helpers');
process.env.SDD_HOME = tmp('sdd-home-');
const MD = require('../src/memdir');
const memory = require('../src/memory');
const { Policy } = require('../src/policy');

test('la ruta de la memoria está fuera del proyecto y es una por proyecto', () => {
  const a = project({}); const b = project({});
  assert.strictEqual(MD.dir(a), memFile(process.env.SDD_HOME, a));
  assert.notStrictEqual(MD.dir(a), MD.dir(b));
  assert.ok(!MD.dir(a).startsWith(a), 'no queda dentro del repo');
});

test('una memoria antigua en .sdd/memoria se copia la primera vez, sin borrar el original', () => {
  const d = project({ '.sdd/memoria/MEMORIA.md': '# Antigua\n', '.sdd/memoria/temas/api.md': 'contratos\n' });
  const dst = MD.dir(d);
  assert.strictEqual(fs.readFileSync(path.join(dst, 'MEMORIA.md'), 'utf8'), '# Antigua\n');
  assert.strictEqual(fs.readFileSync(path.join(dst, 'temas', 'api.md'), 'utf8'), 'contratos\n');
  assert.ok(fs.existsSync(path.join(d, '.sdd/memoria/MEMORIA.md')), 'el original sigue ahí: borrarlo es decisión del usuario');
  const reg = JSON.parse(fs.readFileSync(path.join(path.dirname(dst), 'proyecto.json'), 'utf8'));
  assert.strictEqual(reg.ruta, d);
  // Una segunda vez no pisa lo que ya cambió afuera
  fs.writeFileSync(path.join(dst, 'MEMORIA.md'), '# Nueva\n');
  MD.dir(d);
  assert.strictEqual(fs.readFileSync(path.join(dst, 'MEMORIA.md'), 'utf8'), '# Nueva\n');
});

test('el contexto trae la memoria externa y su ruta; el checkpoint escribe afuera', () => {
  const d = project({});
  fs.mkdirSync(MD.ensure(d), { recursive: true });
  fs.writeFileSync(path.join(MD.dir(d), 'MEMORIA.md'), '# Proyecto X\nStack: Node\n');
  const ctx = memory.contextBlock(d);
  assert.match(ctx, /Proyecto X/);
  assert.ok(ctx.includes(MD.dir(d).replace(/\\/g, '/')), 'el agente sabe dónde editarla');
  memory.checkpoint(d, { cambios: ['src/a.js'], gate: { estado: 'aprobado' }, sensores: null }, 'claude');
  assert.ok(fs.existsSync(path.join(MD.dir(d), 'sesion.md')));
  assert.ok(memory.hasAutoBlock(d));
  assert.ok(!fs.existsSync(path.join(d, '.sdd')), 'nada dentro del repo');
});

test('política: la memoria externa se lee y escribe sin preguntar; escribir en .sdd/memoria del repo se rechaza', () => {
  const d = project({});
  const p = new Policy({ root: d });
  const ext = path.join(MD.dir(d), 'decisiones.md');
  for (const mode of ['read', 'write']) {
    const r = p.checkPath(ext, mode);
    assert.strictEqual(r.decision, 'allow', mode);
    assert.strictEqual(r.memoriaAgente, true, 'se revisa que no lleve secretos');
  }
  const leg = p.checkPath('.sdd/memoria/sesion.md', 'write');
  assert.strictEqual(leg.decision, 'deny');
  assert.ok(leg.reason.includes(MD.dir(d).replace(/\\/g, '/')), 'el motivo dice dónde escribir');
  assert.strictEqual(p.checkPath('.sdd/memoria/sesion.md', 'read').decision, 'allow', 'leer la antigua sigue permitido');
  // El resto de SDD_HOME sigue protegido
  assert.notStrictEqual(p.checkPath(path.join(process.env.SDD_HOME, 'proyectos', 'x', 'proyecto.json'), 'write').decision, 'allow');
  assert.notStrictEqual(p.checkPath(path.join(process.env.SDD_HOME, 'harness.json'), 'write').decision, 'allow');
});
