'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

function key(file) {
  return path.normalize(file).normalize('NFC').toLowerCase();
}
function batch(st,ready,count) {
  const tasks = ready.map(id=>st.tareas.find(x=>x.id===id));
  const first = tasks[0];
  const pending = x => x.verificarPendiente || x.estado==='por_reverificar' || x.esperaAceptacion || !x.archivos.length;
  if (count<2 || pending(first)) return [first];
  const used = new Set(), chosen = [];
  // Da prioridad al trabajo que desbloquea más tareas.
  const weight = x => st.tareas.filter(y=>y.depende.includes(x.id)).length;
  const weights = new Map(tasks.map(t=>[t.id,weight(t)]));
  for (const t of tasks.sort((a,b)=>weights.get(b.id)-weights.get(a.id))) {
    if (pending(t) || t.archivos.some(f=>used.has(key(f)))) continue;
    chosen.push(t);
    t.archivos.forEach(f=>used.add(key(f)));
    if (chosen.length===count) break;
  }
  return chosen;
}
function safe(root,file) {
  if (!file || path.isAbsolute(file) || file.split(/[\\/]/).some(s=>!s || s==='.' || s==='..' || /^\.git$/i.test(s))) throw Error('Ruta no admitida en paralelo.');
  let current=root;
  for (const part of file.split(/[\\/]/)) {
    current=path.join(current,part);
    if (fs.lstatSync(current,{throwIfNoEntry:false})?.isSymbolicLink()) throw Error('Enlace no admitido en paralelo.');
  }
  return current;
}
function read(file) {
  try { return fs.readFileSync(file); } catch(e) { if(e.code==='ENOENT') return null; throw e; }
}
const same = (a,b) => a===b || !!(a && b && a.equals(b));
function isolate(root,task) {
  const files = execFileSync('git',['ls-files','-z','--cached','--others','--exclude-standard'],{cwd:root,maxBuffer:32*1024*1024}).toString().split('\0').filter(Boolean);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(),'sdd-worker-'));
  const close = () => fs.rmSync(dir,{recursive:true,force:true});
  try {
    for (const f of new Set([...files,...task.archivos])) {
      const source = safe(root,f);
      const stat = fs.statSync(source,{throwIfNoEntry:false});
      if (!stat?.isFile()) continue;
      const target = safe(dir,f);
      fs.mkdirSync(path.dirname(target),{recursive:true});
      fs.copyFileSync(source,target,fs.constants.COPYFILE_FICLONE);
    }
    const originals = task.archivos.map(f=>[f,read(safe(dir,f))]);
    function merge() {
      const changes=[];
      for (const [f,old] of originals) {
        const src=safe(dir,f), dst=safe(root,f), next=read(src);
        if (!same(old,read(dst))) throw Error('Edición concurrente en '+f);
        if (same(old,next)) continue;
        if (!next) throw Error('Borrado en paralelo omitido en '+f);
        changes.push([src,dst,f]);
      }
      for (const [src,dst] of changes) {
        fs.mkdirSync(path.dirname(dst),{recursive:true});
        fs.copyFileSync(src,dst);
      }
      return changes.map(c=>c[2]);
    }
    return {dir,merge,close};
  } catch(e) { close(); throw e; }
}
module.exports = {batch,isolate};
