'use strict';

const T = require('./trabajo');
const { setTimeout: wait } = require('timers/promises');
const { exhausted, timeStatus } = require('./budget');
const { loadConfig } = require('./config');
const checkpoints = require('./checkpoints');
const V = require('./verificacion');
const { runShell } = require('./proc');
const { redact } = require('./secrets');

const Adaptive = require('./adaptive');
const Parallel = require('./parallel');
const { analyze } = require('./recovery');
const recovery = task => analyze(task).estrategia;

function progress(st) {
  if (!st?.trabajo || st.ajeno) return null;
  const t = st.trabajo;
  const done = new Set(st.tareas.filter(x => x.estado === 'verificada').map(x => x.id));
  const ready = st.tareas.filter(x => (!x.esperaAceptacion || t.aceptado) && !done.has(x.id) && x.estado !== 'bloqueada' &&
    x.depende.every(d => done.has(d)) && !st.abiertas.some(q => q.tarea === x.id));
  const order = { en_curso: 0, por_reverificar: 1, pendiente: 2 };
  ready.sort((a,b) => order[a.estado] - order[b.estado]);
  const complete = !t.cerrado?.descartado && st.tecnico && !st.faltan.length && !t.propuesta;
  const hold = t.estado === 'cerrado' ? 'cerrado' : t.pausa ? 'pausado' :
    !t.congelado || t.propuesta ? 'por aprobar' : complete ? 'verificado' : !ready.length ? 'requiere atención' : '';
  const next = !hold && ready[0];
  return { id: t.id, estado: hold || 'en curso', completo: complete, hechas: done.size, total: st.tareas.length,
    recuperadas: st.tareas.filter(x => done.has(x.id) && x.intentos.some(a => ['fallido','no_verificado'].includes(a.resultado))).length,
    disponibles: hold ? [] : ready.map(x => x.id), siguiente: next ? { id: next.id, titulo: next.titulo, estrategia: recovery(next) } : null,
    bloqueadas: st.tareas.filter(x => x.estado === 'bloqueada').map(x => x.id), faltan: st.faltan };
}

function instruction(p) {
  const n = p?.siguiente;
  return n ? 'Continúa con ' + n.id + ' · ' + n.titulo + '. ' + n.estrategia +
    ' Registra el inicio y verifica la tarea con sdd trabajo verificar ' + n.id + '. Avanza en las tareas independientes.' : '';
}

// El ejecutor lo elige el operador en su terminal. Nunca proviene del plan.
async function execute(root, sel, cfg, worker, notify = () => {}, options = {}) {
  const session = require('./state');
  const active = () => {
    const s = session.readState(root, sel.sesion);
    if (cfg.apagado || loadConfig(root).apagado || timeStatus(s, cfg).agotado || s.sdd === 'off' || s.gate.estado !== 'aprobado' || s.pausa || s.aprobaciones.pendientes.length ||
        exhausted(s)) throw Error('Sesión sin autorización activa, pausada o con decisiones pendientes.');
    return s;
  };
  active();
  const max = Math.min(1000, Math.max(1, Number(cfg.trabajo.maxPasos) || 25));
  const end = Date.now() + Math.min(86400, Math.max(1, Number(cfg.trabajo.segundos) || 1800)) * 1000;
  async function resume() {
    if (!session.readState(root,sel.sesion).pausa) return true;
    notify('En pausa. Reanuda desde el panel o la terminal.');
    while (session.readState(root,sel.sesion).pausa && Date.now() < end) await wait(500);
    return Date.now() < end;
  }
  const initial = T.status(root, sel);
  if (!initial?.trabajo?.congelado || initial.ajeno) throw Error('Vincula primero un trabajo aprobado.');
  sel = { ...sel, trabajo: initial.trabajo.id };
  const token = T.claim(root, sel);
  try {
    for (let i = 0; i < max && Date.now() < end; i++) {
      if (!(await resume())) break;
      const st = T.status(root, sel);
      const p = progress(st);
      if (!p?.siguiente) return p;
      if (st.trabajo.congelado.huella !== initial.trabajo.congelado.huella ||
          T.load(root, { sesion: sel.sesion }).id !== p.id) throw Error('Cambió el objetivo de la sesión.');
      if (options.only && p.siguiente.id!==options.only && !p.disponibles.includes(options.only)) {
        const other=st.tareas.find(x=>x.id===p.siguiente.id);
        if (!other.verificarPendiente && other.estado!=='por_reverificar') return p;
      }
      if (options.only && p.disponibles.includes(options.only)) p.disponibles=[options.only];
      const group = Parallel.batch(st,p.disponibles,Math.min(max-i,options.parallel || 1));
      i += group.length - 1;
      const x = group[0];
      active();

      if (x.verificarPendiente || x.estado === 'por_reverificar' || (x.esperaAceptacion && st.trabajo.aceptado)) {
        notify('Verificando sin repetir la implementación · ' + x.id);
        session.log(root,{ sesion:sel.sesion, evento:'ejecutor', decision:'reverificar', tarea:x.id });
        await T.verifyTask(root,x.id,{ ...sel,cfg });
        continue;
      }
      const log = (task,decision) => session.log(root,{sesion:sel.sesion,herramienta:'terminal',evento:'ejecutor',decision,tarea:task.id});
      const valid = () => {
        const t=T.load(root,{sesion:sel.sesion}).trabajo;
        if (!t || t.id!==p.id || t.ejecutor?.token!==token || t.propuesta || t.estado==='cerrado' ||
            t.congelado?.huella!==initial.trabajo.congelado.huella) throw Error('Cambió el trabajo durante la ejecución.');
      };
      const before = V.gitChanges(root);
      const point = cfg.deshacer.activo && checkpoints.snapshot(root,'Inicio de '+group.map(t=>t.id).join(', '),cfg.deshacer);
      const copies=[];
      try {
        if (group.length>1) for (const task of group) copies.push(Parallel.isolate(root,task));
        const jobs = await Promise.allSettled(group.map(async (task,index)=>{
          const agent=Adaptive.choose(task,worker,options);
          if (agent.tipo==='acceso' && agent.failures) {
            T.blockTask(root,task.id,'Se necesita acceso. Continúa las tareas independientes.',sel);
            log(task,'acceso pendiente');
            return;
          }
          if (agent.tipo==='transitorio' && agent.failures) await wait(Math.min(5000,250*2**agent.failures));
          if (!(await resume()) || Date.now()>=end) return;
          active();
          valid();
          T.startTask(root,task.id,sel);
          const {input,saved}=Adaptive.payload(st,task,agent,options);
          log(task,'inicio');
          session.log(root,{sesion:sel.sesion,evento:'asignacion',decision:agent.nombre,tarea:task.id,
            reintento:{n:agent.failures,motivo:agent.failures?agent.tipo:'inicio'},
            presupuesto:{caracteres:input.length,ahorrados:saved,paralelos:group.length}});
          notify(task.id+' · '+agent.nombre+(agent.failures?' · recuperación '+agent.tipo:'')+' · '+task.titulo);
          const r=await runShell(agent.command,{cwd:copies[index]?.dir || root,input,
            idleMs:(options.idle || 0)*1000,timeoutMs:Math.max(1,Math.min(end-Date.now(),Math.max(1,Number(cfg.trabajo.segundosPorPaso)||600)*1000))});
          return {task,agent,r,copy:copies[index]};
        }));
        valid();
        const pending=[], merged=[];
        for (const job of jobs) {
          if (job.status==='rejected' || !job.value) continue;
          const {task,agent,r,copy}=job.value;
          if (r.code!==0 || r.timedOut) {
            log(task,r.stalled?'inactividad':'fallido');
            Adaptive.record(agent,false);
            T.failedStep(root,task.id,r.stalled?'Inactividad del ejecutor':r.timedOut?'Timeout del ejecutor':redact(r.output.slice(-300)) || 'Código '+r.code,cfg,sel);
            continue;
          }
          if (copy) {
            active();
            try { merged.push(...copy.merge()); }
            catch(e) { T.blockTask(root,task.id,e.message,sel); continue; }
          }
          T.awaitVerification(root,task.id,token,sel);
          pending.push({task,agent});
        }
        const touched=[...new Set([...merged,...V.diffSnapshots(before,V.gitChanges(root))])];
        if (point?.nuevo) checkpoints.snapshotAfter([{dir:root}],point.id);
        session.updateState(root,sel.sesion,state=>{
          if (point) state.punto={id:point.id,en:new Date().toISOString()};
          state.cambios=[...new Set([...state.cambios,...touched])].slice(-200);
        });
        const outside=touched.filter(f=>!group.some(y=>y.archivos.includes(f)));
        if (outside.length && !copies.length) {
          T.blockTask(root,x.id,'Cambios fuera de la tarea: '+outside.join(', '),sel);
          return progress(T.status(root,sel));
        }
        const failed=jobs.find(j=>j.status==='rejected');
        if (failed) throw failed.reason;
        for (const {task,agent} of pending) {
          if (!(await resume()) || Date.now()>=end) break;
          valid();
          const state=active();
          const result=await T.verifyTask(root,task.id,{...sel,cfg,cambios:state.cambios,excepciones:state.excepciones});
          Adaptive.record(agent,result.tarea.estado==='verificada');
          session.updateState(root,sel.sesion,state=>{
            state.ultimoPaso={id:task.id,estado:result.resultado.estado,en:new Date().toISOString(),
              controles:result.controles.map(c=>({control:c.nombre,estado:c.estado}))};
          });
          log(task,result.resultado.estado);
          notify(task.id+' · '+result.tarea.estado);
        }
      } finally { for (const c of copies) c.close(); }
    }
    return progress(T.status(root, sel));
  } finally { T.release(root, token, sel); }
}
module.exports = { progress, recovery, instruction, execute };
