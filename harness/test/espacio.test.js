'use strict';
// Carpeta con varios proyectos adentro y workspaces multi-raíz: mapa, memoria, reglas, sensores y deshacer por proyecto.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const { tmp, REPO } = require('./helpers');

const SDD_HOME = tmp('sdd-home-');
process.env.SDD_HOME = SDD_HOME;
const W = require('../src/workspace');

const hook = (host, ev, input) => {
  const r = spawnSync(process.execPath, [path.join(REPO, 'bin', 'sdd-hook.js'), host, ev], { input: JSON.stringify(input), encoding: 'utf8', env: { ...process.env, SDD_HOME } });
  return r.stdout.trim() ? JSON.parse(r.stdout) : null;
};
const cli = (cwd, ...args) => spawnSync(process.execPath, [path.join(REPO, 'bin', 'sdd-harness.js'), ...args], { cwd, encoding: 'utf8', env: { ...process.env, SDD_HOME } });
const decision = o => o && o.hookSpecificOutput && o.hookSpecificOutput.permissionDecision;

function write(base, files) {
  for (const [f, c] of Object.entries(files)) { const p = path.join(base, f); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, c); }
}
/** Carpeta contenedora sin git con: front (Angular, repo), api (NestJS, repo, con memoria y reglas propias), libs/shared (Go). */
function container() {
  const c = tmp('sdd-cont-');
  write(c, {
    'front/package.json': JSON.stringify({ name: 'lab-front', dependencies: { '@angular/core': '17' } }), 'front/angular.json': '{}', 'front/src/a.ts': 'export const a = 1;\n',
    'api/package.json': JSON.stringify({ name: 'lab-api', dependencies: { '@nestjs/core': '10' } }), 'api/src/x.ts': 'export const x = 1;\n',
    'api/.sdd/memoria/MEMORIA.md': '# Memoria\n\nAPI de recepción de muestras (NestJS + Postgres)\n- Convención: DTOs en src/dto\n',
    'api/.sdd/harness.json': JSON.stringify({ reglas: [{ nombre: 'dominio-api', archivos: 'src/domain/**', noImportar: ['axios'], mensaje: 'usa el cliente http de src/infra' }],
      sensores: { alTerminar: ['tests'], comandos: { tests: 'node -e "process.exit(0)"' } } }),
    'libs/shared/go.mod': 'module shared\n',
  });
  for (const d of ['front', 'api']) spawnSync('git', ['init', '-q'], { cwd: path.join(c, d) });
  return c;
}

test('detecta los proyectos dentro de la carpeta abierta, con stack, memoria y repo', () => {
  const c = container();
  const ws = W.detect(c);
  const by = Object.fromEntries(ws.proyectos.map(p => [p.nombre, p]));
  assert.deepStrictEqual(Object.keys(by).sort(), ['api', 'front', 'shared']);
  assert.deepStrictEqual(by.front.stack, ['Angular']);
  assert.ok(by.api.memoria && by.api.git && by.api.config);
  assert.match(by.api.descripcion, /recepción de muestras/);
  assert.ok(W.isMulti(ws));
  assert.strictEqual(W.projectOf(ws, path.join(c, 'api/src/x.ts')).nombre, 'api');
  assert.deepStrictEqual(W.mentioned(ws, 'revisa lab-api y el front').map(p => p.nombre).sort(), ['api', 'front']);
  // Un proyecto solo: sin mapa (todo funciona como siempre)
  assert.strictEqual(W.mapBlock(W.detect(path.join(c, 'front'))), '');
});

test('workspace multi-raíz (.code-workspace): las otras carpetas entran al espacio y leerlas no pide permiso', () => {
  const base = tmp('sdd-ws-');
  write(base, { 'front/package.json': '{"name":"front"}', 'otro/package.json': '{"name":"otro"}', 'otro/src/b.ts': 'x',
    'mio.code-workspace': '{\n  // workspace\n  "folders": [ { "path": "front" }, { "path": "otro" }, ],\n}\n' });
  spawnSync('git', ['init', '-q'], { cwd: path.join(base, 'front') });
  const ws = W.detect(path.join(base, 'front'));
  assert.strictEqual(ws.carpetas.length, 2);
  assert.match(W.mapBlock(ws), /otro/);
  const read = hook('claude', 'PreToolUse', { session_id: 'w', cwd: path.join(base, 'front'), tool_name: 'Read', tool_input: { file_path: path.join(base, 'otro/src/b.ts') } });
  assert.notStrictEqual(decision(read), 'ask', 'la carpeta del workspace no es "fuera del proyecto"');
});

test('al iniciar: mapa del espacio; al mencionar un proyecto o editar en él: su memoria (una vez)', () => {
  const c = container();
  const base = { session_id: 'm', cwd: c };
  const start = hook('claude', 'SessionStart', { ...base, source: 'startup' }).hookSpecificOutput.additionalContext;
  assert.match(start, /Espacio de trabajo: 3 proyecto/);
  assert.match(start, /\*\*api\*\* — `api` — NestJS · con memoria · repo git/);
  assert.match(start, /busca en TODOS los proyectos/);
  const p1 = hook('claude', 'UserPromptSubmit', { ...base, prompt: 'en lab-api agrega un endpoint de estado, directo' }).hookSpecificOutput.additionalContext;
  assert.match(p1, /Memoria del proyecto api/);
  assert.match(p1, /DTOs en src\/dto/);
  const p2 = hook('claude', 'UserPromptSubmit', { ...base, prompt: 'y en lab-api también un health, directo' }).hookSpecificOutput.additionalContext;
  assert.doesNotMatch(p2, /Memoria del proyecto api/, 'no la repite');
});

test('reglas, protecciones, sensores y deshacer de cada proyecto', () => {
  const c = container();
  const base = { session_id: 'r', cwd: c };
  const edit = (f, content) => hook('claude', 'PreToolUse', { ...base, tool_name: 'Write', tool_input: { file_path: path.join(c, f), content } });
  hook('claude', 'UserPromptSubmit', { ...base, prompt: 'cambia los valores, directo' });
  const v = edit('api/src/domain/u.ts', "import axios from 'axios';");
  assert.strictEqual(decision(v), 'deny', 'la regla del proyecto api aplica con rutas relativas a api');
  assert.match(v.hookSpecificOutput.permissionDecisionReason, /dominio-api/);
  assert.strictEqual(decision(edit('front/src/domain/u.ts', "import axios from 'axios';")), 'allow', 'en front esa regla no aplica');
  assert.strictEqual(decision(edit('api/.sdd/harness.json', '{}')), 'ask', 'la configuración de cada proyecto está protegida');
  assert.strictEqual(decision(edit('front/.git/config', 'x')), 'deny', '.git de cada repo');
  // Puntos: uno por repo tocado, mismo turno
  edit('front/src/a.ts', 'export const a = 2;');
  fs.writeFileSync(path.join(c, 'front/src/a.ts'), 'export const a = 2;\n');
  edit('api/src/x.ts', 'export const x = 2;');
  fs.writeFileSync(path.join(c, 'api/src/x.ts'), 'export const x = 2;\n');
  hook('claude', 'PostToolUse', { ...base, tool_name: 'Write', tool_input: { file_path: path.join(c, 'front/src/a.ts'), content: '' } });
  hook('claude', 'PostToolUse', { ...base, tool_name: 'Write', tool_input: { file_path: path.join(c, 'api/src/x.ts'), content: '' } });
  const list = cli(c, 'puntos').stdout;
  assert.match(list, / 1\. .*cambia los valores.*· (front, api|api, front)/);
  const pv = cli(c, 'deshacer').stdout;
  assert.match(pv, /↺ front\/src\/a\.ts/);
  assert.match(pv, /↺ api\/src\/x\.ts/);
  cli(c, 'deshacer', '--confirmar');
  assert.strictEqual(fs.readFileSync(path.join(c, 'front/src/a.ts'), 'utf8'), 'export const a = 1;\n');
  assert.strictEqual(fs.readFileSync(path.join(c, 'api/src/x.ts'), 'utf8'), 'export const x = 1;\n');
  for (const d of ['front', 'api']) assert.notStrictEqual(spawnSync('git', ['-C', path.join(c, d), 'log', '-1']).status, 0, `sin commits en ${d}`);
});

test('al terminar, los sensores corren en cada proyecto con su propia configuración', () => {
  const c = container();
  const base = { session_id: 's', cwd: c };
  hook('claude', 'UserPromptSubmit', { ...base, prompt: 'arregla x, directo' });
  hook('claude', 'PostToolUse', { ...base, tool_name: 'Write', tool_input: { file_path: path.join(c, 'api/src/x.ts'), content: '' } });
  hook('claude', 'Stop', { ...base, last_assistant_message: 'Listo.' });
  const estado = cli(c, 'estado', c).stdout;
  assert.match(estado, /Verificación: aprobado — ✓ tests@api/);
  assert.match(cli(c, 'registro', '200').stdout, /sensores · aprobado · total \d+ s · tests@api:aprobado/);
});

test('al terminar, los proyectos del espacio se verifican a la vez (no uno tras otro) y el log dice cuánto tardó cada uno', () => {
  const c = container();
  // Cada comando anota cuándo empezó y cuándo terminó: si se solapan, corrieron a la vez (sin medir tiempos de pared)
  const marca = (p, qué) => `require('fs').appendFileSync('${p.replace(/\\/g, '/')}','${qué}:'+Date.now()+'\\n')`;
  const registro = path.join(c, 'marcas.txt');
  const cmd = id => `"${process.execPath}" -e "${marca(registro, `ini-${id}`)};setTimeout(()=>{${marca(registro, `fin-${id}`)}},2000)"`;
  write(c, {
    'front/.sdd/harness.json': JSON.stringify({ sensores: { alTerminar: ['tests'], comandos: { tests: cmd('front') } } }),
    'api/.sdd/harness.json': JSON.stringify({ sensores: { alTerminar: ['tests'], comandos: { tests: cmd('api') } } }),
  });
  const base = { session_id: 'par', cwd: c };
  hook('claude', 'UserPromptSubmit', { ...base, prompt: 'arregla x, directo' });
  for (const f of ['front/src/a.ts', 'api/src/x.ts']) hook('claude', 'PostToolUse', { ...base, tool_name: 'Write', tool_input: { file_path: path.join(c, f), content: '' } });
  hook('claude', 'Stop', { ...base, last_assistant_message: 'Listo.' });
  const t = Object.fromEntries(fs.readFileSync(registro, 'utf8').trim().split('\n').map(l => l.split(':')).map(([k, v]) => [k, Number(v)]));
  assert.ok(t['ini-front'] && t['ini-api'] && t['fin-front'] && t['fin-api'], 'corrieron los dos proyectos');
  assert.ok(Math.max(t['ini-front'], t['ini-api']) < Math.min(t['fin-front'], t['fin-api']), 'el segundo empezó antes de que terminara el primero');
  const log = cli(c, 'registro', '200').stdout;
  assert.match(log, /sensores · iniciados · \d+ archivo\(s\); presupuesto 600 s, 240 s por comando, 2 proyecto\(s\) a la vez/);
  assert.match(log, /sensores · iniciado · front \(\d+ archivo\(s\)\)/);
  assert.match(log, /sensores · iniciado · api \(\d+ archivo\(s\)\)/);
  assert.match(log, /sensores · aprobado · total \d+ s · tests@front:aprobado\(\d+ s\) tests@api:aprobado\(\d+ s\)/, 'resultado en el orden de los proyectos, con lo que tardó cada control');
});

/** Carpeta con un proyecto arriba y otro en el nivel 6 (n1/…/n5/hondo). */
function deep() {
  const c = tmp('sdd-prof-');
  write(c, { 'arriba/package.json': '{"name":"arriba"}', 'n1/n2/n3/n4/n5/hondo/package.json': '{"name":"hondo"}' });
  return c;
}
const names = ws => ws.proyectos.map(p => p.nombre).sort();
const espacio = (c, e) => write(c, { '.sdd/harness.json': JSON.stringify({ espacio: e }) });

test('por defecto recorre todos los niveles: detecta un proyecto en el nivel 6', () => {
  const ws = W.detect(deep());
  assert.deepStrictEqual(names(ws), ['arriba', 'hondo']);
  assert.deepStrictEqual(ws.limites, { profundidad: null, maxCarpetas: 20000 });
  assert.strictEqual(ws.recortado, false);
});

test('espacio.profundidad en .sdd/harness.json limita los niveles; valores inválidos usan el valor por defecto', () => {
  const c = deep();
  espacio(c, { profundidad: 2 });
  const ws = W.detect(c);
  assert.ok(!names(ws).includes('hondo'), 'el nivel 6 queda fuera con profundidad 2');
  assert.ok(names(ws).includes('arriba'));
  assert.strictEqual(ws.limites.profundidad, 2);
  espacio(c, { profundidad: 0, maxCarpetas: 'mucho' });
  const inv = W.detect(c);
  assert.deepStrictEqual(inv.limites, { profundidad: null, maxCarpetas: 20000 });
  assert.ok(names(inv).includes('hondo'));
});

test('con espacio.maxCarpetas bajo, el mapa se recorta y dice cómo ampliarlo', () => {
  const c = tmp('sdd-tope-');
  write(c, { 'a/package.json': '{}', 'b/package.json': '{}', 'c/package.json': '{}', 'd/package.json': '{}' });
  espacio(c, { maxCarpetas: 3 });
  const ws = W.detect(c);
  assert.strictEqual(ws.recortado, true);
  assert.ok(ws.proyectos.filter(p => p.ruta !== ws.raiz).length < 4, 'quedan carpetas sin revisar');
  const map = W.mapBlock(ws);
  assert.match(map, /el mapa se recortó: para ampliarlo sube `espacio\.maxCarpetas` en \.sdd\/harness\.json/);
  assert.doesNotMatch(map, /espacio\.profundidad/, 'sin profundidad fijada no la sugiere');
  espacio(c, { maxCarpetas: 3, profundidad: 4 });
  assert.match(W.mapBlock(W.detect(c)), /`espacio\.maxCarpetas` o `espacio\.profundidad` en \.sdd\/harness\.json/);
});

test('la caché del espacio se recalcula si cambian los límites de espacio', () => {
  const c = deep();
  assert.ok(names(W.load(c)).includes('hondo'));
  write(c, { 'nuevo/package.json': '{}' });
  assert.ok(!names(W.load(c)).includes('nuevo'), 'mismos límites: usa la caché');
  espacio(c, { profundidad: 2 });
  const ws = W.load(c);
  assert.strictEqual(ws.limites.profundidad, 2);
  assert.ok(!names(ws).includes('hondo') && names(ws).includes('nuevo'), 'límites distintos: recalcula');
});
