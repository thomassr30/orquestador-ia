'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { project, tmp } = require('./helpers');
process.env.SDD_HOME = tmp('sdd-home-');
const { spawnSync } = require('child_process');
const { plan, runSensors, takeBaseline, summarize, quickCheck, detect } = require('../src/sensors');
const { DEFAULTS } = require('../src/config');
const { findProjectRoot, mapLimit } = require('../src/util');

const IS_WIN = process.platform === 'win32';
const bin = (dir, name) => { const f = path.join(dir, 'node_modules', '.bin', IS_WIN ? `${name}.cmd` : name); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, ''); };
const cfg = (over = {}) => ({ ...DEFAULTS, sensores: { ...DEFAULTS.sensores, ...over } });

// Disco que no distingue mayúsculas (Windows y macOS por defecto; Linux sí las distingue).
const caseInsensitiveFs = (() => { const d = tmp('sdd-Caso-'); return fs.existsSync(d.replace(/sdd-Caso-/, 'SDD-cASO-')); })();

test('los sensores corren con las mayúsculas reales de la ruta aunque el hook entregue otras ("c:\\…")', { skip: !caseInsensitiveFs && 'el disco distingue mayúsculas' }, () => {
  const base = project({});
  const real = path.join(base, 'Proyecto');
  fs.mkdirSync(path.join(real, '.git'), { recursive: true });
  fs.mkdirSync(path.join(real, 'Src'));
  fs.writeFileSync(path.join(real, 'package.json'), JSON.stringify({ scripts: { test: 'vitest' } }));
  fs.writeFileSync(path.join(real, 'Src', 'a.ts'), '');
  const mangled = path.join(base, 'pROYECTO').replace(/^[A-Z]:/, d => d.toLowerCase());
  const root = findProjectRoot(path.join(mangled, 'src'));
  assert.strictEqual(root, real);
  const steps = plan(root, ['Src/a.ts'], cfg({ alTerminar: ['tests'] }));
  assert.strictEqual(steps.length, 1);
  assert.strictEqual(steps[0].cwd, real);
});

test('detecta eslint, tsc y vitest de un proyecto Node (solo sobre lo cambiado)', () => {
  const dir = project({ 'package.json': JSON.stringify({ scripts: { test: 'vitest' } }), 'eslint.config.js': '', 'tsconfig.json': '{}', 'src/a.ts': '' });
  bin(dir, 'eslint'); bin(dir, 'tsc');
  const d = detect(dir, dir, ['src/a.ts']);
  assert.match(d.lint.cmd, /eslint --no-error-on-unmatched-pattern "src\/a\.ts"/);
  assert.match(d.tipos.cmd, /tsc --noEmit -p tsconfig\.json/);
  assert.match(d.tests.cmd, /vitest related --run --passWithNoTests "src\/a\.ts"/);
});

test('Angular usa tsconfig.app.json y no ejecuta Karma en modo watch', () => {
  const dir = project({ 'package.json': JSON.stringify({ scripts: { test: 'ng test', lint: 'ng lint' } }), 'angular.json': '{}', 'tsconfig.json': '{}', 'tsconfig.app.json': '{}', 'src/app/x.ts': '' });
  bin(dir, 'tsc');
  const d = detect(dir, dir, ['src/app/x.ts']);
  assert.match(d.tipos.cmd, /-p tsconfig\.app\.json/);
  assert.strictEqual(d.lint.cmd, 'npm run lint');
  assert.strictEqual(d.tests, undefined);
});

test('Angular con CLI local: ng build revisa plantillas y Karma corre headless', () => {
  const dir = project({ 'package.json': JSON.stringify({ scripts: { test: 'ng test' } }), 'angular.json': '{}', 'tsconfig.json': '{}', 'src/app/x.component.html': '', 'src/app/x.component.ts': '' });
  bin(dir, 'ng');
  const d = detect(dir, dir, ['src/app/x.component.html', 'src/app/x.component.ts']);
  assert.strictEqual(d.tipos.cmd, 'npx --no-install ng build --configuration development');
  assert.match(d.tests.cmd, /ng test --watch=false --browsers=ChromeHeadless/);
});

test('monorepo: un plan por módulo con su propio package.json', () => {
  const dir = project({ 'web/package.json': JSON.stringify({ scripts: { lint: 'eslint .' } }), 'web/src/a.js': '', 'api/package.json': JSON.stringify({ scripts: { typecheck: 'tsc' } }), 'api/src/b.ts': '' });
  const steps = plan(dir, ['web/src/a.js', 'api/src/b.ts'], cfg({ alTerminar: ['lint', 'tipos'] }));
  assert.deepStrictEqual(steps.map(s => [s.nombre, s.modulo, s.cmd]).sort(), [['lint', 'web', 'npm run lint'], ['tipos', 'api', 'npm run typecheck']]);
});

test('sin código modificado no hay sensores', () => {
  const dir = project({ 'package.json': '{"scripts":{"lint":"x"}}', 'README.md': '' });
  assert.deepStrictEqual(plan(dir, ['README.md'], cfg()), []);
});

test('comandos configurados: ejecuta, resume y marca fallas', async () => {
  const dir = project({ 'src/a.js': '' });
  const c = cfg({ alTerminar: ['lint', 'tests'], comandos: { lint: 'node -e "process.exit(0)"', tests: 'node -e "console.log(\'FAIL src/a.test.js\'); process.exit(1)" {archivos}' } });
  const run = await runSensors(dir, ['src/a.js'], c);
  assert.strictEqual(run.ok, false);
  const text = summarize(run, 1);
  assert.match(text, /✓ lint/);
  assert.match(text, /✗ tests/);
  assert.match(text, /FAIL src\/a\.test\.js/);
});

// Script de "tipos" que imprime los errores de un archivo de texto (así cada caso cambia la salida sin tocar package.json)
const typecheckFrom = dir => {
  fs.writeFileSync(path.join(dir, 'tc.js'), "const t=require('fs').readFileSync('errores.txt','utf8').trim(); if(t){console.log(t);process.exit(2)}");
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ scripts: { typecheck: 'node tc.js' } }));
};
const commitAll = dir => { for (const a of [['add', '-A'], ['commit', '-qm', 'base']]) spawnSync('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', ...a], { cwd: dir }); };

test('errores solo en archivos no tocados: sin línea base quedan «no verificado», nunca aprobados', async () => {
  const dir = project({ 'src/nuevo.ts': '', 'src/viejo.ts': '', 'errores.txt': 'src/viejo.ts(3,1): error TS2304: x' });
  typecheckFrom(dir);
  const c = cfg({ alTerminar: ['tipos'] });
  const run = await runSensors(dir, ['src/nuevo.ts'], c);
  assert.strictEqual(run.ok, false);
  assert.strictEqual(run.results[0].estado, 'no_verificado');
  assert.match(run.results[0].motivo, /sin línea base/);
  fs.writeFileSync(path.join(dir, 'errores.txt'), 'src/nuevo.ts(1,1): error TS2304: y');
  const bad = await runSensors(dir, ['src/nuevo.ts'], c);
  assert.strictEqual(bad.results[0].estado, 'fallido', 'si el error está en lo modificado, falla');
});

test('con línea base del commit actual: mismos errores = aprobado; errores nuevos en otro archivo = fallido', async () => {
  const dir = project({ 'src/nuevo.ts': '', 'src/viejo.ts': '', 'src/otro.ts': '', 'errores.txt': 'src/viejo.ts(3,1): error TS2304: viejo' });
  typecheckFrom(dir);
  commitAll(dir);
  const c = cfg({ alTerminar: ['tipos'] });
  const lb = await takeBaseline(dir, c, ['src/nuevo.ts', 'src/viejo.ts', 'src/otro.ts']);
  assert.ok(lb.ok);
  const same = await runSensors(dir, ['src/nuevo.ts'], c);
  assert.strictEqual(same.results[0].estado, 'aprobado');
  assert.match(same.results[0].motivo, /sin errores nuevos/);
  // El cambio en nuevo.ts rompe otro.ts (el chequeo solo nombra otro.ts): ya no se acepta como «previo»
  fs.writeFileSync(path.join(dir, 'errores.txt'), 'src/viejo.ts(3,1): error TS2304: viejo\nsrc/otro.ts(9,2): error TS2322: roto por el cambio');
  const fresh = await runSensors(dir, ['src/nuevo.ts'], c);
  assert.strictEqual(fresh.results[0].estado, 'fallido');
  assert.match(fresh.results[0].motivo, /1 error\(es\) nuevo/);
  // Otro commit: la línea base vieja deja de valer y el harness toma la del commit nuevo por su cuenta
  commitAll(dir);
  fs.writeFileSync(path.join(dir, 'src/nuevo.ts'), 'x');
  commitAll(dir);
  const stale = await runSensors(dir, ['src/nuevo.ts'], c);
  assert.strictEqual(stale.results[0].estado, 'aprobado');
  assert.match(stale.results[0].motivo, /sin errores nuevos/);
});

test('sin línea base y con cambios sin commit: el harness la toma solo en una copia del commit, sin tocar nada', async () => {
  const dir = project({ 'src/nuevo.ts': '', 'src/viejo.ts': '', 'errores.txt': 'src/viejo.ts(3,1): error TS2304: viejo' });
  typecheckFrom(dir);
  fs.mkdirSync(path.join(dir, 'node_modules', 'dep'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'node_modules', 'dep', 'index.js'), 'module.exports = 1;');
  fs.writeFileSync(path.join(dir, '.gitignore'), 'node_modules\n');
  commitAll(dir);
  // Cambios sin commit: uno en código y uno que agrega un error nuevo en otro archivo
  fs.writeFileSync(path.join(dir, 'src/nuevo.ts'), 'export const x = 1;');
  const c = cfg({ alTerminar: ['tipos'] });
  const same = await runSensors(dir, ['src/nuevo.ts'], c);
  assert.strictEqual(same.results[0].estado, 'aprobado', same.results[0].motivo);
  assert.match(same.results[0].motivo, /sin errores nuevos/);
  // La copia temporal no deja rastro: ni worktrees registrados ni dependencias borradas; los cambios siguen ahí
  const wl = spawnSync('git', ['worktree', 'list', '--porcelain'], { cwd: dir, encoding: 'utf8' }).stdout;
  assert.strictEqual((wl.match(/^worktree /gm) || []).length, 1, wl);
  assert.ok(fs.existsSync(path.join(dir, 'node_modules', 'dep', 'index.js')), 'las dependencias reales siguen intactas');
  assert.strictEqual(fs.readFileSync(path.join(dir, 'src/nuevo.ts'), 'utf8'), 'export const x = 1;');
  // Un error nuevo (sin commit) en un archivo no tocado ya no se acepta como previo
  fs.writeFileSync(path.join(dir, 'errores.txt'), 'src/viejo.ts(3,1): error TS2304: viejo\nsrc/otro.ts(9,2): error TS2322: roto');
  const fresh = await runSensors(dir, ['src/nuevo.ts'], c);
  assert.strictEqual(fresh.results[0].estado, 'fallido');
});

test('un sensor que excede el tiempo queda «no verificado» y, si es obligatorio, el resultado también', async () => {
  const dir = project({ 'src/a.js': '' });
  const c = cfg({ alTerminar: ['tests'], timeoutSeg: 1, comandos: { tests: 'node -e "setTimeout(()=>{}, 10000)"' } });
  const run = await runSensors(dir, ['src/a.js'], c);
  assert.strictEqual(run.ok, false);
  assert.strictEqual(run.results[0].estado, 'no_verificado');
  assert.strictEqual(run.estado, 'no_verificado');
  assert.match(run.motivo, /obligatorios sin verificar: tests/);
});

test('herramienta ausente y presupuesto agotado quedan «no verificado» (antes contaban como ok)', async () => {
  const dir = project({ 'src/a.js': '' });
  const missing = await runSensors(dir, ['src/a.js'], cfg({ alTerminar: ['tests'], comandos: { tests: 'comando-que-no-existe-xyz' } }));
  assert.strictEqual(missing.results[0].estado, 'no_verificado');
  assert.match(missing.results[0].motivo, /no instalada/);
  const noTime = await runSensors(dir, ['src/a.js'], cfg({ alTerminar: ['tests'], comandos: { tests: 'node -e "0"' }, presupuestoSeg: 2 }));
  assert.strictEqual(noTime.results[0].estado, 'no_verificado');
  assert.strictEqual(noTime.ok, false);
  const optional = await runSensors(dir, ['src/a.js'], cfg({ alTerminar: ['lint', 'tests'], comandos: { lint: 'comando-que-no-existe-xyz', tests: 'node -e "0"' } }));
  assert.strictEqual(optional.estado, 'aprobado', 'un opcional omitido no impide aprobar');
  assert.match(optional.motivo, /opcionales sin verificar: lint/);
});

test('chequeos rápidos: JSON estricto, JSONC tolerado, YAML con tabs y conflictos de merge', () => {
  const dir = project({});
  const w = (f, t) => { const p = path.join(dir, f); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, t); return p; };
  assert.match(quickCheck(w('package.json', '{\n "a": 1,\n}'))[0], /JSON inválido en línea 3/);
  assert.strictEqual(quickCheck(w('tsconfig.json', '{\n // comentario\n "compilerOptions": {},\n}')), null);
  assert.strictEqual(quickCheck(w('.vscode/settings.json', '{ "x": 1, }')), null);
  assert.match(quickCheck(w('ci.yml', 'a:\n\tb: 1'))[0], /tabulaciones/);
  assert.match(quickCheck(w('a.ts', '<<<<<<< HEAD\na\n=======\nb\n>>>>>>> rama\n'))[0], /conflicto/);
  assert.strictEqual(quickCheck(w('ok.json', '{"a":[1,2]}')), null);
});

test('runner de tests: Karma fuera de Angular, modo observación neutralizado y runner a la vista', () => {
  const pkg = t => JSON.stringify({ scripts: { test: t } });
  // Karma sin angular.json: antes no se detectaba ningún control de tests y el cambio quedaba sin verificar
  const karma = project({ 'package.json': pkg('karma start'), 'src/a.js': '' });
  bin(karma, 'karma');
  const k = detect(karma, karma, ['src/a.js']).tests;
  assert.strictEqual(k.runner, 'karma');
  assert.match(k.cmd, /karma start --single-run --browsers=ChromeHeadless/);

  // El modo observación no se descarta: se corre el mismo runner en una sola pasada
  const watch = project({ 'package.json': pkg('jest --watch'), 'src/a.js': '' });
  const w = detect(watch, watch, ['src/a.js']).tests;
  assert.strictEqual(w.runner, 'jest');
  assert.doesNotMatch(w.cmd, /--watch/);

  for (const [script, runner, binario] of [['mocha --watch', 'mocha', 'mocha'], ['jasmine', 'jasmine', 'jasmine']]) {
    const d = project({ 'package.json': pkg(script), 'src/a.js': '' });
    bin(d, binario);
    const r = detect(d, d, ['src/a.js']).tests;
    assert.strictEqual(r.runner, runner, script);
    assert.doesNotMatch(r.cmd, /--watch/, script);
  }

  // Lo que no se puede correr sin observar no se ejecuta: queda sin control (nunca aprobado)
  for (const script of ['nodemon --exec mocha', 'ng test']) {
    const d = project({ 'package.json': pkg(script), 'src/a.js': '' });
    assert.strictEqual(detect(d, d, ['src/a.js']).tests, undefined, script);
  }

  // La suite completa no es «scoped»: un test ajeno que falla necesita línea base para atribuirse al cambio
  const ng = project({ 'package.json': pkg('ng test'), 'angular.json': '{}', 'src/a.ts': '' });
  bin(ng, 'ng');
  assert.strictEqual(detect(ng, ng, ['src/a.ts']).tests.scoped, false);
  const vi = project({ 'package.json': pkg('vitest'), 'src/a.js': '' });
  assert.strictEqual(detect(vi, vi, ['src/a.js']).tests.scoped, true, 'vitest sí corre solo lo relacionado');

  // El runner viaja en el plan, para que doctor y sensores lo muestren
  assert.strictEqual(plan(karma, ['src/a.js'], cfg({ alTerminar: ['tests'] }))[0].runner, 'karma');
});

test('mapLimit: respeta el tope de tareas a la vez y devuelve en el orden de entrada, no en el de término', async () => {
  const pausa = ms => new Promise(r => setTimeout(r, ms));
  let activas = 0; let maxActivas = 0;
  // La primera tarea es la más lenta: termina última pero su resultado va primero
  const fn = async n => { activas++; maxActivas = Math.max(maxActivas, activas); await pausa(n === 0 ? 60 : 5); activas--; return n * 10; };
  assert.deepStrictEqual(await mapLimit([0, 1, 2, 3, 4], 2, fn), [0, 10, 20, 30, 40]);
  assert.strictEqual(maxActivas, 2, 'nunca más de 2 a la vez');
  maxActivas = 0;
  await mapLimit([0, 1, 2, 3], 1, fn);
  assert.strictEqual(maxActivas, 1, 'tope 1 = uno tras otro');
  // Valores inválidos o vacíos no cuelgan ni lanzan: se comportan como tope 1
  for (const l of [0, -3, undefined, NaN, 'x']) assert.deepStrictEqual(await mapLimit([1, 2], l, async n => n), [1, 2], String(l));
  assert.deepStrictEqual(await mapLimit([], 2, async n => n), []);
});

test('A06: los archivos van en lotes y ninguno se omite (antes se cortaba en 40, o en 10 con rutas largas)', () => {
  const { fileBatches } = require('../src/sensors');
  const cortos = Array.from({ length: 45 }, (_, i) => `src/m/a${i}.ts`);
  const largos = cortos.map(f => `src/${'x'.repeat(155)}/${path.basename(f)}`);
  for (const files of [cortos, largos]) {
    const lotes = fileBatches(files);
    const todos = lotes.flatMap(l => l.match(/"[^"]+"/g).map(q => q.slice(1, -1)));
    assert.deepStrictEqual(todos, files, 'la unión de los lotes es el conjunto completo, en orden');
    for (const l of lotes) assert.ok(l.length <= 6000, 'cada lote respeta el tope de caracteres');
  }
  assert.strictEqual(fileBatches(cortos).length, 2);
  assert.ok(fileBatches(largos).length >= 2);
  // Una ruta más larga que el tope no se descarta: va sola en su lote
  assert.deepStrictEqual(fileBatches([`a/${'y'.repeat(7000)}.ts`, 'b.ts']).length, 2);

  // vitest y jest reciben todos los lotes
  const vi = project({ 'package.json': JSON.stringify({ scripts: { test: 'vitest' } }) });
  const t = detect(vi, vi, cortos).tests;
  assert.strictEqual(t.lotes.length, 2);
  assert.ok(t.lotes.every(c => c.startsWith('npx --no-install vitest related --run --passWithNoTests ')));
  assert.strictEqual(t.cmd, t.lotes[0]);
  // Pocos archivos: un solo comando, sin lotes
  assert.strictEqual(detect(vi, vi, ['src/a.ts']).tests.lotes, undefined);
});

test('A06: un comando configurado con {archivos} corre todos los lotes y falla si falla cualquiera', async () => {
  const files = Array.from({ length: 45 }, (_, i) => `src/a${i}.js`);
  const dir = project(Object.fromEntries(files.map(f => [f, ''])));
  fs.writeFileSync(path.join(dir, 'cuenta.js'), "require('fs').appendFileSync('vistos.txt', process.argv.slice(2).join('\\n') + '\\n'); if (process.argv.includes('src/a44.js')) { console.log('FAIL src/a44.js'); process.exit(1); }");
  const c = cfg({ alTerminar: ['lint'], comandos: { lint: 'node cuenta.js {archivos}' } });
  const run = await runSensors(dir, files, c);
  const vistos = fs.readFileSync(path.join(dir, 'vistos.txt'), 'utf8').trim().split('\n');
  assert.deepStrictEqual(vistos.sort(), [...files].sort(), 'los 45 archivos llegaron al control');
  assert.strictEqual(run.results[0].estado, 'fallido', 'la falla del segundo lote cuenta');
  assert.match(summarize(run, 45), /FAIL src\/a44\.js/);
});

test('A07: cero pruebas ejecutadas con código 0 queda «no verificado», nunca aprobado', async () => {
  const { testsRun } = require('../src/sensors');
  const cero = ['# tests 0\n# pass 0', 'ℹ tests 0\nℹ pass 0', 'No tests found, exiting with code 0', 'No test files found, exiting with code 0',
    'Tests:       0 total', '  0 passing (2ms)', 'Executed 0 of 0 SUCCESS', '0 specs, 0 failures', '?   \tej/pkg\t[no test files]',
    'ok  \tej/pkg\t0.01s [no tests to run]'];
  for (const o of cero) assert.strictEqual(testsRun(o), 0, o);
  const alguna = ['# tests 3\n# pass 3', 'Tests:       5 passed, 5 total', '      Tests  4 passed (4)', '  7 passing (1s)',
    'Executed 5 of 5 SUCCESS', '3 specs, 0 failures', 'ok  \tej/pkg\t0.02s', 'ok  \tej/pkg\t(cached)', '# tests 0\n# tests 2'];
  for (const o of alguna) assert.strictEqual(testsRun(o), 1, o);
  assert.strictEqual(testsRun('listo'), null, 'sin recuento legible');

  const dir = project({ 'src/a.js': '' });
  const vacio = await runSensors(dir, ['src/a.js'], cfg({ alTerminar: ['tests'], comandos: { tests: 'node -e "console.log(\'# tests 0\')"' } }));
  assert.strictEqual(vacio.results[0].estado, 'no_verificado');
  assert.match(vacio.results[0].motivo, /0 pruebas/);
  assert.strictEqual(vacio.ok, false, 'tests es obligatorio por defecto: el resultado no se aprueba');
  const real = await runSensors(dir, ['src/a.js'], cfg({ alTerminar: ['tests'], comandos: { tests: 'node -e "console.log(\'# tests 2\')"' } }));
  assert.strictEqual(real.results[0].estado, 'aprobado');
  const mudo = await runSensors(dir, ['src/a.js'], cfg({ alTerminar: ['tests'], comandos: { tests: 'node -e "0"' } }));
  assert.strictEqual(mudo.results[0].estado, 'aprobado');
  assert.match(mudo.results[0].motivo, /no se pudo leer/);
});

test('Angular: el comando de ng test sigue al builder (Vitest desde la v21 no recibe --browsers)', () => {
  const ngProj = (builder, options = {}, extra = {}) => {
    const projects = { app: { root: '', architect: { test: { builder, options } } }, ...extra };
    const d = project({ 'package.json': JSON.stringify({ scripts: { test: 'ng test' } }), 'angular.json': JSON.stringify({ projects }), 'src/app/x.ts': '', 'projects/lib/src/y.ts': '' });
    bin(d, 'ng');
    return d;
  };
  const cmdOf = (d, f = 'src/app/x.ts') => detect(d, d, [f]).tests;
  const vit = cmdOf(ngProj('@angular/build:unit-test'));
  assert.strictEqual(vit.cmd, 'npx --no-install ng test --watch=false');
  assert.strictEqual(vit.runner, 'angular/vitest');
  assert.match(cmdOf(ngProj('@angular/build:unit-test', { runner: 'karma' })).cmd, /--browsers=ChromeHeadless/);
  assert.match(cmdOf(ngProj('@angular-devkit/build-angular:karma')).cmd, /ng test --watch=false --browsers=ChromeHeadless$/);
  assert.strictEqual(cmdOf(ngProj('@angular-devkit/build-angular:jest')).cmd, 'npx --no-install ng test', 'el jest de Angular no acepta --watch');
  // Varios proyectos: se prueba el de los archivos tocados
  const multi = ngProj('@angular/build:unit-test', {}, { lib: { root: 'projects/lib', architect: { test: { builder: '@angular/build:karma' } } } });
  assert.strictEqual(cmdOf(multi, 'projects/lib/src/y.ts').cmd, 'npx --no-install ng test "lib" --watch=false --browsers=ChromeHeadless');
  assert.strictEqual(cmdOf(multi).cmd, 'npx --no-install ng test "app" --watch=false');
});

test('jest y vitest respetan la configuración del script test', () => {
  const t = script => { const d = project({ 'package.json': JSON.stringify({ scripts: { test: script } }), 'src/a.ts': '' }); return detect(d, d, ['src/a.ts']).tests; };
  const j = t('cross-env TZ=UTC jest --config jest.unit.config.js --watch');
  assert.strictEqual(j.cmd, 'npx --no-install cross-env TZ=UTC jest --config jest.unit.config.js --ci --passWithNoTests --findRelatedTests "src/a.ts"');
  const e = t('NODE_ENV=test jest -c jest.config.ts');
  assert.deepStrictEqual(e.env, { NODE_ENV: 'test' });
  assert.match(e.cmd, /^npx --no-install jest -c jest\.config\.ts --ci/);
  assert.strictEqual(t('node --experimental-vm-modules node_modules/jest/bin/jest.js').cmd, 'node --experimental-vm-modules node_modules/jest/bin/jest.js --ci --passWithNoTests --findRelatedTests "src/a.ts"');
  assert.strictEqual(t('vitest run --config vitest.unit.ts --project unit').cmd, 'npx --no-install vitest related --run --passWithNoTests --config vitest.unit.ts --project unit "src/a.ts"');
  const comp = t('npm run build && jest');
  assert.strictEqual(comp.cmd, 'npm test', 'script compuesto: se corre tal cual');
  assert.strictEqual(comp.scoped, false);
});

test('una falla previa no se atribuye al cambio solo porque la salida nombra el archivo', async () => {
  const dir = project({ 'package.json': JSON.stringify({ scripts: { test: 'node t.js' } }), 'src/a.js': 'x\n',
    't.js': "console.log('PASS src/a.js');\nconsole.log('FAIL src/otro.js');\nconsole.error('Error: algo en src/otro.js:3');\nprocess.exit(1);\n" });
  const r = await runSensors(dir, ['src/a.js'], cfg({ alTerminar: ['tests'], obligatorios: ['tests'] }));
  const t = r.results.find(x => x.nombre === 'tests');
  assert.strictEqual(t.estado, 'no_verificado', JSON.stringify(t));
  assert.match(t.motivo, /archivos no modificados/);
});

test('falta el navegador o un paquete de entorno: no verificado, no fallido', async () => {
  const dir = project({ 'package.json': JSON.stringify({ scripts: { test: 'node t.js' } }), 'src/a.js': '',
    't.js': "console.error(\"Error: Cannot find package '@vitest/browser-playwright' imported from src/a.js\");\nprocess.exit(1);\n" });
  const r = await runSensors(dir, ['src/a.js'], cfg({ alTerminar: ['tests'] }));
  assert.strictEqual(r.results[0].estado, 'no_verificado');
  assert.match(r.results[0].motivo, /herramienta no instalada/);
});
