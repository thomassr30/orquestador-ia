'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('fs');
const path=require('path');
const {spawnSync}=require('child_process');
const {project,tmp,REPO}=require('./helpers');
process.env.SDD_HOME=tmp('sdd42-home-');
const S=require('../src/state'),T=require('../src/trabajo'),E=require('../src/execution-engine');
const {loadConfig}=require('../src/config');
const {deliver}=require('../src/delivery');
const A=require('../src/adaptive');
const P=require('../src/parallel');
const {view}=require('../src/monitor');
const {intent,scopeOf}=require('../src/intent');
const {githubRun}=require('../src/forge');
const sel={sesion:'s'};
const cli=(cwd,...args)=>spawnSync(process.execPath,[path.join(REPO,'cli','sdd.js'),...args],{cwd,encoding:'utf8'});
const get=(root,name)=>fs.readFileSync(path.join(root,name),'utf8');
const write=(root,name,value)=>fs.writeFileSync(path.join(root,name),value);
const worker=`const fs=require('fs'), job=JSON.parse(fs.readFileSync(0,'utf8'));
const out=job.archivos[0];`;
function fixture(ids=['a'],files={}) {
  const root=project({...Object.fromEntries(ids.map(id=>[id+'.txt','0'])),...files});
  S.updateState(root,'s',s=>{s.gate.estado='aprobado';});
  const plan={objetivo:'Reserva de salas',requisitos:[{id:'R',texto:'Reservar',criterios:[{texto:'Validación',comando:'node -e "process.exit(0)"'}]}],
    tareas:ids.map(id=>({id,titulo:'Crear '+id,archivos:[id+'.txt'],requisitos:['R']}))};
  assert.ok(T.setPlan(root,plan,sel).ok);
  T.freeze(root,sel);
  const cfg=loadConfig(root);
  cfg.deshacer.activo=false;
  return {root,cfg};
}
test('42 · paralelismo real en copias sin cruzar escrituras ni exceder el presupuesto',async()=>{
  const {root,cfg}=fixture(['a','b','c']);
  cfg.presupuesto.maxSubagentes=2;
  const barrier=tmp('sdd42-barrier-');
  write(root,'worker.cjs',worker+`
    const dir=${JSON.stringify(barrier)};
    fs.writeFileSync(dir+'/'+out,'start');
    const until=Date.now()+5000;
    while(fs.readdirSync(dir).length<2) {if(Date.now()>until)process.exit(3);Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,20)}
    if(out!=='c.txt')fs.writeFileSync(out==='a.txt'?'b.txt':'a.txt','no integrar');
    fs.writeFileSync(out,job.tarea.id);`);
  const p=await E.execute(root,sel,cfg,'node worker.cjs',()=>{},{parallel:3});
  assert.ok(p.completo);
  for(const id of ['a','b','c']) assert.equal(get(root,id+'.txt'),id);
  assert.equal(JSON.parse(cli(root,'metricas','--json').stdout).paralelos,2);
});
test('42 · peso de dependencias y archivos compartidos',()=>{
  const t=(id,f,depende=[])=>({id,archivos:[f],depende});
  const tareas=[t('a','F.js'),t('b','f.js'),t('c','c.js'),t('d','d.js',['b'])];
  assert.deepEqual(P.batch({tareas},['a','b','c'],3).map(t=>t.id),['b','c']);
});
test('42 · protege ediciones concurrentes y rechaza rutas externas',()=>{
  const {root}=fixture();
  const copy=P.isolate(root,{archivos:['a.txt']});
  try {
    write(copy.dir,'a.txt','worker');
    write(root,'a.txt','usuario');
    assert.throws(()=>copy.merge(),/concurrente/);
    assert.equal(get(root,'a.txt'),'usuario');
  } finally {copy.close();}
  assert.throws(()=>P.isolate(root,{archivos:['../b.txt']}),/Ruta/);
});
test('42 · mata al ejecutor inactivo y delega al respaldo',async()=>{
  const {root,cfg}=fixture();
  const p=await E.execute(root,sel,cfg,'node -e "setInterval(()=>{},5000)"',()=>{},
    {idle:1,alterno:'node -e "process.exit(0)"'});
  assert.ok(p.completo);
  const metrics=JSON.parse(cli(root,'metricas','--json').stdout);
  assert.equal(metrics.inactivos,1);
  assert.equal(metrics.reasignaciones,1);
});
test('42 · actividad periódica mantiene vivo el proceso',async()=>{
  const {runShell}=require('../src/proc');
  const r=await runShell('node -e "setInterval(()=>console.log(1),100);setTimeout(()=>process.exit(0),1250)"',{idleMs:800,timeoutMs:4500});
  assert.equal(r.code,0);
  assert.equal(r.stalled,false);
});
test('42 · aprendizaje entre proyectos solo guarda recuentos y conserva el contrato al compactar',()=>{
  const one=fixture(),two=fixture();
  const task=root=>T.status(root,sel).tareas[0];
  const opts={fast:'motor1',deep:'motor2',learn:true};
  const agent=A.choose(task(one.root),'normal',opts);
  assert.equal(agent.command,'motor1');
  for(let i=0;i<3;i++)A.record(agent,false);
  assert.equal(A.choose(task(two.root),'normal',opts).command,'motor2');
  assert.equal(A.choose(task(two.root),'normal',{...opts,learn:false}).command,'motor1');
  assert.deepEqual(JSON.parse(get(process.env.SDD_HOME,'rendimiento-modelos.json')),{'simple-rapido':{total:3,ok:0}});
  const st=T.status(one.root,sel);
  st.requisitos[0].criterios.push(st.requisitos[0].criterios[0]);
  const {input,saved}=A.payload(st,task(one.root),agent,{});
  assert.ok(saved>0);
  assert.equal(JSON.parse(input).requisitos[0].criterios.length,1);
  assert.doesNotMatch(input,/process.exit/);
});
test('42 · el contrato explícito precede al diagnóstico y CI cambia de estrategia',async()=>{
  const {root,cfg}=fixture();
  await T.verifyTask(root,'a',{cfg,...sel});
  write(root,'repair.cjs',worker+`
    if(job.contratoCI!=='Excepción autorizada' || !job.diagnostico.includes('síntoma'))process.exit(2);
    fs.writeFileSync(out,job.rondaCI+':'+job.tarea.estrategia);`);
  const ci='node -e "if(!require(\'fs\').readFileSync(\'a.txt\',\'utf8\').startsWith(\'2:\')){console.error(\'síntoma\');process.exit(1)}"';
  await deliver(root,sel,cfg,{ci,tareaCI:'a',reparar:'node repair.cjs',contract:'Excepción autorizada',confirmar:true});
  assert.match(get(root,'a.txt'),/^2:Contrasta/);
});
test('42 · CI agotada jamás ejecuta el despliegue',async()=>{
  const {root,cfg}=fixture();
  cfg.autonomia='entrega';
  await T.verifyTask(root,'a',{cfg,...sel});
  const steps=[];
  await assert.rejects(deliver(root,sel,cfg,{ci:'ci',tareaCI:'a',reparar:'node -e "process.exit(0)"',rounds:2,
    confirmar:true,desplegar:'deploy',comprobar:'check'},async c=>{steps.push(c);return {code:1,output:'fallo'};}),/CI local tras reparar/);
  assert.deepEqual(steps,['ci','ci','ci']);
  assert.equal(E.progress(T.status(root,sel)).ciPendiente,true);
  await assert.rejects(deliver(root,sel,cfg,{confirmar:true,desplegar:'deploy',comprobar:'check'}),/CI local pendiente/);
  await deliver(root,sel,cfg,{ci:'node -e "process.exit(0)"',confirmar:true});
  assert.ok(!T.status(root,sel).trabajo.ciPendiente);
});
test('42 · contexto del plan reconoce síntomas y descarta ampliaciones',()=>{
  const {root}=fixture();
  const scope=scopeOf(T.load(root,sel).trabajo);
  for(const text of ['Las reservas se duplican','El booking falla otra vez','La validación se bloquea']) assert.equal(intent(text,scope),'seguimiento');
  for(const text of ['La nómina se bloquea','Las reservas de nómina fallan','Las reservas fallan y añade pagos']) assert.equal(intent(text,scope),'otro');
});
test('42 · monitor sin secuencias de control inyectadas y selección inequívoca',()=>{
  const {root}=fixture();
  const st=T.status(root,sel);
  st.tareas[0].titulo='hola\x1b[2J';
  assert.doesNotMatch(view(st,S.readState(root,'s')),/\x1b/);
  S.updateState(root,'aux',s=>{s.gate.estado='libre';});
  assert.match(cli(root,'monitor','--una-vez').stdout,/Reserva de salas/);
  assert.equal(cli(root,'ejecutar','--agente','node -e "process.exit(0)"').status,0);
  S.updateState(root,'aux',s=>{s.gate.estado='aprobado';});
  assert.notEqual(cli(root,'entregar').status,0);
  assert.notEqual(cli(root,'ejecutar','--sesion','s','--agente','n','--paralelos','9').status,0);
});
test('42 · GitHub Actions exige ejecución aprobada en la revisión exacta',async()=>{
  const run=(sha,conclusion)=>async()=>JSON.stringify({headSha:sha,status:'completed',conclusion});
  await githubRun(123,'a',run('a','success'));
  await assert.rejects(githubRun(123,'a',run('b','success')),/commit/);
  await assert.rejects(githubRun(123,'a',run('a','failure')),/aprobación/);
});
test('42 · una ejecución larga conserva evidencias vigentes al rotar el historial',async()=>{
  const {root,cfg}=fixture();
  await T.verifyTask(root,'a',{cfg,...sel});
  for(let i=0;i<302;i++) T.recordRun(root,{...sel,archivos:[],cfg,sensores:{estado:'aprobado',resumen:[]}});
  const st=T.status(root,sel);
  assert.ok(st.tecnico);
  assert.ok(st.trabajo.evidencias.length<305);
});
test('42 · un puesto libre procesa la tarea siguiente mientras otra sigue activa',async()=>{
  const events=[];
  let release;
  const slow=new Promise(resolve=>{release=resolve;});
  const jobs=await P.pool(['lenta','rapida','tercera'],2,async id=>{
    events.push('inicio '+id);
    if(id==='lenta') await slow;
    if(id==='tercera') release();
    events.push('fin '+id);
  });
  assert.equal(jobs.length,3);
  assert.ok(events.indexOf('inicio tercera')<events.indexOf('fin lenta'));
});
test('42 · configuración persistente de inactividad y concurrencia con vista previa',()=>{
  const {root}=fixture();
  assert.equal(cli(root,'configurar','--paralelos','2','--inactividad','60').status,0);
  assert.equal(loadConfig(root).trabajo.paralelos,1);
  assert.equal(cli(root,'configurar','--paralelos','2','--inactividad','60','--confirmar').status,0);
  assert.equal(loadConfig(root).trabajo.paralelos,2);
  assert.equal(loadConfig(root).trabajo.inactividad,60);
  assert.equal(cli(root,'configurar','--inactividad','0','--confirmar').status,0);
  assert.equal(loadConfig(root).trabajo.inactividad,0);
  assert.notEqual(cli(root,'configurar','--paralelos','9','--confirmar').status,0);
});

const event=(root,event,extra)=>require('../src/core').handle({root,host:'claude',sessionId:'s',event,...extra});
function propose(root,objetivo='Segunda versión') {
  const plan={objetivo,requisitos:[{id:'R',texto:'Revisar',criterios:[{manual:true}]}],
    tareas:[{id:'nueva',titulo:'Revisar',archivos:['a.txt'],requisitos:['R']}]};
  assert.ok(T.setPlan(root,plan,sel).propuesta);
}
test('42 · un sí en el chat aprueba el cambio de plan aun con permiso anterior aprobado',async()=>{
  const {root}=fixture();
  propose(root);
  await event(root,'stop',{lastMessage:'Cambio del plan. ¿Apruebas la propuesta actualizada?'});
  S.updateState(root,'s',s=>{s.gate.estado='aprobado';});
  const answer=await event(root,'prompt',{prompt:'si'});
  assert.match(answer.context,/Plan registrado y aprobado/);
  assert.doesNotMatch(answer.context,/desde tu terminal|sdd aprobar/);
  const t=T.load(root,sel).trabajo;
  assert.equal(t.objetivo,'Segunda versión');
  assert.equal(t.congelado.via,'chat');
  assert.ok(!t.propuesta);
  assert.ok(!t.aceptado);
});
test('42 · la aprobación explícita en el chat rescata una propuesta sin evento de pregunta',async()=>{
  const {root}=fixture();
  propose(root);
  await event(root,'prompt',{prompt:'Apruebo el plan'});
  assert.equal(T.load(root,sel).trabajo.objetivo,'Segunda versión');
});
test('42 · un sí a otra pregunta, otra sesión o un plan sustituido no congela la propuesta',async()=>{
  const {root}=fixture();
  propose(root);
  await event(root,'stop',{lastMessage:'¿Quieres que revise el resultado?'});
  await event(root,'prompt',{prompt:'sí'});
  assert.ok(T.load(root,sel).trabajo.propuesta);
  await require('../src/core').handle({root,host:'claude',sessionId:'ajena',event:'prompt',prompt:'apruebo el plan'});
  assert.ok(T.load(root,sel).trabajo.propuesta);
  await event(root,'stop',{lastMessage:'¿Apruebas el plan?'});
  propose(root,'Tercera versión');
  await event(root,'prompt',{prompt:'sí'});
  assert.equal(T.load(root,sel).trabajo.propuesta.objetivo,'Tercera versión');
  await event(root,'stop',{lastMessage:'¿Apruebas el plan?'});
  await event(root,'prompt',{prompt:'sí, pero agrega otra cosa'});
  assert.ok(T.load(root,sel).trabajo.propuesta);
});
test('42 · el permiso del plan no aprueba acciones críticas pendientes',async()=>{
  const {root}=fixture();
  propose(root);
  const A=require('../src/aprobaciones');
  S.updateState(root,'s',s=>{A.request(s,A.identity({root,sesion:'s',tipo:'comando',args:'acción',etiqueta:'acción'}));});
  await event(root,'prompt',{prompt:'Apruebo el plan'});
  assert.equal(T.load(root,sel).trabajo.objetivo,'Segunda versión');
  assert.equal(S.readState(root,'s').aprobaciones.aprobadas.length,0);
  assert.equal(S.readState(root,'s').aprobaciones.pendientes.length,1);
});
test('42 · tras una pausa del supervisor se lee la salida acumulada antes de terminar el proceso',async()=>{
  const {runShell}=require('../src/proc');
  const job=runShell('node -e "setInterval(()=>console.log(1),75);setTimeout(()=>process.exit(0),1600)"',{idleMs:700,timeoutMs:5000});
  await new Promise(resolve=>setTimeout(resolve,250));
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,900);
  const result=await job;
  assert.equal(result.code,0);
  assert.equal(result.stalled,false);
});
test('42 · describir una exportación directa no libera el permiso y un sí vinculado funciona en modo libre',async()=>{
  const {root}=fixture();
  const gate=require('../src/gate');
  assert.notEqual(gate.classify('Implementa tarifa.cjs que exporta directamente una función'),'directo');
  assert.notEqual(gate.classify('Crea un acceso directo en el escritorio'),'directo');
  assert.equal(gate.classify('Hazlo directamente'),'directo');
  propose(root);
  S.updateState(root,'s',s=>{s.gate.estado='libre';});
  await event(root,'stop',{lastMessage:'¿Apruebas el plan?'});
  await event(root,'prompt',{prompt:'sí'});
  assert.equal(T.load(root,sel).trabajo.objetivo,'Segunda versión');
  assert.equal(S.readState(root,'s').gate.estado,'aprobado');
});
