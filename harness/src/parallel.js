'use strict';
const fs = require('fs');
const os = require('os');
const {isInside,relPosix}=require('./util');
const Projects=require('./task-projects');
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
  const weights = new Map(tasks.map(t=>[t.id,0]));
  for (const t of st.tareas) for (const dep of t.depende) {
    if (weights.has(dep) && t.estado!=='verificada') weights.set(dep,weights.get(dep)+1);
  }
  for (const t of tasks.sort((a,b)=>weights.get(b.id)-weights.get(a.id))) {
    if (pending(t) || t.archivos.some(f=>[...used].some(u=>u===key(f) || u.startsWith(key(f)+'/') || key(f).startsWith(u+'/')))) continue;
    chosen.push(t);
    t.archivos.forEach(f=>used.add(key(f)));
    if (chosen.length===count) break;
  }
  return chosen;
}
// Un proceso lento no retiene los demás puestos del lote. Si cambia el
// permiso se deja de asignar trabajo y se espera a los procesos iniciados.
async function pool(tasks,limit,run) {
  const jobs=[];
  let next=0,stop=false;
  async function consume() {
    while (!stop && next<tasks.length) {
      const index=next++;
      try {
        const value=await run(tasks[index],index);
        jobs.push({status:'fulfilled',value});
      } catch(reason) {
        stop=true;
        jobs.push({status:'rejected',reason});
      }
    }
  }
  await Promise.all(Array.from({length:Math.min(limit,tasks.length)},consume));
  return jobs;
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
// El inventario incluye solo repositorios de las tareas y la raíz del trabajo.
function repositories(root,tasks) {
  const repos=new Set();
  if (fs.existsSync(path.join(root,'.git'))) repos.add(root);
  for (const {base} of Projects.groups(root,tasks.flatMap(t=>t.archivos))) {
    let dir=base;
    while (isInside(root,dir) || dir===base) {
      if (fs.existsSync(path.join(dir,'.git'))) {repos.add(dir);break;}
      if (dir===path.dirname(dir)) break;
      dir=path.dirname(dir);
    }
  }
  return [...repos];
}
function inventory(root,tasks) {
  const repos=repositories(root,tasks);
  if (!repos.length) throw Error('El modo paralelo necesita un repositorio Git dentro del proyecto.');
  const files=new Set();
  for (const repo of repos) {
    const list=execFileSync('git',['ls-files','-z','--cached','--others','--exclude-standard'],{cwd:repo,maxBuffer:32*1024*1024});
    for (const f of list.toString().split('\0')) {
      if (f && !f.endsWith('/')) files.add(path.relative(root,path.join(repo,f)));
    }
  }
  return files;
}
function reconcile(old,current,next,file) {
  const conflict=()=>Error('Edición concurrente en '+file);
  if ([old,current,next].some(b=>!b || b.length>2097152 || b.includes(0) || !Buffer.from(b.toString()).equals(b))) throw conflict();
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'sdd-merge-'));
  try {
    for (const [name,data] of Object.entries({current,old,next})) fs.writeFileSync(path.join(dir,name),data);
    return execFileSync('git',['merge-file','-p','current','old','next'],{
      cwd:dir,timeout:5000,maxBuffer:4194304,stdio:['ignore','pipe','pipe']});
  } catch { throw conflict(); }
  finally { fs.rmSync(dir,{recursive:true,force:true}); }
}
function isolate(root,task,files=inventory(root,[task])) {
  let common=root;
  for (const f of [...files,...task.archivos]) {
    if (!f.startsWith('..'+path.sep) && !f.startsWith('../')) continue;
    Projects.groups(root,[f]);
    const abs=path.resolve(root,f);
    while (!isInside(common,abs)) {
      if (path.dirname(common)===common) throw Error('No hay raíz común para la copia temporal.');
      common=path.dirname(common);
    }
  }
  if (common===root) return copyTree(root,task,files);
  const local=f=>relPosix(common,path.resolve(root,f));
  const copy=copyTree(common,{...task,archivos:task.archivos.map(local),eliminar:task.eliminar?.map(local),originales:Object.fromEntries((task.eliminar||[]).map(f=>[local(f),task.originales[f]]))},new Set([...files].map(local)));
  try {
    const dir=safe(copy.dir,relPosix(common,root));
    fs.mkdirSync(dir,{recursive:true});
    return {dir,close:copy.close,merge:()=>copy.merge().map(f=>relPosix(root,path.join(common,f)))};
  } catch(e) {copy.close();throw e;}
}
function copyTree(root,task,files) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(),'sdd-worker-'));
  const close = () => fs.rmSync(dir,{recursive:true,force:true});
  try {
    for (const f of new Set([...files,...task.archivos])) {
      // Los enlaces de otros paquetes no se copian ni se siguen.
      if (!task.archivos.includes(f) && fs.lstatSync(path.join(root,f),{throwIfNoEntry:false})?.isSymbolicLink()) continue;
      const source = safe(root,f);
      const stat = fs.statSync(source,{throwIfNoEntry:false});
      if (!stat?.isFile()) continue;
      const target = safe(dir,f);
      fs.mkdirSync(path.dirname(target),{recursive:true});
      fs.copyFileSync(source,target,fs.constants.COPYFILE_FICLONE);
    }
    const originals = [...new Set(task.archivos)].map(f=>[f,read(safe(dir,f))]);
    function merge() {
      const changes=[];
      for (const [f,old] of originals) {
        const src=safe(dir,f), dst=safe(root,f), next=read(src);
        const current=read(dst);
        if (same(current,next)) continue;
        if (same(old,next)) {
          if (!same(old,current)) throw Error('Edición concurrente en '+f);
          continue;
        }
        const content=same(old,current)?next:reconcile(old,current,next,f);
        if (!next) {
          if (!task.eliminar?.includes(f) || !same(old,current) || require('./cleanup').digest(dst)!==task.originales[f])
            throw Error('Borrado en paralelo omitido en '+f);
          changes.push([null,dst,f,current]);
          continue;
        }
        changes.push([content,dst,f,current,fs.statSync(src).mode & 0o777]);
      }
      for (const [content,dst,f,old,mode] of changes) {
        fs.mkdirSync(path.dirname(dst),{recursive:true});
        if (!same(old,read(safe(root,f)))) throw Error('Edición concurrente en '+f);
        if (content===null) { fs.unlinkSync(dst); continue; }
        fs.writeFileSync(dst,content,{flag:old===null?'wx':'w',mode});
      }
      return changes.map(c=>c[2]);
    }
    return {dir,merge,close};
  } catch(e) { close(); throw e; }
}
module.exports = {pool,batch,isolate,inventory,repositories};
