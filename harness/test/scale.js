'use strict';
// Prueba independiente de carga con varios repositorios Git y tareas encadenadas.
const fs=require('fs'),path=require('path'),assert=require('assert/strict');
const {execFileSync}=require('child_process');
const {project,tmp}=require('./helpers');
const count=Number(process.argv[2]||1000);
assert.ok(Number.isInteger(count)&&count>0&&count<=20000);
process.env.SDD_HOME=tmp('sdd-scale-home-');
const root=project({},{git:false});
const {loadConfig}=require('../src/config');
const T=require('../src/trabajo'),S=require('../src/state'),E=require('../src/execution-engine');
const sel={sesion:'escala'};
const names=['ventas','pagos','envios'];
const start=Date.now();
for (const repo of names) {
  const cwd=path.join(root,repo);
  fs.mkdirSync(cwd);
  const git=(...args)=>execFileSync('git',args,{cwd});
  git('init','-q');
  for(let n=1;n<=count;n++) fs.writeFileSync(path.join(cwd,n+'.json'),JSON.stringify({importe:n}));
  git('add','.');
  git('-c','user.name=Pruebas','-c','user.email=pruebas@example.invalid','commit','-qm','Datos locales de prueba');
}
const worker=path.join(process.env.SDD_HOME,'worker.cjs');
fs.writeFileSync(worker,`
const fs=require('fs');
const {archivos:[out],tarea:{id}}=JSON.parse(fs.readFileSync(0,'utf8'));
const sum=files=>files.reduce((n,f)=>n+JSON.parse(fs.readFileSync(f)).importe,0);
const files=id==='cierre'?['ventas','pagos','envios'].map(r=>r+'/saldo.json'):
Array.from({length:${count}},(_,i)=>id+'/'+(i+1)+'.json');
fs.writeFileSync(out,JSON.stringify({importe:sum(files)}));
`);
const total=count*(count+1)/2;
const tareas=[...names,'cierre'].map(id=>({id,titulo:id,archivos:[id==='cierre'?'ventas/cierre.json':id+'/saldo.json'],depende:id==='cierre'?names:[],requisitos:[id]}));
const requisitos=tareas.map(t=>({id:t.id,texto:'Conciliar '+t.id,criterios:[{repositorio:'.',comando:`node -e "require('assert').equal(require('./${t.archivos[0]}').importe,${t.id==='cierre'?total*3:total})"`}]}));
S.updateState(root,sel.sesion,s=>{s.gate.estado='aprobado';});
assert.ok(T.setPlan(root,{objetivo:'Conciliar tres repositorios',tareas,requisitos},{...sel,sinBase:'Generar informes de cierre'}).ok);
T.freeze(root,sel);
E.execute(root,sel,loadConfig(root),'node "'+worker+'"',console.log,{parallel:3}).then(result=>{
  assert.ok(result.completo,JSON.stringify(result));
  assert.equal(JSON.parse(fs.readFileSync(path.join(root,'ventas/cierre.json'))).importe,total*3);
  fs.appendFileSync(path.join(root,'pagos/saldo.json'),' ');
  const stale=T.status(root,sel).tareas.filter(t=>t.estado==='por_reverificar').map(t=>t.id);
  assert.deepEqual(stale,['pagos','cierre']);
  console.log(JSON.stringify({repos:names.length,archivos:count*3,importe:total*3,verificadas:result.hechas,invalidadas:stale,ms:Date.now()-start}));
}).catch(e=>{console.error(e);process.exitCode=1;});
