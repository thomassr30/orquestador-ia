'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const { randomBytes } = require('crypto');

function serve(snapshot, pause, ready = console.log) {
  const prefix = '/' + randomBytes(24).toString('hex') + '/';
  const assets = { '': ['index.html','text/html'], 'ui.js': ['ui.js','text/javascript'], 'ui.css': ['ui.css','text/css'] };
  const server = http.createServer((req, res) => {
    const host = '127.0.0.1:' + server.address().port;
    const route = req.url.slice(prefix.length);
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Security-Policy', "default-src 'self'; frame-ancestors 'none'; base-uri 'none'; object-src 'none'; form-action 'none'");
    const reject = () => { res.writeHead(404); res.end(); };
    if (req.headers.host !== host || !req.url.startsWith(prefix) || req.headers['sec-fetch-site'] === 'cross-site') return reject();
    try {
      if (req.method === 'POST' && pause && ['pausar','reanudar'].includes(route) &&
          req.headers.origin === 'http://' + host && req.headers['x-sdd'] === 'panel') {
        pause(route === 'pausar', req.headers['x-session']);
        res.writeHead(204);
        return res.end();
      }
      if (req.method !== 'GET') return reject();
      if (route === 'estado') {
        const { proyecto, trabajo, sesion, pausa, cambios, sensores, aprobaciones, gate, ultimoPaso, vista } = snapshot();
        res.setHeader('Content-Type', 'application/json');
        return res.end(JSON.stringify({ nombre: proyecto.nombre, trabajo, sesion, pausa, cambios,
          vista, controles: ultimoPaso && (!sensores?.en || ultimoPaso.en > sensores.en) ? ultimoPaso.controles : sensores?.controles || [], permisos: aprobaciones.pendientes.length, plan: gate?.estado, control: !!pause }));
      }
      if (!Object.hasOwn(assets, route)) return reject();
      const [file, mime] = assets[route];
      res.setHeader('Content-Type', mime + '; charset=utf-8');
      res.end(fs.readFileSync(path.join(__dirname, 'dashboard', file)));
    } catch { res.writeHead(409); res.end(); }
  });
  server.listen(0, '127.0.0.1', () => ready('http://127.0.0.1:' + server.address().port + prefix));
  return server;
}
module.exports = { serve };
