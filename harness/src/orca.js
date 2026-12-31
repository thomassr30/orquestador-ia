'use strict';
const fs = require('fs');
const path = require('path');
const {execFileSync} = require('child_process');

// Las variables de setup son indicios de ubicación, nunca permisos.
function inspect(root, env = process.env) {
  const real = f => fs.realpathSync(f);
  const cwd = real(root);
  const clean = {...process.env};
  for (const k of Object.keys(clean)) if (k.startsWith('GIT_')) delete clean[k];
  const git = (dir, flag) => real(path.resolve(dir,execFileSync('git',['rev-parse',flag],
    {cwd:dir,env:clean,encoding:'utf8',timeout:5000,stdio:['ignore','pipe','pipe']}).trimEnd()));
  if (env.ORCA_WORKTREE_PATH && real(env.ORCA_WORKTREE_PATH)!==cwd) throw Error('Orca está en otro directorio de trabajo.');
  if (git(cwd,'--show-toplevel')!==cwd) throw Error('Se requiere la raíz del repositorio.');
  const common = git(cwd,'--git-common-dir');
  if (env.ORCA_ROOT_PATH && git(real(env.ORCA_ROOT_PATH),'--git-common-dir')!==common)
    throw Error('El repositorio principal de Orca no corresponde a este worktree.');
  return {raiz:cwd,vinculado:git(cwd,'--git-dir')!==common,entorno:!!env.ORCA_WORKTREE_PATH};
}

function context(root) {
  if (!process.env.ORCA_WORKTREE_PATH && !fs.lstatSync(path.join(root,'.git'),{throwIfNoEntry:false})?.isFile()) return '';
  try {
    const info=inspect(root);
    return (info.entorno?'Orca · ':'')+'Trabaja solo en esta copia de Git. Mantén separados permisos, memoria y evidencias de otras ramas. Conserva los hooks del IDE.';
  } catch { return 'Comprueba la ubicación del worktree antes de modificar archivos. No cambies de repositorio.'; }
}
module.exports = {inspect,context};
