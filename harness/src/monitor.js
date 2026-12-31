'use strict';
const T = require('./trabajo');
const S = require('./state');
const { progress } = require('./execution-engine');
const { redact } = require('./secrets');

const clean = value => redact(String(value)).replace(/[\x00-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]/g,' ');
function view(st,state,{index=0,blocked=false,width=80,height=24,color=false}={}) {
  const p=progress(st);
  if (!p) return 'Sin plan vinculado. Consulta sdd trabajo listar.';
  const tasks=st.tareas.filter(x=>!blocked || x.estado==='bloqueada');
  const selected=Math.min(Math.max(index,0),tasks.length-1);
  const current=tasks[selected];
  const rows=[];
  function line(text,code=0) {
    const label=clean(text).slice(0,Math.max(1,width-1));
    rows.push(color && code ? '\x1b['+code+'m'+label+'\x1b[0m' : label);
  }
  const status=state.pausa?'pausa':state.gate.estado!=='aprobado'?'sin autorización':p.estado;
  const count=Math.round(16*p.tecnicas/Math.max(1,p.total));
  line('SDD 4.4  /  '+status+'  ·  '+st.trabajo.objetivo,1);
  line('█'.repeat(count)+'░'.repeat(16-count)+'  '+p.tecnicas+'/'+p.total+' verificadas · '+p.bloqueadas.length+' bloqueadas',p.ciPendiente?33:p.completo?32:36);
  if (p.manuales.length) line('Aceptación funcional pendiente · '+p.manuales.join(', '),33);
  if (st.trabajo.ciRemota) line('CI remota pendiente · entrega detenida',33);
  if (st.trabajo.ciPendiente) line('CI local pendiente · entrega detenida',33);
  line(blocked?'BLOQUEADAS':'TAREAS',1);
  const size=Math.max(1,height-9);
  const start=Math.max(0,Math.min(selected-Math.floor(size/2),tasks.length-size));
  for (const t of tasks.slice(start,start+size)) {
    line((t===current?'› ':'  ')+(t.esperaAceptacion?'validación manual':t.estado).padEnd(17)+t.id+' · '+t.titulo,
      t.estado==='bloqueada'?31:t.estado==='verificada'?32:t.estado==='en_curso'?33:0);
  }
  if (current) {
    line('Intentos '+current.intentos.length+' · '+(current.responsable || 'principal')+' · depende de '+(current.depende.join(', ') || 'ninguna'));
    line(current.archivos.join(' · '));
    line(current.motivo || current.diagnostico || (current.verificarPendiente?'Verificación pendiente':''));
  } else line('Sin tareas en este filtro.');
  line('↑↓ navegar · b filtrar · r actualizar · q salir',36);
  return rows.join('\n');
}
function watch(root,sel,once) {
  const {stdin,stdout}=process;
  const live=stdin.isTTY && stdout.isTTY && !once;
  let index=0,blocked=false,timer,done=false;
  const raw=stdin.isRaw;
  function close() {
    if (done) return;
    done=true;
    clearInterval(timer);
    stdin.off('data',key);
    stdin.off('end',close);
    process.off('SIGTERM',close);
    process.off('SIGINT',close);
    stdin.setRawMode(!!raw);
    stdin.pause();
    stdout.write('\x1b[?25h\x1b[?1049l');
  }
  function draw() {
    try {
      const st=T.status(root,sel);
      const count=st?.tareas?.filter(t=>!blocked || t.estado==='bloqueada').length || 0;
      index=Math.max(0,Math.min(index,count-1));
      const text=view(st,S.readState(root,sel.sesion),{index,blocked,width:stdout.columns,height:stdout.rows,color:live && !process.env.NO_COLOR});
      stdout.write((live?'\x1b[H\x1b[J':'')+text+'\n');
    } catch(e) { if(live) close(); throw e; }
  }
  function key(chunk) {
    const k=String(chunk);
    if (['q','\x03','\x04'].includes(k)) return close();
    if (k==='b') {blocked=!blocked;index=0;}
    if (k==='\x1b[A'||k==='k') index--;
    if (k==='\x1b[B'||k==='j') index++;
    draw();
  }
  if (live) {
    stdin.setRawMode(true);
    stdin.on('data',key);
    stdin.on('end',close);
    process.on('SIGTERM',close);
    process.on('SIGINT',close);
    stdout.write('\x1b[?1049h\x1b[?25l');
    timer=setInterval(draw,1500);
  }
  draw();
}
module.exports={view,watch};
