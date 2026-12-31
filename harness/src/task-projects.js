'use strict';
const fs=require('fs');
const path=require('path');
const {isInside,relPosix}=require('./util');
const {extraFolders}=require('./workspace');
const {loadConfig}=require('./config');
const sensors=require('./sensors');
const quality=require('./quality');
const {fingerprint}=require('./verificacion');

// El plan no puede ampliar el espacio de trabajo mediante una ruta arbitraria.
function groups(root,files) {
  root=path.resolve(root);
  const result=new Map();
  let extra;
  for (const file of files) {
    if (!file || path.isAbsolute(file) || file.includes('\0') || file.split('/').includes('.git'))
      throw Error('Ruta de tarea inválida: '+file);
    const abs=path.resolve(root,file);
    const boundary=isInside(root,abs)?root:(extra ||= extraFolders(root).extra)
      .filter(dir=>isInside(dir,abs)).sort((a,b)=>b.length-a.length)[0];
    if (!boundary || abs===boundary) throw Error('Ruta fuera del espacio de trabajo: '+file);
    let current=abs, base;
    while (current!==boundary) {
      const stat=fs.lstatSync(current,{throwIfNoEntry:false});
      if (stat?.isSymbolicLink()) throw Error('Enlace fuera del alcance verificable: '+file);
      if (!base && stat?.isDirectory() && (fs.existsSync(path.join(current,'.git')) ||
          fs.existsSync(path.join(current,'.sdd','harness.json')))) base=current;
      current=path.dirname(current);
    }
    if (boundary!==root && fs.realpathSync(boundary)!==path.resolve(boundary)) throw Error('Raíz externa no canónica: '+file);
    base ||= boundary;
    if (!result.has(base)) result.set(base,{base,repo:relPosix(root,base),files:[]});
    result.get(base).files.push(relPosix(base,abs));
  }
  return [...result.values()];
}

function scope(root,files) {
  const repos=groups(root,files);
  const configs=new Set();
  for (const {base,files:local} of repos) {
    for (const dir of new Set([base,...local.map(f=>sensors.moduleRootFor(base,f))])) {
      for (const name of ['package.json','.sdd/harness.json','go.mod','tsconfig.json','angular.json'])
        configs.add(relPosix(root,path.join(dir,name)));
    }
  }
  return {repos:repos.map(g=>g.repo).sort(),config:fingerprint(root,[...configs])};
}
function matches(root,ev) {
  try {
    const actual=scope(root,ev.archivos);
    // La evidencia histórica sin configuración ni raíz comprobable se renueva una vez.
    return !!ev.ambito && JSON.stringify(actual)===JSON.stringify(ev.ambito);
  } catch {return false;}
}

function prepare(root,task,criteria,cfg) {
  const ui=task.requisitos.includes('UI-'+task.id);
  const visual=task.archivos.some(quality.isUI);
  return groups(root,task.archivos).map(g=>{
    const local=g.base===root?cfg:loadConfig(g.base);
    const code=g.files.filter(f=>sensors.CODE_EXT.test(f));
    const applies=ui && (!visual || g.files.some(quality.isUI));
    const names=[...new Set(criteria.filter(c=>c.control && (applies || !c.id.startsWith('UI-'+task.id+'-'))).map(c=>c.control))];
    const sc=local.sensores;
    const comandos=quality.commands(g.base,sc.comandos,names);
    const sensores={...sc,comandos,exigirExito:names,alTerminar:[...new Set([...sc.alTerminar,...names])],
      obligatorios:[...new Set([...sc.obligatorios,...names])]};
    return {...g,code,names,ui:applies,cfg:{...local,sensores}};
  });
}

// No ejecuta comandos durante el registro. Un archivo futuro puede aportar su propio runner.
function inspect(root,plan,{bind=false}={}) {
  const avisos=[],errores=[],cfg=loadConfig(root);
  for (const task of plan.tareas) {
    try {
      const criteria=plan.requisitos.filter(r=>task.requisitos.includes(r.id)).flatMap(r=>r.criterios);
      const parts=prepare(root,task,criteria,cfg);
      for (const c of criteria.filter(c=>c.comando)) {
        if (bind && !c.repositorio) {
          const owners=plan.tareas.filter(x=>plan.requisitos.some(r=>x.requisitos.includes(r.id) && r.criterios.includes(c)));
          if (owners.length===1 && parts.length===1 && parts[0].repo!=='.') c.repositorio=parts[0].repo;
          else if (parts.some(g=>g.repo!=='.')) {
            errores.push(task.id+' · '+c.id+' requiere un repositorio explícito para el comando compartido. Usa . para la raíz del trabajo.');
            continue;
          }
        }
        if (c.repositorio && c.repositorio!=='.' && !parts.some(g=>g.repo===c.repositorio))
          errores.push(task.id+' · '+c.id+' apunta a un repositorio sin archivos de la tarea.');
      }
      for (const g of parts) {
        if (!g.code.length && !g.ui) continue;
        const steps=sensors.plan(g.base,g.files,g.cfg,{preview:true});
        for (const name of g.names) if (!steps.some(s=>s.nombre===name))
          avisos.push(task.id+' · '+g.repo+' · sin comando detectado para '+name+'. Revisa el control en ese proyecto antes de presentar el plan.');
      }
    } catch(e) { errores.push(task.id+' · '+e.message); }
  }
  return {avisos,errores};
}
module.exports={groups,prepare,inspect,scope,matches};
