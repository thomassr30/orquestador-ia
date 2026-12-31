'use strict';
const guidance='Para capturas usa un único Playwright MCP y conserva la pestaña entre tomas. Navega una vez, espera el contenido, usa browser_snapshot y browser_take_screenshot sin filename. No uses run_code, no alternes con Chrome ni llames browser_close entre tomas. Si falla dos veces, detén los reintentos del navegador y continúa el resto. Cierra solo al terminar el lote si te lo pidieron.';
function safe(t) {
  if (t.server!=='playwright') return false;
  const a=t.args||{};
  if (a.filename!==undefined || a.path!==undefined) return false;
  switch(t.tool) {
    case 'browser_navigate':
      try {
        const u=new URL(a.url);
        return /^https?:$/.test(u.protocol) && !u.username && !u.password && !u.search && !u.hash;
      } catch { return false; }
    case 'browser_tabs': return a.action==='list';
    case 'browser_take_screenshot':
    case 'browser_snapshot':
    case 'browser_resize':
    case 'browser_wait_for': return true;
    default:return false;
  }
}
module.exports={safe,guidance};
