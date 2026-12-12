import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {performance} from 'node:perf_hooks';
import {run} from '../src/runner.mjs';

const actionPage = '<!doctype html><body data-testid="body-outcome">' +
  '<button id="go">Run</button><div id="outcomes"></div><script>(' +
  function fixture() {
    const mode = new URLSearchParams(location.search).get('mode');
    const container = document.getElementById('outcomes');
    function add(id, hidden = false, parent = container) {
      const element = document.createElement('div');
      element.dataset.testid = id;
      element.textContent = id;
      element.hidden = hidden;
      parent.append(element);
      return element;
    }
    if (mode === 'preloaded') add('first');
    document.getElementById('go').onclick = () => {
      if (mode === 'exclusive') {
        const a = add('first'), b = add('second',true);
        let phase = false;
        setInterval(() => { a.hidden = b.hidden = true; phase = !phase; (phase ? b : a).hidden = false; },125);
      } else if (mode === 'hidden') {
        add('first');
        const wrapper = document.createElement('section');
        wrapper.hidden = true;
        container.append(wrapper);
        add('second',false,wrapper);
      } else if (mode === 'all-then') {
        add('first');
        add('second',true);
        setTimeout(() => { container.lastElementChild.hidden = false; },125);
      } else if (mode === 'shadow') {
        add('first');
        const wrapper = document.createElement('section');
        container.append(wrapper);
        add('d" quote >> [x]',false,wrapper.attachShadow({mode:'open'}));
      } else if (mode === 'duplicate') {
        add('first',true);
        add('first');
        add('first');
        add('second');
      } else if (mode === 'frame') {
        add('first');
        const frame = document.createElement('iframe');
        frame.srcdoc = '<div data-testid="second">inside separate frame</div>';
        container.append(frame);
      } else if (mode === 'body') {
        add('first');
      } else if (mode === 'budget') {
        for (let i=0;i<29;i++) add('p'+i);
      }
    };
  }.toString() + ')();</script></body>';

const target = testId => ({testId});
const workflow = (id, path, outcomeMode, ids = ['first','second']) => ({
  id, path:'/?mode='+path, ready:'#go',
  routes:[{id:'activate',steps:[{target:'#go'}]}],
  outcomes:ids.map(id=>({target:target(id)})),
  ...(outcomeMode === undefined ? {} : {outcomeMode}),
});
const viewport = {id:'narrow',width:320,height:568};
function runContract(origin, timeoutMs, workflows) {
  return run({version:1, timeoutMs, viewports:[viewport], workflows},
    {baseUrl:origin,browserPath:process.env.REFLOW_TEST_BROWSER});
}
async function localPage(call, html = actionPage) {
  const server = createServer((_,res) => res.writeHead(200,{'content-type':'text/html'}).end(html));
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  try { return await call('http://127.0.0.1:' + server.address().port); }
  finally { await new Promise(resolve=>server.close(resolve)); }
}
test('native grouped observation rejects both exclusive orders and preserves legacy sequential milestones', async () => {
  await localPage(async origin => {
    const expected = {
      'stock-first':'passed', 'stock-second':'passed', 'explicit-sequential':'passed',
      'exclusive-first':'failed', 'exclusive-second':'failed', 'joint-eventual':'passed',
      'joint-existential':'passed', 'hidden-descendant':'failed', 'open-shadow':'passed',
      'no-iframe':'failed', 'not-body-itself':'failed',
    };
    const {results,browserVersion} = await runContract(origin,900,[
      workflow('stock-first','exclusive'),
      workflow('stock-second','exclusive',undefined,['second','first']),
      workflow('explicit-sequential','exclusive','sequential'),
      workflow('exclusive-first','exclusive','co-visible'),
      workflow('exclusive-second','exclusive','co-visible',['second','first']),
      workflow('joint-eventual','all-then','co-visible'),
      workflow('joint-existential','duplicate','co-visible'),
      workflow('hidden-descendant','hidden','co-visible'),
      workflow('open-shadow','shadow','co-visible',['first','d" quote >> [x]']),
      workflow('no-iframe','frame','co-visible'),
      workflow('not-body-itself','body','co-visible',['first','body-outcome']),
    ]);
    assert.deepEqual(Object.fromEntries(results.map(r=>[r.workflow,r.status])),expected);
    for (const r of results.filter(r=>r.status==='failed')) {
      assert.equal(r.attempts[0].ready,true);
      assert.match(r.attempts[0].error,/co-visible outcomes did not appear together within 900ms/);
    }
    console.log('Native browser',browserVersion,'verified',results.length,'workflow controls.');
  });
});

test('30 co-visible clauses share the group deadline and identify a ready workflow failure', async () => {
  await localPage(async origin => {
    const start = performance.now();
    const {results:[result]} = await runContract(origin,400,
      [workflow('shared-budget','budget','co-visible',Array.from({length:30},(_,i)=>'p'+i))]);
    assert.equal(result.status,'failed');
    assert.equal(result.attempts[0].ready,true);
    assert.match(result.attempts[0].error,/together within 400ms/);
    // This includes browser launch/navigation/click/cleanup, so retain
    // generous headroom while catching 30 times the 400 ms group deadline.
    assert.ok(performance.now()-start<10500,'group unexpectedly spent per-clause timeouts');
  });
});

test('RC mismatch guard runs before real pointer and Tab steps in co-visible mode', async () => {
  await localPage(async origin => {
    function guarded(id,path,mode) {
      const w=workflow(id,path,mode);
      w.modes=['pointer','keyboard'];
      w.outcomes[0].requireInitialMismatch=true;
      return w;
    }
    const {results}=await runContract(origin,900,[
      guarded('stale','preloaded','co-visible'),
      guarded('exclusive-sequential','exclusive','sequential'),
      guarded('exclusive-joint','exclusive','co-visible'),
      guarded('joint','all-then','co-visible'),
    ]);
    assert.deepEqual(results.map(r=>r.status),['error','error','passed','passed','failed','failed','passed','passed']);
    for(const r of results.slice(0,2)) {
      assert.deepEqual(r.attempts[0].steps,[]);
      assert.match(r.attempts[0].error,/already matched before actions/);
    }
    for(const r of results.slice(2)) assert.equal(r.attempts[0].steps[0].passed,true);
  });
});

test('keyboard activation rejects controls disabled during Tab or viewport observation', async () => {
  const actionPage = '<!doctype html><body><h1>Ready</h1>' +
    '<div id="go" role="button" tabindex="0" aria-disabled="false">Run</div>' +
    '<p id="result" hidden>Complete</p><script>(' +
    function fixture() {
      const mode = new URLSearchParams(location.search).get('mode');
      const action = document.getElementById('go');
      const result = document.getElementById('result');
      const disable = () => action.setAttribute('aria-disabled', 'true');
      if (mode === 'initially-disabled') disable();
      if (mode === 'on-focus') action.addEventListener('focus', disable, {once: true});
      if (mode === 'during-viewport') {
        const NativeIntersectionObserver = window.IntersectionObserver;
        // Keep the real intersection sample; disable before delivering it to the runner.
        window.IntersectionObserver = class extends NativeIntersectionObserver {
          constructor(callback, options) {
            super((entries, observer) => { disable(); callback(entries, observer); }, options);
          }
        };
      }
      // Deliberately reveal success if Reflow mistakenly dispatches to a disabled custom control.
      action.addEventListener('keydown', event => {
        if (event.key === (mode === 'enabled-space' ? ' ' : 'Enter')) result.hidden = false;
      });
    }.toString() + ')();</script></body>';
  await localPage(async origin => {
    const cases = [
      ['on-focus', false], ['during-viewport', true],
      ['enabled', false], ['enabled-viewport', true], ['enabled-space', false], ['initially-disabled', false],
    ];
    const {results} = await runContract(origin, 900, cases.map(([id, checkViewport]) => ({
      id, path: '/?mode=' + id, ready: 'h1', modes: ['keyboard'],
      routes: [{id: 'activate', steps: [{
        target: '#go', ...(id === 'enabled-space' ? {key: 'Space'} : {}),
        ...(checkViewport ? {keyboardMinViewportRatio: 0.9} : {}),
      }]}],
      outcomes: [{target: '#result', text: 'Complete', requireInitialMismatch: true}],
    })));
    assert.deepEqual(results.map(row => row.status), ['failed', 'failed', 'passed', 'passed', 'passed', 'failed']);
    for (const row of results.slice(0, 2)) {
      assert.match(row.attempts[0].error, /became disabled before keyboard activation; key was not pressed/);
      assert.equal(row.attempts[0].steps[0].passed, false);
    }
    for (const row of results.slice(2, 5)) {
      assert.equal(row.attempts[0].steps[0].tabs, 1);
      assert.equal(row.attempts[0].steps[0].passed, true);
    }
    assert.match(results[5].attempts[0].error, /^target is disabled$/);
  }, actionPage);
});
