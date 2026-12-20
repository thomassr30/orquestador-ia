'use strict';
// Utilidades de prueba: directorios temporales y proyectos falsos.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const tmp = (prefix = 'sdd-') => fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), prefix)));

function project(files = {}, { git = true } = {}) {
  const dir = tmp('sdd-proj-');
  if (git) spawnSync('git', ['init', '-q'], { cwd: dir });
  for (const [f, content] of Object.entries(files)) {
    const p = path.join(dir, f);
    fs.mkdirSync(path.dirname(p), { recursive: true });
    fs.writeFileSync(p, content);
  }
  return dir;
}

const REPO = path.resolve(__dirname, '..', '..');
/** Archivo de la memoria de un proyecto, fuera del repo (misma regla que harness/src/memdir.js). */
function memFile(sddHome, dir, ...parts) {
  const r = path.resolve(dir);
  const id = require('crypto').createHash('sha1').update(process.platform === 'win32' ? r.toLowerCase() : r).digest('hex').slice(0, 10);
  return path.join(sddHome, 'proyectos', id, 'memoria', ...parts);
}
module.exports = { tmp, project, REPO, memFile };
