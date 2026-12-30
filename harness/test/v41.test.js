'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const {project,tmp,REPO} = require('./helpers');
process.env.SDD_HOME = tmp('home41-');
const T = require('../src/trabajo');
const S = require('../src/state');
const E = require('../src/execution-engine');
const gate = require('../src/gate');
const {loadConfig} = require('../src/config');
const {deliver} = require('../src/delivery');
const forge = require('../src/forge');
const cli = (cwd,...args)=>spawnSync(process.execPath,[path.join(REPO,'cli','sdd.js'),...args],{cwd,encoding:'utf8'});
const sel={sesion:'s'};
const ok='node -e "process.exit(0)"';
const fail='node -e "process.exit(1)"';
function fixture(count=1){
  const root=project({'app.js':'1', 'b.js':'2'});
  S.updateState(root,'s',s=>{s.gate.estado='aprobado';});
  const plan={objetivo:'Control de bodega', requisitos:[{id:'R',texto:'Inventario consistente',criterios:[{comando:'node --check app.js'}]}],
    tareas:['app','b'].slice(0,count).map(id=>({id,titulo:id,archivos:[id+'.js'],requisitos:['R'],responsable:'datos'}))};
  assert.ok(T.setPlan(root,plan,sel).ok);
  T.freeze(root,sel);
  const cfg=loadConfig(root);
  cfg.deshacer.activo=false;
  return {root,cfg};
}
test('41 · contexto del plan reconoce sinónimos sin incorporar comandos ni abrir otro alcance',()=>{
  const {root}=fixture();
  const scope=require('../src/intent').scopeOf(T.load(root,sel).trabajo);
  assert.doesNotMatch(scope,/node --check/);
  const state=S.readState(root,'s');
  for(const text of ['El stock no se actualiza', 'Vuelve a probar las existencias', 'El inventario responde 503']){
    gate.onPrompt(state,text,{gate:'auto'},{scope});
    assert.equal(state.gate.estado,'aprobado',text);
  }
  gate.onPrompt(state,'continúa y crea el módulo de nómina',{gate:'auto'},{scope});
  assert.equal(state.gate.estado,'requerido');
});
test('41 · configuración de terminal valida límites y conserva opciones previas',()=>{
  const {root}=fixture();
  const file=path.join(root,'.sdd','harness.json');
  fs.mkdirSync(path.dirname(file),{recursive:true});
  fs.writeFileSync(file,'{"permisos":{"denegar":["foo"]},"trabajo":{"aceptarEnChat":false}}');
  assert.equal(cli(root,'configurar','--pasos','300').status,0);
  assert.equal(loadConfig(root).trabajo.maxPasos,25);
  assert.equal(cli(root,'configurar','--pasos','300','--segundos','14400','--confirmar').status,0);
  const cfg=loadConfig(root);
  assert.equal(cfg.trabajo.maxPasos,300);
  assert.equal(cfg.trabajo.segundos,14400);
  assert.equal(cfg.trabajo.aceptarEnChat,false);
  assert.deepEqual(cfg.permisos.denegar,['foo']);
  assert.notEqual(cli(root,'configurar','--pasos','-1','--confirmar').status,0);
  assert.ok(JSON.parse(cli(root,'proyectos','--json').stdout).some(x=>x.proyecto===root));
});
test('41 · relevo automático tras fallo real del primer proceso',async()=>{
  const {root,cfg}=fixture();
  const result=await E.execute(root,sel,cfg,fail,()=>{},{roles:new Map([['datos',fail]]),alterno:ok});
  assert.equal(result.completo,true);
  assert.equal(result.recuperadas,1);
  const metrics=JSON.parse(cli(root,'metricas','--json').stdout);
  assert.equal(metrics.reasignaciones,1);
});
test('41 · una credencial ausente no provoca bucles ni impide otra tarea',async()=>{
  const {root,cfg}=fixture(2);
  const script="const t=JSON.parse(require('fs').readFileSync(0,'utf8'));if(t.tarea.id==='app'){console.error('401 unauthorized');process.exit(1)}";
  const result=await E.execute(root,sel,cfg,'node -e "'+script+'"');
  assert.deepEqual(result.bloqueadas,['app']);
  assert.equal(result.hechas,1);
  assert.equal(T.load(root,sel).trabajo.tareas[0].intentos.length,1);
});
test('41 · tras caída del ejecutor retoma verificación sin repetir efectos',async()=>{
  const {root,cfg}=fixture();
  const token=T.claim(root,sel);
  T.startTask(root,'app',sel);
  T.awaitVerification(root,'app',token,sel);
  T.release(root,token,sel);
  assert.equal((await E.execute(root,sel,cfg,fail)).completo,true);
  assert.equal(JSON.parse(cli(root,'metricas','--json').stdout).reanudaciones,1);
});
test('41 · CI local falla, repara, revalida integración y vuelve a ejecutar',async()=>{
  const {root,cfg}=fixture();
  await T.verifyTask(root,'app',{cfg,...sel});
  const options={ci:'node -e "process.exit(require(\'fs\').readFileSync(\'app.js\',\'utf8\')===\'2\'?0:1)"',
    reparar:'node -e "require(\'fs\').writeFileSync(\'app.js\',\'2\')"',tareaCI:'app',confirmar:true};
  await deliver(root,sel,cfg,options);
  assert.equal(fs.readFileSync(path.join(root,'app.js'),'utf8'),'2');
  assert.ok(T.status(root,sel).tecnico);
});
test('41 · despliegue local fallido revierte y mantiene el fallo de entrega',async()=>{
  const {root,cfg}=fixture();
  cfg.autonomia='entrega';
  await T.verifyTask(root,'app',{cfg,...sel});
  const git=(...args)=>assert.equal(spawnSync('git',args,{cwd:root}).status,0);
  git('add','.');
  git('-c','user.name=Test','-c','user.email=test@example.invalid','commit','-qm','test');
  const write=value=>'node -e "require(\'fs\').writeFileSync(\'active\',\''+value+'\')"';
  const options={desplegar:write('bad'), comprobar:fail, revertir:write('good'),
    validarReversion:'node -e "require(\'assert\').equal(require(\'fs\').readFileSync(\'active\',\'utf8\'),\'good\')"'};
  await deliver(root,sel,cfg,options);
  assert.ok(!fs.existsSync(path.join(root,'active')));
  await assert.rejects(deliver(root,sel,cfg,{...options,confirmar:true}),/Reversión verificada/);
  assert.equal(fs.readFileSync(path.join(root,'active'),'utf8'),'good');
});
test('41 · GitLab espera al pipeline del mismo commit y rechaza otro SHA',async()=>{
  const id=await forge.create('gitlab','feat','main',async(n,c)=>{assert.match(c,/glab api projects\/:id/);return '{"iid":7}'});
  let i=0;
  await forge.monitor('gitlab',id,'a',async()=>JSON.stringify({state:'opened',sha:'a',head_pipeline:{sha:'a',status:i++?'success':'pending'}}),async()=>{});
  assert.equal(i,2);
  await assert.rejects(forge.monitor('gitlab',id,'a',async()=>'{"sha":"b"}'),/commit/);
  await assert.rejects(forge.monitor('gitlab',id,'a',async()=>'{"state":"opened","sha":"a","head_pipeline":{"sha":"a","status":"failed"}}'),/sin aprobación/);
});
test('41 · Azure requiere build y políticas aprobadas con commit estable',async()=>{
  const id=await forge.create('azure','feat','main',async(n,c)=>{assert.match(c,/az repos pr create/);return '{"pullRequestId":42}'});
  const check=status=>forge.monitor('azure',id,'a',async(n,c)=>c.includes('policy list')?
    JSON.stringify(status?[{configuration:{isBlocking:true,settings:{buildDefinitionId:8}},status}]:[]):
    JSON.stringify({status:'active',lastMergeSourceCommit:{commitId:'a'}}),async()=>{});
  await check('approved');
  await assert.rejects(check('rejected'),/rechazada/);
  await assert.rejects(check(null),/obligatoria/);
});
test('41 · una bandera sin valor nunca consume la confirmación',()=>{
  const {root}=fixture();
  const result=cli(root,'entregar','--revertir','--confirmar');
  assert.notEqual(result.status,0);
  assert.match(result.stderr,/Falta el valor/);
});
test('41 · treinta pasos dependientes en dos procesos conservan una sola aprobación',()=>{
  const root=project({'worker.cjs':`const fs=require('fs');const {tarea}=JSON.parse(fs.readFileSync(0,'utf8'));
fs.writeFileSync(tarea.id+'.txt', tarea.id,{flag:'wx'})`});
  S.updateState(root,'s',s=>{s.gate.estado='aprobado';});
  const tareas=Array.from({length:30},(_,i)=>({id:'p'+i,titulo:'Paso '+i,archivos:['p'+i+'.txt'],depende:i?['p'+(i-1)]:[],requisitos:['R']}));
  const plan={objetivo:'Serie',tareas,requisitos:[{id:'R',texto:'Serie de archivos',criterios:[{comando:ok}]}]};
  assert.ok(T.setPlan(root,plan,{...sel,sinBase:'Serie nueva desde cero'}).ok);
  T.freeze(root,sel);
  for(const [limit,total] of [[3,3],[30,30]]){
    const cfg=cli(root,'configurar','--autonomia','autonomo','--pasos',String(limit),'--confirmar');
    assert.equal(cfg.status,0,cfg.stderr);
    const r=cli(root,'ejecutar','--agente','node worker.cjs','--sesion','s');
    const p=E.progress(T.status(root,sel));
    assert.equal(p.hechas,total,(r.stderr+r.stdout).slice(-600));
    assert.equal(p.completo,total===30);
  }
});
