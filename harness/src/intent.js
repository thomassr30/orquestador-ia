'use strict';

// Solo conserva autoridad existente. Se contrasta el objeto del ajuste con el plan
// de la sesión. Un registro pegado en el chat no puede autorizar acciones por sí solo.
const fold = s => String(s || '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim().replace(/[.!…]+$/, '');
const terms = s => fold(s).match(/[a-z0-9]{4,}/g) || [];
const noise = new Set('para este esta estos estas debe tiene desde como hacia sobre todo todos cambia ajustar corregir mensaje archivo pantalla nombre'.split(' '));
// Vocabulario local del dominio. Solo se indexan descripciones del plan congelado,
// nunca los comandos, mensajes del agente, diagnósticos ni respuestas externas.
const concepts = [
  ['inventario','stock','existencia','existencias'], ['pedido','pedidos','orden','ordenes'],
  ['ingreso','acceso','login','autenticacion'], ['facturas','factura','facturacion'],
  ['almacenamiento','persistencia','sqlite','postgresql','database'],
  ['prueba','pruebas','test','tests'], ['despliegue','deploy'], ['compilacion','build'],
  ['reserva','reservas','reservar'], ['exportar','exportacion','exportador']
];
const dictionary = new Map(concepts.flatMap(group => group.map(word=>[word,group[0]])));
function meaning(s) {
  return new Set(terms(fold(s).replace(/base de datos/g,'database')).filter(w=>!noise.has(w))
    .map(w=>dictionary.get(w) || w));
}
function scopeOf(t) {
  if (!t?.congelado || t.propuesta || t.estado === 'cerrado') return '';
  return [t.objetivo,...t.requisitos.map(r=>r.texto),...t.tareas.flatMap(x=>[x.titulo,...x.archivos])].join(' ').slice(0,16000);
}
function intent(text, scope = '') {
  const msg = fold(text);
  if (/^(?:pausa|detente|espera|para|cancela)(?: el (?:desarrollo|trabajo|plan))?$/.test(msg)) return 'pausa';
  if (/^(?:reanuda|retoma|continua|sigue)(?: el (?:desarrollo|trabajo|plan))?$/.test(msg)) return 'reanudar';
  if (/\b(?:(?:otro|otra|nueva|nuevo) (?:proyecto|sistema|aplicacion|app|modulo|servicio|desarrollo|repositorio|tarea independiente)|cambiemos de (?:tema|proyecto)|empieza de cero)\b/.test(msg)) return 'nuevo';
  if (/^(?:(?:ya |listo,? )?(?:instale (?:las )?dependencias|inicie sesion|quedo instalado|esta listo|lo hice|funciona|levante el servidor|tienes acceso|resolvi el acceso)|te paso el log|no (?:funciona|compila|arranca|carga)|prueba (?:otra vez|de nuevo)|vuelve a (?:probar|intentarlo)|intentalo de nuevo|sigue fallando)$/.test(msg)) return 'seguimiento';
  if (/^(?:te paso el log|este es el error|salida de la prueba):?\n/.test(msg)) return 'diagnostico';
  if (msg.length > 160 || /[;\n&|]|\b(?:crea|agrega|elimina|borra|instala|publica|despliega|migra|implementa|ejecuta|tambien|ademas)\b/.test(msg)) return 'otro';
  const color = '(?:azul|verde|rojo|blanco|negro|gris|violeta|amarillo|#[a-f0-9]{6})';
  if (new RegExp('^(?:(?:el|la) (?:boton|texto|titulo|fondo|cabecera) debe ser ' + color + '|usa ' + color + ' para (?:el|la) (?:boton|texto|titulo|fondo|cabecera))$').test(msg)) return 'ajuste';
  const known = meaning(scope);
  if ([...meaning(msg)].some(w => known.has(w))) {
    if (/\b(?:sigue sin|todavia no|aun no|volvio a fallar|no se guarda|no se actualiza|no descuenta|continua fallando|devuelve (?:un )?error|responde [45]\d\d|da [45]\d\d|no persiste)\b/.test(msg)) return 'seguimiento';
    if (/^(?:por favor )?(?:vuelve a probar|revisa de nuevo|reintenta|comprueba otra vez|verifica nuevamente)\b/.test(msg)) return 'seguimiento';
    if (/\b(?:sigue fallando|no funciona|no compila|se ve mal|da error|no carga)\b/.test(msg)) return 'seguimiento';
    if (/^(?:ajusta|corrige|cambia) (?:el |la )?(?:color|texto|titulo|margen|alineacion|espaciado|tamano) (?:de|del|en) /.test(msg)) return 'ajuste';
  }
  return 'otro';
}
module.exports = { intent, scopeOf };
