import fs from 'node:fs';
import http from 'node:http';
import {spawn} from 'node:child_process';

const [browser,url,profile,contractPath,axebundle]=process.argv.slice(2);
const contract=JSON.parse(fs.readFileSync(contractPath,'utf8'));
const axeSource=axebundle&&fs.readFileSync(axebundle,'utf8');
const child=spawn(browser,['--lang=en-US','--no-sandbox','--no-zygote','--single-process','--headless','--in-process-gpu','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-dev-shm-usage','--disable-background-networking','--remote-debugging-pipe','--user-data-dir='+profile,'about:blank'],{env:{...process.env,LANG:'en_US.UTF-8',LC_ALL:'en_US.UTF-8',LANGUAGE:'en_US:en'},stdio:['ignore','ignore','pipe','pipe','pipe']});
let response='',logs='',id=0,stage='discovery';
const pending=new Map();
let event=()=>{};
child.stderr.on('data',b=>{logs=(logs+b).slice(-2000)});
child.stdio[4].on('data',b=>{
 response+=b.toString();
 let index;
 while((index=response.indexOf('\0'))>=0){
  const m=JSON.parse(response.slice(0,index));response=response.slice(index+1);
  if(pending.has(m.id)){
   const p=pending.get(m.id);pending.delete(m.id);
   if(m.error)p.reject(Error(JSON.stringify(m.error)));else p.resolve(m.result);
  } else if(m.method) event(m);
 }
});
const command=(method,params={},sessionId)=>new Promise((resolve,reject)=>{
 const n=++id;pending.set(n,{resolve,reject});
 child.stdio[3].write(JSON.stringify({id:n,method,params,...(sessionId?{sessionId}:{})})+'\0');
});
const timer=setTimeout(()=>{console.error('Browser timed out at '+stage+': '+logs);child.kill('SIGKILL');process.exit(1)},55000);
try{
 const list=await command('Target.getTargets');
 const target=list.targetInfos.find(t=>t.type==='page');
 if(!target)throw Error('No page target');
 stage='attach';
 const {sessionId}=await command('Target.attachToTarget',{targetId:target.targetId,flatten:true});
 await command('Page.enable',{},sessionId);
 const cmd=(name,args={})=>command(name,args,sessionId);
 const errors=[], requests=[];
 event=m=>{
   if(m.method==='Network.loadingFailed') errors.push(m.params.errorText);
   if(m.method==='Runtime.exceptionThrown') errors.push(m.params.exceptionDetails?.exception?.description?.slice(0,900)??m.params.exceptionDetails?.text);
   if(m.method!=='Fetch.requestPaused')return;
   const {request,requestId}=m.params,u=new URL(request.url);
   requests.push(u.pathname);
   if(u.origin!==new URL(url).origin){void cmd('Fetch.failRequest',{requestId,errorReason:'BlockedByClient'});return;}
   const h={...request.headers};for(const k of Object.keys(h))if(['accept-encoding','host','content-length'].includes(k.toLowerCase())) delete h[k];
   const q=http.request(u,{method:request.method,headers:h},r=>{
     errors.push(u.pathname+' '+r.statusCode+' '+JSON.stringify(r.headers).slice(0,520));const chunks=[];r.on('data',b=>chunks.push(b));r.on('end',()=>void cmd('Fetch.fulfillRequest',{requestId,responseCode:r.statusCode,responseHeaders:Object.entries(r.headers).flatMap(([name,v])=>(Array.isArray(v)?v:[v]).map(value=>({name,value}))),body:Buffer.concat(chunks).toString('base64')}).catch(err=>errors.push(err.message)));
   });
   q.on('error',e=>{errors.push(e.message);void cmd('Fetch.failRequest',{requestId,errorReason:'Failed'});});q.end(request.postData);
 };
 await cmd('Runtime.enable'); await cmd('Network.enable');
 await cmd('Emulation.setLocaleOverride',{locale:'en_US'});
 await cmd('Network.setUserAgentOverride',{userAgent:'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/138.0.0.0 Safari/537.36',acceptLanguage:'en-US'});
 await cmd('Fetch.enable',{patterns:[{urlPattern:'*',requestStage:'Request'}]});
 const js=async expression=>(await cmd('Runtime.evaluate',{expression,returnByValue:true})).result.value;
 async function findAll(selector, visible=true){
  return await js(`[...document.querySelectorAll(${JSON.stringify(selector)})].filter(e=>!${visible}||e.checkVisibility({visibilityProperty:true,opacityProperty:true})).map(e=>e.textContent.trim())`);
 }
 async function click(selector){
  const target=await js(`(()=>{const e=[...document.querySelectorAll(${JSON.stringify(selector)})].find(e=>e.checkVisibility({visibilityProperty:true,opacityProperty:true})&&!e.disabled); if(!e)return null;e.scrollIntoView({block:'center',inline:'nearest'});const r=e.getBoundingClientRect(),x=Math.round(r.left+r.width/2),y=Math.round(r.top+r.height/2);return e.contains(document.elementFromPoint(x,y))?{x,y}:null;})()`);
  if(!target)return false;
  await cmd('Input.dispatchMouseEvent',{type:'mousePressed',...target,button:'left',clickCount:1});
  await cmd('Input.dispatchMouseEvent',{type:'mouseReleased',...target,button:'left',clickCount:1});
  return true;
 }
 const report=[];
 for(const [width,height] of contract.sizes??[[1280,1024],[320,256]]){
  await cmd('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false});
  await cmd('Page.navigate',{url});
  let ready=false;
  for(let i=0;i<100;i++){if((await findAll(contract.ready)).length){ready=true;break;}await new Promise(r=>setTimeout(r,100));}
  if(!ready)throw Error('page-not-ready '+JSON.stringify(errors.slice(-8)));
  const overflow=await js('document.documentElement.scrollWidth>document.documentElement.clientWidth');
  let axe=null;
  if(axeSource){
   await cmd('Runtime.evaluate',{expression:axeSource});
   const result=await cmd('Runtime.evaluate',{expression:`axe.run().then(r=>({violations:r.violations.map(x=>({id:x.id,tags:x.tags})),incomplete:r.incomplete.map(x=>x.id),passes:r.passes.length,reflowRule:axe.getRules().filter(x=>x.tags.includes('wcag1410')).map(x=>x.ruleId)}))`,awaitPromise:true,returnByValue:true});
   if(!result.result.value)throw Error('axe failed to return a report');
   axe=result.result.value;
  }
  const steps=[];
  for(const s of contract.initial??[]) { const hit=await click(s);steps.push({selector:s,hit});if(!hit)break; }
  let actionHit=false,route='none';
  if(steps.every(x=>x.hit)){
   actionHit=await click(contract.action); if(actionHit)route='direct';
   if(!actionHit&&contract.reveal){
    for(const s of contract.reveal){const hit=await click(s);steps.push({selector:s,hit});if(!hit)break;}
    if(steps.every(x=>x.hit)&&await click(contract.action)){actionHit=true;route='reveal';}
   }
  }
  let actual=[];
  if(actionHit){
   for(let i=0;i<25;i++){
    actual=await findAll(contract.outcome.selector);
    if(contract.outcome.text.every(x=>actual.includes(x)))break;
    await new Promise(r=>setTimeout(r,100));
   }
  }
  report.push({width,height,overflow,axe,steps,actionHit,route,actual,reached:actionHit&&contract.outcome.text.every(x=>actual.includes(x))});
 }

 console.log(JSON.stringify(report,null,2));
}catch(e){console.error(e.message,logs);process.exitCode=1}
finally{clearTimeout(timer);child.kill();}
