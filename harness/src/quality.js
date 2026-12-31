'use strict';
const fs = require('fs');
const path = require('path');

const controls = ['visual', 'e2e', 'a11y'];
const isUI = file => /\.(?:tsx|jsx|vue|svelte|html|css|scss|sass|less)$/i.test(file) &&
  !/(?:^|\/)(?:__tests__|fixtures)\/|\.(?:spec|test)\.[jt]sx$/i.test(file);

function commands(root, configured, names) {
  const result = { ...configured };
  let scripts;
  try { scripts = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).scripts; }
  catch { return result; }
  const mobile=fs.existsSync(path.join(root,'ios')) || fs.existsSync(path.join(root,'android')) ||
    fs.existsSync(path.join(root,'app.json'));
  for (const name of controls) {
    if (!names.includes(name) || result[name]) continue;
    const choices=mobile?['test:mobile:'+name,'test:'+name+':mobile','test:'+name]:['test:'+name];
    const script=choices.find(k=>typeof scripts?.[k]==='string' && scripts[k].trim());
    if (script) result[name]='npm run '+script;
  }
  return result;
}

function metrics(root, sesion, st) {
  const events = require('./eventos').read(root,{sesion});
  const count = (event, decision) => events.filter(e => e.evento === event && e.decision === decision).length;
  const tasks = st?.ajeno ? [] : st?.tareas || [];
  const ui = tasks.filter(x => x.requisitos.includes('UI-' + x.id));
  return {
    inactivos:count('ejecutor','inactividad'),
    paralelos:events.reduce((n,e)=>Math.max(n,e.presupuesto?.paralelos || 0),0),
    ahorrados:events.reduce((n,e)=>n+(e.presupuesto?.ahorrados || 0),0),
    asignaciones:events.filter(e=>e.evento==='asignacion').length,
    reasignaciones:count('asignacion','alterno'), reanudaciones:count('ejecutor','reverificar'),
    eventos: events.length, desde: events[0]?.ts || null,
    planesAprobados: count('trabajo','congelado'), comandosConsultados: count('comando','ask'),
    comandosDenegados: count('comando','deny'), continuaciones: count('autonomia','continuar'),
    turnosConPregunta: events.filter(e => e.terminacion?.motivo === 'pregunta al usuario').length,
    tareas: tasks.length, verificadas: tasks.filter(x => x.estado === 'verificada').length,
    recuperadas: tasks.filter(x => x.estado === 'verificada' && x.intentos.some(a => a.resultado === 'fallido' || a.resultado === 'no_verificado')).length,
    ui: ui.length, uiVerificadas: ui.filter(x => x.estado === 'verificada').length
  };
}
module.exports = { controls, isUI, commands, metrics };
