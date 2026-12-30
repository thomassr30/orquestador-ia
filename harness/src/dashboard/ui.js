'use strict';
const el = id => document.getElementById(id);
const put = (id, text) => { if (el(id).textContent !== text) el(id).textContent = text; };
const labels = { pendiente: 'Pendiente', por_reverificar: 'Revisar cambios', en_curso: 'En curso', verificada: 'Verificada', bloqueada: 'Bloqueada' };
let view = 'all', data, busy = false;
function rows(id, items, empty) {
  el(id).replaceChildren(...(items.length ? items : [[empty]]).map(([text, label, state]) => {
    const li = document.createElement('li');
    if (label) {
      const small = document.createElement('small');
      small.textContent = label;
      li.append(small);
    }
    li.dataset.state = state || '';
    li.append(text);
    return li;
  }));
}
function render() {
  if (!data) return;
  const t = data.trabajo, p = t?.progreso;
  const count = p ? Math.round(100 * p.hechas / p.total) : 0;
  put('project', data.nombre);
  el('preview').hidden = !data.vista;
  if (data.vista) el('preview').href = data.vista;
  el('pending').hidden = !p?.faltan?.length;
  rows('missing', (p?.faltan || []).map(f => [f]),'Sin pendientes.');
  put('status', data.pausa ? 'En pausa' : data.permisos ? 'Confirmación pendiente' : ['requerido','pendiente'].includes(data.plan) ? 'Plan por aprobar' : p?.estado || 'Sin trabajo activo');
  put('goal', t?.objetivo || 'Comienza desde tu asistente');
  put('count', p ? p.hechas + ' de ' + p.total + ' tareas verificadas' + (p.recuperadas ? ' · Recuperadas ' + p.recuperadas : '') : 'Sin tareas registradas');
  put('percent', count + '%');
  document.querySelector('progress').value = count;
  el('pause').hidden = !data.control || !data.sesion || data.sesion.danado;
  put('pause', data.pausa ? 'Reanudar' : 'Pausar');
  const tasks = (t?.tareas || []).filter(x => view === 'all' || (view === 'open' ? x.estado !== 'verificada' : x.estado === 'bloqueada'));
  rows('tasks', tasks.map(x => [x.titulo + (x.motivo ? ' · ' + x.motivo : ''), x.id + '  /  ' + labels[x.estado], x.estado]), p ? 'Sin tareas en esta vista.' : 'El plan aparecerá aquí.');
  put('action', data.permisos ? 'Revisa el chat' : 'Próximo paso');
  put('step', data.pausa ? 'Reanuda la sesión para continuar.' : data.permisos ? 'Hay acciones que requieren tu decisión.' :
    ['requerido','pendiente'].includes(data.plan) ? 'Revisa el plan en el chat.' :
    p?.siguiente ? p.siguiente.titulo + ' ' + p.siguiente.estrategia :
    t?.problema || p?.faltan[0] || (p ? 'Revisa la entrega y sus evidencias.' : 'Describe el desarrollo que necesitas en el chat.'));
  rows('checks', data.controles.map(c => [c.control, c.estado.replaceAll('_', ' ')]), 'Sin resultados todavía.');
  put('files', 'Archivos modificados (' + data.cambios.length + ')');
  rows('paths', data.cambios.map(f => [f]), 'Sin cambios.');
  put('updated', 'Sesión local · Actualizado a las ' + new Date().toLocaleTimeString('es'));
}
document.querySelectorAll('[data-view]').forEach(b => b.onclick = () => {
  view = b.dataset.view;
  document.querySelectorAll('[data-view]').forEach(x => x.setAttribute('aria-pressed', String(x === b)));
  render();
});
async function refresh(toggle = false) {
  if (busy) return;
  busy = true;
  try {
    if (toggle) {
      el('pause').disabled = true;
      const r = await fetch(data.pausa ? 'reanudar' : 'pausar', { method: 'POST', headers: { 'X-SDD':'panel', 'X-Session':encodeURIComponent(data.sesion.id) } });
      if (!r.ok) throw Error();
    }
    const r = await fetch('estado');
    if (!r.ok) throw Error();
    data = await r.json();
    render();
    put('error', '');
  } catch { put('error', 'No se pudo actualizar la sesión. Reintentando…'); }
  finally { busy = false; el('pause').disabled = false; }
}
el('pause').onclick = () => refresh(true);
refresh();
setInterval(() => refresh(), 4000);
