const {createInterface}=require('node:readline/promises');
const {spawnSync}=require('node:child_process');
const {runPlaywrightCapture}=require('./dist/capture');
async function main(){
 const input=createInterface({input:process.stdin,output:process.stdout});
 let url, maxPages;
 try{
 url=(await input.question('Website URL you are authorized to capture: ')).trim();
 maxPages=Number((await input.question('Maximum pages, 1-15 [1]: '))||1);
 if(!Number.isInteger(maxPages)||maxPages<1||maxPages>15)throw Error('Page count must be 1-15');
 if((await input.question('Confirm permission to reproduce this site [yes/no]: ')).trim().toLowerCase()!=='yes')return;
 }finally{input.close();}
 process.env.VISUALBLISS_LARGE_MIRRORS='true';
 const result=await runPlaywrightCapture({url,authorized:true,budget:{maxPages},captureScreenshots:true,onProgress:e=>console.log(e.message)});
 console.log('Blocked requests:',result.blockedRequests.length,'Warnings:',result.warnings.length);
 for(const w of result.warnings.slice(0,10))console.warn(w);
 if(!result.mirror)throw Error('No replay archive created');
 const dir=require('node:path').join(require('./dist/mirror').root(),result.mirror.id);
 require('node:fs').writeFileSync(require('node:path').join(dir,'diagnostics.json'),JSON.stringify({warnings:result.warnings,blocked:result.blockedRequests},null,2));
 console.log('Archive:',dir);
 const child=spawnSync(process.execPath,[require.resolve('./dist/mirror'),result.mirror.id],{stdio:'inherit'});
 process.exitCode=child.status??1;
}
main().catch(err=>{console.error(err.message);process.exitCode=1;});
