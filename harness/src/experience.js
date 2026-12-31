'use strict';
const path=require('path');
const fs=require('fs');
const S=require('./state');
const {meaning}=require('./intent');
const {SDD_HOME}=require('./paths');
const file=path.join(SDD_HOME,'resultados-agentes.json');

// Índice local por concepto. Solo se devuelven decisiones del mismo proyecto.
function related(root,query) {
  const words=meaning(query);
  const matches=[];
  for (const entry of require('./trabajo').list(root).slice(0,30)) {
    for (const d of entry.trabajo?.decisiones || []) {
      const tokens=meaning(d.texto+' '+d.motivo);
      const score=[...words].filter(w=>tokens.has(w)).length / Math.sqrt(words.size*tokens.size);
      if (score>0) matches.push({score,d});
    }
  }
  return matches.sort((a,b)=>b.score-a.score || b.d.en.localeCompare(a.d.en)).slice(0,3).map(m=>m.d);
}
function read() {
  try { return JSON.parse(fs.readFileSync(file,'utf8')) || {}; } catch { return {}; }
}
function key(agent) { return agent.group+'-'+agent.level; }
// El ejecutor puede informar coste facturado con el JSON final de Claude o una línea SDD_USAGE.
function cost(output) {
  try {
    const line=String(output).trim().split('\n').pop().replace(/^SDD_USAGE /,'');
    const v=JSON.parse(line).total_cost_usd;
    if (Number.isFinite(v) && v>=0 && v<10000) return v;
  } catch {}
}
function predict(row) {
  if (!row || row.recent.length<3) return null;
  return {riesgo:(1+row.recent.filter(n=>!n).length)/(row.recent.length+2),
    usd:row.medidos ? row.usd/row.medidos : null};
}
function measure(agent,ok,ms) {
  if (!agent.learn || !Number.isFinite(ms)) return;
  try {
    S.withLock(file,()=>{
      const data=read(), k=key(agent);
      const row=data[k] || {n:0,ms:0,recent:[],causas:{}};
      if (Number.isFinite(agent.usd)) {
        row.usd=(row.usd||0)+agent.usd;
        row.medidos=(row.medidos||0)+1;
      }
      row.n++;
      row.ms+=ms;
      row.recent=[...row.recent,Number(ok)].slice(-10);
      if (agent.failures && ok) row.causas[agent.tipo]=(row.causas[agent.tipo]||0)+1;
      data[k]=row;
      S.writeAtomic(file,JSON.stringify(data));
    });
  } catch { /* Las métricas no son requisito para ejecutar. */ }
}
function score(row,rate,cost) {
  if (!row?.n || !Array.isArray(row.recent) || !Number.isFinite(row.ms)) return rate;
  const recent=row.recent;
  const regression=recent.length===10 && recent.slice(0,5).reduce((a,b)=>a+b)>=4 &&
    recent.slice(-5).reduce((a,b)=>a+b)<=2;
  const forecast=predict(row);
  const penalty=forecast ? Math.max(0,forecast.riesgo-0.5)*0.2 : 0;
  return rate-penalty-(regression?0.25:0)-Math.min(0.06,row.ms/row.n/1000000)-Math.min(0.06,cost/1000);
}
module.exports={related,measure,score,read,cost,predict};
