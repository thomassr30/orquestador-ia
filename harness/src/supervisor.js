'use strict';
// Un trabajo por autorización del operador. No persistir líneas de shell, tokens ni variables del cliente.
const fs=require('fs'),path=require('path'),crypto=require('crypto');
const {execFileSync}=require('child_process');
const {SDD_HOME,HOME}=require('./paths');
const S=require('./state'),T=require('./trabajo'),E=require('./execution-engine');
const {loadConfig}=require('./config');
const {isInside}=require('./util');
const hash=s=>crypto.createHash('sha256').update(s).digest('hex');
const folder=path.join(SDD_HOME,'supervision');
function identity(root) {
  const git=(...args)=>execFileSync('git',args,{cwd:root,encoding:'utf8',stdio:'pipe'}).trim();
  require('./orca').inspect(root,{});
  return [fs.statSync(root).ino,git('rev-parse','HEAD'),git('branch','--show-current'),fs.realpathSync(path.resolve(root,git('rev-parse','--git-dir')))];
}
function authorize(root,sel,worker) {
  const cfg=loadConfig(root),s=S.readState(root,sel.sesion);
  const {trabajo:t,ajeno}=T.load(root,sel);
  if (ajeno || !t?.congelado || t.propuesta || t.estado==='cerrado' || t.congelado.sesion!==sel.sesion ||
      T.planHash(t)!==t.congelado.huella || cfg.apagado || cfg.problemas.length || s.pausa || s.sdd==='off' ||
      s.gate.estado!=='aprobado' || s.aprobaciones.pendientes.length || !['autonomo','entrega'].includes(cfg.autonomia))
    throw Error('No hay autorización para supervisar esta sesión.');
  if (!/^\/[a-z0-9_./+-]+$/i.test(worker) || fs.realpathSync(worker)!==worker || isInside(root,worker) ||
      !fs.statSync(worker).isFile() || (fs.statSync(worker).mode & 0o022)) throw Error('Usa un ejecutable privado absoluto, externo al proyecto.');
  fs.accessSync(worker,fs.constants.X_OK);
  const projects=require('./task-projects').groups(root,t.tareas.flatMap(x=>x.archivos));
  const guard=projects.map(g=>[g.base,hash(JSON.stringify(loadConfig(g.base))),
    fs.existsSync(path.join(g.base,'.git'))?identity(g.base):null]);
  return {root,sel,worker,bin:hash(fs.readFileSync(worker)),git:identity(root),guard,plan:t.congelado.huella,id:t.id};
}
function prepare(root,sel,worker) {
  const job=authorize(root,sel,worker);
  const seconds=Math.max(1,Math.min(86400,Number(loadConfig(root).trabajo.segundos)||1800));
  const data=JSON.stringify({...job,end:Date.now()+seconds*1000,nonce:crypto.randomUUID()});
  fs.mkdirSync(folder,{recursive:true,mode:0o700});
  const id=hash(data);
  fs.writeFileSync(path.join(folder,id),data,{flag:'wx',mode:0o600});
  return id;
}
const label=id=>'org.sdd.trabajo.'+id;
const plist=id=>path.join(HOME,'Library','LaunchAgents',label(id)+'.plist');
function manifest(id) {
  if (!/^[a-f0-9]{64}$/.test(id)) throw Error('Identificador inválido');
  const esc=s=>s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
  const args=[process.execPath,__filename,id].map(s=>'<string>'+esc(s)+'</string>').join('');
  return '<plist version="1.0"><dict><key>Label</key><string>'+label(id)+'</string>'+
    '<key>ProgramArguments</key><array>'+args+'</array><key>RunAtLoad</key><true/>'+
    '<key>EnvironmentVariables</key><dict><key>PATH</key><string>/usr/bin:/bin:/usr/sbin:/sbin:/opt/homebrew/bin:/usr/local/bin:'+esc(path.dirname(process.execPath))+'</string></dict>'+
    '<key>KeepAlive</key><dict><key>SuccessfulExit</key><false/></dict><key>ThrottleInterval</key><integer>30</integer></dict></plist>';
}
function install(root,sel,worker) {
  if (process.platform!=='darwin' || path.resolve(__dirname)!==path.join(HOME,'.sdd-orquestador','harness','src') ||
      SDD_HOME!==path.join(HOME,'.sdd-orquestador')) throw Error('Requiere la instalación global en macOS.');
  const id=prepare(root,sel,worker);
  fs.mkdirSync(path.dirname(plist(id)),{recursive:true});
  fs.writeFileSync(plist(id),manifest(id),{flag:'wx',mode:0o600});
  try { execFileSync('/bin/launchctl',['bootstrap','gui/'+process.getuid(),plist(id)]); }
  catch(e) {fs.unlinkSync(plist(id));throw e;}
  return id;
}
async function resume(id) {
  manifest(id);
  const file=path.join(folder,id);
  const data=fs.readFileSync(file,'utf8');
  if (hash(data)!==id) throw Error('Registro alterado.');
  const {end,nonce,...job}=JSON.parse(data);
  const {root,sel,worker}=job;
  const counter=file+'.intentos';
  S.withLock(file,()=>{
    const n=fs.existsSync(counter)?Number(fs.readFileSync(counter,'utf8')):0;
    if (!Number.isInteger(n) || n<0 || n>=4) throw Error('Límite de reanudaciones alcanzado.');
    S.writeAtomic(counter,String(n+1));
  });
  if (Date.now()>=end || JSON.stringify(authorize(root,sel,worker))!==JSON.stringify(job))
    throw Error('Sesión vencida o cambió el plan, ejecutor o rama.');
  const cfg=loadConfig(root);
  cfg.trabajo.segundos=Math.min(cfg.trabajo.segundos,Math.max(1,Math.floor((end-Date.now())/1000)));
  const result=await E.execute(root,sel,cfg,worker,()=>{},{isolate:true,idle:cfg.trabajo.inactividad,deadline:end});
  S.log(root,{sesion:sel.sesion,evento:'supervisor',decision:result.estado});
  fs.unlinkSync(file);
  fs.unlinkSync(counter);
  return result;
}
if (require.main===module) {
  const id=process.argv[2];
  resume(id).catch(e=>{
    console.error(e.message);
    try {
      manifest(id);
      const raw=fs.readFileSync(path.join(folder,id),'utf8');
      if (hash(raw)!==id) return;
      const {root,sel}=JSON.parse(raw);
      S.log(root,{sesion:sel.sesion,evento:'supervisor',decision:'detenido',detalle:require('./secrets').redact(e.message)});
    } catch {}
  }).finally(()=>{
    // Un fallo de validación es terminal. Solo un corte abrupto activa KeepAlive.
    try { const xml=manifest(id);if (fs.readFileSync(plist(id),'utf8')===xml) fs.unlinkSync(plist(id)); } catch {}
  });
}
module.exports={install,prepare,resume,manifest};
