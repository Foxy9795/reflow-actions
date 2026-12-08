import fs from 'node:fs';
import http from 'node:http';
import {chromium} from 'playwright-core';
import {checkReflowRisk} from './reflow-risk-reference.mjs';
import {reflow} from './speca11y-reference.ts';
const [binary,url,_profile,contractPath,axePath]=process.argv.slice(2);
const browser=await chromium.launch({executablePath:binary,headless:true,chromiumSandbox:false,args:['--single-process','--no-zygote','--in-process-gpu','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--lang=en-US'],env:{...process.env,LANG:'en_US.UTF-8',LC_ALL:'en_US.UTF-8',LANGUAGE:'en_US:en'}});
try{
 const context=await browser.newContext({viewport:{width:1280,height:1024},locale:'en-US'});
 await context.route('**/*',async route=>{
   const req=route.request(), u=new URL(req.url());
   if(u.origin!==new URL(url).origin){await route.abort();return;}
   const h={...req.headers()};delete h['accept-encoding'];delete h.host;delete h['content-length'];
   const x=await new Promise((resolve,reject)=>{
    const r=http.request(u,{method:req.method(),headers:h},res=>{
      const chunks=[];res.on('data',b=>chunks.push(b));res.on('end',()=>resolve({status:res.statusCode,headers:Object.fromEntries(Object.entries(res.headers).filter(([k,v])=>typeof v==='string'&&!['transfer-encoding','content-length','connection','keep-alive'].includes(k))),body:Buffer.concat(chunks)}));
    }); r.on('error',reject);r.end(req.postData());
   });
   await route.fulfill(x);
 });
 const page=await context.newPage();const out=[];
 // An idiomatic site-specific test. Playwright is sufficiently capable; the proposal is reducing duplicated policy logic while recording a baseline.
 for(const [width,height] of [[1280,1024],[320,256]]){
  await page.setViewportSize({width,height});
  await page.goto(url);
  await page.locator('main h1').getByText('Dashboards').or(page.getByRole('heading',{name:'Dashboards',exact:true})).first().waitFor({timeout:12000});
  let sort;
  try{
    await page.getByRole('combobox',{name:'Sort',exact:true}).click({timeout:1800});
    const options=await page.getByRole('option').allTextContents();
    sort={reached:options.includes('Alphabetically (A–Z)')&&options.includes('Alphabetically (Z–A)'),options};
  }catch(e){sort={reached:false,kind:e.name};}
  out.push({width,height,sort});
 }
 const specialized=await checkReflowRisk(page,url,{viewport:{width:320,height:256},quietMs:1200,stabilizeTimeoutMs:8000});
 const spec=await reflow.run({page});
 console.log(JSON.stringify({conventionalPlaywright:out,referenceReflowRisk:specialized,specA11yReflow:spec},null,2));
}finally{await browser.close();}
