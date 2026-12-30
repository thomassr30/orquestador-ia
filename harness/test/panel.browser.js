// Ejecutar con Playwright y axe-core instalados como herramientas de desarrollo.
'use strict';
const { chromium } = require('playwright');
const { serve } = require('../src/panel');
const assert = require('node:assert/strict');
const path = require('node:path');
const os = require('node:os');
async function test() {
  const s = { proyecto:{ nombre:'Pedidos' }, sesion:{ id:'demo' }, cambios:['src/app.ts'], sensores:{ controles:[{control:'Tests', estado:'aprobado'}] }, aprobaciones:{pendientes:[]},
    trabajo:{ objetivo:'Gestión de órdenes de trabajo', progreso:{estado:'en curso', hechas:1,total:3,faltan:['Revisar contrato de notificaciones'],siguiente:{titulo:'Crear el formulario de órdenes',estrategia:''}},
    tareas:['Definir el modelo de datos','Crear el formulario de órdenes','Conectar las notificaciones'].map((titulo,i) => ({id:'T-0'+(i+1), titulo, estado:['verificada','en_curso','bloqueada'][i]})) } };
  let server;
  const url = await new Promise(resolve => { server = serve(() => s, v => { s.pausa = v; }, resolve); });
  let browser;
  try {
    browser = await chromium.launch({channel: process.env.SDD_CHROME || 'chrome'});
    const live = await browser.newPage();
    await live.goto(url);
    await live.getByText('Definir el modelo de datos').waitFor({timeout:5000});
    assert.equal((await live.request.get(new URL('/',url).href)).status(),404);
    assert.equal((await live.request.post(url+'pausar')).status(),404);
    assert.equal(s.pausa,undefined);
    await live.close();
    const page = await browser.newPage({ bypassCSP:true });
    const errors = [];
    page.on('pageerror', e => errors.push(e));
    await page.goto(url);
    await page.locator('#tasks li').first().waitFor();
    await page.addScriptTag({path:require.resolve('axe-core/axe.min.js')});
    for (const width of [360,768,1280]) {
      await page.setViewportSize({ width,height:900 });
      await page.emulateMedia({ colorScheme:width === 768 ? 'dark':'light' });
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width);
      const height = await page.evaluate(() => Math.ceil(document.querySelector('footer').getBoundingClientRect().bottom) + 32);
      await page.setViewportSize({width,height:height+140});
      await page.screenshot({clip:{x:0,y:0,width,height},path:path.join(os.tmpdir(),'sdd-panel-'+width+'.png')});
      const issues = await page.evaluate(async () => (await window.axe.run()).violations.map(v => [v.id,v.impact,v.nodes.map(n => n.target)]));
      assert.deepEqual(issues, []);
    }
    await page.keyboard.press('Tab');
    await page.keyboard.press('Enter');
    await page.getByRole('button',{name:'Reanudar'}).waitFor();
    await page.getByRole('button',{name:'Reanudar'}).click();
    await page.getByRole('button',{name:'Pausar'}).waitFor();
    await page.getByText('Bloqueadas',{exact:true}).click();
    assert.equal(await page.locator('#tasks li').count(),1);
    await page.locator('#pending summary').click();
    assert.ok(await page.getByText('Revisar contrato de notificaciones').isVisible());
    await page.locator('#files').click();
    assert.ok(await page.getByText('src/app.ts').isVisible());
    s.trabajo = null;
    await page.reload();
    await page.getByText('Comienza desde tu asistente').waitFor();
    assert.deepEqual(errors, []);
    console.log('Panel · 360/768/1280 · axe, teclado, pausa, filtros y archivos OK');
  } finally { await browser?.close(); server.close(); }
}
test().catch(e => { console.error(e); process.exitCode = 1; });
