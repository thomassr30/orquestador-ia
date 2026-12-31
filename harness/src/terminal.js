'use strict';
const fs = require('fs');
const path = require('path');
const S = require('./state');
const { STATE_DIR } = require('./paths');
const { loadConfig } = require('./config');

const options = [
  ['--pasos','maxPasos',1000], ['--segundos','segundos',86400], ['--por-paso','segundosPorPaso',86400],
  ['--intentos','maxIntentosSinProgreso',20], ['--inactividad','inactividad',86400], ['--paralelos','paralelos',8]
];

function configure(root, opt, apply) {
  const dir = path.join(root,'.sdd');
  const file = path.join(dir,'harness.json');
  for (const f of [dir,file]) {
    if (fs.lstatSync(f,{throwIfNoEntry:false})?.isSymbolicLink()) throw Error('La configuración apunta a un enlace simbólico.');
  }
  const mode = opt('--autonomia');
  if (mode !== undefined && !['asistente','guiado','autonomo','entrega'].includes(mode)) throw Error('Modo de autonomía desconocido.');
  const limits = {};
  for (const [flag,key,max] of options) {
    const val = opt(flag);
    if (val === undefined) continue;
    if (flag==='--inactividad' && val==='0') { limits[key]=0; continue; }
    if (!/^[1-9]\d*$/.test(val) || Number(val)>max) throw Error(flag + ' admite enteros de 1 a ' + max);
    limits[key] = Number(val);
  }
  const cfg = loadConfig(root);
  const change = mode !== undefined || Object.keys(limits).length > 0;
  if (change && apply) {
    if (cfg.problemas.length) throw Error('Corrige la configuración inválida antes de actualizar.');
    fs.mkdirSync(dir,{recursive:true});
    S.withLock(file, () => {
      const local = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file,'utf8').replace(/^\uFEFF/,'')) : {};
      if (mode) local.autonomia = mode;
      if (Object.keys(limits).length) local.trabajo = { ...local.trabajo,...limits };
      S.writeAtomic(file,JSON.stringify(local,null,2)+'\n');
    });
  }
  return { archivo:file, estado:change ? (apply ? 'guardado' : 'vista previa') : 'actual',
    autonomia: mode || cfg.autonomia, limites: {...cfg.trabajo,...limits}, problemas:cfg.problemas };
}

function projects() {
  const rows = [];
  if (!fs.existsSync(STATE_DIR)) return rows;
  for (const d of fs.readdirSync(STATE_DIR,{withFileTypes:true})) {
    if (!d.isDirectory() || !/^[a-f0-9]+$/.test(d.name)) continue;
    const dir = path.join(STATE_DIR,d.name);
    for (const name of fs.readdirSync(dir).filter(f=>/^sesion-.*\.json$/.test(f))) {
      try {
        const s=JSON.parse(fs.readFileSync(path.join(dir,name),'utf8'));
        if (S.projectDir(s.root)!==dir) continue;
        rows.push({ proyecto:s.root, sesion:s.sesion, actualizado:s.actualizado, estado:s.pausa?'pausa':s.gate.estado,
          pendientes:s.aprobaciones?.pendientes?.length || 0, ultimoPaso:s.ultimoPaso?.id });
      } catch { /* no ocultar las demás sesiones por un archivo dañado */ }
    }
  }
  return rows.sort((a,b)=>String(b.actualizado).localeCompare(String(a.actualizado)));
}
module.exports = { configure, projects };
