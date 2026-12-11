import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {validate} from '../src/contract.mjs';
import {run} from '../src/runner.mjs';

const page = `<!doctype html><html><body><header id="region">
<button id="toggle" aria-expanded="false">Menu</button>
<div id="menu" hidden><button id="first">First</button><button id="last">Last</button></div>
</header><button id="background">Background</button><div id="keys"></div>
<div class="invisible" hidden>Hidden</div><div class="duplicate">One</div><div class="duplicate">Two</div>
<script>
const mode = new URLSearchParams(location.search).get('mode');
const toggle = document.getElementById('toggle'), menu = document.getElementById('menu');
const first = document.getElementById('first'), last = document.getElementById('last');
const keys = document.getElementById('keys');
toggle.onclick = () => {menu.hidden = false; toggle.setAttribute('aria-expanded','true');};
document.addEventListener('keydown', e => {
  if (menu.hidden) return;
  if (e.key === 'Tab' && e.target === last) {
    keys.textContent = (Number(keys.textContent) + 1).toString();
    if (mode === 'wrap' && !e.shiftKey) { e.preventDefault(); first.focus(); }
  }
  if (e.key === 'Escape') {
    menu.hidden = true;
    toggle.setAttribute('aria-expanded','false');
    if (mode !== 'no-return') toggle.focus();
  }
});
</script></body></html>`;
const press = (key, predicate, selector, source='#last') =>
  ({target:source, press:key, expectFocus:{[predicate]:selector}});
const open = {target:'#toggle'};
const focus = press('Tab','within','#region');
const flow = (id, mode, step=focus, outcomes=[{target:'#toggle[aria-expanded=true]',requireInitialMismatch:true}]) =>
  ({id, path:'/?mode='+mode, ready:'#toggle', modes:['keyboard'],
    routes:[{id:'primary',steps:[open,step]}], outcomes});
const contract = workflows => ({version:1, timeoutMs:800, tabLimit:10,
  viewports:[{id:'mobile',width:390,height:844}],workflows});

test('raw keyboard schema inputs enforce explicit keyboard-only workflow and disjoint step shapes', () => {
  for (const key of ['Tab','Shift+Tab','Escape']) for (const predicate of ['target','within']) {
    assert.doesNotThrow(() => validate(contract([flow('valid','wrap',press(key,predicate,{testId:'a'}))])));
  }
  const cases = [
    w => delete w.modes,
    w => w.modes = ['pointer','keyboard'],
    w => w.modes = ['pointer'],
    w => w.routes[0].steps[1].key = 'Enter',
    w => w.routes[0].steps[1].keyboardMinViewportRatio = 1,
    w => w.routes[0].steps[1].press = 'Control+a',
    w => w.routes[0].steps[1].press = 'Enter',
    w => w.routes[0].steps[1].expectFocus.target = '#first',
    w => w.routes[0].steps[1].expectFocus = {},
    w => delete w.routes[0].steps[1].expectFocus,
    w => delete w.routes[0].steps[1].press,
    w => delete w.routes[0].steps[1].target,
    w => w.routes[0].steps[1].expectFocus = {target:' '},
    w => w.routes[0].steps[1].expectFocus = {within:'#region',ignore:true},
    w => {w.routes.unshift({id:'legacy',steps:[open]}); delete w.modes;},
  ];
  for (let i=0; i<cases.length; i++) {
    const w = flow('bad','wrap',structuredClone(focus));
    cases[i](w);
    assert.throws(() => validate(contract([w])), /workflows\[0\].routes/, 'invalid case '+i);
  }
});

test('Chromium sends one raw key, checks exact or region focus, and retains failed steps', async () => {
  const server = createServer((_, res) => res.writeHead(200, {'content-type':'text/html'}).end(page));
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  try {
    const closed = [{target:'#toggle[aria-expanded=false]'}];
    const fallback = flow('fresh-fallback','wrap');
    fallback.routes[0].steps[1] = press('Tab','target','#last');
    fallback.routes.push({id:'fresh',steps:[open,focus]});
    fallback.outcomes.push({target:'#keys',text:'1'});
    const paths = [
      flow('escape-rejects','no-return',press('Escape','target','#toggle','#first'),closed),
      flow('escape-restores','wrap',press('Escape','target','#toggle','#first'),closed),
      flow('raw-tab-escape','escape'),
      flow('wrap-stays','wrap',focus,[{target:'#toggle[aria-expanded=true]'},{target:'#keys',text:'1'}]),
      flow('exact-is-not-within','wrap',press('Tab','target','#last')),
      flow('exact-lands','wrap',press('Tab','target','#first')),
      flow('shift-tab','wrap',press('Shift+Tab','target','#first')),
      flow('absent','wrap',press('Tab','target','#absent')),
      flow('hidden','wrap',press('Tab','target','.invisible')),
      flow('ambiguous','wrap',press('Tab','within','.duplicate')),
      fallback
    ];
    const {results} = await run(contract(paths), {baseUrl:'http://127.0.0.1:'+server.address().port,
      browserPath:process.env.REFLOW_TEST_BROWSER});
    assert.deepEqual(results.map(r=>[r.workflow,r.status]),[
      ['escape-rejects','failed'],['escape-restores','passed'],['raw-tab-escape','failed'],
      ['wrap-stays','passed'],['exact-is-not-within','failed'],['exact-lands','passed'],
      ['shift-tab','passed'],['absent','failed'],['hidden','failed'],['ambiguous','failed'],
      ['fresh-fallback','passed'],
    ]);
    const result = id => results.find(r=>r.workflow===id);
    const failure = result('raw-tab-escape').attempts[0];
    assert.match(failure.error,/after Tab, focus did not land within/);
    assert.deepEqual(failure.steps[0],{target:'#toggle',passed:true,tabs:1});
    assert.deepEqual(failure.steps[1],{...focus,passed:false,tabs:2});
    assert.match(result('ambiguous').attempts[0].error,/focus region; found 2/);
    assert.match(result('hidden').attempts[0].error,/focus target; found 0/);
    assert.deepEqual(result('fresh-fallback').attempts.map(r=>r.status),['failed','passed']);
    assert.equal(result('fresh-fallback').route,'fresh');
  } finally {
    await new Promise(resolve=>server.close(resolve));
  }
});
