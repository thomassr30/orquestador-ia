'use strict';
// Sensores del harness (retroalimentación determinista):
//  - rápidos, por archivo, después de cada edición (JSON, YAML, conflictos de merge, sintaxis Go);
//  - del proyecto, al terminar el turno, solo sobre lo modificado (lint, tipos, tests relacionados).
// Se detectan por stack y por módulo (monorepos), o se fijan en .sdd/harness.json → sensores.comandos.
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const { runShell, hasCommand } = require('./proc');
const { isInside, relPosix, IS_WIN, truncateMiddle, shortHash } = require('./util');
const { combinar, verificado, SIMBOLO, ETIQUETA } = require('./resultado');
const S = require('./state');

const CODE_EXT = /\.(m?[jt]sx?|cjs|cts|mts|vue|svelte|go|java|kt|kts|swift|scss|sass|css|less|html|json|ya?ml|sql|graphql|gql|prisma)$/i;
const JS_EXT = /\.(m?[jt]sx?|cjs|cts|mts|vue|svelte)$/i;
const TS_EXT = /\.(m?tsx?|cts|mts)$/i;
const MANIFESTS = ['package.json', 'go.mod', 'gradlew', 'build.gradle', 'build.gradle.kts', 'Package.swift', 'pom.xml'];

const exists = p => { try { fs.accessSync(p); return true; } catch { return false; } };
const readJson = p => { try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch { return null; } };
const quote = f => `"${String(f).replace(/"/g, '\\"')}"`;

/** Directorio del módulo (package.json, go.mod…) más cercano al archivo, sin salir de la raíz. */
function moduleRootFor(root, rel) {
  let d = path.dirname(path.resolve(root, rel));
  while (isInside(root, d)) {
    if (MANIFESTS.some(m => exists(path.join(d, m)))) return d;
    if (path.resolve(d) === path.resolve(root)) break;
    d = path.dirname(d);
  }
  return path.resolve(root);
}

/** Busca hacia arriba (hasta la raíz) el primero de los archivos indicados. */
function findUp(root, start, names) {
  let d = start;
  while (true) {
    for (const n of names) if (exists(path.join(d, n))) return path.join(d, n);
    if (path.resolve(d) === path.resolve(root) || !isInside(root, d)) return null;
    d = path.dirname(d);
  }
}

function packageManager(root, dir) {
  const lock = findUp(root, dir, ['pnpm-lock.yaml', 'yarn.lock', 'bun.lockb', 'bun.lock', 'package-lock.json']);
  if (!lock) return 'npm';
  const b = path.basename(lock);
  return b.startsWith('pnpm') ? 'pnpm' : b.startsWith('yarn') ? 'yarn' : b.startsWith('bun') ? 'bun' : 'npm';
}
const runScript = (pm, s) => (pm === 'npm' ? `npm run ${s}` : pm === 'yarn' ? `yarn ${s}` : `${pm} run ${s}`);
const localBin = (root, dir, name) => !!findUp(root, dir, [path.join('node_modules', '.bin', IS_WIN ? `${name}.cmd` : name)]);

/**
 * Reparte los archivos en lotes para la línea de comandos. Nunca se omite ninguno (antes se cortaba en 40, o en 10
 * con rutas largas, sin avisar): cada lote respeta un tope de archivos y de caracteres (límite de Windows). Una ruta
 * que por sí sola pasa el tope va sola en su lote.
 */
function fileBatches(files, { max = 40, maxChars = 6000, fmt = quote } = {}) {
  const out = [];
  let cur = []; let len = 0;
  for (const f of files) {
    const q = fmt(f);
    if (cur.length && (cur.length >= max || len + q.length + 1 > maxChars)) { out.push(cur); cur = []; len = 0; }
    cur.push(q); len += q.length + 1;
  }
  if (cur.length) out.push(cur);
  return out.map(b => b.join(' '));
}

/** Un comando por lote: {cmd} con el primero y, si hay más de uno, {lotes} con todos (se ejecutan en orden). */
function batched(files, make, opts) {
  const cmds = fileBatches(files, opts).map(make);
  return cmds.length > 1 ? { cmd: cmds[0], lotes: cmds } : { cmd: cmds[0] };
}

// Formas que quedan observando cambios y no terminan solas: el harness las cortaría por tiempo, así que nunca
// se ejecutan tal cual. «ng test» y «karma» entran acá porque su modo por defecto es observar.
const WATCH = /(?:^|\s)(?:--watch|--watchAll|-w)(?=$|[\s=])|\bwatch:|\bng test\b|\bkarma\b|\bnodemon\b/i;

/**
 * Runner de tests del módulo y cómo correrlo UNA sola vez. El script «test» del package.json dice cuál es; si no
 * se puede correr sin modo observación, se devuelve null y el control queda «no verificado» (nunca aprobado).
 * `scoped: false` en los runners que corren la suite completa: un test ajeno que falla no se atribuye al cambio
 * sin línea base (ver runSensors y takeBaseline).
 * @returns {{runner:string, cmd:string, scoped:boolean}|null}
 */
function testRunner(root, modRoot, { test, pm, js, angular }) {
  if (!js.length || !test || /no test specified/i.test(test)) return null;
  const has = name => localBin(root, modRoot, name);
  const headless = '--browsers=ChromeHeadless';
  // Angular: el comando depende del builder del target «test» (Karma, Vitest desde la v21, Jest, Web Test Runner).
  const ng = () => { const a = angularTest(modRoot, js); return { runner: `angular/${a.builder}`, cmd: a.cmd, scoped: false }; };
  if (/\bng test\b/.test(test) && has('ng')) return ng();
  if (/\bkarma\b/.test(test) && has('karma')) return { runner: 'karma', cmd: `npx --no-install karma start --single-run ${headless}`, scoped: false };
  if (angular && has('ng') && !/\b(?:vitest|jest)\b/.test(test)) return ng();
  const own = scriptRunner(test);
  if (/\bvitest\b/.test(test)) {
    if (own && own.runner === 'vitest') return { runner: 'vitest', ...batched(js, l => `${own.base} related --run --passWithNoTests ${own.flags}${l}`), env: own.env, scoped: true };
    if (!own && !WATCH.test(test)) return { runner: 'script test (vitest)', cmd: pm === 'npm' ? 'npm test' : `${pm} test`, scoped: false };
    return { runner: 'vitest', ...batched(js, l => `npx --no-install vitest related --run --passWithNoTests ${l}`), scoped: true };
  }
  if (/\bjest\b/.test(test)) {
    if (own && own.runner === 'jest') return { runner: 'jest', ...batched(js, l => `${own.base} ${own.flags}--ci --passWithNoTests --findRelatedTests ${l}`), env: own.env, scoped: true };
    if (!own && !WATCH.test(test)) return { runner: 'script test (jest)', cmd: pm === 'npm' ? 'npm test' : `${pm} test`, scoped: false };
    return { runner: 'jest', ...batched(js, l => `npx --no-install jest --ci --passWithNoTests --findRelatedTests ${l}`), scoped: true };
  }
  if (/\bmocha\b/.test(test) && has('mocha')) return { runner: 'mocha', cmd: 'npx --no-install mocha', scoped: false };
  if (/\bjasmine\b/.test(test) && has('jasmine')) return { runner: 'jasmine', cmd: 'npx --no-install jasmine', scoped: false };
  // Script propio: sirve tal cual, salvo que quede observando cambios.
  if (WATCH.test(test)) return null;
  return { runner: 'script test', cmd: pm === 'npm' ? 'npm test' : `${pm} test`, scoped: false };
}

/**
 * Script «test» de un solo comando que invoca jest o vitest: se conserva lo que el proyecto le pasa (--config,
 * --project, cross-env, variables) y se quitan el modo observación y los subcomandos de vitest. Antes se armaba un
 * «npx jest …» pelado y los proyectos con configuración propia fallaban por configuración, no por el código.
 * @returns {{runner:string, pre:string, flags:string, env:object}|null} null si el script es compuesto (&&, |, ;)
 */
function scriptRunner(test) {
  const t = String(test).trim();
  if (/&&|\|\||[|;<>`]|\$\(/.test(t)) return null;
  const toks = t.match(/"[^"]*"|'[^']*'|\S+/g) || [];
  const i = toks.findIndex(x => /^(?:.*[\/])?(jest|vitest)(?:\.js|\.cmd|\.mjs)?$/.test(x.replace(/^["']|["']$/g, '')));
  if (i < 0) return null;
  const runner = toks[i].replace(/^["']|["']$/g, '').match(/(jest|vitest)(?:\.\w+)?$/)[1];
  const env = {}; const pre = [];
  for (const x of toks.slice(0, i)) {
    const m = x.match(/^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/);
    if (m && !pre.length) env[m[1]] = m[2].replace(/^["']|["']$/g, '');
    else if (!/^(?:npx|pnpm|yarn|bunx|exec|dlx|--no-install)$/.test(x)) pre.push(x);
  }
  // «node --opcion ruta/a/jest.js»: se respeta la invocación tal cual; si no, el binario local vía npx
  const base = pre[0] === 'node' ? [...pre, toks[i]].join(' ') : `npx --no-install ${pre.length ? `${pre.join(' ')} ` : ''}${runner}`;
  const rest = toks.slice(i + 1); const flags = [];
  for (let k = 0; k < rest.length; k++) {
    const x = rest[k];
    if (runner === 'vitest' && k === 0 && /^(?:run|watch|dev|related)$/.test(x)) continue;
    if (/^(?:--watch|--watchAll|-w)(?:=.*)?$/.test(x) || /^--(?:no-)?watch(?:All)?=/.test(x)) continue;
    if (/^--(?:run|ci|passWithNoTests|coverage)$/.test(x)) continue;
    if (!x.startsWith('-') && !/^-/.test(rest[k - 1] || '')) continue; // filtros de archivos del script: los reemplazan los cambiados
    flags.push(x);
  }
  return { runner, base, flags: flags.length ? `${flags.join(' ')} ` : '', env };
}

/**
 * Angular: comando de «ng test» según el builder y el proyecto de los archivos tocados.
 * Karma: una pasada headless. Vitest (@angular/build:unit-test, por defecto desde la v21) y Web Test Runner: una
 * pasada, sin --browsers (con Vitest, --browsers lo pasa a modo navegador y exige @vitest/browser y Playwright).
 * Jest de Angular no acepta --watch: corre una vez solo.
 */
function angularTest(modRoot, files) {
  const aj = readJson(path.join(modRoot, 'angular.json')) || {};
  const projects = aj.projects || {};
  const target = p => p && (p.architect || p.targets || {}).test;
  const withTest = Object.entries(projects).filter(([, p]) => target(p));
  const rootOf = p => String(p.root || '').replace(/\\/g, '/').replace(/\/$/, '');
  let pick = withTest.length === 1 ? withTest[0] : null;
  if (withTest.length > 1) {
    const hits = withTest.filter(([, p]) => rootOf(p) && files.some(f => f === rootOf(p) || f.startsWith(`${rootOf(p)}/`))).sort((a, b) => rootOf(b[1]).length - rootOf(a[1]).length);
    pick = hits[0] || withTest.find(([, p]) => !rootOf(p)) || null;
  }
  const name = withTest.length > 1 && pick ? ` ${quote(pick[0])}` : '';
  const kinds = (pick ? [pick] : withTest).map(([, p]) => {
    const t = target(p); const b = String(t.builder || '');
    if (/:karma$/.test(b) || (/:unit-test$/.test(b) && (t.options || {}).runner === 'karma')) return 'karma';
    if (/:unit-test$/.test(b)) return 'vitest';
    if (/build-angular:jest$/.test(b)) return 'jest';
    if (/:web-test-runner$/.test(b)) return 'wtr';
    return 'otro';
  });
  const kind = !kinds.length ? 'karma' : kinds.every(k => k === kinds[0]) ? kinds[0] : 'mixto';
  const flags = kind === 'karma' ? ' --watch=false --browsers=ChromeHeadless' : kind === 'vitest' || kind === 'wtr' ? ' --watch=false' : '';
  return { cmd: `npx --no-install ng test${name}${flags}`, builder: kind };
}

// En proyectos sin script test solo usar suites identificables de Node.
// No instalar herramientas, ni tratar una selección parcial como suite completa.
function nativeSuite(root,dir) {
  const r=spawnSync('git',['ls-files','-z','--cached','--others','--exclude-standard','--',
    '*.test.js','*.test.cjs','*.test.mjs','*.test.ts','*.spec.js','*.spec.ts','*.spec.cjs','*.spec.mjs'],
    {cwd:dir,encoding:'utf8',timeout:3000});
  if (r.status!==0) return null;
  const files=r.stdout.split('\0').filter(Boolean);
  if (!files.length || files.length>1000) return null;
  for (const f of files) {
    if (!/^[a-zA-Z0-9_./ ()@-]+$/.test(f) || f.startsWith('-')) return null;
    try {
      const target=path.join(dir,f);
      if (!isInside(dir,fs.realpathSync(target)) || fs.statSync(target).size>1000000 ||
          !/['"]node:test['"]/.test(fs.readFileSync(target,'utf8'))) return null;
    } catch {return null;}
  }
  const ts=files.some(f=>f.endsWith('.ts'));
  if (ts && !localBin(root,dir,'tsx') && !hasCommand('tsx')) return null;
  const cmd=ts?(localBin(root,dir,'tsx')?'node --import tsx':'tsx'):'node';
  return {...batched(files,list=>cmd+' --test '+list),scoped:false,runner:'node:test'};
}

/** Comandos detectados para un módulo y sus archivos cambiados. */function detect(root, modRoot, files) {
  const out = {};
  const relFiles = files.map(f => relPosix(modRoot, path.resolve(root, f)));
  const pkg = readJson(path.join(modRoot, 'package.json'));
  if (pkg) {
    const scripts = pkg.scripts || {};
    const pm = packageManager(root, modRoot);
    const js = relFiles.filter(f => JS_EXT.test(f));
    const eslintCfg = findUp(root, modRoot, ['eslint.config.js', 'eslint.config.mjs', 'eslint.config.cjs', 'eslint.config.ts', 'eslint.config.mts',
      '.eslintrc', '.eslintrc.js', '.eslintrc.cjs', '.eslintrc.json', '.eslintrc.yml', '.eslintrc.yaml']) || (pkg.eslintConfig ? 'pkg' : null);
    if (js.length && eslintCfg && localBin(root, modRoot, 'eslint')) out.lint = { ...batched(js, l => `npx --no-install eslint --no-error-on-unmatched-pattern ${l}`), scoped: true };
    else if (scripts.lint && js.length) out.lint = { cmd: runScript(pm, 'lint'), scoped: false };
    else if (scripts['test:lint'] && js.length) out.lint = {cmd:runScript(pm,'test:lint'),scoped:false};
    const ts = relFiles.filter(f => TS_EXT.test(f));
    const tcScript = ['typecheck', 'type-check', 'check-types', 'tsc'].find(s => scripts[s]);
    const angular = exists(path.join(modRoot, 'angular.json'));
    const ngTouched = relFiles.some(f => /\.(m?ts|html|scss|css)$/i.test(f));
    if (angular && ngTouched && !tcScript && localBin(root, modRoot, 'ng')) {
      // Angular: el build revisa también las plantillas HTML (tsc no las ve)
      out.tipos = { cmd: 'npx --no-install ng build --configuration development', scoped: false };
    } else if (ts.length) {
      if (tcScript) out.tipos = { cmd: runScript(pm, tcScript), scoped: false };
      else if (localBin(root, modRoot, 'tsc')) {
        const app = exists(path.join(modRoot, 'angular.json')) && exists(path.join(modRoot, 'tsconfig.app.json')) ? 'tsconfig.app.json' : exists(path.join(modRoot, 'tsconfig.json')) ? 'tsconfig.json' : null;
        if (app) out.tipos = { cmd: `npx --no-install tsc --noEmit -p ${app}`, scoped: false };
      }
    }
    const t = testRunner(root, modRoot, { test: String(scripts.test || ''), pm, js, angular }) ||
      (!scripts.test && js.length && nativeSuite(root,modRoot));
    if (t) out.tests = t;
    return out;
  }
  if (exists(path.join(modRoot, 'go.mod'))) {
    const pkgs = [...new Set(relFiles.filter(f => f.endsWith('.go')).map(f => { const d = path.posix.dirname(f); return d === '.' ? '.' : `./${d}`; }))];
    if (pkgs.length && hasCommand('go')) {
      // Antes se cortaba en 30 paquetes: ahora van todos, en lotes de 30.
      const go = make => ({ ...batched(pkgs, make, { max: 30, fmt: x => x }), scoped: true });
      out.tipos = go(l => `go vet ${l}`);
      out.tests = go(l => `go test ${l}`);
      if (hasCommand('golangci-lint') && findUp(root, modRoot, ['.golangci.yml', '.golangci.yaml', '.golangci.toml', '.golangci.json'])) out.lint = go(l => `golangci-lint run ${l}`);
    }
  }
  return out;
}

/** Plan de sensores para los archivos cambiados: [{nombre, cmd, cwd, modulo}] */
function plan(root, changed, cfg, {preview=false}={}) {
  const sc = cfg.sensores;
  const names = sc.alTerminar.filter(n => typeof n === 'string');
  const files = changed.filter(f => CODE_EXT.test(f) && (preview || exists(path.resolve(root, f))));
  if (!files.length || !names.length) return [];
  const steps = [];
  for (const n of names) {
    if (sc.comandos && sc.comandos[n]) {
      const tpl = String(sc.comandos[n]);
      const c = tpl.includes('{archivos}') ? batched(files, l => tpl.replace(/\{archivos\}/g, l)) : { cmd: tpl };
      steps.push({ nombre: n, ...c, cwd: root, modulo: '.', scoped: true, files });
    }
  }
  const pending = names.filter(n => !(sc.comandos && sc.comandos[n]));
  if (pending.length) {
    const groups = new Map();
    for (const f of files) { const m = moduleRootFor(root, f); if (!groups.has(m)) groups.set(m, []); groups.get(m).push(f); }
    for (const [mod, gfiles] of groups) {
      const det = detect(root, mod, gfiles);
      for (const n of pending) if (det[n]) steps.push({ nombre: n, cmd: det[n].cmd, ...(det[n].lotes ? { lotes: det[n].lotes } : {}), ...(det[n].env && Object.keys(det[n].env).length ? { env: det[n].env } : {}), runner: det[n].runner, scoped: det[n].scoped, cwd: mod, modulo: relPosix(root, mod), files: gfiles.map(f => relPosix(mod, path.resolve(root, f))) });
    }
  }
  return steps;
}

const MISSING_TOOL = /(No binary for ChromeHeadless|Cannot start ChromeHeadless|CHROME_BIN|could not determine executable to run|is not recognized as an internal or external command|no se reconoce como un comando interno o externo|command not found|: not found|npm ERR! missing script|npm error missing script|Oops! Something went wrong!.*ESLint|Cannot find module '(?:eslint|typescript|vitest|jest)'|Cannot find (?:package|module) '(?:@vitest\/browser[\w-]*|playwright|webdriverio|jsdom|happy-dom|jest-environment-jsdom)'|Executable doesn't exist at|npx playwright install|Failed to launch the browser process|Could not find Chrome|Unknown arguments?: )/is;
/** ¿Algún error de la salida apunta a un archivo tocado? Solo cuentan líneas de error: un «PASS x.spec.ts» o un listado de lo que corrió no culpa al cambio. */
const mentionsAny = (output, files = []) => {
  const lines = String(output || '').replace(/\\/g, '/').split('\n').filter(l => ERROR_LINE.test(l) || /^\s+at\s/.test(l));
  return files.some(f => lines.some(l => l.includes(f)));
};

// ---------- Línea base: errores que ya existían en el último commit, para no culpar al cambio sin evidencia ----------
const ERROR_LINE = /(error|✗|×|✖|FAIL|failed|panic:|undefined:|cannot |\.(?:[jt]sx?|go|vue|html|scss|css)[:(]\d+)/i;
/** Huellas de las líneas de error, sin posiciones ni tiempos (mover código no las cambia). Solo hashes: nada de contenido. */
function errorLines(output, root) {
  const base = String(root || '').replace(/\\/g, '/');
  return [...new Set(String(output || '').replace(/\\/g, '/').split('\n')
    .filter(l => ERROR_LINE.test(l))
    .map(l => l.split(base).join('').replace(/\(\d+,\d+\)|:\d+(?::\d+)?|\b\d+(?:\.\d+)?\s*m?s\b/g, '').replace(/\s+/g, ' ').trim())
    .filter(Boolean)
    .map(l => shortHash(l)))];
}
/** Firma de un fallo (para detectar intentos sin progreso): mismas líneas de error → misma firma. */
const failureSignature = (output, root) => shortHash(errorLines(output, root).sort().join('|'));

const baselineFile = root => path.join(S.projectDir(root), 'linea-base.json');
const headOf = root => { const r = spawnSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8', windowsHide: true, timeout: 10000 }); return r.status === 0 ? r.stdout.trim() : null; };
/** Línea base vigente (tomada sobre el commit actual) o null con el motivo. */
function validBaseline(root) {
  const lb = readJson(baselineFile(root));
  if (!lb) return { lb: null, motivo: 'sin línea base' };
  const head = headOf(root);
  if (!head || head !== lb.commit) return { lb: null, motivo: `la línea base es del commit ${String(lb.commit || '?').slice(0, 8)} y el actual es ${String(head || '?').slice(0, 8)} (vuelve a tomarla)` };
  return { lb, motivo: '' };
}
function saveBaseline(root, data) {
  fs.mkdirSync(path.dirname(baselineFile(root)), { recursive: true });
  fs.writeFileSync(baselineFile(root), JSON.stringify(data, null, 1));
}

/**
 * Ejecuta los sensores en secuencia respetando el presupuesto de tiempo. Cada resultado lleva su estado del contrato
 * (resultado.js): lo que no corrió o no se pudo atribuir queda «no_verificado» con su motivo, nunca aprobado.
 * @returns {Promise<{ran:boolean, estado:string, motivo:string, ok:boolean, results:object[]}>}
 */
/**
 * Ejecuta el control con todos sus lotes, en orden, y junta el resultado: el primer código distinto de 0 manda y
 * su salida va primero. Cada lote tiene el tope de tiempo del control, sin pasar el plazo total de los sensores.
 */
async function runLotes(s, timeoutMs, deadline) {
  const cmds = s.lotes || [s.cmd];
  const t0 = Date.now();
  let code = 0; let timedOut = false; let fallo = null;
  const outs = [];
  for (const cmd of cmds) {
    const left = deadline - Date.now();
    if (left <= 0) { timedOut = true; break; }
    const r = await runShell(cmd, { cwd: s.cwd, env: s.env, timeoutMs: Math.min(timeoutMs, left) });
    outs.push(r.output);
    if (r.timedOut) { timedOut = true; break; }
    if (r.code !== 0 && code === 0) { code = r.code; fallo = r.output; }
  }
  const output = fallo === null ? outs.join('\n') : [fallo, ...outs.filter(o => o !== fallo)].join('\n');
  return { code, output, timedOut, ms: Date.now() - t0 };
}

// Recuento de pruebas en la salida de los runners conocidos. Solo importa si corrió alguna: 0, >0 o no se sabe.
const TEST_COUNTS = [
  /^\s*(?:#|ℹ)\s*tests\s+(\d+)\s*$/gim, // node --test (TAP y spec)
  /^\s*Tests:\s.*?(\d+)\s+total/gim, // jest
  /^\s*Tests\s+.*\((\d+)\)\s*$/gim, // vitest
  /^\s*(\d+)\s+passing\b/gim, // mocha
  /Executed\s+\d+\s+of\s+(\d+)/gi, // karma
  /^\s*(\d+)\s+specs?\b/gim, // jasmine
];
const NO_TESTS = /No tests found|No test files found|\[no test files\]|\[no tests to run\]/i;
const GO_RAN = /^ok\s+\S+\s+(?:[\d.]+s|\(cached\))(?![^\n]*no tests to run)/m;
/** @returns {number|null} 0 si no corrió ninguna, 1 si corrió al menos una, null si la salida no lo dice. */
function testsRun(output) {
  const o = String(output || '');
  let seen = false;
  for (const re of TEST_COUNTS) {
    for (const m of o.matchAll(re)) { seen = true; if (Number(m[1]) > 0) return 1; }
  }
  if (GO_RAN.test(o)) return 1;
  return seen || NO_TESTS.test(o) ? 0 : null;
}

async function runSensors(root, changed, cfg) {
  const steps = plan(root, changed, cfg);
  const required = new Set(cfg.sensores.obligatorios || []);
  const results = [];
  const deadline = Date.now() + cfg.sensores.presupuestoSeg * 1000;
  let base = null;
  let autoBase = null;
  const push = (s, estado, extra = {}) => results.push({ ...s, obligatorio: required.has(s.nombre), estado, ok: verificado(estado), ...extra });
  for (const s of steps) {
    const left = deadline - Date.now();
    if (left < 5000) { push(s, 'no_verificado', { motivo: 'sin tiempo: se agotó el presupuesto de los sensores' }); continue; }
    const r = await runLotes(s, cfg.sensores.timeoutSeg * 1000, deadline);
    if (r.code !== 0 && MISSING_TOOL.test(r.output.slice(0, 2000))) push(s, 'no_verificado', { motivo: 'herramienta no instalada o sin configurar', ms: r.ms });
    else if (r.timedOut) push(s, 'no_verificado', { motivo: `excedió ${Math.round(r.ms / 1000)} s`, ms: r.ms });
    // Un control de aceptación explícito necesita una ejecución correcta,
    // incluso cuando el diagnóstico no menciona al archivo o ya existía.
    else if (r.code !== 0 && !cfg.sensores.exigirExito?.includes(s.nombre) && !s.scoped && !mentionsAny(r.output, s.files)) {
      // Chequeo de todo el proyecto con errores solo en archivos no tocados: se compara con la línea base del commit.
      base = base || validBaseline(root);
      const key = `${s.modulo}:${s.nombre}`;
      let known = base.lb && base.lb.controles && base.lb.controles[key];
      // Sin línea base de este commit, el harness la toma solo (en una copia del commit) con el tiempo que queda
      if (!known && !autoBase && deadline - Date.now() > 10000) {
        autoBase = await takeBaseline(root, cfg, undefined, { deadline });
        if (autoBase.ok) { base = validBaseline(root); known = base.lb && base.lb.controles && base.lb.controles[key]; }
      }
      const fresh = known ? errorLines(r.output, s.cwd).filter(h => !known.lineas.includes(h)) : null;
      const sinBase = base.lb ? (base.lb.completa === false ? 'no alcanzó el tiempo para tomar la línea base de este control' : 'la línea base no tiene este control') : (autoBase && !autoBase.ok ? `${base.motivo}: ${autoBase.motivo}` : base.motivo);
      if (!known) push(s, 'no_verificado', { motivo: `errores en archivos no modificados; ${sinBase}`, ms: r.ms, code: r.code, output: r.output });
      else if (!fresh.length) push(s, 'aprobado', { motivo: `sin errores nuevos respecto de la línea base (${String(base.lb.en).slice(0, 10)})`, ms: r.ms });
      else push(s, 'fallido', { motivo: `${fresh.length} error(es) nuevo(s) respecto de la línea base`, ms: r.ms, code: r.code, output: r.output, firma: failureSignature(r.output, s.cwd) });
    } else if (r.code === 0 && ['tests','visual','e2e','a11y'].includes(s.nombre)) {
      // Código 0 no basta: «--passWithNoTests» o una suite vacía también salen con 0 (A07).
      const n = testsRun(r.output);
      if (n === 0) push(s, 'no_verificado', { motivo: 'se ejecutaron 0 pruebas: ningún test cubre lo modificado', ms: r.ms, code: 0 });
      else push(s, 'aprobado', { code: 0, ms: r.ms, ...(n === null ? { motivo: 'no se pudo leer cuántas pruebas corrieron' } : {}) });
    } else if (r.code === 0) push(s, 'aprobado', { code: 0, ms: r.ms });
    else push(s, 'fallido', { code: r.code, ms: r.ms, output: r.output, firma: failureSignature(r.output, s.cwd) });
  }
  if (!steps.length) return { ran: false, estado: 'no_verificado', motivo: 'no hay controles aplicables a los archivos modificados', ok: false, results };
  const c = combinar(results);
  return { ran: true, estado: c.estado, motivo: c.motivo, ok: verificado(c.estado), results };
}

const git = (args, cwd, timeout = 120000) => spawnSync('git', args, { cwd, encoding: 'utf8', windowsHide: true, timeout });
const SKIP_DIRS = new Set(['node_modules', '.git', 'dist', 'build', 'coverage', '.angular', '.next', 'out', 'target', 'vendor']);

/** Carpetas node_modules del proyecto (hasta 4 niveles), relativas a la raíz, para enlazarlas en la copia. */
function depDirs(root) {
  const out = [];
  const walk = (rel, depth) => {
    let ents;
    try { ents = fs.readdirSync(path.join(root, rel), { withFileTypes: true }); } catch { return; }
    if (ents.some(e => e.name === 'node_modules' && e.isDirectory())) out.push(path.join(rel, 'node_modules'));
    if (depth >= 4) return;
    for (const e of ents) if (e.isDirectory() && !e.name.startsWith('.') && !SKIP_DIRS.has(e.name)) walk(path.join(rel, e.name), depth + 1);
  };
  walk('', 0);
  return out;
}

/**
 * Copia desechable del último commit (git worktree en la carpeta temporal del sistema, sin hooks), con las
 * dependencias del proyecto enlazadas. No toca los archivos del usuario ni sus cambios sin commit.
 * @returns {{dir:string, cleanup:Function}|{error:string}} dir = equivalente de `root` dentro de la copia
 */
function snapshotHead(root) {
  const top = git(['rev-parse', '--show-toplevel'], root, 10000);
  if (top.status !== 0) return { error: 'no es un repositorio git' };
  const base = fs.realpathSync.native(fs.mkdtempSync(path.join(require('os').tmpdir(), 'sdd-linea-base-')));
  const copy = path.join(base, 'copia');
  const noHooks = path.join(base, 'sin-hooks');
  fs.mkdirSync(noHooks);
  const add = git(['-c', `core.hooksPath=${noHooks}`, 'worktree', 'add', '--detach', '--quiet', copy, 'HEAD'], root);
  if (add.status !== 0) {
    fs.rmSync(base, { recursive: true, force: true });
    return { error: `no se pudo preparar la copia del commit (${String(add.stderr || '').trim().split('\n')[0] || 'git worktree'})` };
  }
  // realpath nativo: en Windows expande los nombres cortos 8.3 (RUNNER~1) que git ya devuelve expandidos
  const real = p => { try { return fs.realpathSync.native(p); } catch { return path.resolve(p); } };
  const dir = path.join(copy, path.relative(real(top.stdout.trim()), real(root)));
  if (!isInside(copy, dir)) {
    git(['worktree', 'remove', '--force', copy], root);
    fs.rmSync(base, { recursive: true, force: true });
    git(['worktree', 'prune'], root);
    return { error: 'no se pudo ubicar el proyecto dentro de la copia del commit' };
  }
  const links = [];
  for (const rel of depDirs(root)) {
    const to = path.join(dir, rel);
    if (!fs.existsSync(path.dirname(to)) || fs.existsSync(to)) continue;
    try { fs.symlinkSync(path.join(root, rel), to, IS_WIN ? 'junction' : 'dir'); links.push(to); } catch { /* sin enlace: la herramienta dirá si falta */ }
  }
  const cleanup = () => {
    // Primero los enlaces (para no borrar nunca las dependencias reales), después la copia y su registro en git
    for (const l of links) { try { fs.unlinkSync(l); } catch { try { fs.rmdirSync(l); } catch { /* ya no está */ } } }
    git(['worktree', 'remove', '--force', copy], root);
    try { fs.rmSync(base, { recursive: true, force: true }); } catch { /* temporal: lo limpia el sistema */ }
    git(['worktree', 'prune'], root);
  };
  return { dir, cleanup };
}

/** Archivos de código versionados (para planear los chequeos de proyecto completo de la línea base). */
const trackedCode = root => { const r = git(['ls-files'], root, 30000); return r.status === 0 ? r.stdout.split('\n').filter(f => f && CODE_EXT.test(f)) : []; };

/**
 * Toma la línea base sobre el último commit: ejecuta los chequeos de proyecto completo en una copia temporal de ese
 * commit (así no importa si hay cambios sin commit) y guarda las huellas de sus errores. Así, después, un error
 * «previo» se afirma con evidencia.
 */
async function takeBaseline(root, cfg, codeFiles = trackedCode(root), { deadline = Date.now() + cfg.sensores.presupuestoSeg * 1000 } = {}) {
  const head = headOf(root);
  if (!head) return { ok: false, motivo: 'no es un repositorio git con commits' };
  const snap = snapshotHead(root);
  if (snap.error) return { ok: false, motivo: snap.error };
  const controles = {};
  let steps = [];
  let completa = true;
  try {
    steps = plan(snap.dir, codeFiles.slice(0, 2000), cfg).filter(s => !s.scoped);
    for (const s of steps) {
      const left = deadline - Date.now();
      if (left < 5000) { completa = false; break; }
      const r = await runShell(s.cmd, { cwd: s.cwd, env: s.env, timeoutMs: Math.min(cfg.sensores.timeoutSeg * 1000, left) });
      if (r.timedOut) { completa = false; continue; }
      if (r.code !== 0 && MISSING_TOOL.test(r.output.slice(0, 2000))) continue;
      controles[`${s.modulo}:${s.nombre}`] = { lineas: r.code === 0 ? [] : errorLines(r.output, s.cwd), code: r.code };
    }
  } finally { snap.cleanup(); }
  const data = { v: 1, commit: head, en: new Date().toISOString(), controles, completa };
  saveBaseline(root, data);
  return { ok: true, data, pasos: steps.length };
}

/** Extrae las líneas útiles de una salida de error. */
function relevantLines(output, maxChars = 3500) {
  const lines = String(output || '').split('\n').map(l => l.trimEnd()).filter(Boolean);
  const hit = /(error|warning|✗|×|✖|FAIL|failed|panic:|undefined:|cannot |expected|assert|\.(?:[jt]sx?|go|vue|html|scss|css):\d+|\(\d+,\d+\)|:\d+:\d+)/i;
  const picked = lines.filter(l => hit.test(l));
  const text = (picked.length >= 2 ? picked : lines.slice(-40)).join('\n');
  return truncateMiddle(text, maxChars);
}

/** Resumen para el agente (motivo de bloqueo) o para el usuario. */
function summarize(run, nFiles) {
  const out = [`Sensores del harness sobre lo que modificaste (${nFiles} archivo(s)) — resultado: ${ETIQUETA[run.estado] || run.estado}${run.motivo ? ` (${run.motivo})` : ''}`];
  for (const r of run.results) {
    const where = r.modulo && r.modulo !== '.' ? ` [${r.modulo}]` : '';
    const req = r.obligatorio ? ' [obligatorio]' : '';
    const secs = r.ms !== undefined ? `, ${Math.round(r.ms / 1000)} s` : '';
    if (r.estado === 'fallido') {
      out.push(`✗ ${r.nombre}${where}${req} — ${r.cmd} (código ${r.code}${secs})${r.motivo ? ` · ${r.motivo}` : ''}\n${relevantLines(r.output).split('\n').map(l => `  ${l}`).join('\n')}`);
    } else out.push(`${SIMBOLO[r.estado] || '•'} ${r.nombre}${where}${req}: ${ETIQUETA[r.estado] || r.estado}${r.motivo ? ` (${r.motivo})` : ''}${r.estado === 'aprobado' ? ` (${Math.round((r.ms || 0) / 1000)} s)` : ''}`);
  }
  return out.join('\n');
}

// ---------- chequeos rápidos por archivo ----------
// Archivos .json que admiten comentarios y comas finales (JSONC).
const JSONC_FILE = /(^|[\\/])(tsconfig[^\\/]*|jsconfig[^\\/]*|devcontainer|\.eslintrc|\.babelrc|\.swcrc|angular|nest-cli|biome|deno|settings|launch|tasks|extensions|keybindings)\.json$|[\\/]\.vscode[\\/][^\\/]+\.json$/i;

function jsonError(text, file) {
  const raw = text.replace(/^\uFEFF/, '');
  try { JSON.parse(raw); return null; } catch (e) {
    if (JSONC_FILE.test(file || '')) {
      const relaxed = raw.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:"'\\])\/\/.*$/gm, '$1').replace(/,(\s*[}\]])/g, '$1');
      try { JSON.parse(relaxed); return null; } catch { /* error real */ }
    }
    const m = /position (\d+)/.exec(e.message);
    if (m) {
      const pos = Number(m[1]);
      const before = raw.slice(0, pos).split('\n');
      return `JSON inválido en línea ${before.length}, columna ${before[before.length - 1].length + 1}: ${e.message.replace(/ in JSON at position \d+.*$/, '')}`;
    }
    return `JSON inválido: ${e.message}`;
  }
}

/** Problemas detectables al instante en un archivo recién editado (o null). */
function quickCheck(abs) {
  let text;
  try {
    const st = fs.statSync(abs);
    if (!st.isFile() || st.size > 2e6) return null;
    text = fs.readFileSync(abs, 'utf8');
  } catch { return null; }
  if (text.includes('\u0000')) return null;
  const issues = [];
  if (/^<{7}(?: |$)/m.test(text) && /^>{7}(?: |$)/m.test(text)) issues.push('quedaron marcadores de conflicto de merge (<<<<<<< / >>>>>>>)');
  const ext = path.extname(abs).toLowerCase();
  if (ext === '.json') { const e = jsonError(text, abs); if (e) issues.push(e); }
  if (ext === '.yml' || ext === '.yaml') {
    const i = text.split(/\r?\n/).findIndex(l => /^\t/.test(l));
    if (i >= 0) issues.push(`línea ${i + 1}: YAML no admite tabulaciones para indentar`);
  }
  if (ext === '.go' && hasCommand('gofmt')) {
    const r = spawnSync('gofmt', ['-e', '-l', abs], { encoding: 'utf8', timeout: 10000, windowsHide: true });
    if (r.status && r.stderr) issues.push(r.stderr.trim().split('\n').slice(0, 5).join('\n'));
  }
  return issues.length ? issues : null;
}

module.exports = { testRunner, testsRun, fileBatches, runSensors, takeBaseline, validBaseline, errorLines, failureSignature, summarize, quickCheck, plan, detect, moduleRootFor, CODE_EXT, relevantLines };
