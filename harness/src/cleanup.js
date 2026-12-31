'use strict';
const fs=require('fs'),path=require('path'),crypto=require('crypto');
const {groups}=require('./task-projects');
const {SECRET_FILES}=require('./rules');
const {IS_WIN}=require('./util');
const {fwd}=require('./paths');

function digest(abs) {
  const s=fs.lstatSync(abs);
  if (!s.isFile() || s.nlink!==1 || s.size>32*1024*1024 || fs.realpathSync(abs)!==abs ||
      SECRET_FILES.some(re=>re.test(abs)) ||
      /(?:^|\/)\.(?!\/)|(?:password|credential|secret|token|keystore|backup)|\.(?:db\d*|mdb|sqlite\d*|sql|dump|bak|wal|jks|kdbx|der|crt)(?:[-.]|$)/i.test(fwd(abs)))
    throw Error('archivo protegido, enlace o tamaño fuera del límite');
  const bytes=fs.readFileSync(abs);
  if (bytes.subarray(0,16).toString().startsWith('SQLite format 3') || require('./secrets').findCodeSecret(bytes.toString()))
    throw Error('datos protegidos');
  return crypto.createHash('sha256').update(bytes).digest('hex');
}

// Solo argumentos literales. Nunca interpretar cadenas de shell, opciones recursivas ni glob.
// En Windows también la unidad (C:/) y los nombres cortos (RUNNER~1). Con «\» se confirma: su efecto depende del shell.
function literal(command,win=IS_WIN) {
  if (!/^(rm|unlink) /.test(command) || command.length>4096 || /[\r\n]/.test(command)) return [];
  const rest=command.replace(/^(?:rm(?: +-f)?|unlink) +(?:-- +)?/,'');
  const words=rest.match(/"[^"]*"|'[^']*'|[^ ]+/g)||[];
  const plain=w=>win?w.replace(/^(["']?)[a-z]:\//i,'$1/').replace(/([a-z0-9_-])~\d+(?=[/.]|["']?$)/gi,'$1'):w;
  if (!words.length || words.join(" ")!==rest.trim() || !words.every(w=>/^(?:[a-z0-9_./@+-]+|"[a-z0-9_./@+ -]+"|'[a-z0-9_./@+ -]+')$/i.test(plain(w)))) return [];
  const files=words.map(w=>w.replace(/^['"]|['"]$/g,''));
  return files.some(f=>f.startsWith('-') || f.split('/').includes('..')) ? [] : files;
}

function covered(ev,st,policy,file) {
  try {
    if (!path.isAbsolute(file) && ev.cwd && path.resolve(ev.cwd)!==path.resolve(ev.root)) return false;
    const p=policy.checkPath(file,'write');
    if (p.decision!=='allow' || p.memoriaAgente || p.abs!==path.resolve(ev.root,file)) return false;
    if (p.temporal && st.temporales?.[p.abs]) {
      const s=fs.lstatSync(p.abs),v=st.temporales[p.abs];
      return s.ino===v.ino && s.birthtimeMs===v.created && digest(p.abs)===v.digest;
    }
    if (!p.inside || st.gate.estado!=='aprobado' || st.aprobaciones.pendientes.length) return false;
    const T=require('./trabajo');
    const {trabajo:t,ajeno}=T.load(ev.root,{sesion:ev.sessionId});
    if (ajeno || !t?.congelado || t.congelado.sesion!==ev.sessionId || t.propuesta || t.pausa ||
        t.estado==='cerrado' || T.planHash(t)!==t.congelado.huella) return false;
    return t.tareas.some(x=>!['bloqueada','verificada'].includes(x.estado) &&
      x.eliminar?.some(f=>path.resolve(ev.root,f)===p.abs && groups(ev.root,[f]).length===1 && x.originales[f]===digest(p.abs)));
  } catch { return false; }
}
module.exports={digest,literal,covered};
