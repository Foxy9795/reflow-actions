import http from 'node:http';
import {spawn} from 'node:child_process';

const [browser,url,profile]=process.argv.slice(2);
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
const timer=setTimeout(()=>{console.error('Browser timed out at '+stage+': '+logs);child.kill('SIGKILL');process.exit(1)},25000);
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
 const report=[];
 for(const [width,height] of [[1280,1024],[320,256]]){
  await cmd('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false});
  await cmd('Page.navigate',{url});
  for(let i=0;i<80;i++){
   if(await js("document.querySelector('h1')?.textContent.includes('Dashboards')"))break;
   if(i===79)throw Error(JSON.stringify({where:await js("location.href+' '+document.body.innerHTML.slice(0,1800)"),errors:errors.slice(0,15), requests:requests.slice(0,30)}));
   await new Promise(r=>setTimeout(r,100));
  }
  await new Promise(r=>setTimeout(r,400));
  const facts=await js(`({width:innerWidth,height:innerHeight,overflow:document.documentElement.scrollWidth>document.documentElement.clientWidth,
   controls:[...document.querySelectorAll('main [role=combobox]')].filter(e=>e.getClientRects().length).map(e=>e.getAttribute('aria-label')),
   heading:document.querySelector('main h1')?.textContent})`);
  const trigger=await js(`(()=>{
    const e=document.querySelector('main [role=combobox][aria-label="Sort"]');
    if(!e?.getClientRects().length)return null;
    e.scrollIntoView({block:'center',inline:'nearest'});
    const r=e.getBoundingClientRect(), x=Math.round(r.left+r.width/2),y=Math.round(r.top+r.height/2);
    const hit=document.elementFromPoint(x,y);
    return {x,y,hit:hit===e||e.contains(hit)};
  })()`);
  let options=[],expanded=false;
  if(trigger?.hit){
    const {x,y}=trigger;
    await cmd('Input.dispatchMouseEvent',{type:'mousePressed',x,y,button:'left',clickCount:1});
    await cmd('Input.dispatchMouseEvent',{type:'mouseReleased',x,y,button:'left',clickCount:1});
    for(let i=0;i<20;i++){
      options=await js(`[...document.querySelectorAll('[role=option]')].filter(e=>e.getClientRects().length).map(e=>e.textContent.trim())`);
      if(options.length)break;
      await new Promise(r=>setTimeout(r,100));
    }
    expanded=await js(`document.querySelector('main [role=combobox][aria-label="Sort"]')?.getAttribute('aria-expanded')==='true'`);
  }
  report.push({...facts, sort:{hit:trigger?.hit??false,expanded,options}, workflowReached:Boolean(expanded&&options.length)});

 }
 console.log(JSON.stringify(report,null,2));
}catch(e){console.error(e.message,logs);process.exitCode=1}
finally{clearTimeout(timer);child.kill();}
