'use strict';
const test=require('node:test'),assert=require('assert/strict');
const fs=require('fs'),path=require('path'),cp=require('child_process');
const {tmp,project,REPO}=require('./helpers');
process.env.SDD_HOME=tmp();
const T=require('../src/trabajo'),S=require('../src/state'),E=require('../src/execution-engine');
const Sup=require('../src/supervisor'),{loadConfig}=require('../src/config');
const sel={sesion:'s'};
function plan(remove=true) {
  return {objetivo:'Migrar datos de ensayo',requisitos:[{id:'R',texto:'Migración',criterios:[{comando:'node -e "require(\'assert\').equal(require(\'fs\').readFileSync(\'nuevo.txt\',\'utf8\'),\'42\')"'}]}],
    tareas:[{id:'a',titulo:'Actualizar',archivos:remove?['viejo.txt','nuevo.txt']:['nuevo.txt'],requisitos:['r ','R'],...(remove?{eliminar:['viejo.txt']}:{})}]};
}
const event=(root,tool,event='pre',extra={})=>require('../src/core').handle({root,sessionId:'s',host:'claude',nativeAsk:true,event,tool,...extra});
const shell=(root,command)=>event(root,{kind:'shell',command});
const edit=f=>({kind:'edit',paths:[f],contents:[]});
const git=(cwd,...args)=>cp.execFileSync('git',args,{cwd,stdio:'pipe'});
function fixture(remove=true,root=project({'viejo.txt':'41','nuevo.txt':'0','privado.txt':'X'})) {
  S.updateState(root,'s',s=>{s.gate.estado='aprobado'});
  const r=T.setPlan(root,plan(remove),sel);
  assert.ok(r.ok,JSON.stringify(r.errores));
  assert.deepEqual(r.trabajo.tareas[0].requisitos,['R']);
  T.freeze(root,sel);
  return root;
}
test('45 · solo borrados explícitos, originales y sin expansión',async()=>{
  const root=fixture();
  for(const cmd of ['rm viejo.txt','rm -f -- "viejo.txt"','unlink viejo.txt']) assert.equal((await shell(root,cmd))?.decision,'allow',cmd);
  const patch={...edit('viejo.txt'),deletes:['viejo.txt']};
  assert.equal((await event(root,patch)).decision,'allow');
  for(const cmd of ['rm -rf .','rm viejo.txt privado.txt','rm *.txt','rm viejo.txt && rm otro','rm .env','rm datos.sqlite','rm nuevo.txt','psql -c "DROP DATABASE test"'])
    assert.ok(['deny','ask'].includes((await shell(root,cmd))?.decision),cmd);
  fs.writeFileSync(path.join(root,'viejo.txt'),'edición del usuario');
  assert.equal((await shell(root,'rm viejo.txt')).decision,'ask');
  fs.unlinkSync(path.join(root,'viejo.txt'));
  fs.symlinkSync('privado.txt',path.join(root,'viejo.txt'));
  assert.equal((await event(root,patch)).decision,'ask');
});
test('45 · borrado declarado se integra en copia aislada y se comprueba ausencia',async()=>{
  const root=fixture();
  const r=await E.execute(root,sel,loadConfig(root),'node -e "const f=require(\'fs\');f.unlinkSync(\'viejo.txt\');f.writeFileSync(\'nuevo.txt\',\'42\')"',()=>{},{isolate:true});
  assert.ok(r.completo,JSON.stringify(r));
  assert.equal(fs.existsSync(path.join(root,'viejo.txt')),false);
  fs.writeFileSync(path.join(root,'viejo.txt'),'vuelve');
  assert.equal(T.status(root,sel).tareas[0].estado,'por_reverificar');
  assert.notEqual((await T.verifyTask(root,'a',{...sel,cfg:loadConfig(root)})).tarea.estado,'verificada');
});
test('45 · no se confunde un temporal ajeno con uno creado por la sesión',async()=>{
  const root=fixture(),f=path.join(tmp(),'captura.png');
  await event(root,edit(f));
  fs.writeFileSync(f,'abc');
  await event(root,edit(f),'post');
  // En Windows el shell del agente recibe la ruta con «/»: sin comillas, «\» escapa el carácter siguiente.
  const rm='rm '+f.replace(/\\/g,'/');
  assert.equal((await shell(root,rm)).decision,'allow');
  fs.writeFileSync(f,'ajeno');
  assert.equal((await shell(root,rm)).decision,'ask');
});
test('45 · contradicciones y bases de datos protegidas',async()=>{
  const root=fixture(),p=plan();
  p.tareas.push({...p.tareas[0],id:'b',eliminar:undefined});
  assert.ok(!T.setPlan(root,p,sel).ok);
  for(const file of ['datos.sqlite','datos.db','credenciales.key','.env','.oculto','backup.sql','token.json']) {
    const p=plan();
    fs.writeFileSync(path.join(root,file),'dato');
    p.tareas[0].archivos[0]=file;p.tareas[0].eliminar=[file];
    assert.ok(!T.setPlan(root,p,sel).ok);
  }
  await event(root,null,'prompt',{prompt:'continúa pero no elimines los archivos'});
  assert.notEqual(S.readState(root,'s').gate.estado,'aprobado');
});
test('45 · capturas explícitas en Claude y Codex, código y SQL requieren decisión',async()=>{
  const root=project();
  const tool={kind:'mcp',server:'playwright',tool:'browser_take_screenshot',args:{type:'png'}};
  assert.equal((await event(root,tool)).decision,'allow');
  assert.equal((await event(root,tool,'permission',{host:'codex',nativeAsk:false})).permiso,'allow');
  assert.equal(await event(root,{...tool,args:{filename:'../secret.png'}}),null);
  assert.equal((await event(root,{...tool,tool:'browser_run_code_unsafe'})).decision,'ask');
  assert.equal((await event(root,{...tool,server:'db',tool:'query',args:{query:'DROP DATABASE users'}})).decision,'ask');
  assert.notEqual((await event(root,{...tool,server:'playwright-falso'}))?.decision,'allow');
});
function repo() {
  const root=project({'nuevo.txt':'0'});
  git(root,'add','.');
  git(root,'-c','user.name=Prueba','-c','user.email=test@example.invalid','commit','-qm','base');
  return root;
}
test('45 · Orca recupera el avance del mismo worktree sin heredar permisos',async()=>{
  const root=repo(),dir=path.join(tmp(),'ensayo');
  git(root,'worktree','add','-q','-b','prueba',dir);
  fixture(false,dir);
  const run=()=>JSON.parse(cp.execFileSync(process.execPath,[path.join(REPO,'bin/sdd-harness.js'),'orca','--setup'],
    {cwd:dir,env:{...process.env,ORCA_ROOT_PATH:root,ORCA_WORKTREE_PATH:dir}}));
  assert.equal(run().sesiones[0].siguiente,'a');
  S.updateState(dir,'s',s=>{s.pausa=true});
  assert.equal(run().sesiones[0].siguiente,null);
  assert.equal(S.readState(root,'s').gate.estado,'inicial');
});
test('45 · Orca encuentra la sesión aunque el proyecto se abra por un enlace',()=>{
  const link=path.join(tmp(),'enlace');
  fs.symlinkSync(repo(),link,'junction');
  fixture(false,link);
  const rows=require('../src/orca').restore(link);
  assert.deepEqual(rows.map(r=>[r.sesion,r.siguiente]),[['s','a']]);
});
test('45 · supervisor reanuda en otro proceso y rechaza cambios de rama o ejecutor',{skip:process.platform==='win32'},async()=>{
  const root=fixture(false,repo()),worker=path.join(tmp(),'worker');
  fs.writeFileSync(worker,'#!/bin/sh\nprintf 42 > nuevo.txt\n',{mode:0o700});
  const prepare=()=>Sup.prepare(root,sel,worker);
  const stale=prepare();
  git(root,'checkout','-qb','otra');
  await assert.rejects(Sup.resume(stale),/cambió/);
  const prior=prepare();
  fs.appendFileSync(worker,'\n');
  await assert.rejects(Sup.resume(prior),/cambió/);
  const id=prepare();
  assert.ok(!Sup.manifest(id).includes(worker));
  cp.execFileSync(process.execPath,[require.resolve('../src/supervisor'),id]);
  assert.equal(T.status(root,sel).tecnico,true);
  await assert.rejects(Sup.resume(id));
});
test('45 · coste observado entre proyectos, predicción y controles móviles',()=>{
  const X=require('../src/experience'),A=require('../src/adaptive');
  const agent={learn:true,group:'simple',level:'rapido'};
  for (let i=0;i<4;i++) for (const level of ['rapido','profundo'])
    A.record({...agent,level,usd:X.cost(JSON.stringify({total_cost_usd:level==='rapido'?1:0.1}))},true,100);
  assert.equal(A.choose({archivos:['a'],requisitos:['a'],depende:[],intentos:[]},'base',{learn:true,fast:'a',deep:'b'}).command,'b');
  assert.ok(X.predict({recent:[0,0,0]}).riesgo>0.7);
  const root=project({'app.json':'{}','package.json':JSON.stringify({scripts:{'test:mobile:a11y':'mobile','test:a11y':'web'}})});
  assert.equal(require('../src/quality').commands(root,{},['a11y']).a11y,'npm run test:mobile:a11y');
});
test('45 · reparación en remoto Git local, API de PR simulada y nueva CI obligatoria',async()=>{
  const root=repo(),remote=tmp();
  git(remote,'init','--bare','-q');
  git(root,'config','user.name','Prueba');
  git(root,'config','user.email','test@example.invalid');
  git(root,'checkout','-qb','fix/ensayo');
  git(root,'remote','add','origin',remote);
  fs.writeFileSync(path.join(root,'nuevo.txt'),'42');
  git(root,'commit','-qam','inicio');
  git(root,'push','-q','origin','fix/ensayo');
  const cfg=loadConfig(fixture(false,root));cfg.autonomia='entrega';
  await T.verifyTask(root,'a',{...sel,cfg});
  const opts={prId:'7',confirmar:true,ci:'node -v',reparar:'node -e "require(\'fs\').writeFileSync(\'nuevo.txt\',\'42\')"',tareaCI:'a',publicar:'fix/ensayo'};
  const initial=git(root,'rev-parse','HEAD').toString().trim();
  const remoteHead=()=>git(remote,'rev-parse','refs/heads/fix/ensayo').toString().trim();
  const run=(cmd,o)=>{
    if (!cmd.startsWith('gh ')) return require('../src/proc').runShell(cmd,o);
    if(cmd.includes('isCrossRepository')) return {code:0,output:'{"isCrossRepository":false,"headRefName":"fix/ensayo"}'};
    if(cmd.includes('headRefOid'))return {code:0,output:remoteHead()};
    if(cmd.includes('bucket'))return {code:0,output:'[{"bucket":"fail"}]'};
    return {code:remoteHead()===initial?1:0,output:''};
  };
  const {deliver}=require('../src/delivery');
  await assert.rejects(deliver(root,sel,cfg,{...opts,publicar:'main'},run),/rama/);
  // Cambia la implementación conservando el contrato de aceptación.
  const raw=plan(false);
  raw.requisitos[0].criterios[0].comando=raw.requisitos[0].criterios[0].comando.replace("'utf8')","'utf8').trim()");
  assert.ok(T.setPlan(root,raw,sel).ok);
  T.freeze(root,sel);
  await T.verifyTask(root,'a',{...sel,cfg});
  opts.reparar=opts.reparar.replace("'42'","'42 '");
  await deliver(root,sel,cfg,opts,run);
  assert.notEqual(remoteHead(),initial);
  assert.equal(T.status(root,sel).trabajo.ciRemota,undefined);
});
test('45 · al interrumpir al supervisor el trabajo se recupera sin duplicar la integración',{skip:process.platform==='win32',timeout:20000},async()=>{
  const root=fixture(false,repo()),dir=tmp(),worker=path.join(dir,'worker'),flag=path.join(dir,'iniciado');
  fs.writeFileSync(worker,'#!/bin/sh\nif [ ! -f "'+flag+'" ]; then touch "'+flag+'"; sleep 1; fi\nprintf 42 > nuevo.txt\n',{mode:0o700});
  const id=Sup.prepare(root,sel,worker);
  const run=()=>cp.spawn(process.execPath,[require.resolve('../src/supervisor'),id],{stdio:'pipe'});
  const first=run();
  const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
  for(let i=0;i<120&&!fs.existsSync(flag);i++)await wait(50);
  assert.ok(fs.existsSync(flag));
  const exited=require('events').once(first,'exit');
  first.kill('SIGKILL');
  await exited;
  assert.equal(fs.readFileSync(path.join(root,'nuevo.txt'),'utf8'),'0');
  const second=run();
  await require('events').once(second,'exit');
  assert.equal(T.status(root,sel).tecnico,true);
  assert.equal(fs.readFileSync(path.join(root,'nuevo.txt'),'utf8'),'42');
});
test('45 · un mensaje de éxito sin ejecución muestra el avance real sin otro bucle',async()=>{
  const root=fixture(false);
  const result=await event(root,null,'stop',{stopActive:true,lastMessage:'Trabajo completado.'});
  assert.match(result.notice,/0\/1 tareas verificadas/);
  assert.ok(!result.block);
});
test('45 · las rutas contiguas del shell y otro directorio de trabajo no autorizan eliminación',async()=>{
  const root=fixture();
  assert.deepEqual(require('../src/cleanup').literal('rm "a""b"'),[]);
  const {literal}=require('../src/cleanup');
  const corta='C:/Users/RUNNER~1/Temp/captura.png';
  assert.deepEqual(literal('rm '+corta,true),[corta]);
  assert.deepEqual(literal('rm -f -- "'+corta+'"',true),[corta]);
  // «~» fuera de un nombre corto, «\» y la unidad en otra posición no son literales. Fuera de Windows, ninguna.
  for (const cmd of ['rm ~/a','rm ~1/a','rm C:/a~b','rm C:\\a','rm a/C:/b','rm C:a','rm C:/../a']) assert.deepEqual(literal(cmd,true),[],cmd);
  assert.deepEqual(literal('rm '+corta,false),[]);
  assert.equal((await event(root,{kind:'shell',command:'rm viejo.txt'},'pre',{cwd:tmp()})).decision,'ask');
});
test('45 · migra el trabajo antiguo y renueva las evidencias sin volver a implementar',async()=>{
  const root=fixture(false,repo()),cfg=loadConfig(root);
  fs.writeFileSync(path.join(root,'nuevo.txt'),'42');
  await T.verifyTask(root,'a',{...sel,cfg});
  const old=T.status(root,sel).trabajo;
  for(const ev of old.evidencias)delete ev.ambito;
  const dir=S.projectDir(root);
  fs.renameSync(path.join(dir,'trabajos'),path.join(dir,'respaldo'));
  fs.writeFileSync(path.join(dir,'trabajo.json'),JSON.stringify(old));
  assert.equal(E.progress(T.status(root,sel)).siguiente.soloVerificar,true);
  const result=await E.execute(root,sel,cfg,'exit 19');
  assert.ok(result.completo);
  assert.ok(fs.existsSync(path.join(dir,'trabajo.json.migrado')));
  assert.ok(T.status(root,sel).trabajo.evidencias.at(-1).ambito);
});
