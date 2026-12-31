'use strict';
const fs = require('fs');
const path = require('path');
const {execFileSync} = require('child_process');

// La variante nativa expande los nombres cortos de Windows (RUNNER~1), que Git siempre devuelve completos.
const real = f => fs.realpathSync.native(f);

// Las variables de setup son indicios de ubicación, nunca permisos.
function inspect(root, env = process.env) {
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

// Mostrar progreso únicamente para el mismo worktree. No vincular permisos de otra conversación.
function restore(root,sessionId) {
  const S=require('./state'),T=require('./trabajo'),E=require('./execution-engine');
  const info=inspect(root);
  const rows=[];
  const here=dir=>{ try { return real(dir)===info.raiz; } catch { return false; } };
  // El estado se guarda con la ruta con que se abrió el proyecto, que puede ser un enlace o un nombre corto.
  for (const s of S.listSessions(root)) {
    if (s.danado || !here(s.root) || (sessionId && s.sesion!==sessionId)) continue;
    const st=T.status(root,{sesion:s.sesion});
    if (!st?.trabajo || st.ajeno || st.trabajo.estado==='cerrado' || st.trabajo.congelado?.sesion!==s.sesion) continue;
    const p=E.progress(st);
    const pending=s.pausa || s.sdd==='off' || s.gate.estado!=='aprobado' || s.aprobaciones.pendientes.length;
    rows.push({sesion:s.sesion,trabajo:p.id,estado:pending?'en espera':p.estado,
      verificadas:p.hechas,total:p.total,siguiente:pending?null:p.siguiente?.id||null});
  }
  return rows;
}
function context(root,sessionId) {
  if (!process.env.ORCA_WORKTREE_PATH && !fs.lstatSync(path.join(root,'.git'),{throwIfNoEntry:false})?.isFile()) return '';
  try {
    const info=inspect(root);
    const row=info.entorno && sessionId && restore(root,sessionId)[0];
    const saved=row?'Trabajo '+row.trabajo+' · '+row.verificadas+'/'+row.total+' verificadas · '+row.estado+(row.siguiente?' · siguiente '+row.siguiente:'')+'. ':'';
    return saved+(info.entorno?'Orca · ':'')+'Trabaja solo en esta copia de Git. Mantén separados permisos, memoria y evidencias de otras ramas. Conserva los hooks del IDE.';
  } catch { return 'Comprueba la ubicación del worktree antes de modificar archivos. No cambies de repositorio.'; }
}
module.exports = {inspect,context,restore};
