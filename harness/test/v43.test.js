'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('fs');
const path=require('path');
const {spawnSync}=require('child_process');
const {project,tmp,REPO}=require('./helpers');
process.env.SDD_HOME=tmp('sdd43-home-');
const S=require('../src/state'),T=require('../src/trabajo'),E=require('../src/execution-engine');
const {loadConfig}=require('../src/config');
const {deliver}=require('../src/delivery');
const P=require('../src/parallel');
const sel={sesion:'s'};
const get=(root,name)=>fs.readFileSync(path.join(root,name),'utf8');
const write=(root,name,value)=>fs.writeFileSync(path.join(root,name),value);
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
const event=(root,event,extra)=>require('../src/core').handle({root,host:'claude',sessionId:'s',event,...extra});
const prompt=(root,prompt)=>event(root,'prompt',{prompt});
test('43 · Orca valida dos worktrees, protege hooks y separa permisos',async()=>{
  const root=project({'AGENTS.md':'propio','.claude/settings.json':'{}','.codex/hooks.json':'{}'});
  const git=(...args)=>require('child_process').execFileSync('git',args,{cwd:root});
  git('add','.');
  git('-c','user.email=test@example.invalid','-c','user.name=test','commit','-qm','base');
  const parent=tmp(), a=path.join(parent,'uno con espacios'), b=path.join(parent,'dos');
  git('worktree','add','-q','-b','uno',a);
  git('worktree','add','-q','-b','dos',b);
  for (const cwd of [a,b]) {
    const r=spawnSync(process.execPath,[path.join(REPO,'bin/sdd-harness.js'),'orca','--setup'],{
      cwd,encoding:'utf8',env:{...process.env,ORCA_ROOT_PATH:root,ORCA_WORKTREE_PATH:cwd}});
    assert.equal(r.status,0,r.stderr);
    assert.equal(JSON.parse(r.stdout).vinculado,true);
    assert.match((await event(cwd,'session')).context,/copia de Git/);
    assert.equal(git('-C',cwd,'status','--porcelain').length,0);
  }
  await prompt(a,'pausa el trabajo');
  assert.equal(S.readState(a,'s').pausa,true);
  assert.ok(!S.readState(b,'s').pausa);
  const {inspect}=require('../src/orca');
  assert.throws(()=>inspect(a,{ORCA_WORKTREE_PATH:b}),/otro directorio/);
  assert.throws(()=>inspect(b,{ORCA_ROOT_PATH:project()}),/no corresponde/);
});
test('43 · pausa, consulta y reanudación por chat respetan permisos',async()=>{
  const {root}=fixture();
  await prompt(root,'pausa el harness');
  assert.match((await prompt(root,'¿cuánto falta?')).context,/0\/1/);
  assert.ok(S.readState(root,'s').pausa);
  await prompt(root,'reanuda el trabajo');
  assert.ok(!S.readState(root,'s').pausa);
  S.updateState(root,'s',s=>{s.pausa=true;s.gate.estado='pendiente';});
  assert.match((await prompt(root,'reanuda el trabajo')).context,/pendiente el permiso/);
  assert.ok(!S.readState(root,'s').pausa);
  await assert.rejects(E.execute(root,sel,loadConfig(root),'exit 0'),/autorización/);
  assert.equal(S.readState(root,'s').gate.estado,'pendiente');
});
test('43 · recupera dueño terminado sin perder la verificación ni robar un proceso vivo',async()=>{
  const {root,cfg}=fixture();
  const token=T.claim(root,sel);
  assert.equal(T.recover(root,sel),false);
  T.release(root,token,sel);
  const child=spawnSync(process.execPath,['-e',`
    const T=require('./harness/src/trabajo'),root=process.argv[1],sel={sesion:'s'};
    const token=T.claim(root,sel);
    T.startTask(root,'a',sel);
    T.awaitVerification(root,'a',token,sel);`,root],{cwd:REPO});
  assert.equal(child.status,0,child.stderr.toString());
  assert.match((await event(root,'session',{source:'resume'})).context,/interrumpida/);
  assert.ok(!T.load(root,sel).trabajo.ejecutor);
  assert.ok((await E.execute(root,sel,cfg,'exit 1')).completo);
});
test('43 · integra cambios independientes sobre un mismo archivo',()=>{
  const {root}=fixture();
  write(root,'a.txt','uno\ndos\ntres\ncuatro\n');
  const copy=P.isolate(root,{archivos:['a.txt']});
  try {
    write(root,'a.txt','1\ndos\ntres\ncuatro\n');
    write(copy.dir,'a.txt','uno\ndos\ntres\n4\n');
    copy.merge();
    assert.equal(get(root,'a.txt'),'1\ndos\ntres\n4\n');
  } finally {copy.close();}
});
test('43 · reintento de conexión con un único paso disponible',async()=>{
  const {root,cfg}=fixture();
  cfg.trabajo.maxPasos=1;
  write(root,'net.cjs',`const fs=require('fs');
    if (!fs.existsSync('connected')) {fs.writeFileSync('connected',''); console.error('ENETUNREACH'); process.exit(1);}
    fs.writeFileSync('a.txt','ok');`);
  assert.ok((await E.execute(root,sel,cfg,'node net.cjs')).completo);
  assert.equal(get(root,'a.txt'),'ok');
});
test('43 · un proceso silencioso que escribe sigue activo en copia individual',async()=>{
  const {root,cfg}=fixture();
  write(root,'silent.cjs',`const fs=require('fs');let n=0;
    const id=setInterval(()=>{fs.writeFileSync('a.txt',String(++n));if(n===8)clearInterval(id)},200);
    fs.writeFileSync('fuera.txt','sin integrar');`);
  const result=await E.execute(root,sel,cfg,'node silent.cjs',()=>{},{idle:1,isolate:true});
  assert.equal(result.completo,true);
  assert.equal(get(root,'a.txt'),'8');
  assert.ok(!fs.existsSync(path.join(root,'fuera.txt')));
});
test('43 · recupera decisiones por conceptos dentro de un solo proyecto',async()=>{
  const {root}=fixture();
  T.addDecision(root,'Persistencia SQLite','Soporte local',sel);
  const X=require('../src/experience');
  assert.equal(X.related(root,'base de datos').length,1);
  assert.equal(X.related(project(),'base de datos').length,0);
  assert.match((await prompt(root,'¿Qué decisiones de arquitectura hay sobre la base de datos?')).context,/SQLite/);
  const row={n:10,ms:2000,recent:[1,1,1,1,1,0,0,0,0,1]};
  assert.ok(X.score(row,0.8,1)<X.score({...row,recent:[]},0.8,1));
});
test('43 · repara localmente una CI remota fallida y exige otra validación',async()=>{
  const {root,cfg}=fixture();
  await T.verifyTask(root,'a',{...sel,cfg});
  cfg.autonomia='entrega';
  write(root,'repair.cjs',"require('fs').writeFileSync('a.txt','fixed')");
  const fake=async cmd=>{
    if(cmd.startsWith('git rev')) return {code:0,output:'abc'};
    if(cmd.startsWith('git status')) return {code:0,output:''};
    if(cmd.startsWith('gh run')) return {code:0,output:JSON.stringify({headSha:'abc',status:'completed',conclusion:'failure'})};
    assert.equal(cmd,'ci');
    return {code:0,output:''};
  };
  const opts={confirmar:true,runId:'15',ci:'ci',reparar:'node repair.cjs',tareaCI:'a'};
  await assert.rejects(deliver(root,sel,cfg,opts,fake),/Falta publicar/);
  assert.equal(get(root,'a.txt'),'fixed');
  assert.equal(E.progress(T.status(root,sel)).estado,'CI remota pendiente');
  assert.throws(()=>T.close(root,sel),/CI pendiente/);
  assert.match(require('../src/monitor').view(T.status(root,sel),S.readState(root,'s')),/CI remota pendiente/);
  await assert.rejects(deliver(root,sel,cfg,{confirmar:true,desplegar:'deploy',comprobar:'smoke'},fake),/CI remota pendiente/);
  await deliver(root,sel,cfg,{confirmar:true,runId:'16'},cmd=>cmd.startsWith('gh run')?
    {code:0,output:JSON.stringify({headSha:'abc',status:'completed',conclusion:'success'})}:fake(cmd));
  assert.equal(E.progress(T.status(root,sel)).estado,'verificado');
});
test('43 · instala Orca junto a destinos previos y ejecuta ambos hooks sin duplicar los del IDE',()=>{
  const home=tmp(),env={...process.env,HOME:home,USERPROFILE:home,APPDATA:path.join(home,'AppData')};
  for (const k of ['CODEX_HOME','COPILOT_HOME','SDD_HOME','CLAUDE_PROJECT_DIR','ORCA_WORKTREE_PATH','ORCA_ROOT_PATH']) delete env[k];
  const run=(args,opts={})=>{
    const r=spawnSync(process.execPath,args,{env,encoding:'utf8',...opts});
    assert.equal(r.status,0,r.stderr);
    return r.stdout;
  };
  const install=target=>run([path.join(REPO,'install.js'),'--targets='+target,'--no-deps','--no-mcp','--no-cli']);
  const clients={claude:'.claude/settings.json',codex:'.codex/hooks.json'};
  for (const file of Object.values(clients)) {
    fs.mkdirSync(path.dirname(path.join(home,file)),{recursive:true});
    write(home,file,JSON.stringify({hooks:{SessionStart:[{hooks:[{type:'command',command:'orca-status'}]}]}}));
  }
  install('copilot');
  install('orca');
  install('orca');
  const base=path.join(home,'.sdd-orquestador');
  assert.deepEqual(JSON.parse(get(base,'manifest.json')).targets.sort(),['claude','codex','copilot']);
  const cwd=project();
  env.ORCA_WORKTREE_PATH=env.ORCA_ROOT_PATH=cwd;
  for (const [client,file] of Object.entries(clients)) {
    const commands=JSON.parse(get(home,file)).hooks.SessionStart.flatMap(g=>g.hooks.map(h=>h.command));
    assert.equal(commands.filter(c=>c.includes('sdd-hook.js')).length,1);
    assert.equal(commands.filter(c=>c==='orca-status').length,1);
    const invoke=(event,prompt)=>run([path.join(base,'bin/sdd-hook.js'),client,event],
      {cwd,input:JSON.stringify({session_id:client,cwd,source:'startup',prompt})});
    assert.match(invoke('SessionStart'),/Orca/);
    assert.match(invoke('UserPromptSubmit','pausa el trabajo'),/En pausa/);
  }
});
test('43 · una pausa del supervisor no se confunde con inactividad del agente',{skip:process.platform==='win32',timeout:10000},async()=>{
  const procPath=require.resolve('../src/proc');
  const child=require('child_process').spawn(process.execPath,['-e',`
    const {runShell}=require(${JSON.stringify(procPath)});
    const job=runShell('node -e "setTimeout(()=>console.log(1),450)"',{idleMs:300,timeoutMs:5000});
    console.log('ready');
    job.then(r=>process.exit(r.stalled||r.code!==0?1:0));`],{stdio:['ignore','pipe','inherit']});
  const exit=require('events').once(child,'exit');
  await require('events').once(child.stdout,'data');
  child.kill('SIGSTOP');
  try { await new Promise(resolve=>setTimeout(resolve,800)); }
  finally { child.kill('SIGCONT'); }
  assert.equal((await exit)[0],0);
});
test('43 · una ejecución verde de otro flujo no levanta el fallo',async()=>{
  await assert.rejects(require('../src/forge').githubRun('3','abc',async()=>JSON.stringify({
    headSha:'abc',workflowDatabaseId:123,status:'completed',conclusion:'success'
  }),124),/otro flujo/);
});
test('43 · compara coste relativo a igual calidad y preserva el comando fuera del historial',()=>{
  const A=require('../src/adaptive');
  const task=T.status(fixture().root,sel).tareas[0];
  for(const level of ['rapido','profundo']) {
    for(let n=0;n<4;n++) A.record({learn:true,group:'simple',level,command:'secreto'},true,500);
  }
  const opts={fast:'a',deep:'b',learn:true,fastCost:80,deepCost:1};
  assert.equal(A.choose(task,'worker',opts).command,'b');
  assert.equal(A.choose(task,'worker',{...opts,deepCost:90}).command,'a');
  assert.doesNotMatch(get(process.env.SDD_HOME,'resultados-agentes.json'),/secreto/);
});
