'use strict';
const S = require('./state');
const T = require('./trabajo');
const Engine = require('./execution-engine');
const budget = require('./budget');

function control(ev,cfg) {
  if (cfg.apagado || typeof ev.prompt!=='string') return '';
  const text=ev.prompt.trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/^[¿¡]|[?!.]$/g,'');
  const pause=/^(?:pausa|pausar|deten) (?:el )?(?:harness|trabajo|ejecutor)$/.test(text);
  const resume=/^(?:reanuda|reanudar|continua) (?:el )?(?:harness|trabajo|ejecutor)$/.test(text);
  const status=/^(?:cuanto falta(?: para terminar)?|como va el trabajo|estado del harness|estado del trabajo|ya finalizo)$/.test(text);
  if (!pause && !resume && !status) return '';
  const root=ev.root, id=ev.sessionId, sel={sesion:id};
  const state=S.readState(root,id);
  if (state.sdd==='off') return '';
  const p=Engine.progress(T.status(root,sel));
  if (!p && status) return '';
  const allowed = s => s.gate.estado==='aprobado' && !s.aprobaciones.pendientes.length &&
    !budget.exhausted(s) && !budget.timeStatus(s,cfg).agotado && s.sdd!=='off';
  const current=S.updateState(root,id,s=>{
    if (pause) s.pausa=true;
    if (resume) s.pausa=false; // El GATE y los presupuestos siguen vigentes.
    delete s.planEnChat;
    s.consultaHarness=status;
  });
  const report=p ? p.tecnicas+'/'+p.total+' tareas técnicas verificadas. '+
    (p.manuales.length?'Aceptación funcional pendiente · '+p.manuales.join(', ')+'. ': '')+
    (p.tecnico && p.manuales.length?'Desarrollo técnico completo':p.estado)+
    (p.bloqueadas.length?' · Bloqueadas '+p.bloqueadas.join(', '):'') : 'Sin plan vinculado.';
  if (pause) return 'En pausa al terminar el paso actual. '+report;
  if (resume && !allowed(current)) return 'Pausa levantada. Sigue pendiente el permiso o presupuesto. '+report;
  if (current.pausa) return 'Sesión pausada. '+report;
  if (status) return 'Informa el avance por chat. No sugieras comandos ni pidas una aceptación que no esté pendiente. '+report;
  return report+' '+(!T.load(root,sel).trabajo?.ejecutor ? Engine.instruction(p) : 'El ejecutor ya está activo.');
}
module.exports={control};
