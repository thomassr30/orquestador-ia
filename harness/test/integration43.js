'use strict';
// Requiere Node con node:sqlite y acceso a la interfaz de bucle local.
const fs=require('fs'),path=require('path'),assert=require('assert/strict');
const {execFileSync}=require('child_process');
const {tmp}=require('./helpers');
const dir=tmp('sdd43-service-');
process.env.SDD_HOME=path.join(dir,'home');
const root=path.join(dir,'app');
const S=require('../src/state'),T=require('../src/trabajo'),E=require('../src/execution-engine');
const cfg=require('../src/config').loadConfig(root);
const sel={sesion:'servicio'};
const git=(cwd,...args)=>execFileSync('git',args,{cwd});
const write=(file,contents)=>fs.writeFileSync(path.join(root,file),contents);
const commit=cwd=>{
  git(cwd,'add','.');
  git(cwd,'-c','user.name=test','-c','user.email=test@example.invalid','commit','-qm','entrega local');
};
const outputs={
  api:`const {DatabaseSync}=require('node:sqlite');
const db=new DatabaseSync(':memory:');
db.exec('CREATE TABLE item(id INTEGER PRIMARY KEY,amount INTEGER)');
db.exec('INSERT INTO item VALUES(1,450)');
module.exports={server:require('http').createServer((req,res)=>{
  res.setHeader('Content-Type','application/json');
  res.end(JSON.stringify(db.prepare('SELECT id,amount FROM item WHERE id=1').get()));
}),down:()=>{db.exec('DROP TABLE item');require('assert').equal(db.prepare("SELECT count(*) AS n FROM sqlite_master WHERE name='item'").get().n,0);db.close()}};`,
  cliente:`module.exports=async url=>(await (await fetch(url)).json()).amount;`,
  movil:`module.exports=async url=>{const {id,amount}=await (await fetch(url)).json();return [id,amount]};`
};
const ids=Object.keys(outputs);
for (const id of ids) {
  const repo=path.join(root,id);
  fs.mkdirSync(repo,{recursive:true});
  git(repo,'init','-q');
  write(id+'/index.cjs','');
  commit(repo);
}
fs.writeFileSync(path.join(dir,'worker.cjs'),`
const fs=require('fs'),job=JSON.parse(fs.readFileSync(0,'utf8'));
fs.writeFileSync(job.archivos[0],(${JSON.stringify(outputs)})[job.tarea.id]);`);
write('contract.cjs',`
const assert=require('assert/strict');
const {server,down}=require('./api/index.cjs');
server.listen(0,'127.0.0.1',async()=>{
  const url='http://127.0.0.1:'+server.address().port;
  try {
    assert.deepEqual(await (await fetch(url)).json(),{id:1,amount:450});
    if (process.argv[2]!=='api') {
      assert.equal(await require('./cliente/index.cjs')(url),450);
      assert.deepEqual(await require('./movil/index.cjs')(url),[1,450]);
    }
  } finally {server.close();down()}
});`);
write('stage.cjs',`
const fs=require('fs'),assert=require('assert/strict');
const target='../staging';
switch(process.argv[2]) {
case 'deploy': fs.cpSync('.',target,{recursive:true,filter:p=>!p.includes('.git')});break;
case 'smoke': require('child_process').execFileSync(process.execPath,['contract.cjs'],{cwd:target});break;
case 'fail': process.exitCode=1;break;
case 'rollback':fs.renameSync(target,'../failed');fs.renameSync('../previous',target);break;
case 'verify': assert.equal(fs.readFileSync(target+'/version','utf8'),'stable');break;
default: throw Error('acción inválida');
}`);
async function main() {
  const tareas=ids.map(id=>({id,titulo:id,archivos:[id+'/index.cjs'],requisitos:[id],depende:id==='api'?[]:['api']}));
  const requisitos=ids.map(id=>({id,texto:'Contrato '+id,criterios:[{repositorio:'.',comando:'node contract.cjs '+id}]}));
  const handle=prompt=>require('../src/core').handle({event:'prompt',prompt,root,sessionId:sel.sesion,host:'claude'});
  await handle('Implementa el servicio y sus clientes');
  assert.ok(T.setPlan(root,{objetivo:'Probar la entrega local',tareas,requisitos},{...sel,sinBase:'Prueba local'}).ok);
  await handle('apruebo el plan');
  assert.ok(T.load(root,sel).trabajo.congelado);
  const result=await E.execute(root,sel,cfg,'node "'+path.join(dir,'worker.cjs')+'"',console.log,{parallel:2});
  assert.ok(result.completo,JSON.stringify(T.status(root,sel).tareas));
  for(const id of ids)commit(path.join(root,id));
  git(root,'init','-q');
  write('.gitignore',ids.join('/\n')+'/\n');
  commit(root);
  const {deliver}=require('../src/delivery');
  cfg.autonomia='entrega';
  const opt={confirmar:true,ci:'node contract.cjs',desplegar:'node stage.cjs deploy',comprobar:'node stage.cjs smoke'};
  await deliver(root,sel,cfg,opt);
  fs.writeFileSync(path.join(dir,'staging','version'),'stable');
  fs.renameSync(path.join(dir,'staging'),path.join(dir,'previous'));
  await assert.rejects(deliver(root,sel,cfg,{...opt,comprobar:'node stage.cjs fail',
    revertir:'node stage.cjs rollback',validarReversion:'node stage.cjs verify'}),/Reversión verificada/);
  console.log('OK · HTTP, SQLite, dos clientes, staging y reversión local');
}
main().catch(e=>{console.error(e);process.exitCode=1;}).finally(()=>fs.rmSync(dir,{recursive:true,force:true}));
