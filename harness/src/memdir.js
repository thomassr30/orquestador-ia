'use strict';
// Memoria del proyecto FUERA del repositorio: ~/.sdd-orquestador/proyectos/<id>/memoria/ (con SDD_HOME, bajo esa
// carpeta). El id es el hash de la ruta del proyecto, igual que el estado. Así el harness no deja archivos en el repo.
// Antes vivía en <proyecto>/.sdd/memoria/: la primera vez que se necesita, se copia aquí. El original no se borra
// (lo decide el usuario) y desde entonces no se vuelve a leer ni a escribir.
const fs = require('fs');
const path = require('path');
const { SDD_HOME } = require('./paths');
const { shortHash, IS_WIN, isInside } = require('./util');

const PROJECTS_DIR = path.join(SDD_HOME, 'proyectos');
const norm = root => { const r = path.resolve(root); return IS_WIN ? r.toLowerCase() : r; };
const projectHome = root => path.join(PROJECTS_DIR, shortHash(norm(root)));
const legacyDir = root => path.join(root, '.sdd', 'memoria');

/** Copia la memoria antigua del repo (si la hay y aún no se copió). Atómica: carpeta temporal + rename. */
function migrate(root, dst) {
  const src = legacyDir(root);
  if (fs.existsSync(dst) || !fs.existsSync(src)) return false;
  const tmp = `${dst}.tmp-${process.pid}-${Date.now()}`;
  try {
    fs.mkdirSync(path.dirname(dst), { recursive: true });
    fs.cpSync(src, tmp, { recursive: true });
    fs.renameSync(tmp, dst);
    register(root, { migradaDe: src });
    return true;
  } catch {
    try { fs.rmSync(tmp, { recursive: true, force: true }); } catch { /* nada */ }
    return false;
  }
}

/** Anota a qué proyecto corresponde la carpeta (para que una persona la encuentre). */
function register(root, extra = {}) {
  const f = path.join(projectHome(root), 'proyecto.json');
  try {
    if (fs.existsSync(f) && !Object.keys(extra).length) return;
    fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.writeFileSync(f, `${JSON.stringify({ ruta: path.resolve(root), creado: new Date().toISOString(), ...extra }, null, 2)}\n`);
  } catch { /* informativo */ }
}

/** Carpeta de la memoria del proyecto (migra la antigua la primera vez). No la crea si no hay nada que copiar. */
function dir(root) {
  const d = path.join(projectHome(root), 'memoria');
  migrate(root, d);
  return d;
}

/** Crea la carpeta (para escribir en ella) y devuelve su ruta. */
function ensure(root) {
  const d = dir(root);
  fs.mkdirSync(d, { recursive: true });
  register(root);
  return d;
}

const has = root => fs.existsSync(path.join(dir(root), 'MEMORIA.md'));
const exists = root => fs.existsSync(dir(root));
/** ¿La ruta está dentro de la memoria de algún proyecto? */
const isMemoryPath = abs => isInside(PROJECTS_DIR, abs) && /^[^/]+\/memoria(\/|$)/.test(path.relative(PROJECTS_DIR, abs).replace(/\\/g, '/'));

module.exports = { PROJECTS_DIR, dir, ensure, has, exists, legacyDir, projectHome, isMemoryPath };
