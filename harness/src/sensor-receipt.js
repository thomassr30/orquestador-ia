'use strict';
// Sólo admite resultados producidos por el propio ejecutor de sensores fuera
// de la tarea. Sin archivos importados, salida de consola ni comandos del informe.
const crypto=require('crypto');
const fs=require('fs');
const path=require('path');
const {execFileSync}=require('child_process');
const {STATE_DIR}=require('./paths');
const {shortHash}=require('./util');
const {plan}=require('./sensors');
const {writeAtomic,withLock}=require('./state');
const file=root=>path.join(STATE_DIR,shortHash(root),'sensores-recientes.json');
function signature(root,files,cfg) {
  try {
    const git=(...args)=>execFileSync('git',args,{cwd:root,timeout:3000,stdio:['ignore','pipe','ignore']}).toString();
    const hash=crypto.createHash('sha256');
    hash.update(JSON.stringify([fs.realpathSync(root),git('rev-parse','HEAD'),plan(root,files,cfg),cfg.sensores.comandos]));
    const names=git('ls-files','-z','--cached','--others','--exclude-standard').split('\0').filter(Boolean).sort();
    if (names.length>5000) return null;
    let bytes=0;
    for (const name of names) {
      const target=path.join(root,name), stat=fs.lstatSync(target);
      if (!stat.isFile() || (bytes+=stat.size)>32000000) return null;
      hash.update(JSON.stringify([name,stat.size,stat.mode]));
      hash.update(fs.readFileSync(target));
    }
    return hash.digest('hex');
  } catch {return null;}
}
function save(root,files,cfg,before,run) {
  try {
    const ok=before && run.ran && run.results.every(r=>r.estado==='aprobado' && r.code===0)
      && before===signature(root,files,cfg);
    fs.mkdirSync(path.dirname(file(root)),{recursive:true});
    const receipt=ok?{key:before,at:Date.now()}:null;
    withLock(file(root),()=>writeAtomic(file(root),JSON.stringify(receipt)));
  } catch { /* La ausencia de recibo obliga a ejecutar los controles. */ }
}
function take(root,files,cfg) {
  try {
    if (!fs.existsSync(file(root))) return null;
    return withLock(file(root),()=>{
      const receipt=JSON.parse(fs.readFileSync(file(root),'utf8'));
      if (!receipt || Date.now()<receipt.at || Date.now()-receipt.at>300000 ||
          !receipt.key || signature(root,files,cfg)!==receipt.key) return null;
      writeAtomic(file(root),'null');
      const required=new Set(cfg.sensores.obligatorios);
      return {results:plan(root,files,cfg).map(s=>({...s,estado:'aprobado',obligatorio:required.has(s.nombre)})),
        recibo:{huella:receipt.key,en:new Date(receipt.at).toISOString()}};
    });
  } catch {return null;}
}
module.exports={signature,save,take};
