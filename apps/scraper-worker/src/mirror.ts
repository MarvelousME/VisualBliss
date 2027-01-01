import { createHash, randomUUID } from "node:crypto";
import { mkdir, readFile, writeFile, rename, rm, readdir } from "node:fs/promises";
import { join, resolve } from "node:path";
import type { BrowserContext, Page } from "@playwright/test";

export function root() {
  return resolve(process.env.VISUALBLISS_MIRROR_DIR || join(__dirname, "..", "Mirrors"));
}
function digest(body: Buffer) { return createHash("sha256").update(body).digest("hex"); }
interface Entry {
  url: string; range: string; status: number; headers: Record<string,string>; hash: string;
}
interface Manifest { version: 1; home: string; entries: Entry[] }
const allowed = new Set(["content-type","content-language","content-range","accept-ranges",
  "access-control-allow-origin","access-control-allow-credentials","cross-origin-resource-policy",
  "cross-origin-opener-policy","cross-origin-embedder-policy","content-security-policy","x-content-type-options"]);
const key = (url: string, range: string) => JSON.stringify([url.split("#")[0],range]);

export class Archive {
  private entries = new Map<string,Entry>();
  private bodies = new Map<string,Buffer>();
  variants = 0;
  lookup(url:string, range:string) {
    const entry=this.entries.get(key(url,range));
    if(!entry) return;
    return {status:entry.status, headers:entry.headers, body:this.bodies.get(entry.hash)!};
  }
  record(url:string, range:string, status:number, headers:Record<string,string>, body:Buffer) {
    if (status<200 || status>=300 || status===204) return;
    const hash=digest(body);
    const id=key(url,range);
    const prior=this.entries.get(id);
    if (prior) { if(prior.hash!==hash) this.variants++; return; }
    const safe=Object.fromEntries(Object.entries(headers).filter(([name])=>allowed.has(name)));
    this.bodies.set(hash,body);
    this.entries.set(id,{url,range,status,headers:safe,hash});
  }
  async save(home:string) {
    if (!this.entries.has(key(home,""))) throw new Error("Original navigation response missing");
    const id=randomUUID();
    const temp=join(root(),"."+id);
    await mkdir(temp,{recursive:true,mode:0o700});
    try {
      for (const [hash,body] of this.bodies) await writeFile(join(temp,hash),body);
      const data:Manifest={version:1,home,entries:[...this.entries.values()]};
      await writeFile(join(temp,"manifest.json"),JSON.stringify(data));
      await rename(temp,join(root(),id));
      return {id, resources:this.entries.size, uniqueBodies:this.bodies.size};
    } catch(error) { await rm(temp,{recursive:true,force:true}); throw error; }
  }
}

export async function mount(context:BrowserContext,id:string,missing:Set<string>) {
  if(!/^[0-9a-f-]{36}$/.test(id)) throw new Error("Invalid mirror ID");
  const dir=join(root(),id);
  const manifest:Manifest=JSON.parse(await readFile(join(dir,"manifest.json"),"utf8"));
  if(manifest.version!==1 || !/^https?:\/\//.test(manifest.home)) throw new Error("Invalid manifest");
  const entries=new Map(manifest.entries.map(e=>[key(e.url,e.range),e]));
  await context.routeWebSocket("**/*",ws=>ws.close());
  await context.route("**/*",async route=>{
    const req=route.request();
    const url=req.url();
    const range=req.headers().range || "";
    const e=entries.get(key(url,range)) || entries.get(key(url,""));
    try {
      if(req.method()!=="GET" || !e || !/^[a-f0-9]{64}$/.test(e.hash)) throw Error("Unavailable");
      const body=await readFile(join(dir,e.hash));
      if(digest(body)!==e.hash) throw Error("Corrupt asset");
      const headers=Object.fromEntries(Object.entries(e.headers).filter(([k])=>allowed.has(k)));
      await route.fulfill({status:e.status,headers,body});
    } catch {
      if(missing.size<500) missing.add(req.method()+" "+url);
      await route.abort("blockedbyclient").catch(()=>{});
    }
  });
  return manifest.home;
}

export async function sweep(page:Page,until:number,signal?:AbortSignal) {
  let bottom=false;
  for(let i=0;i<60 && Date.now()<until;i++){
    signal?.throwIfAborted();
    await page.evaluate((step)=>{
      window.scrollTo({top:Math.round(step*innerHeight*.6),behavior:"instant"});
    },i);
    await page.waitForTimeout(160);
    const end=()=>page.evaluate(()=>scrollY+innerHeight>=(document.scrollingElement||document.documentElement).scrollHeight-2);
    if(await end()){
      await page.waitForTimeout(350);
      if(await end()){bottom=true;break;}
    }
  }
  await page.evaluate(()=>window.scrollTo({top:0,behavior:"instant"}));
  await page.waitForTimeout(280);
  return bottom;
}

async function openMirror() {
  const {chromium}=await import("@playwright/test");
  const ids=(await readdir(root())).filter(x=>/^[a-f0-9-]{36}$/.test(x));
  const list=await Promise.all(ids.map(async id=>{
    const file=join(root(),id,"manifest.json");
    const {stat}=await import("node:fs/promises");
    return {id,time:(await stat(file)).mtimeMs,home:JSON.parse(await readFile(file,"utf8")).home};
  }));
  list.sort((a,b)=>b.time-a.time);
  if(!list.length) throw Error("Capture a website first.");
  let id=process.argv[2];
  if(!id){
    list.forEach((x,i)=>console.log(i+1,x.home,x.id));
    const rl=(await import("node:readline/promises")).createInterface({input:process.stdin,output:process.stdout});
    try {id=list[Number((await rl.question("Mirror number [1]: "))||1)-1]?.id;} finally {rl.close();}
  }
  if(!id) throw Error("Invalid selection");
  const browser=await chromium.launch({headless:false,chromiumSandbox:true,args:["--disable-background-networking","--force-webrtc-ip-handling-policy=disable_non_proxied_udp"]});
  const missing=new Set<string>();
  try {
    const context=await browser.newContext({serviceWorkers:"block",acceptDownloads:false,offline:true,viewport:{width:1440,height:900}});
    const home=await mount(context,id,missing);
    const page=await context.newPage();
    page.on("pageerror",err=>console.warn(err.message));
    await page.goto(home,{waitUntil:"domcontentloaded"});
    console.log("Local replay. The address bar displays the source URL. Close the tab to exit.");
    if(!page.isClosed()) await page.waitForEvent("close",{timeout:0});
  } finally {
    await browser.close();
    if(/^[a-f0-9-]{36}$/.test(id)) await writeFile(join(root(),id,"missing.json"),JSON.stringify([...missing],null,2));
  }
}
if(require.main===module) openMirror().catch(err=>{console.error(err);process.exitCode=1;});
