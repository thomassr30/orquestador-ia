'use strict';

const T = require('./trabajo');
const fs = require('fs');
const path = require('path');
function activity(dir,files) {
  return () => files.map(f=>{
    try {
      const stat=fs.lstatSync(path.join(dir,f));
      return stat.mtimeMs+'-'+stat.size;
    } catch { return ''; }
  }).join('|');
}
const { setTimeout: wait } = require('timers/promises');
const { exhausted, timeStatus, limitFor } = require('./budget');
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
  const technical=new Set(st.tareas.filter(x=>done.has(x.id)||x.esperaAceptacion).map(x=>x.id));
  const ready = st.tareas.filter(x => !x.esperaAceptacion && !done.has(x.id) && x.estado !== 'bloqueada' &&
    x.depende.every(d => technical.has(d)) && !st.abiertas.some(q => q.tarea === x.id));
  const order = { en_curso: 0, por_reverificar: 1, pendiente: 2 };
  ready.sort((a,b) => order[a.estado] - order[b.estado]);
  const complete = !t.cerrado?.descartado && st.tecnico && !st.faltan.length && !t.propuesta;
  const hold = t.estado === 'cerrado' ? 'cerrado' : t.pausa ? 'pausado' :
    !t.congelado || t.propuesta ? 'por aprobar' : complete ? (t.ciRemota ? 'CI remota pendiente' : t.ciPendiente ? 'CI pendiente' : 'verificado') : !ready.length ? 'requiere atención' : '';
  const next = !hold && ready[0];
  return { id: t.id, tecnico:st.tecnico, tecnicas:technical.size, manuales:st.manuales||[], ...(t.ciPendiente || t.ciRemota ? {ciPendiente:true} : {}), estado: hold || 'en curso', completo: complete, hechas: done.size, total: st.tareas.length,
    recuperadas: st.tareas.filter(x => done.has(x.id) && x.intentos.some(a => ['fallido','no_verificado'].includes(a.resultado))).length,
    disponibles: hold ? [] : ready.map(x => x.id), siguiente: next ? { id: next.id, titulo: next.titulo, ...(next.verificarPendiente || next.estado==='por_reverificar' ? {soloVerificar:true} : {}), estrategia: recovery(next) } : null,
    bloqueadas: st.tareas.filter(x => x.estado === 'bloqueada').map(x => x.id), faltan: st.faltan };
}

function instruction(p) {
  const n = p?.siguiente;
  if (n?.soloVerificar) return 'Vuelve a verificar tú mismo la tarea '+n.id+' antes de repetir la implementación. No delegues comandos al usuario.';
  return n ? 'Continúa con ' + n.id + ' · ' + n.titulo + '. ' + n.estrategia +
    ' Registra el inicio, verifica la tarea y avanza en las independientes. Ejecuta los controles tú mismo. Si no tienes herramientas, informa el avance registrado sin simular llamadas o resultados.' : '';
}

// El ejecutor lo elige el operador en su terminal. Nunca proviene del plan.
async function execute(root, sel, cfg, worker, notify = () => {}, options = {}) {
  const session = require('./state');
  if (options.idle!==undefined && (!Number.isInteger(options.idle) || options.idle<0 || options.idle>86400)) throw Error('Inactividad fuera de rango.');
  if (options.parallel!==undefined && (!Number.isInteger(options.parallel) || options.parallel<1 || options.parallel>8)) throw Error('Paralelismo fuera de rango.');
  const active = () => {
    const s = session.readState(root, sel.sesion);
    if (cfg.apagado || loadConfig(root).apagado || timeStatus(s, cfg).agotado || s.sdd === 'off' || s.gate.estado !== 'aprobado' || s.pausa || s.aprobaciones.pendientes.length ||
        exhausted(s)) throw Error('Sesión sin autorización activa, pausada o con decisiones pendientes.');
    return s;
  };
  active();
  const max = Math.min(1000, Math.max(1, Number(cfg.trabajo.maxPasos) || 25));
  const end = Math.min(options.deadline ?? Infinity, Date.now() + Math.min(86400, Math.max(1, Number(cfg.trabajo.segundos) || 1800)) * 1000);
  async function resume() {
    if (!session.readState(root,sel.sesion).pausa) return true;
    notify('En pausa. Puedes decir «reanuda el trabajo» en el chat.');
    while (session.readState(root,sel.sesion).pausa && Date.now() < end) await wait(500);
    return Date.now() < end;
  }
  const initial = T.status(root, sel);
  if (!initial?.trabajo?.congelado || initial.ajeno) throw Error('Vincula primero un trabajo aprobado.');
  sel = { ...sel, trabajo: initial.trabajo.id };
  let retries = Math.min(10,Math.max(0,Math.floor(Number(options.retries ?? 2)||0)));
  const token = T.claim(root, sel);
  try {
    for (let i = 0; i < max && Date.now() < end; i++) {
      if (!(await resume())) break;
      const st = T.status(root, sel);
      const p = progress(st);
      if (!p?.siguiente) return p;
      if (st.trabajo.congelado.huella !== initial.trabajo.congelado.huella ||
          T.load(root, { sesion: sel.sesion }).id !== p.id) throw Error('Cambió el objetivo de la sesión.');
      if (options.only && !p.disponibles.includes(options.only)) {
        const other=st.tareas.find(x=>x.id===p.siguiente.id);
        if (!other.verificarPendiente && other.estado!=='por_reverificar') return p;
      }
      if (options.only && p.disponibles.includes(options.only)) p.disponibles=[options.only];
      const capacity=Math.max(1,Math.floor(Math.min(options.parallel || 1,limitFor(cfg)||8)));
      const group=Parallel.batch(st,p.disponibles,Math.min(max-i,capacity===1?1:capacity*2));
      i += group.length - 1;
      const x = group[0];
      active();

      if (x.verificarPendiente || x.estado === 'por_reverificar') {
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
      const repos=Parallel.repositories(root,st.tareas);
      const snapshot=()=>V.spaceChanges(root,repos.length?repos:[root]);
      const before = snapshot();
      const point = cfg.deshacer.activo && checkpoints.snapshot(root,'Inicio de '+group.map(t=>t.id).join(', '),cfg.deshacer);
      const copies=[];
      try {
        if (options.parallel>1 || options.isolate) {
          const files=Parallel.inventory(root,st.tareas);
          for (const task of group) copies.push(Parallel.isolate(root,task,files));
        }
        const jobs = await Parallel.pool(group,capacity,async (task,index)=>{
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
            presupuesto:{caracteres:input.length,ahorrados:saved,paralelos:Math.min(group.length,capacity)}});
          notify(task.id+' · '+agent.nombre+(agent.failures?' · recuperación '+agent.tipo:'')+' · '+task.titulo);
          const r=await runShell(agent.command,{cwd:copies[index]?.dir || root,input,
            activity:options.idle ? activity(copies[index]?.dir || root,task.archivos) : undefined,
            idleMs:(options.idle || 0)*1000,timeoutMs:Math.max(1,Math.min(end-Date.now(),Math.max(1,Number(cfg.trabajo.segundosPorPaso)||600)*1000))});
          return {task,agent,r,copy:copies[index]};
        });
        valid();
        const pending=[], merged=[];
        for (const job of jobs) {
          if (job.status==='rejected' || !job.value) continue;
          const {task,agent,r,copy}=job.value;
          agent.usd=require('./experience').cost(r.output);
          if (r.code!==0 || r.timedOut) {
            log(task,r.stalled?'inactividad':'fallido');
            Adaptive.record(agent,false,r.ms);
            const reason=r.stalled?'Inactividad del ejecutor':r.timedOut?'Timeout del ejecutor':redact(r.output.slice(-300)) || 'Código '+r.code;
            T.failedStep(root,task.id,reason,cfg,sel);
            if (retries>0 && analyze({...task,diagnostico:reason}).tipo==='transitorio') {
              retries--;
              i--;
              log(task,'reintento de conexión');
            }
            continue;
          }
          if (copy) {
            if (!(await resume()) || Date.now()>=end) continue;
            valid();
            active();
            try { merged.push(...copy.merge()); }
            catch(e) { T.blockTask(root,task.id,e.message,sel); continue; }
          }
          T.awaitVerification(root,task.id,token,sel);
          pending.push({task,agent,ms:r.ms});
        }
        const touched=[...new Set([...merged,...V.diffSnapshots(before,snapshot())])];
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
        for (const {task,agent,ms} of pending) {
          if (!(await resume()) || Date.now()>=end) break;
          valid();
          const state=active();
          const result=await T.verifyTask(root,task.id,{...sel,cfg,cambios:state.cambios,excepciones:state.excepciones});
          Adaptive.record(agent,result.tarea.estado==='verificada',ms);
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
