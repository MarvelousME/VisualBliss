const assert=require('node:assert/strict'),http=require('node:http'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {chromium}=require('@playwright/test');
const {mount}=require('./dist/mirror');
const {startScraperServer}=require('./dist/index');
const {once}=require('node:events');
const {randomUUID}=require('node:crypto');
async function test(){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'vb-check-'));
 process.env.VISUALBLISS_MIRROR_DIR=dir;
 process.env.VISUALBLISS_ALLOW_LOOPBACK_IMPORTS='true';
 process.env.SCRAPER_WORKER_TOKEN=randomUUID();
 const cdn=http.createServer((req,res)=>{
 res.writeHead(200,{'Content-Type':'application/javascript','Access-Control-Allow-Origin':'*'});
 res.end("export const move=x=>box.animate([{transform:'translateX(0px)'},{transform:'translateX('+x+'px)'}],{duration:150,fill:'forwards'}).finished");
 });
 cdn.listen(0,'127.0.0.1');await once(cdn,'listening');
 const cdnPort=cdn.address().port;
 const source=http.createServer((req,res)=>{
 const files={
 '/robots.txt':['text/plain','User-agent: *\nAllow: /'],
 '/':['text/html',`<!doctype html><link rel="stylesheet" href="/style.css"><div id="box"></div>
 <script>let fired=false;addEventListener('scroll',async()=>{
 if(scrollY<400||fired)return; fired=true;
 const mod=await import('http://127.0.0.1:${cdnPort}/move.js');
 const data=await (await fetch(location.origin+'/config.json?v=1')).json();
 await mod.move(data.x);window.finished=true;
 });</script>`],
 '/config.json?v=1':['application/json','{"x":120}'],
 '/style.css':['text/css','body{height:2700px;margin:0}#box{width:40px;height:40px;background:red}']};
 const f=files[req.url];res.writeHead(f?200:404,{'Content-Type':f?.[0]||'text/plain'});res.end(f?.[1]||'missing');
 });
 source.listen(0,'127.0.0.1');await once(source,'listening');
 const port=source.address().port,url='http://127.0.0.1:'+port+'/';
 const {server}=startScraperServer(0);await once(server,'listening');
 const api='http://127.0.0.1:'+server.address().port;
 const headers={authorization:'Bearer '+process.env.SCRAPER_WORKER_TOKEN,'x-worker-tenant-id':'fixture','content-type':'application/json'};
 let browser;
 try {
 assert.equal((await fetch(api+'/jobs')).status,401);
 const result=await fetch(api+'/jobs',{method:'POST',headers,body:JSON.stringify({url,tenantId:'fixture',authorized:true,allowLoopback:true,allowedLocalPorts:[port,cdnPort],captureScreenshots:true,budget:{maxPages:1}})});
 assert.equal(result.status,202);
 let {job}=await result.json();
 const endpoint=api+'/jobs/'+job.id;
 assert.equal((await fetch(endpoint,{headers:{...headers,'x-worker-tenant-id':'other'}})).status,404);
 for(let i=0;i<300&&['running','queued'].includes(job.status);i++){
 await new Promise(r=>setTimeout(r,300));
 job=(await (await fetch(endpoint,{headers})).json()).job;
 }
 assert.equal(job.status,'completed',job.error||job.status);
 assert.ok(job.result.mirror,JSON.stringify(job.result.warnings));
 cdn.close();cdn.closeAllConnections();
 source.close();source.closeAllConnections();await once(source,'close');
 browser=await chromium.launch();
 for(const [name,v] of Object.entries(job.result.pages[0].viewports)){
 const context=await browser.newContext({offline:true,serviceWorkers:'block',viewport:{width:v.width,height:v.height}});
 const missing=new Set();
 const home=await mount(context,job.result.mirror.id,missing);
 const page=await context.newPage();
 page.on('pageerror',err=>console.error(err.message));
 await page.goto(home);
 assert.ok(Buffer.from(v.screenshotBase64,'base64').equals(await page.screenshot()),name+' initial image mismatch');
 await page.evaluate(()=>scrollTo(0,650));
 await page.waitForFunction(()=>window.finished,null,{timeout:5000});
 assert.equal(await page.evaluate(()=>box.getBoundingClientRect().x),120);
 await page.evaluate(()=>fetch('/absent').catch(()=>{}));
 assert.ok(missing.has('GET '+url+'absent'));
 console.log(name,'initial PNG identical, offline scroll +120px, missing request blocked');
 await context.close();
 }
 console.log('PASS: authenticated queue, tenant isolation, source shut down, offline replay');
 }finally{
 if(browser)await browser.close();
 cdn.close();source.close();server.close();server.closeAllConnections();fs.rmSync(dir,{recursive:true,force:true});
 }
}
test().catch(e=>{console.error(e);process.exitCode=1});
