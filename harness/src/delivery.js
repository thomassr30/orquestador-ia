'use strict';
const T = require('./trabajo');
const S = require('./state');
const forge = require('./forge');
const { progress, execute } = require('./execution-engine');
const { runShell } = require('./proc');
const { redact } = require('./secrets');

// Solo se invoca explícitamente desde terminal. No se leen instrucciones de entrega del repo.
async function deliver(root, sel, cfg, options, run = runShell) {
  const { pr, prId, confirmar, base, desplegar, comprobar } = options;
  const { proveedor = 'github', revertir, validarReversion, ci, reparar, tareaCI } = options;
  if (!['github','gitlab','azure'].includes(proveedor)) throw Error('Proveedor inválido.');
  if (!!revertir !== !!validarReversion || (revertir && !desplegar)) throw Error('Debes indicar despliegue, reversión y validación de reversión juntos.');
  if (!!reparar !== !!tareaCI || (reparar && !ci)) throw Error('Reparar requiere --ci, --reparar y --tarea-ci.');
  const ready = () => {
    const s = S.readState(root, sel.sesion);
    const st = T.status(root, sel);
    if (!progress(st)?.completo || st.trabajo.cerrado || st.trabajo.ejecutor || s.pausa || s.sucio ||
        s.aprobaciones.pendientes.length || s.gate.estado !== 'aprobado' || s.sdd === 'off' || cfg.apagado ||
        (s.sensores && s.sensores.estado && !s.sensores.ok)) throw Error('Entrega pendiente. Revisa las tareas, permisos y controles con sdd estado.');
    return st.trabajo;
  };
  const t = ready();
  sel = { ...sel, trabajo:t.id };
  if (reparar && !t.tareas.some(x=>x.id===tareaCI)) throw Error('Tarea de CI desconocida.');
  if (prId !== undefined && (pr || !/^[1-9][0-9]*$/.test(prId))) throw Error('Selecciona un PR existente por número o crea uno nuevo.');
  if (pr && !/^[a-zA-Z0-9][a-zA-Z0-9_/-]*$/.test(base || '')) throw Error('Indica la rama de destino con --base.');
  if (!!desplegar !== !!comprobar) throw Error('Indica --desplegar y --comprobar juntos.');
  console.log('Trabajo verificado · ' + t.objetivo);
  if (prId) console.log('Seguimiento de CI del PR ' + prId);
  if (ci) console.log('Verificar CI local' + (reparar ? ' y reparar ' + tareaCI : ''));
  if (revertir) console.log('Reversión automática habilitada ante fallo de despliegue o validación.');
  if (pr) console.log(proveedor + ' · PR hacia ' + base + ' y seguimiento de controles.');
  if (desplegar) console.log('Despliegue y comprobación posterior.');
  if (!confirmar || (!pr && !prId && !desplegar && !ci)) return;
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
    for (let round=0; ;round++) {
      try { await step(round?'CI local tras reparar':'CI local',ci); break; }
      catch (e) {
        if (!reparar || round>=rounds) throw e;
        ready();
        T.reopenCI(root,sel,tareaCI,e.message,t.congelado.huella);
        const routing=options.routing || {};
        const repair = round%2 && routing.alterno ? routing.alterno : reparar;
        const result=await execute(root,sel,cfg,repair,console.log,{
          ...routing, alterno:undefined, round:round+1, contract:options.contract, only:tareaCI
        });
        if (!result?.completo) throw Error('Reparación de CI pendiente.');
      }
    }
    ready();
    console.log('CI local aprobada.');
    if (!pr && !prId && !desplegar) return;
  }
  const head = await step('Revisión local', 'git rev-parse HEAD');
  async function unchanged() {
    if (T.load(root,{sesion:sel.sesion}).id !== t.id || ready().congelado.huella !== t.congelado.huella ||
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
  if (id) await forge.monitor(proveedor,id,head,step);
  if (desplegar) {
    await unchanged();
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
