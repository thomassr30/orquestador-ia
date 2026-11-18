'use strict';
// Interruptor del harness por proyecto: apagar / encender.
//
// Niveles:
//   flujo  sin GATE, sin sensores ni tope de sub-agentes; siguen activos git con confirmación, secretos y permisos.
//   todo   el harness no decide nada en ese proyecto (solo avisa al iniciar la sesión).
//
// El interruptor vive en el estado del harness, FUERA del repositorio: apagar y encender no ensucia `git status` ni se
// commitea por error, y cada persona decide por sí misma. Para apagarlo a todo el equipo, la clave `apagado` de
// .sdd/harness.json (flujo | todo) hace lo mismo y se versiona con el proyecto. Si hay interruptor local, manda él.
const fs = require('fs');
const path = require('path');
const { STATE_DIR } = require('./paths');
const { shortHash } = require('./util');

const NIVELES = ['flujo', 'todo'];
const archivo = root => path.join(STATE_DIR, 'apagado', `${shortHash(path.resolve(root).toLowerCase())}.json`);

/** Valor de la clave `apagado` de la configuración → false | 'flujo' | 'todo'. `true` equivale a «flujo». */
function normalizar(v) {
  if (v === true) return 'flujo';
  return NIVELES.includes(v) ? v : false;
}

/** Interruptor local de este proyecto ({ nivel, en }) o null. Un archivo ilegible cuenta como encendido: el harness no se apaga por error. */
function leer(root) {
  if (!root) return null;
  try {
    const j = JSON.parse(fs.readFileSync(archivo(root), 'utf8'));
    return NIVELES.includes(j.nivel) ? j : null;
  } catch { return null; }
}

/** Apaga el proyecto en el nivel pedido (escritura atómica). */
function apagar(root, nivel) {
  if (!NIVELES.includes(nivel)) throw new Error(`nivel inválido: ${nivel}`);
  const file = archivo(root);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, `${JSON.stringify({ nivel, en: new Date().toISOString(), proyecto: path.resolve(root) }, null, 2)}\n`);
  fs.renameSync(tmp, file);
  return file;
}

/** Quita el interruptor local. Devuelve true si había uno. */
function encender(root) {
  try { fs.unlinkSync(archivo(root)); return true; } catch (e) { if (e.code === 'ENOENT') return false; throw e; }
}

module.exports = { NIVELES, normalizar, leer, apagar, encender, archivo };
