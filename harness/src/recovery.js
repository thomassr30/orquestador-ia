'use strict';
const { verificado } = require('./resultado');

// No adjuntar salida del proceso a las instrucciones. El diagnóstico viaja aparte.
function analyze(task) {
  let failures = 0;
  for (const a of [...task.intentos].reverse()) {
    if (verificado(a.resultado)) break;
    failures++;
  }
  const reason = task.diagnostico || '';
  const rules = [
    [/\b(?:401|403)\b|credencial|unauthorized|permission denied/i,'acceso','Revisa el acceso sin revelar secretos ni modificar permisos.'],
    [/inactividad|estancado/i,'inactividad','Reduce el paso y emite avances periódicos.'],
    [/contradic|incompatible|conflicto de requisitos/i,'contrato','Aplica las excepciones explícitas del operador dentro del alcance aprobado. Conserva los demás requisitos.'],
    [/EADDRINUSE/i,'puerto','Usa un puerto local libre y actualiza la URL de prueba.'],
    [/ENOTFOUND|network is unreachable|offline/i,'transitorio','Espera la reconexión y vuelve a comprobar el servicio.'],
    [/MODULE_NOT_FOUND|cannot find module|not found|ENOENT/i,'dependencia','Comprueba rutas, entorno y dependencias autorizadas.'],
    [/SQLITE_BUSY|ECONNRESET|ECONNREFUSED|ENETUNREACH|EHOSTUNREACH|EAI_AGAIN|\b(?:429|503)\b|ETIMEDOUT|timeout|excedi[oó]|tiempo/i,'transitorio','Comprueba disponibilidad y ejecuta primero la prueba aislada.'],
    [/assert|test|prueba/i,'regresion','Contrasta el resultado con el contrato y reproduce el caso mínimo.']
  ];
  const [,tipo,advice] = rules.find(([re]) => re.test(reason)) || [null,'implementacion',''];
  const stages = ['Reproduce y aísla la causa.', 'Cambia de estrategia y verifica la hipótesis.', 'Revisa de forma independiente la causa raíz.'];
  return { failures, tipo, estrategia: failures ? [stages[Math.min(failures - 1, 2)],advice].filter(Boolean).join(' ') : '' };
}

// Los ejecutables siempre proceden de la terminal, nunca del plan ni del repositorio.
function route(task, worker, options) {
  const info = analyze(task);
  const role = task.responsable;
  const specialist = role && options.roles?.get(role);
  const fallback = info.failures && options.alterno && info.failures % 2;
  return { ...info, nombre: fallback ? 'alterno' : specialist ? role : 'principal',
    command: fallback ? options.alterno : specialist || worker };
}
module.exports = { analyze, route };
