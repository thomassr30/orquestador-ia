'use strict';
const T = require('./trabajo');
const S = require('./state');
const forge = require('./forge');
const { progress, execute } = require('./execution-engine');
const { loadConfig } = require('./config');
const { exhausted, timeStatus } = require('./budget');
const { runShell } = require('./proc');
const { redact } = require('./secrets');

// Solo se invoca explícitamente desde terminal. No se leen instrucciones de entrega del repo.
async function deliver(root, sel, cfg, options, run = runShell) {
  const { pr, prId, confirmar, base, desplegar, comprobar } = options;
  const { proveedor = 'github', revertir, validarReversion, ci, reparar, tareaCI } = options;
  if (!['github','gitlab','azure'].includes(proveedor)) throw Error('Proveedor inválido.');
  if (!!revertir !== !!validarReversion || (revertir && !desplegar)) throw Error('Debes indicar despliegue, reversión y validación de reversión juntos.');
  if (!!reparar !== !!tareaCI || (reparar && !ci)) throw Error('Reparar requiere --ci, --reparar y --tarea-ci.');
  const runId=options.runId;
  if (runId && (pr || prId || proveedor!=='github' || !/^[1-9]\d*$/.test(runId))) throw Error('Indica un único run de GitHub Actions sin PR.');
  if (options.contract && !reparar) throw Error('El contrato de CI requiere una tarea y un agente de reparación.');
  const ready = () => {
    const s = S.readState(root, sel.sesion);
    const st = T.status(root, sel);
    if (!progress(st)?.completo || st.trabajo.cerrado || st.trabajo.ejecutor || s.pausa || s.sucio ||
        s.aprobaciones.pendientes.length || s.gate.estado !== 'aprobado' || s.sdd === 'off' || cfg.apagado || loadConfig(root).apagado || exhausted(s) || timeStatus(s,cfg).agotado ||
        (s.sensores && s.sensores.estado && !s.sensores.ok)) throw Error('Entrega pendiente. Revisa las tareas, permisos y controles con sdd estado.');
    return st.trabajo;
  };
  const t = ready();
  if (t.ciRemota && (t.ciRemota.proveedor!==proveedor ||
      (t.ciRemota.pr ? String(prId)!==t.ciRemota.pr : !runId)))
    throw Error('CI remota pendiente. Verifica el mismo PR o la nueva ejecución del flujo antes de entregar.');
  if (t.ciPendiente && !ci) throw Error('CI local pendiente. Repite la comprobación con --ci antes de entregar.');
  sel = { ...sel, trabajo:t.id };
  if (reparar && !t.tareas.some(x=>x.id===tareaCI)) throw Error('Tarea de CI desconocida.');
  if (prId !== undefined && (pr || !/^[1-9][0-9]*$/.test(prId))) throw Error('Selecciona un PR existente por número o crea uno nuevo.');
  if (pr && !/^[a-zA-Z0-9][a-zA-Z0-9_/-]*$/.test(base || '')) throw Error('Indica la rama de destino con --base.');
  if (!!desplegar !== !!comprobar) throw Error('Indica --desplegar y --comprobar juntos.');
  console.log('Trabajo verificado · ' + t.objetivo);
  if (runId) console.log('Seguimiento de GitHub Actions · '+runId);
  if (prId) console.log('Seguimiento de CI del PR ' + prId);
  if (ci) console.log('Verificar CI local' + (reparar ? ' y reparar ' + tareaCI : ''));
  if (revertir) console.log('Reversión automática habilitada ante fallo de despliegue o validación.');
  if (pr) console.log(proveedor + ' · PR hacia ' + base + ' y seguimiento de controles.');
  if (desplegar) console.log('Despliegue y comprobación posterior.');
  if (!confirmar || (!pr && !prId && !runId && !desplegar && !ci)) return;
  if ((pr || prId || desplegar) && cfg.autonomia !== 'entrega') throw Error('Se requiere autonomia=entrega y --confirmar desde la terminal.');
  const step = async (name, command) => {
    const r = await run(command, { cwd: root, timeoutMs: 600000 });
    const ok = !r.timedOut && r.code === 0;
    S.log(root, { sesion: sel.sesion, herramienta: 'terminal', evento: 'entrega', decision: ok ? 'aprobado' : 'fallido', detalle: name });
    if (!ok) throw Error(name + ' falló. ' + redact(r.output.slice(-350)));
    return r.output.trim();
  };
  if (ci) {
    if (reparar && !['autonomo','entrega'].includes(cfg.autonomia)) throw Error('Modo sin reparación automática.');
    const rounds=options.rounds ?? 3;
    if (!Number.isInteger(rounds) || rounds<1 || rounds>3) throw Error('Se admiten de una a tres reparaciones.');
    T.markCI(root,sel,t.congelado.huella,true);
    for (let round=0; ;round++) {
      try { await step(round?'CI local tras reparar':'CI local',ci); break; }
      catch (e) {
        if (!reparar || round>=rounds) throw e;
        ready();
        T.reopenCI(root,sel,tareaCI,e.message,t.congelado.huella);
        const routing=options.routing || {};
        const repair = round%2 && routing.alterno ? routing.alterno : reparar;
        const result=await execute(root,sel,cfg,repair,console.log,{
          ...(round%2 && routing.alterno ? {idle:routing.idle} : routing), alterno:undefined, round:round+1, contract:options.contract, only:tareaCI
        });
        if (!result?.completo) throw Error('Reparación de CI pendiente.');
      }
    }
    ready();
    T.markCI(root,sel,t.congelado.huella,false);
    console.log('CI local aprobada.');
    if (!pr && !prId && !runId && !desplegar) return;
  }
  const head = await step('Revisión local', 'git rev-parse HEAD');
  async function unchanged() {
    if (T.load(root,{sesion:sel.sesion}).id !== t.id || ready().congelado.huella !== t.congelado.huella || T.load(root,sel).trabajo.ciPendiente ||
        await step('Estado de Git', 'git status --porcelain') ||
        await step('Revisión actual', 'git rev-parse HEAD') !== head) throw Error('Hay cambios sin registrar o cambió la revisión. Revalida antes de entregar.');
  }
  await unchanged();
  let id = prId;
  if (pr) {
    const remote = await step('Rama remota', 'git ls-remote --heads origin');
    const branch = await step('Rama de trabajo', 'git branch --show-current');
    if (!branch || branch === base || !remote.split(/\r?\n/).includes(head + '\trefs/heads/' + branch)) throw Error('Se requiere una rama de trabajo ya publicada en origin con el mismo commit.');
    if (!/^[a-zA-Z0-9][a-zA-Z0-9._/-]*$/.test(branch)) throw Error('Rama no compatible con la entrega por CLI.');
    await unchanged();
    id = await forge.create(proveedor,branch,base,step);
    console.log(proveedor + ' · solicitud ' + id);
  }
  if (id || runId) {
    try {
      if (runId) await forge.githubRun(runId,head,step,t.ciRemota?.workflow);
      else await forge.monitor(proveedor,id,head,step);
    } catch (error) {
      if (!(error instanceof forge.PipelineFailure)) throw error;
      T.markCI(root,sel,t.congelado.huella,{proveedor,pr:id?String(id):null,workflow:error.workflow},true);
      if (!reparar) throw error;
      await unchanged();
      T.reopenCI(root,sel,tareaCI,error.message,t.congelado.huella);
      const result=await execute(root,sel,cfg,reparar,console.log,{
        ...options.routing,round:1,contract:options.contract,only:tareaCI,isolate:true
      });
      if (!result?.completo) throw Error('Reparación de CI remota pendiente.');
      T.markCI(root,sel,t.congelado.huella,true);
      await step('CI local tras reparar',ci);
      ready();
      T.markCI(root,sel,t.congelado.huella,false);
      throw Error('Reparación local verificada. Falta publicar la revisión y validar la CI remota.');
    }
    await unchanged();
    if (t.ciRemota) T.markCI(root,sel,t.congelado.huella,false,true);
  }
  if (id || runId || desplegar) await unchanged();
  if (desplegar) {
    try {
      await step('Despliegue', desplegar);
      await step('Validación posterior', comprobar);
    } catch (failure) {
      if (!revertir) throw failure;
      try {
        await step('Reversión', revertir);
        await step('Verificar reversión', validarReversion);
      } catch (rollback) {
        throw Error(failure.message + ' Reversión sin verificar. ' + rollback.message);
      }
      throw Error(failure.message + ' Reversión verificada. La entrega sigue fallida.');
    }
  }
  console.log('Entrega verificada · ' + head);
}
module.exports = { deliver };
