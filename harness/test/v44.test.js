'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('fs'),path=require('path');
const {execFileSync}=require('child_process');
const {tmp,REPO}=require('./helpers');
process.env.SDD_HOME=tmp('sdd44-home-');
const T=require('../src/trabajo'),S=require('../src/state'),E=require('../src/execution-engine');
const {loadConfig}=require('../src/config');
const sel={sesion:'s'};
const write=(dir,f,v)=>fs.writeFileSync(path.join(dir,f),v);
const git=(cwd,...args)=>execFileSync('git',args,{cwd,stdio:'pipe'});
const chat=(root,prompt)=>require('../src/core').handle({root,sessionId:'s',event:'prompt',host:'claude',prompt});
const verify=(root,id)=>T.verifyTask(root,id,{...sel,cfg:loadConfig(root)});
const status=root=>T.status(root,sel);
const repos=['web','api','app movil'];
const files=['index.js','../api/index.js','../app movil/index.js'];
function workspace(t) {
  const dir=tmp('sdd44-repos-');
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  write(dir,'equipo.code-workspace',JSON.stringify({folders:repos.map(path=>({path}))}));
  const paths=repos.map((name,i)=>{
    const cwd=path.join(dir,name);
    fs.mkdirSync(cwd);
    git(cwd,'init','-q');
    write(cwd,'package.json',JSON.stringify({scripts:{test:'node --test check.cjs',...(i===2?{lint:'node lint.cjs'}:{})}}));
    write(cwd,'index.js','module.exports='+i);
    write(cwd,'check.cjs',`require('node:test')('contrato',()=>require('assert').strictEqual(require('./index.js'),${i}))`);
    if (i===2) write(cwd,'lint.cjs',`const assert=require('assert');
      assert.equal(require('path').basename(process.cwd()),'app movil');
      assert.equal(require('./index.js'),2);`);
    git(cwd,'add','.');
    git(cwd,'-c','user.name=Test','-c','user.email=test@example.invalid','commit','-qm','Contrato');
    return cwd;
  });
  return paths;
}
function plan(rows) {
  return {objetivo:'Integrar tres repositorios',requisitos:rows.map(([id,,criterios])=>({id,texto:id,criterios})),
    tareas:rows.map(([id,archivos,,depende=[]])=>({id,titulo:id,archivos,requisitos:[id],depende}))};
}
function register(root,rows) {
  S.updateState(root,'s',s=>{s.gate.estado='aprobado';});
  const r=T.setPlan(root,plan(rows),sel);
  assert.ok(r.ok,JSON.stringify(r.errores));
  T.freeze(root,sel);
  return r;
}
const tests={control:'tests'},lint={control:'lint'};
const manual=id=>({manual:true,id});

test('44 · web verde no cubre un fallo móvil ni tapa una regresión del mismo control',async t=>{
  const [root,,mobile]=workspace(t);
  register(root,[['todo',files,[tests]]]);
  const good=await verify(root,'todo');
  assert.equal(good.tarea.estado,'verificada');
  assert.deepEqual(good.controles.filter(c=>c.nombre==='tests').map(c=>c.repositorio),['.','../api','../app movil']);
  write(mobile,'check.cjs',"throw Error('fallo móvil')");
  const bad=await verify(root,'todo');
  assert.notEqual(bad.tarea.estado,'verificada');
  assert.ok(!status(root).requisitos[0].tecnico);
  assert.ok(bad.controles.some(c=>c.repositorio==='.' && c.estado==='aprobado'));
  assert.ok(bad.controles.some(c=>c.repositorio==='../app movil' && c.estado!=='aprobado'));
});

test('44 · el control ausente se detecta antes de aprobar y se recupera sin tocar el plan',async t=>{
  const [root,,mobile]=workspace(t);
  const result=register(root,[['qr',[files[2]],[lint]],['otro',[files[0]],[lint]]]);
  assert.equal(result.avisos.length,1);
  assert.match(result.avisos[0],/otro.*lint/);
  const hash=status(root).trabajo.congelado.huella;
  const ok=await verify(root,'qr');
  assert.equal(ok.tarea.estado,'verificada');
  assert.equal(ok.controles.find(c=>c.nombre==='lint').repositorio,'../app movil');
  assert.ok(fs.existsSync(path.join(mobile,'lint.cjs')));
  const missing=await verify(root,'otro');
  assert.equal(missing.tarea.estado,'bloqueada');
  assert.equal(missing.tarea.intentos.length,0);
  write(root,'package.json',JSON.stringify({scripts:{'test:lint':'node --check index.js',test:'node --test check.cjs'}}));
  assert.equal(status(root).tareas[1].estado,'por_reverificar');
  const r=await E.execute(root,sel,loadConfig(root),'exit 1');
  assert.ok(r.completo,JSON.stringify(r));
  assert.equal(status(root).trabajo.congelado.huella,hash);
});

test('44 · aceptación individual por chat, otra tarea bloqueada y evidencia vencida',async t=>{
  const [root]=workspace(t);
  register(root,[['web',[files[0]],[tests,manual('CA-04')]],['app',[files[2]],[tests,manual('CA-06')]],['api',[files[1]],[tests],['web']]]);
  await verify(root,'web');
  await verify(root,'app');
  assert.deepEqual(E.progress(status(root)).disponibles,['api']);
  T.blockTask(root,'api','servicio pendiente',sel);
  await chat(root,'acepto CA-04 y CA-99');
  assert.deepEqual(status(root).manuales,['CA-04','CA-06']);
  await chat(root,'acepto CA-04');
  assert.deepEqual(status(root).manuales,['CA-06']);
  assert.ok(!status(root).trabajo.aceptado);
  assert.equal(status(root).tareas[0].estado,'verificada');
  T.startTask(root,'api',sel);
  await verify(root,'api');
  assert.equal(status(root).tecnico,true);
  assert.equal(E.progress(status(root)).completo,false);
  const stop=await require('../src/core').handle({root,sessionId:'s',host:'claude',event:'stop',lastMessage:'Desarrollo técnico terminado.'});
  assert.ok(!stop?.block);
  assert.match(stop.notice,/CA-06/);
  const info=await chat(root,'¿Cuánto falta?');
  assert.match(info.context,/3\/3.*CA-06/);
  await chat(root,'acepto CA-06');
  assert.ok(E.progress(status(root)).completo);
  write(root,'index.js','module.exports=10');
  assert.deepEqual(status(root).manuales,['CA-04']);
  assert.equal(status(root).tecnico,false);
  assert.throws(()=>T.close(root,sel),/evidencia/);
  write(root,'index.js','module.exports=0;');
  await verify(root,'web');
  assert.equal(status(root).tareas[0].esperaAceptacion,true);
  assert.ok(!E.progress(status(root)).disponibles.includes('web'));
});

test('44 · reutiliza sensores del repositorio correcto una vez y descarta resultados obsoletos',async t=>{
  const [root,,mobile]=workspace(t);
  register(root,[['qr',[files[2]],[lint]]]);
  const external=()=>execFileSync(process.execPath,[path.join(REPO,'bin/sdd-harness.js'),'sensores'],{cwd:mobile,stdio:'pipe'});
  write(mobile,'index.js','module.exports=2;');
  external();
  await verify(root,'qr');
  const last=()=>status(root).trabajo.evidencias.at(-1);
  assert.ok(last().recibo);
  await verify(root,'qr');
  assert.ok(!last().recibo);
  external();
  write(mobile,'index.js','module.exports=3;');
  const bad=await verify(root,'qr');
  assert.ok(!last().recibo);
  assert.notEqual(bad.tarea.estado,'verificada');
});

test('44 · no ejecuta comandos en rutas ajenas, enlaces ni repositorios sin archivos',t=>{
  const [root]=workspace(t);
  for (const file of ['../ajeno/archivo.js','../index.js','/tmp/otro.js']) {
    assert.ok(!T.setPlan(root,plan([['x',[file],[tests]]]),{...sel,sinBase:'nuevo'}).ok);
  }
  if (process.platform!=='win32') {
    fs.symlinkSync('../api',path.join(root,'link'));
    assert.ok(!T.setPlan(root,plan([['x',['link/index.js'],[tests]]]),sel).ok);
  }
  assert.ok(!T.setPlan(root,plan([['x',[files[0]],[{comando:'exit 0',repositorio:'../api'}]]]),sel).ok);
});

test('44 · ejecución completa en tres repos Git hermanos con copias paralelas y comprobación cruzada',async t=>{
  const [root,api,mobile]=workspace(t);
  for (const dir of [root,api,mobile]) write(dir,'index.js','module.exports=null');
  write(root,'worker.cjs',`const fs=require('fs'), job=JSON.parse(fs.readFileSync(0,'utf8'));
    const id=job.tarea.id;
    if(id==='web' && (require('../api/index.js')!==1 || require('../app movil/index.js')!==2)) process.exit(1);
    fs.writeFileSync(job.archivos[0],'module.exports='+({web:0,api:1,app:2})[id]);`);
  const rows=[['api',[files[1]],[tests]],['app',[files[2]],[tests,lint,{comando:'node lint.cjs'}]],['web',[files[0]],[tests],['app','api']]];
  await chat(root,'Implementa los tres módulos');
  assert.ok(T.setPlan(root,plan(rows),sel).ok);
  await chat(root,'apruebo el plan');
  const r=await E.execute(root,sel,loadConfig(root),'node worker.cjs',()=>{},{parallel:2});
  assert.ok(r.completo,JSON.stringify(status(root).tareas));
  assert.equal(r.hechas,3);
  for (const [i,dir] of [root,api,mobile].entries()) assert.equal(require(path.join(dir,'index.js')),i);
  write(api,'index.js','module.exports=99');
  assert.deepEqual(status(root).tareas.map(x=>x.estado),['por_reverificar','verificada','por_reverificar']);
});

test('44 · recupera el bloqueo técnico de 4.3 y mantiene la pausa por decisión humana',async t=>{
  const [root]=workspace(t);
  register(root,[['qr',[files[2]],[lint]],['api',[files[1]],[tests]]]);
  await verify(root,'qr');
  const old=status(root).trabajo;
  const [qr,api]=old.tareas;
  delete qr.verificadaCon;
  for (const ev of old.evidencias) {
    delete ev.ambito;
    delete ev.repositorio;
    ev.resumen=[{nombre:'tests',estado:'aprobado'}];
  }
  qr.estado='bloqueada';
  qr.diagnostico='lint no hay un comando para «lint» en este proyecto';
  qr.motivo='El frontend no tiene comando de lint';
  api.estado='bloqueada';
  api.motivo='Esperar decisión sobre el contrato';
  write(path.join(S.projectDir(root),'trabajos'),old.id+'.json',JSON.stringify(old));
  assert.equal(E.progress(status(root)).siguiente.soloVerificar,true);
  const r=await E.execute(root,sel,loadConfig(root),'exit 1');
  assert.equal(r.hechas,1);
  assert.deepEqual(r.bloqueadas,['api']);
  assert.equal(status(root).trabajo.evidencias.at(-1).repositorio,'../app movil');
});

test('44 · el chat acepta el trabajo completo sin comandos y no cierra una CI pendiente',async t=>{
  const [root]=workspace(t);
  register(root,[['web',[files[0]],[tests]]]);
  await verify(root,'web');
  const hash=status(root).trabajo.congelado.huella;
  T.markCI(root,sel,hash,true);
  await chat(root,'acepto el trabajo');
  assert.ok(!status(root).trabajo.aceptado);
  T.markCI(root,sel,hash,false);
  await chat(root,'acepto el trabajo');
  assert.equal(status(root).estado,'aceptado');
});

test('44 · descubre node:test fuera de scripts y rechaza una prueba nativa fallida',async t=>{
  const [root,api]=workspace(t);
  write(api,'package.json','{}');
  write(api,'index.test.js',"require('node:test')('contrato',()=>require('assert').equal(require('./index.js'),1))");
  const r=register(root,[['api',[files[1]],[tests]]]);
  assert.deepEqual(r.avisos,[]);
  assert.equal((await verify(root,'api')).resultado.estado,'aprobado');
  write(api,'index.js','module.exports=0');
  assert.equal((await verify(root,'api')).resultado.estado,'fallido');
});
