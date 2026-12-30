'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {spawnSync} = require('node:child_process');
const {project, tmp, REPO} = require('./helpers');
process.env.SDD_HOME = tmp('v4-');
const S = require('../src/state');
const T = require('../src/trabajo');
const G = require('../src/gate');
const E = require('../src/execution-engine');
const core = require('../src/core');
const {deliver} = require('../src/delivery');
const {loadConfig} = require('../src/config');
const sel = {sesion:'s'};
const task = (id, depende = []) => ({id,titulo:'Implementar '+id, archivos:[id+'.js'], requisitos:['R'], depende});
const verify = '"'+process.execPath+'" -e "process.exit(0)"';
const fixture = (tareas = [task('a'), task('b',['a']),task('c')], criterios = [{texto:'prueba',control:'tests'}]) => {
  const d = project(Object.fromEntries(tareas.flatMap(x => x.archivos.map(f => [f,'']))));
  S.updateState(d,'s',s => {s.gate.estado='aprobado';});
  const plan = {objetivo:'Pedidos',requisitos:[{id:'R',texto:'Pedidos',criterios}],tareas};
  const result = T.setPlan(d,plan,sel);
  assert.ok(result.ok,JSON.stringify(result.errores));
  T.freeze(d,sel);
  const cfg = loadConfig(d);
  cfg.sensores.comandos = {tests:verify};
  return {d,cfg};
};
const cli = (cwd,...args) => spawnSync(process.execPath,[path.join(REPO,'cli/sdd.js'), ...args],{cwd,encoding:'utf8'});
const event = (root,event,other) => core.handle({root,event,sessionId:'s',host:'codex',...other});
test('seguimiento conserva el plan y un objetivo distinto lo invalida', () => {
  for (const prompt of ['ya instalé las dependencias','no funciona','ya inicié sesión','prueba otra vez','te paso el log','el botón debe ser azul','usa azul para el botón']) {
    const s = S.emptyState('.', 's');
    G.onPrompt(s,prompt,{gate:'auto'});
    assert.notEqual(s.gate.estado,'aprobado');
    s.gate.estado='aprobado';
    G.onPrompt(s,prompt,{gate:'auto'});
    assert.equal(s.gate.estado,'aprobado',prompt);
    G.onPrompt(s,'también crea otro proyecto completamente distinto',{gate:'auto'});
    assert.equal(s.gate.estado,'requerido');
  }
});
test('el hook solicita continuar una vez, respeta la pausa y reanuda',async () => {
  const {d} = fixture();
  const stop = () => event(d,'stop',{lastMessage:'Estoy avanzando.'});
  assert.match((await stop()).block,/Continúa con a/);
  assert.ok(!(await stop())?.block);
  await event(d,'prompt',{prompt:'pausa'});
  assert.equal((await event(d,'pre',{tool:{kind:'edit',paths:['a.js'],contents:['1']}})).decision,'deny');
  await event(d,'prompt',{prompt:'reanuda'});
  assert.equal(S.readState(d,'s').pausa,false);
});
test('un fallo compartido no penaliza tareas independientes',() => {
  const {d,cfg} = fixture();
  for(const id of ['a','c']) T.startTask(d,id,sel);
  for (let i=0;i<3;i++) T.recordRun(d,{...sel,archivos:['a.js','c.js'],cfg,sensores:{estado:'fallido',resumen:[{nombre:'tests',estado:'fallido',firma:'x'}]}});
  assert.ok(T.status(d,sel).tareas.every(x => !x.intentos.length));
});
test('ejecutor real por stdin, recuperación, dependencias, evidencia y reanudación',async () => {
  const {d,cfg} = fixture();
  fs.writeFileSync(path.join(d,'worker.cjs'),`
const fs = require('fs');
const p=JSON.parse(fs.readFileSync(0,'utf8'));
if(p.tarea.id==='a' && !p.tarea.estrategia) { console.error('EADDRINUSE'); process.exit(1); }
fs.writeFileSync(p.archivos[0],JSON.stringify(p.tarea));
`);
  const worker = '"'+process.execPath+'" worker.cjs';
  cfg.trabajo.maxPasos = 1;
  const first = await E.execute(d,sel,cfg,worker);
  assert.match(first.siguiente.estrategia,/puerto/);
  cfg.trabajo.maxPasos = 10;
  const final = await E.execute(d,sel,cfg,worker);
  assert.equal(final.completo,true);
  assert.equal(final.hechas,3);
  assert.equal(JSON.parse(fs.readFileSync(path.join(d,'b.js'))).id,'b');
  fs.appendFileSync(path.join(d,'a.js'),' ');
  assert.equal(E.progress(T.status(d,sel)).siguiente.id,'a');
});
test('la cola aísla una tarea bloqueada y avanza en las independientes',async () => {
  const {d,cfg} = fixture();
  T.blockTask(d,'a','esperando servicio',sel);
  assert.deepEqual(E.progress(T.status(d,sel)).disponibles,['c']);
  const token = T.claim(d,sel);
  await assert.rejects(E.execute(d,sel,cfg,verify),/activo/);
  T.release(d,token,sel);
  const p = await E.execute(d,sel,cfg,verify);
  assert.equal(p.hechas,1);
  assert.equal(p.siguiente,null);
  assert.equal(p.completo,false);
});
test('UI requiere pruebas visuales, de flujo y accesibilidad',async () => {
  const {d,cfg} = fixture([{...task('ui'),archivos:['app.html']}]);
  const r = await T.verifyTask(d,'ui',{cfg,...sel});
  assert.equal(r.resultado.estado,'no_verificado');
  for(const c of ['visual','a11y','e2e']) cfg.sensores.comandos[c]=verify;
  await T.verifyTask(d,'ui',{cfg,...sel});
  assert.ok(E.progress(T.status(d,sel)).completo);
});
test('entrega en seco, CI y validación posterior con transportes simulados',async () => {
  const {d,cfg} = fixture([task('a')]);
  const steps = [];
  const fake = async cmd => {
    steps.push(cmd);
    const output = cmd.startsWith('git rev') || cmd.startsWith('gh pr view') ? '123' :
      cmd.startsWith('git branch') ? 'feature' : cmd.startsWith('git ls') ? '123\trefs/heads/feature' :
      cmd.startsWith('gh pr create') ? 'https://github.com/acme/app/pull/42' : '';
    return {code:0,output};
  };
  const opt = {pr:true,base:'main',desplegar:'deploy',comprobar:'check'};
  await assert.rejects(deliver(d,sel,cfg,opt,fake),/pendiente/);
  await T.verifyTask(d,'a',{...sel,cfg});
  await deliver(d,sel,cfg,opt,fake);
  assert.equal(steps.length,0);
  opt.confirmar=true;
  await assert.rejects(deliver(d,sel,cfg,opt,fake),/autonomia/);
  cfg.autonomia='entrega';
  await assert.rejects(deliver(d,sel,cfg,opt,cmd => cmd.startsWith('gh pr checks') ? {code:1,output:'error'} : fake(cmd)),/CI falló/);
  assert.ok(!steps.includes('deploy'));
  await deliver(d,sel,cfg,opt,fake);
  assert.deepEqual(steps.slice(-2),['deploy','check']);
});
test('ayuda y selección explícita entre sesiones',async () => {
  const {d} = fixture();
  assert.match(cli(d,'--help').stdout,/sdd panel/);
  S.updateState(d,'otra',()=>{});
  assert.notEqual(cli(d,'aprobar').status,0);
  assert.equal(cli(d,'pausar','--sesion','s').status,0);
  assert.equal(JSON.parse(cli(d,'estado','--json','--sesion','s').stdout).pausa,true);
  assert.equal(cli(d,'reanudar','--sesion','s').status,0);
  for (const command of ['sdd ejecutar --agente test','sdd entregar --confirmar','sdd reanudar']) {
    const r = await event(d,'pre',{tool:{kind:'shell',name:'Bash',command,paths:[]}});
    assert.equal(r.decision,'deny',command);
  }
});
test('CLI desde un pedido nuevo hasta la entrega local de una función con pruebas reales',async () => {
  const d = project({
    'pedidos.js':'module.exports = () => 0',
    'worker.cjs':`const fs=require('fs');
      const t=JSON.parse(fs.readFileSync(0,'utf8'));
      if (t.tarea.id!=='total') process.exit(2);
      fs.writeFileSync(t.archivos[0], 'module.exports = items => items.reduce((n,x)=>n+x.precio*x.cantidad,0)');`,
    'aceptacion.cjs':`const total = require('./pedidos'); const assert = require('assert/strict');
      assert.equal(total([]),0); assert.equal(total([{precio:12,cantidad:4},{precio:3,cantidad:1}]),51);`
  });
  await event(d,'prompt',{prompt:'Implementa el cálculo de pedidos'});
  const plan = {objetivo:'Calcular total de pedidos',requisitos:[{id:'R',texto:'Sumar precio por cantidad',criterios:[{texto:'Validar pedidos',comando:'node aceptacion.cjs'}]}],
    tareas:[{...task('total'),archivos:['pedidos.js']}]};
  assert.equal(cli(d,'trabajo','plan','--json',JSON.stringify(plan)).status,0);
  const run = () => cli(d,'ejecutar','--agente','node worker.cjs');
  assert.notEqual(run().status,0);
  await event(d,'stop',{lastMessage:'¿Apruebo la implementación? (sí / no / ajustes)'});
  await event(d,'prompt',{prompt:'sí'});
  const r = run();
  assert.equal(r.status,0,r.stderr+r.stdout);
  assert.equal(cli(d,'entregar').status,0);
  const metrics = JSON.parse(cli(d,'metricas','--json').stdout);
  assert.equal(metrics.verificadas,1);
  assert.equal(metrics.planesAprobados,1);
  assert.equal(S.readState(d,'s').cambios[0],'pedidos.js');
});
test('un cambio invalida también la tarea dependiente, incluso en orden inverso',async () => {
  const {d,cfg} = fixture([task('c',['b']),task('b',['a']),task('a')]);
  for(const id of ['a','b','c']) await T.verifyTask(d,id,{...sel,cfg});
  fs.writeFileSync(path.join(d,'a.js'),'2');
  assert.ok(T.status(d,sel).tareas.every(x => x.estado === 'por_reverificar'));
  assert.throws(()=>T.startTask(d,'c',sel),/depende/);
  await assert.rejects(T.verifyTask(d,'b',{...sel,cfg}),/depende/);
});
test('entrada manual no consume reintentos ni impide otras tareas',async () => {
  const {d,cfg} = fixture([task('a'),task('c')],[{texto:'Aceptar',manual:true}]);
  const p = await E.execute(d,sel,cfg,verify);
  assert.equal(p.estado,'requiere atención');
  assert.deepEqual(p.bloqueadas,[]);
  T.accept(d,sel);
  assert.equal((await E.execute(d,sel,cfg,'exit 1')).completo,true);
});
test('detecta la ampliación de alcance del ejecutor y conserva el punto de restauración',async () => {
  const {d,cfg} = fixture([task('a')]);
  const p = await E.execute(d,sel,cfg,'node -e "require(\'fs\').writeFileSync(\'otro.js\',\'1\')"');
  assert.deepEqual(p.bloqueadas,['a']);
  assert.ok(S.readState(d,'s').punto.id);
});
test('la ejecución en segundo plano se pausa y continúa sin repetir el paso',async () => {
  const {d,cfg} = fixture([task('a')]);
  const worker = path.join(d,'pause.cjs');
  fs.writeFileSync(worker,`const S = require(${JSON.stringify(require.resolve('../src/state'))});
S.updateState(process.cwd(),'s',s=>{s.pausa=true;});`);
  let pauses=0;
  const p = await E.execute(d,sel,cfg,'node pause.cjs',msg => {
    if (msg.startsWith('En pausa')) {
      pauses++;
      S.updateState(d,'s',s=>{s.pausa=false;});
    }
  });
  assert.equal(pauses,1);
  assert.equal(p.completo,true);
});
test('los scripts de UI se descubren sin tocar la configuración de permisos', () => {
  const {commands} = require('../src/quality');
  const d = project({'package.json':JSON.stringify({scripts:{'test:e2e':'node flujo','test:a11y':'node axe'}})});
  assert.deepEqual(commands(d,{a11y:'otro'},['visual','a11y','e2e']),{a11y:'otro',e2e:'npm run test:e2e'});
});
test('una conversación nueva no reutiliza la aprobación de un objetivo ajeno',async () => {
  const {d,cfg} = fixture();
  S.updateState(d,'segunda',s=>{s.gate.estado='aprobado';});
  await assert.rejects(E.execute(d,{sesion:'segunda'},cfg,verify),/Vincula/);
});
test('los ajustes tienen en cuenta el objetivo y los mensajes mixtos no amplían permisos',() => {
  const {intent}=require('../src/intent');
  assert.equal(intent('Cambia el título de pedidos','Inicio de pedidos'),'ajuste');
  assert.equal(intent('Cambia el título de pagos','Inicio de pedidos'),'otro');
  assert.equal(intent('cambia el título de pedidos y publica','pedidos'),'otro');
  assert.equal(intent('te paso el log:\nError de conexión'),'diagnostico');
});
test('una sesión de terminal permite registrar, aprobar y ejecutar sin un cliente abierto',() => {
  const d = project({'a.js':'1'});
  const plan = {objetivo:'Validar código',tareas:[task('a')],requisitos:[{id:'R',texto:'Compila',criterios:[{comando:'node --check a.js'}]}]};
  assert.equal(cli(d,'trabajo','plan','--json',JSON.stringify(plan)).status,0);
  assert.equal(cli(d,'aprobar').status,0);
  assert.equal(cli(d,'ejecutar','--agente',verify).status,0);
  assert.equal(cli(d,'entregar').status,0);
});
test('reverificar la base no renueva la evidencia de una integración anterior', async () => {
  const {d,cfg} = fixture([task('a'),task('b',['a'])]);
  for(const id of ['a','b']) await T.verifyTask(d,id,{...sel,cfg});
  fs.writeFileSync(path.join(d,'a.js'),'2');
  await T.verifyTask(d,'a',{...sel,cfg});
  assert.equal(E.progress(T.status(d,sel)).siguiente.id,'b');
});
