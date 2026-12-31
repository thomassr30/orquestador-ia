'use strict';
// Un servidor MCP real, una navegación y varias tomas. Sin datos de la cuenta ni del proyecto.
const {tmp,project}=require('./helpers');
const {spawn}=require('child_process');
const fs=require('fs'),path=require('path'),http=require('http'),assert=require('assert/strict');
process.env.SDD_HOME=tmp();
const root=project();
const core=require('../src/core'),adapter=require('../src/adapters/claude');
const config=require('../../config/mcp.json').playwright;
const cli=process.argv[2];
let visits=0,id=0;
const server=http.createServer((req,res)=>{
  if(req.url==='/') visits++;
  res.setHeader('Content-Type','text/html');
  res.end('<title>SDD</title><main><h1>Ensayo '+visits+'</h1></main>');
});
server.listen(0,'127.0.0.1',async()=>{
  const child=spawn(cli?process.execPath:config.command,cli?[cli,...config.args.slice(2)]:config.args,
    {cwd:root,stdio:['pipe','pipe','inherit']});
  const queue=new Map();
  require('readline').createInterface({input:child.stdout}).on('line',line=>{
    const msg=JSON.parse(line);
    queue.get(msg.id)?.(msg);
  });
  const send=(method,params,request=true)=>new Promise((resolve,reject)=>{
    const msg={jsonrpc:'2.0',method,params};
    if(request) {
      msg.id=++id;
      const timer=setTimeout(()=>reject(Error('Tiempo agotado '+method)),35000);
      queue.set(id,r=>{clearTimeout(timer);queue.delete(msg.id);r.error?reject(Error(r.error.message)):resolve(r.result);});
    } else resolve();
    child.stdin.write(JSON.stringify(msg)+'\n');
  });
  async function call(name,args={}) {
    const ev=adapter.parse('PreToolUse',{cwd:root,session_id:'capturas',tool_name:'mcp__playwright__'+name,tool_input:args},{});
    const hook=adapter.format('PreToolUse',await core.handle(ev),ev);
    assert.equal(JSON.parse(hook.stdout).hookSpecificOutput.permissionDecision,'allow');
    const r=await send('tools/call',{name,arguments:args});
    assert.ok(!r.isError,JSON.stringify(r.content).slice(0,400));
    return r.content;
  }
  try {
    const info=await send('initialize',{protocolVersion:'2025-06-18',capabilities:{},clientInfo:{name:'sdd',version:'4.5'}});
    await send('notifications/initialized',{},false);
    await call('browser_navigate',{url:'http://127.0.0.1:'+server.address().port+'/'});
    for (const width of [390,768,1280,1440]) {
      await call('browser_resize',{width,height:820});
      assert.match(JSON.stringify(await call('browser_snapshot')),/Ensayo 1/);
      const image=(await call('browser_take_screenshot',{type:'png'})).find(c=>c.type==='image');
      const png=Buffer.from(image.data,'base64');
      assert.equal(png.readUInt32BE(16),width);
      fs.writeFileSync(path.join(root,width+'.png'),png);
    }
    assert.equal(visits,1);
    console.log({mcp:info.serverInfo,visits,capturas:4,permisos:0,root});
  } catch(e) {console.error(e);process.exitCode=1;}
  finally {child.stdin.end();server.close();setTimeout(()=>child.kill(),3000).unref();}
});
