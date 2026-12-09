import test, {before,after} from 'node:test';
import assert from 'node:assert/strict';
import {readFile, mkdtemp, writeFile, rm} from 'node:fs/promises';
import {execFile} from 'node:child_process';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {viewportHandler, checkKeyboardViewport} from './viewport-fixture.mjs';
const viewportEvents = [];

let project, server, base, contract;
const cli = fileURLToPath(new URL('../bin/reflow-actions.mjs', import.meta.url));
before(async () => {
  project = await mkdtemp(join(tmpdir(),'reflow-actions-test-'));
  const body = await readFile(new URL('../examples/receipt/index.html', import.meta.url));
  contract = JSON.parse(await readFile(new URL('../examples/receipt.json', import.meta.url), 'utf8'));
  contract.timeoutMs = 700;
  contract.tabLimit = 10;
  server = createServer((request,response) => {
    if (viewportHandler(viewportEvents, request, response)) return;
    if (request.url.startsWith('/absent')) return response.writeHead(404).end('absent');
    response.writeHead(200, {'content-type':'text/html; charset=utf-8'}).end(body);
  }).listen(0,'127.0.0.1');
  await once(server,'listening');
  base = `http://127.0.0.1:${server.address().port}`;
});
after(async () => { if (server) await new Promise(resolve=>server.close(resolve)); if (project) await rm(project,{recursive:true,force:true}); });
async function check(mode, format='json', options={}) {
  const name = join(project, mode + '.json');
  const cfg = structuredClone(contract);
  cfg.workflows[0].path = mode === 'absent' ? '/absent' : '/?mode='+mode;
  if (options.requireInitialMismatch !== undefined) cfg.workflows[0].outcomes[0].requireInitialMismatch = options.requireInitialMismatch;
  await writeFile(name,JSON.stringify(cfg));
  const browser = process.env.REFLOW_TEST_BROWSER;
  return new Promise(resolve => {
    execFile(process.execPath,[cli,'check',name,'--base-url',base,'--format',format,...(browser?['--browser',browser]:[])],
      {timeout:60000}, (err,stdout,stderr) => resolve({code:err?.code ?? 0,stdout,stderr}));
  });
}
test('direct desktop and More menu narrow each pass in pointer and real Tab mode', async () => {
  const result = await check('menu');
  assert.equal(result.code,0,result.stderr);
  const cases = JSON.parse(result.stdout).results;
  assert.deepEqual(cases.map(x=>x.route),['direct','direct','more-menu','more-menu']);
  assert.ok(cases[3].attempts[1].steps.every(s=>Number.isInteger(s.tabs)));
  assert.equal(cases[2].attempts[0].status,'failed');
});
test('missing narrow action fails the CLI without failing desktop', async () => {
  const result = await check('missing');
  assert.equal(result.code,1,result.stderr);
  assert.deepEqual(JSON.parse(result.stdout).results.map(x=>x.status),['passed','passed','failed','failed']);
});
test('pointer success does not hide a keyboard-only regression', async () => {
  const result = await check('keyboard');
  assert.equal(result.code,1,result.stderr);
  assert.deepEqual(JSON.parse(result.stdout).results.map(x=>x.status),['passed','failed','passed','failed']);
});
test('visible click with wrong outcome fails and creates JUnit failures',async () => {
  const result = await check('wrong-outcome','junit');
  assert.equal(result.code,1,result.stderr);
  assert.match(result.stdout, /tests="4" failures="4" errors="0"/);
  assert.match(result.stdout,/exact outcome text/);
});
test('hidden descendant text does not satisfy the visible result', async () => {
  const result = await check('hidden-outcome');
  assert.equal(result.code,1,result.stderr);
  const cases = JSON.parse(result.stdout).results;
  assert.deepEqual(cases.map(x=>x.status),['failed','failed','failed','failed']);
  assert.ok(cases.every(x=>x.attempts.some(r=>r.error.includes('exact outcome text'))));
});
test('visible text still passes when the outcome contains hidden diagnostics', async () => {
  const result = await check('visible-plus-hidden');
  assert.equal(result.code,0,result.stderr);
  assert.deepEqual(JSON.parse(result.stdout).results.map(x=>x.status),['passed','passed','passed','passed']);
});
test('a site outage produces exit 2 and JUnit errors, not false regression failures',async () => {
  const result = await check('absent','junit');
  assert.equal(result.code,2,result.stderr);
  assert.match(result.stdout,/tests="4" failures="0" errors="4"/);
  assert.match(result.stdout,/HTTP 404/);
});
test('optional overflow ceiling fails otherwise working workflow',async () => {
  const result = await check('overflow');
  assert.equal(result.code,1,result.stderr);
  assert.match(result.stdout,/overflows horizontally/);
});

test('legacy outcome can pass even when a narrow action is a no-op behind a stale result', async () => {
  const result = await check('stale-outcome');
  assert.equal(result.code,0,result.stderr);
  assert.deepEqual(JSON.parse(result.stdout).results.map(x=>x.status),['passed','passed','passed','passed']);
});

test('outcome precondition flags stale narrow success before any actions', async () => {
  const result = await check('stale-outcome', 'json', {requireInitialMismatch:true});
  assert.equal(result.code,2,result.stderr);
  const cases = JSON.parse(result.stdout).results;
  assert.deepEqual(cases.map(x=>x.status),['passed','passed','error','error']);
  for (const entry of cases.slice(2)) {
    assert.equal(entry.attempts.length,1);
    assert.deepEqual(entry.attempts[0].steps,[]);
    assert.match(entry.attempts[0].error,/outcome 1 already matched before actions/);
  }
});
test('outcome precondition accepts a real action via direct and alternate routes', async () => {
  const result = await check('menu', 'json', {requireInitialMismatch:true});
  assert.equal(result.code,0,result.stderr);
  assert.deepEqual(JSON.parse(result.stdout).results.map(x=>x.route),['direct','direct','more-menu','more-menu']);
});

test('keyboard viewport opt-in measures clipping, focus, and timeouts before any activation', async () => {
  await checkKeyboardViewport({cli, project, base, events: viewportEvents});
});
