import assert from 'node:assert/strict';
import {execFile} from 'node:child_process';
import {writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {validate} from '../src/contract.mjs';

const probeCases = [
  ['outside', 0.9, false], ['outside-default', undefined, true],
  ['partial', 0.5, true], ['partial-strict', 0.51, false],
  ['scroll-control', 1, true], ['covered', 1, true],
  ['focus-moved', 1, false], ['timeout', 1, false], ['pointer-control', 1, true]
];

export function viewportHandler(events, request, response) {
  const u = new URL(request.url, 'http://localhost');
  if (u.pathname === '/viewport-activation') {
    events.push([u.searchParams.get('which'), u.searchParams.get('id')]);
    response.writeHead(204).end();
    return true;
  }
  if (u.pathname !== '/keyboard-viewport') return false;
  const which = u.searchParams.get('case');
  if (!probeCases.some(c => c[0] === which)) {
    response.writeHead(404).end();
    return true;
  }
  let style = '';
  if (which.startsWith('outside')) style = '#target{top:50px}';
  if (which.startsWith('partial')) style = '#target{top:10px}';
  if (which === 'scroll-control') style = '#clipping{overflow:auto} #target{top:70px}';
  if (which === 'covered') style = '#overlay{display:block}';
  response.writeHead(200, {'content-type': 'text/html; charset=utf-8'}).end(`
  <!doctype html><style>
    html,body {margin:0; overflow:clip}
    #clipping {position:relative; overflow:clip; width:200px; height:20px;}
    #target {position:absolute; left:0; top:0; width:100px; height:20px; box-sizing:border-box}
    #overlay {display:none; position:absolute; inset:0; background:red; z-index:2}
    ${style}
  </style><main data-testid="ready">Ready
    <div id="clipping"><button id="target">Target</button><div id="overlay"></div></div>
    <button id="decoy" tabindex="-1">Decoy</button><p id="done" hidden>Done</p>
  </main><script>
    const which=${JSON.stringify(which)};
    for (const id of ['target','decoy']) document.getElementById(id).onclick = async () => {
      await fetch('/viewport-activation?' + new URLSearchParams({which,id}));
      document.getElementById('done').hidden=false;
    };
    if (which==='focus-moved') {
      const Native=window.IntersectionObserver;
      window.IntersectionObserver=class extends Native {
        constructor(callback,options) {
          super((entries,obs)=>{
            document.getElementById('decoy').focus({preventScroll:true});
            callback(entries,obs);
          },options);
        }
      };
    }
    if (which==='timeout') window.IntersectionObserver=class {observe(){} disconnect(){}};
  </script>`);
  return true;
}

export async function checkKeyboardViewport({cli, project, base, events}) {
  const cfg={
    version:1, timeoutMs:1500, tabLimit:4,
    viewports:[{id:'narrow',width:320,height:180}],
    workflows:probeCases.map(([id, ratio])=>({
      id, path:'/keyboard-viewport?case='+id, ready:{testId:'ready'},
      modes:id==='pointer-control'?['pointer','keyboard']:['keyboard'],
      routes:[{id:'main',steps:[{target:'#target',
        ...(ratio===undefined?{}:{keyboardMinViewportRatio:ratio})}]}],
      outcomes:[{target:'#done',text:'Done'}]
    }))
  };
  for (const value of [0,-1,1.01,Infinity,NaN,'0.5',null]) {
    const bad=structuredClone(cfg);
    bad.workflows[0].routes[0].steps[0].keyboardMinViewportRatio=value;
    assert.throws(()=>validate(bad),/keyboardMinViewportRatio/);
  }
  for (const modes of [undefined,['pointer']]) {
    const bad=structuredClone(cfg);
    bad.workflows[0].modes=modes;
    assert.throws(()=>validate(bad),/requires keyboard mode/);
  }
  const file=join(project,'keyboard-viewport.json');
  await writeFile(file,JSON.stringify(cfg));
  const browser=process.env.REFLOW_TEST_BROWSER;
  const result=await new Promise(resolve=>{
    execFile(process.execPath,[cli,'check',file,'--base-url',base,'--format','json',
      ...(browser?['--browser',browser]:[])],{timeout:75000},
    (err,stdout,stderr)=>resolve({code:err?.code??0,stdout,stderr}));
  });
  assert.equal(result.code,1,result.stderr);
  const cases=JSON.parse(result.stdout).results;
  for (const [id,,passed] of probeCases) {
    const current=cases.filter(x=>x.workflow===id);
    assert.equal(current.length,id==='pointer-control'?2:1,id);
    assert.ok(current.every(c=>c.status===(passed?'passed':'failed')),JSON.stringify(current));
    assert.deepEqual(events.filter(e=>e[0]===id),
      passed?Array.from({length:current.length},()=>[id,'target']):[]);
  }
  const err=id=>cases.find(c=>c.workflow===id).attempts[0].error;
  assert.match(err('outside'),/ratio 0\.000/);
  assert.match(err('partial-strict'),/ratio 0\.500/);
  assert.match(err('focus-moved'),/focus moved/);
  assert.match(err('timeout'),/timed out/);
}
