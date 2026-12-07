'use strict';
const assert = require('node:assert/strict');
const {spawn} = require('node:child_process');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const {pathToFileURL} = require('node:url');
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function until(task) {
  const deadline = Date.now() + 15000;
  while (Date.now() < deadline) {
    try { const value = await task(); if (value) return value; } catch {}
    await sleep(80);
  }
  throw new Error('Timed out waiting for browser state');
}
async function run() {
  const exe = process.argv[2];
  if (!exe) throw new Error('Pass the path to a Chromium browser as the first argument.');
  const profile = await fs.mkdtemp(path.join(os.tmpdir(),'caption-studio-smoke-'));
  const dl = path.join(profile,'downloads');
  await fs.mkdir(dl);
  const browser = spawn(exe,['--headless=new','--no-first-run','--no-default-browser-check',
    '--disable-background-networking','--remote-debugging-port=0','--user-data-dir='+profile,'--autoplay-policy=no-user-gesture-required','about:blank'],{stdio:'ignore',windowsHide:true});
  let socket;
  browser.on('error',err=>{console.error('Browser start failed:',err.message);});
  try {
    const port = await until(async () => (await fs.readFile(path.join(profile,'DevToolsActivePort'),'utf8')).split('\n')[0].trim());
    const tab = await until(async () => (await (await fetch('http://127.0.0.1:' + port + '/json/list')).json()).find(t=>t.type==='page'));
    socket = new WebSocket(tab.webSocketDebuggerUrl);
    const pending = new Map(), exceptions=[];
    socket.addEventListener('message', event=>{
      const msg = JSON.parse(event.data);
      if (msg.method === 'Runtime.exceptionThrown') exceptions.push(msg.params.exceptionDetails);
      if (msg.id && pending.has(msg.id)) { pending.get(msg.id)(msg); pending.delete(msg.id); }
    });
    await until(()=>socket.readyState===WebSocket.OPEN);
    let id=0;
    function cdp(method,params={}) {
      return new Promise((resolve,reject)=>{
        const n=++id;
        const timer=setTimeout(()=>{pending.delete(n);reject(new Error(method+' timed out'));},5000);
        pending.set(n,msg=>{clearTimeout(timer);if(msg.error) reject(Error(msg.error.message)); else resolve(msg.result);});
        socket.send(JSON.stringify({id:n,method,params}));
      });
    }
    async function evalPage(expression) {
      const reply = await cdp('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});
      if (reply.exceptionDetails) throw Error(reply.exceptionDetails.exception?.description || reply.exceptionDetails.text);
      return reply.result.value;
    }
    await cdp('Runtime.enable');
    await cdp('Page.enable');
    await cdp('Browser.setDownloadBehavior',{behavior:'allow',downloadPath:dl});
    await cdp('Page.navigate',{url:pathToFileURL(path.join(__dirname,'index.html')).href});
    await until(()=>evalPage("document.readyState === 'complete' && !!window.CaptionEditor"));
    const dom = await cdp('DOM.getDocument');
    async function choose(css,file){
      const {nodeId}=await cdp('DOM.querySelector',{nodeId:dom.root.nodeId,selector:css});
      await cdp('DOM.setFileInputFiles',{nodeId,files:[file]});
    }
    const state = (id,prop='textContent')=>evalPage('document.getElementById('+JSON.stringify(id)+')['+JSON.stringify(prop)+']');
    const click = id=>evalPage('document.getElementById('+JSON.stringify(id)+').click()');
    const set = (id,value,evt)=>evalPage('(()=>{const el=document.getElementById('+JSON.stringify(id)+');el.value='+JSON.stringify(value)+';'+(evt?'el.dispatchEvent(new Event('+JSON.stringify(evt)+'));':'')+'})()');
    await click('sample');
    assert.match(await state('report'),/3 timed cues/);
    assert.match(await state('issues'),/Overlaps/);
    assert.match(await state('issues'),/without captions/);
    await set('offset','-2000','input');await click('preview');
    assert.equal(await state('download','disabled'),true);
    assert.match(await state('shift-status'),/outside/);
    await set('offset','750','input');await click('preview');await click('download');
    assert.match(await until(()=>fs.readFile(path.join(dl,'reviewed-captions.srt'),'utf8')),/00:00:01,750 --> 00:00:02,450/);
    await set('issue-filter','timing','change');
    assert.match(await state('issues'),/Overlaps/);
    assert.doesNotMatch(await state('issues'),/characters\/sec/);
    await evalPage("document.querySelector('#issues button').click()");
    assert.equal(await state('apply-edit','disabled'),false);
    const original=await state('source','value');
    await set('cue-start','garbage');await click('apply-edit');
    assert.equal(await state('source','value'),original);
    assert.match(await state('review-note'),/timestamp/);
    await evalPage("document.getElementById('cue-line').dispatchEvent(new Event('change'))");
    await set('cue-text','Replacement with clearer wording');await click('apply-edit');
    assert.match(await state('source','value'),/Replacement/);
    await click('undo-edit');assert.equal(await state('source','value'),original);
    await click('report-export');
    const json=JSON.parse(await until(()=>fs.readFile(path.join(dl,'caption-audit.json'),'utf8')));
    assert.ok(json.findings.some(f=>f.code==='OVERLAP'));

    const hz=8000, dataLen=hz*4*2;
    const wav=Buffer.alloc(44+dataLen);
    wav.write('RIFF',0);wav.writeUInt32LE(dataLen+36,4);wav.write('WAVE',8);wav.write('fmt ',12);
    wav.writeUInt32LE(16,16);wav.writeUInt16LE(1,20);wav.writeUInt16LE(1,22);wav.writeUInt32LE(hz,24);
    wav.writeUInt32LE(hz*2,28);wav.writeUInt16LE(2,32);wav.writeUInt16LE(16,34);wav.write('data',36);wav.writeUInt32LE(dataLen,40);
    const audio=path.join(profile,'synthetic.wav');
    await fs.writeFile(audio,wav);
    await choose('#media-file',audio);
    await until(()=>evalPage("document.getElementById('media').readyState>=1"));
    await set('cue-line','2','change');await click('seek-cue');
    await until(()=>evalPage("Math.abs(document.getElementById('media').currentTime-1)<0.02&&document.getElementById('monitor').textContent.includes('community documentary')"));
    await evalPage("document.getElementById('media').play()");
    await until(()=>evalPage("document.getElementById('media').currentTime>1.2"));
    await evalPage("document.getElementById('media').pause()");
    await choose('#file',path.join(__dirname,'examples','workshop-review.vtt'));
    await until(()=>evalPage("document.getElementById('report').textContent.includes('WebVTT: 2 timed cues')"));
    assert.equal(await state('download','disabled'),true);
    await set('source','WEBVTT\n\nbad --> wrong\nBroken','input');await click('audit');
    assert.equal(await state('preview','disabled'),true);
    assert.match(await state('report'),/1 syntax errors/);
    await cdp('Emulation.setDeviceMetricsOverride',{width:390,height:844,mobile:true,deviceScaleFactor:1});
    assert.equal(await evalPage("document.documentElement.scrollWidth <= window.innerWidth && getComputedStyle(document.querySelector('.studio')).gridTemplateColumns.split(' ').length===1"),true);
    assert.deepEqual(exceptions,[]);
    console.log('Edge smoke passed: real file load, filters, cue edit/undo, downloaded SRT/audit bytes, actual local WAV seek and playback, invalid offset and syntax gating, narrow layout.');
  } finally {
    if (socket) socket.close();
    browser.kill();
    await sleep(350);
    await fs.rm(profile,{recursive:true,force:true,maxRetries:3}).catch(()=>{});
  }
}
run().catch(err=>{console.error(err);process.exitCode=1;});
