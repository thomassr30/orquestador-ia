'use strict';
// Defensa contra instrucciones inyectadas ("lethal trifecta": datos privados + contenido no confiable + un canal
// para enviar datos afuera). Cuando la sesión ya leyó contenido externo (una web, un MCP, una descarga), los comandos
// que pueden enviar datos a un servidor externo piden confirmación del usuario: si una página o un ticket traía
// instrucciones escondidas, no pueden sacar código ni secretos sin que el usuario lo vea.
const { splitSegments, tokenize, assignments, loopVars, expandLoops } = require('./policy');
const { INTERNAL_SERVERS } = require('./mcp');

const WEB_TOOLS = /^(?:webfetch|web_fetch|fetch|fetch_url|read_url|browse|websearch|web_search|google_web_search|search_web)$/i;
const NAVIGATE = /navigate|goto|open|new_page|new_tab|visit/i;
const LOCAL = /^(?:localhost|127(?:\.\d+){3}|0\.0\.0\.0|\[?::1\]?|host\.docker\.internal|[^.]+\.local|[^.]+\.localhost)$/i;

const hostOf = url => { try { return new URL(url).hostname.replace(/^\[|\]$/g, ''); } catch { return null; } };
// Red local del usuario (RFC 1918): su teléfono o su servidor de desarrollo, no un destino en internet. No incluye
// 169.254.x.x, donde los proveedores de nube publican credenciales.
const PRIVATE = /^(?:10(?:\.\d{1,3}){3}|192\.168(?:\.\d{1,3}){2}|172\.(?:1[6-9]|2\d|3[01])(?:\.\d{1,3}){2})$/;
const isLocal = host => !host || LOCAL.test(host) || PRIVATE.test(host) || /^::1$/.test(host);
const urlsIn = text => (String(text || '').match(/\bhttps?:\/\/[^\s"'`<>);]+/gi) || []);

/**
 * ¿Esta herramienta trae contenido externo a la conversación? Devuelve una descripción corta de la fuente, o null.
 * @param {{kind:string, name:string, server?:string, tool?:string, args?:object, command?:string}} t
 */
function externalSource(t) {
  if (!t) return null;
  if (t.kind === 'other' && WEB_TOOLS.test(t.name || '')) {
    const host = hostOf((t.args && (t.args.url || t.args.uri)) || '');
    return host && isLocal(host) ? null : `web${host ? ` (${host})` : ''}`;
  }
  if (t.kind === 'mcp') {
    const server = String(t.server || '').toLowerCase();
    if (/playwright|chrome[-_]?devtools|puppeteer|browser/.test(server)) {
      if (!NAVIGATE.test(t.tool || '')) return null;
      const host = hostOf(String((t.args && (t.args.url || t.args.uri)) || ''));
      return host && !isLocal(host) ? `navegador (${host})` : null;
    }
    // Enviar un mensaje a otra sesión propia o mover el panel de pasos no trae contenido; leer otra sesión sí puede
    if (INTERNAL_SERVERS.includes(server) && !/(^|[_-])(list|read|get|events?)([_-]|$)/i.test(t.tool || '')) return null;
    return `MCP ${server || t.tool}`;
  }
  if (t.kind === 'shell' && /^\s*(?:curl|wget|iwr|irm|invoke-webrequest|invoke-restmethod|http|xh)\b/i.test(t.command || '')) {
    const ext = urlsIn(t.command).map(hostOf).filter(h => h && !isLocal(h));
    return ext.length ? `descarga (${ext[0]})` : null;
  }
  return null;
}

// curl, wget y similares se reconocen por su URL; estas, por el host que reciben como argumento
const HOST_TOOLS = /^(?:nc|ncat|netcat|socat|telnet|ssh|sftp|ftp)$/i;
const VALUE_FLAG = { ssh: /^-[A-Za-z]*[bcDeFiIJlLmoOpQRSwW]$/, sftp: /^-[A-Za-z]*[BbcDFiJloPRSsX]$/, nc: /^-[A-Za-z]*[GgipqsTwXx]$/ };
const COPY_TOOLS = /^(?:scp|rsync|rclone)$/i;
const REMOTE_PATH = /^(?:[\w.-]+@)?([\w-]+(?:\.[\w-]+)+|[\w-]{2,}):(?!\/\/)/; // user@host: o host:ruta
const SHELL_WORD = /^(?:if|then|do|else|elif|while|until|!|\(|\{|time|nohup|exec|env|sudo|xargs|command|timeout|\d+[smh]?|[A-Za-z_]\w*=.*)$/i;
// La IP de este mismo equipo, calculada en el comando
const OWN_IP = /\$\(\s*(?:ipconfig\s+getifaddr\s+\w+|hostname\s+-I[^)]*)\)/g;

/** El comando con sus propias variables reemplazadas («H=10.0.0.2; curl http://$H»), una versión por valor de bucle. */
function resolved(command) {
  let c = String(command || '').replace(OWN_IP, '127.0.0.1');
  for (const [k, v] of Object.entries(assignments(c))) if (!/[$`]/.test(v)) c = c.replace(new RegExp(`\\$\\{${k}\\}|\\$${k}(?!\\w)`, 'g'), () => v);
  return expandLoops(c, loopVars(c));
}

/** Destino de una herramienta de red que recibe el host como argumento, o null. */
function hostArgument(exe, args) {
  const flag = VALUE_FLAG[exe] || VALUE_FLAG.nc;
  for (let i = 0; i < args.length; i++) {
    if (/^-/.test(args[i])) { if (flag.test(args[i])) i++; continue; }
    return args[i].replace(/^.*@/, '').replace(/^\w+:([^:]+):\d+.*$/, '$1');
  }
  return null;
}

/**
 * ¿El comando puede enviar datos a un servidor externo? Devuelve el destino o null.
 * Destinos locales (localhost, red privada, *.local, host.docker.internal) no cuentan. Un destino que no se puede
 * resolver ($h sin valor) cuenta como externo.
 */
function exfilTarget(command) {
  for (const c of resolved(command)) {
    const ext = urlsIn(c).map(hostOf).filter(h => h && !isLocal(h));
    if (ext.length) return ext[0];
    // bash -lc "…": se mira también lo de adentro de las comillas
    const nested = [...c.matchAll(/\b(?:ba|z|da)?sh\s+-l?c\s+(["'])([\s\S]*?)\1/g)].map(m => m[2]);
    for (const seg of [c, ...nested].flatMap(x => splitSegments(x.replace(/\$\(|`/g, ';')))) {
      const toks = tokenize(seg);
      while (toks.length && SHELL_WORD.test(toks[0])) toks.shift();
      const exe = String(toks[0] || '').replace(/^.*[\\/]/, '').toLowerCase();
      const args = toks.slice(1);
      const host = HOST_TOOLS.test(exe) ? hostArgument(exe, args) : COPY_TOOLS.test(exe) ? (args.map(a => REMOTE_PATH.exec(a)).find(Boolean) || [])[1] : null;
      if (host && !isLocal(host)) return host;
    }
  }
  return null;
}

// Palabra o número de una dirección legible («ptchannelmanager», «v2», «33»), a diferencia de un dato codificado
const WORD = /^(?:[A-Za-z][a-z]*|[A-Z]+|[a-z]+[A-Z][A-Za-z]*|[A-Za-z]{1,6}\d{1,4}|\d{1,6})$/;
const readable = part => part.split(/[-_.,:()~+]+/).filter(Boolean).every(w => w.length <= 60 && WORD.test(w));

/** Navegación o lectura web que podría llevar datos en la URL (parámetros largos o tokens). Devuelve el host o null. */
function urlLeak(t) {
  const url = String((t && t.args && (t.args.url || t.args.uri)) || '');
  const host = hostOf(url);
  if (!host || isLocal(host)) return null;
  let u; try { u = new URL(url); } catch { return null; }
  // La ruta larga de una página de documentación no es una fuga; un bloque codificado, entero o partido en trozos, sí
  const odd = u.pathname.split('/').filter(p => p && !readable(p)).join('');
  return u.search.length > 60 || /[A-Za-z0-9+/=_-]{40,}/.test(u.search) || odd.length >= 40 ? host : null;
}

module.exports = { externalSource, exfilTarget, urlLeak, isLocal };
