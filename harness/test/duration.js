'use strict';
// Prueba de pared sin acelerar el reloj. Cada proceso genera y comprueba
// conciliaciones independientes. Nunca utiliza clientes de IA ni datos del usuario.
const fs=require('fs'),path=require('path'),assert=require('assert/strict');
const {project,tmp}=require('./helpers');
const seconds=Number(process.argv[2] || 14400);
assert.ok(Number.isInteger(seconds) && seconds>=1 && seconds<=28800);
process.env.SDD_HOME=tmp('sdd-duration-home-');
const S=require('../src/state'),T=require('../src/trabajo'),E=require('../src/execution-engine');
const {loadConfig}=require('../src/config');
const rounds=Math.min(48,seconds);
const root=project({'worker.cjs':`
const fs=require('fs'),{tarea}=JSON.parse(fs.readFileSync(0,'utf8'));
const started=Date.now();
function processBatch(){
  const entries=Array.from({length:10000},(_,i)=>i%2?i:-i);
  const sum=entries.reduce((a,b)=>a+b,0);
  if(sum!==5000) throw Error('Saldo');
  console.log(tarea.id,sum);
  const left=${Math.ceil(seconds*1000/rounds)}-(Date.now()-started);
  if(left>0) setTimeout(processBatch,Math.min(left,15000));
  else {
    // Un corte antes del cierre no debe dejar un saldo vacío en la siguiente invocación.
    const file=tarea.id+'.txt';
    if(fs.existsSync(file)){
      if(fs.readFileSync(file,'utf8')!==String(sum)) throw Error('Saldo existente incompatible');
      return;
    }
    const staging=file+'.'+process.pid+'.part';
    fs.writeFileSync(staging,String(sum),{flag:'wx'});
    fs.renameSync(staging,file);
  }
}
processBatch();`});
const sel={sesion:'duracion'};
S.updateState(root,sel.sesion,s=>{s.gate.estado='aprobado';});
const tareas=Array.from({length:rounds*2},(_,i)=>({id:'p'+i,titulo:'Conciliar lote '+i,archivos:['p'+i+'.txt'],depende:i>=2?['p'+(i-2)]:[],requisitos:['R']}));
const plan={objetivo:'Conciliación continua',tareas,requisitos:[{id:'R',texto:'Saldo correcto',criterios:[{comando:`node -e "const f=require('fs');for(const p of f.readdirSync('.').filter(p=>p.endsWith('.txt')))require('assert').equal(f.readFileSync(p,'utf8'),'5000')"`}]}]};
assert.ok(T.setPlan(root,plan,{...sel,sinBase:'Prueba temporal'}).ok);
T.freeze(root,sel);
const cfg=loadConfig(root);
Object.assign(cfg.trabajo,{maxPasos:tareas.length*cfg.trabajo.maxIntentosSinProgreso,segundos:seconds+1800,segundosPorPaso:Math.ceil(seconds/rounds)+120});
cfg.deshacer.activo=false;
const start=Date.now();
console.log({root,seconds,inicio:new Date()});
E.execute(root,sel,cfg,'node worker.cjs',s=>console.log(new Date().toISOString(),s),{parallel:2,idle:90}).then(result=>{
  const elapsed=(Date.now()-start)/1000;
  assert.ok(elapsed>=seconds);
  assert.equal(result.hechas,tareas.length);
  assert.ok(result.completo);
  for(const task of tareas) assert.equal(fs.readFileSync(path.join(root,task.archivos[0]),'utf8'),'5000');
  console.log({elapsed,result});
}).catch(e=>{console.error(e);process.exitCode=1;});
