import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {mkdtemp, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawn} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {validate} from '../src/contract.mjs';

const viewports = [{id:'narrow',width:390,height:700}, {id:'wide',width:1280,height:800}];
const viewportTransition = {from:'narrow',to:'wide',afterStep:1};
function contract({transition = viewportTransition, path = '/good'} = {}) {
  return {version:1, timeoutMs:700, viewports:structuredClone(viewports), workflows:[{
    id:'filter', path, ready:'#filter', modes:['pointer','keyboard'],
    routes:[{id:'filter-reset',steps:[{target:'#filter'},{target:'#reset'}]}],
    outcomes:[{target:'#status', text:'Restored in the same page', requireInitialMismatch:true}],
    noHorizontalOverflow:true,
    ...(transition === null ? {} : {viewportTransition:structuredClone(transition)})
  }]};
}
test('validates the transition and its boundary in every route', () => {
  assert.doesNotThrow(() => validate(contract()));
  assert.doesNotThrow(() => validate(contract({transition:null})));
  for (const transition of [
    {from:'bad',to:'wide',afterStep:1},
    {from:'narrow',to:'narrow',afterStep:1},
    {from:'narrow',to:'wide',afterStep:0},
    {from:'narrow',to:'wide',afterStep:1.5},
    {from:'narrow',to:'wide',afterStep:2},
    {from:'narrow',to:'wide',afterStep:1,unknown:true},
    {from:'narrow',to:'wide'},
  ]) assert.throws(() => validate(contract({transition})), /viewportTransition|unknown key/);
  const same = contract();
  same.viewports[1].width = same.viewports[0].width;
  same.viewports[1].height = same.viewports[0].height;
  assert.throws(() => validate(same), /different dimensions/);
  const short = contract();
  short.workflows[0].routes.push({id:'short',steps:[{target:'#reset'}]});
  assert.throws(() => validate(short), /every route/);
});

const cli = fileURLToPath(new URL('../bin/reflow-actions.mjs', import.meta.url));
async function check(input, origin, dir, format = 'json') {
  const path = join(dir, 'contract.json');
  await writeFile(path, JSON.stringify(input));
  const browser = process.env.REFLOW_TEST_BROWSER;
  const args = [cli,'check',path,'--base-url',origin,'--format',format];
  if (browser) args.push('--browser', browser);
  const child = spawn(process.execPath,args,{stdio:['ignore','pipe','pipe']});
  let stdout = '', stderr = '';
  child.stdout.setEncoding('utf8').on('data', x => { stdout += x; });
  child.stderr.setEncoding('utf8').on('data', x => { stderr += x; });
  const [code] = await once(child,'close');
  assert.equal(stderr,'');
  return {code, output:format === 'json' ? JSON.parse(stdout) : stdout};
}
test('real browser distinguishes fresh viewports from a broken same-session resize', async () => {
  let navigations = 0;
  const fallbackLoads = [];
  const server = createServer((req,res) => {
    if (req.url === '/favicon.ico') return res.writeHead(204).end();
    const load = ++navigations;
    if (req.url === '/fallback') fallbackLoads.push(load);
    res.writeHead(200,{'content-type':'text/html'}).end(
      '<!doctype html><meta name="viewport" content="width=device-width">' +
      '<style>@media (min-width: 900px) { .broken.started-narrow.filtered #reset { display:none } }</style>' +
      '<body class="' + (req.url === '/bad' ? 'broken' : '') + '">' +
      '<button id="filter">Filter</button><button id="reset">Reset</button>' +
      '<p id="status">Initial</p><script>(' + function fixture(load, showLoad) {
        if (matchMedia('(max-width: 899px)').matches) document.body.classList.add('started-narrow');
        let selected;
        document.querySelector('#filter').onclick = () => {
          selected = load;
          document.body.classList.add('filtered');
        };
        document.querySelector('#reset').onclick = () => {
          if (selected === load) document.querySelector('#status').textContent =
            'Restored in the same page' + (showLoad ? ' / load ' + load : '');
        };
      }.toString() + ')(' + load + ',' + (req.url === '/fallback') + ')</script></body>');
  });
  const dir = await mkdtemp(join(tmpdir(),'reflow-transition-'));
  try {
    server.listen(0,'127.0.0.1');
    await once(server,'listening');
    const origin = 'http://127.0.0.1:' + server.address().port;
    const fresh = await check(contract({transition:null,path:'/bad'}),origin,dir);
    assert.equal(fresh.code,0);
    assert.equal(navigations,4);
    assert.deepEqual(fresh.output.results.map(r => r.status),['passed','passed','passed','passed']);
    assert.ok(fresh.output.results.every(r => !('viewportTransition' in r) &&
      !('viewportTransition' in r.attempts[0])));

    const broken = await check(contract({path:'/bad'}),origin,dir);
    assert.equal(broken.code,1);
    assert.equal(navigations,6);
    assert.deepEqual(broken.output.results.map(r => r.status),['failed','failed']);
    for (const result of broken.output.results) {
      assert.equal(result.viewport.id,'narrow');
      assert.deepEqual(result.viewportTransition,{to:viewports[1],afterStep:1});
      assert.deepEqual(result.attempts[0].viewportTransition,result.viewportTransition);
      assert.deepEqual(result.attempts[0].steps.map(s => s.passed),[true,false]);
      assert.match(result.attempts[0].error,/no visible target/);
    }

    const repaired = await check(contract(),origin,dir);
    assert.equal(repaired.code,0);
    assert.equal(navigations,8);
    assert.deepEqual(repaired.output.results.map(r => r.status),['passed','passed']);
    assert.equal((await check(contract(),origin,dir,'text')).output.includes('narrow → wide (390×700 → 1280×800)'),true);
    assert.match((await check(contract(),origin,dir,'junit')).output,/name="narrow → wide \/ keyboard"/);

    const beforeFallback = navigations;
    const retry = contract({path:'/fallback'});
    const workflow = retry.workflows[0];
    workflow.modes = ['pointer'];
    workflow.routes.unshift({id:'broken-first',steps:[{target:'#filter'},{target:'#missing'}]});
    // A fresh narrow page is required after the first alternative has resized and filtered.
    workflow.routes[1].steps[0].target = '.started-narrow:not(.filtered) #filter';
    workflow.outcomes[0].text += ' / load ' + (beforeFallback + 2);
    const fallback = await check(retry,origin,dir);
    assert.equal(fallback.code,0);
    assert.deepEqual(fallbackLoads,[beforeFallback + 1,beforeFallback + 2]);
    const [result] = fallback.output.results;
    assert.equal(result.route,'filter-reset');
    assert.deepEqual(result.attempts.map(a => [a.route,a.status]),[
      ['broken-first','failed'], ['filter-reset','passed']
    ]);
    assert.deepEqual(result.attempts.map(a => a.viewportTransition),[
      result.viewportTransition,result.viewportTransition
    ]);
  } finally {
    if (server.listening) await new Promise(resolve => server.close(resolve));
    await rm(dir,{recursive:true,force:true});
  }
});
