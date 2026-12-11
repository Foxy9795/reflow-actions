import test from 'node:test';
import assert from 'node:assert/strict';
import {execFile} from 'node:child_process';
import {once} from 'node:events';
import {mkdtemp, rm, writeFile} from 'node:fs/promises';
import {createServer} from 'node:http';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {promisify} from 'node:util';

const run = promisify(execFile);
const cli = fileURLToPath(new URL('../bin/reflow-actions.mjs', import.meta.url));
const actionPage = '<!doctype html><button id="go">Run</button><section id="wrap"></section><script>(' +
  function fixture() {
    const {pathname} = location;
    const mode = pathname.slice(1);
    const wrap = document.querySelector('#wrap');
    const target = document.createElement('p');
    target.dataset.testid = 'receipt';
    target.textContent = mode.startsWith('stale') ? 'Receipt ready' : 'Pending';
    wrap.append(target);
    switch (mode) {
      case 'self': target.style.opacity = '0'; break;
      case 'ancestor': wrap.style.opacity = '0'; break;
      case 'partial': wrap.style.opacity = '.4'; break;
      case 'visibility-hidden': target.style.visibility = 'hidden'; break;
      case 'contents': wrap.style.cssText = 'display:contents;opacity:0'; break;
      case 'slot': {
        const root = wrap.attachShadow({mode:'open'});
        root.innerHTML = '<section style="opacity:0"><slot></slot></section>';
        break;
      }
      case 'shadow-host': {
        wrap.style.opacity = '0';
        wrap.attachShadow({mode:'open'}).append(target);
        break;
      }
      case 'modal':
      case 'popover': {
        wrap.style.opacity = '0';
        const top = document.createElement(mode === 'modal' ? 'dialog' : 'div');
        if (mode === 'popover') top.popover = 'manual';
        wrap.append(top);
        top.append(target);
        break;
      }
      case 'transition':
        target.style.cssText = 'opacity:0;transition:opacity .15s linear';
        break;
      case 'stale-transparent':
      case 'initial-no-text':
        target.style.opacity = '0';
        break;
    }
    document.querySelector('#go').onclick = () => {
      target.textContent = 'Receipt   ready';
      if (mode === 'modal') target.parentElement.showModal();
      if (mode === 'popover') target.parentElement.showPopover();
      if (mode === 'stale-transparent' || mode === 'initial-no-text') target.style.opacity = '1';
      if (mode === 'transition') {
        setTimeout(async () => {
          await fetch('/reveal', {method:'POST'});
          target.style.opacity = '1';
        }, 450);
      }
    };
  }.toString() + ')();</script>';

function workflow(mode, {id = mode, text = true, guard = text} = {}) {
  return {id, path:'/'+mode, modes:['keyboard','pointer'], ready:'#go',
    routes:[{id:'activate',steps:[{target:{role:'button',name:'Run'}}]}],
    outcomes:[{target:{testId:'receipt'}, ...(text ? {text:'Receipt ready'} : {}),
      requireInitialMismatch:guard}]};
}

test('sequential CLI outcomes reject zero opacity without blocking rendered controls', async () => {
  let reveals = 0;
  const server = createServer((request,response) => {
    if (request.url === '/reveal' && request.method === 'POST') {
      reveals++;
      return response.writeHead(204).end();
    }
    response.writeHead(200,{'content-type':'text/html; charset=utf-8'}).end(actionPage);
  });
  const folder = await mkdtemp(join(tmpdir(),'reflow-outcome-opacity-'));
  try {
    server.listen(0,'127.0.0.1');
    await once(server,'listening');
    const file = join(folder,'contract.json');
    async function check(workflows, expected) {
      await writeFile(file, JSON.stringify({
        version:1, timeoutMs:1250, viewports:[{id:'phone',width:320,height:640}], workflows
      }));
      const args = [cli,'check',file,'--base-url','http://127.0.0.1:' + server.address().port,
        '--format','json'];
      if (process.env.REFLOW_TEST_BROWSER) args.push('--browser',process.env.REFLOW_TEST_BROWSER);
      const value = await run(process.execPath,args,{timeout:50_000}).catch(error => {
        if (error.signal || !error.stdout) throw error;
        return {code:error.code,stdout:error.stdout};
      });
      const report = JSON.parse(value.stdout);
      assert.equal(value.code ?? 0, expected);
      assert.equal(report.results.length, 2 * workflows.length);
      return Object.fromEntries(report.results.map(result => [result.workflow+'/'+result.mode,result]));
    }
    const pass = ['opaque','partial','contents','modal','popover','transition','stale-transparent'];
    const fail = ['self','ancestor','visibility-hidden','slot','shadow-host'];
    const results = await check([
      ...pass.map(id => workflow(id)), ...fail.map(id => workflow(id)),
      workflow('ancestor',{id:'no-text',text:false}), workflow('initial-no-text',{text:false,guard:true})
    ], 1);
    for (const mode of ['keyboard','pointer']) {
      for (const id of [...pass,'initial-no-text']) assert.equal(results[id+'/'+mode].status,'passed',id+'/'+mode);
      for (const id of [...fail,'no-text']) {
        const result = results[id+'/'+mode];
        assert.equal(result.status,'failed',id+'/'+mode);
        assert.equal(result.attempts[0].steps[0].passed,true);
        assert.match(result.attempts[0].error,/^expected visible exact outcome text|^outcome did not become visible/);
      }
    }
    assert.equal(reveals,2,'both actual CLI action paths waited past the fully transparent first frame');
    const stale = await check([workflow('stale-visible')],2);
    for (const result of Object.values(stale)) {
      assert.equal(result.status,'error');
      assert.equal(result.attempts[0].steps.length,0);
      assert.match(result.attempts[0].error,/already matched before actions/);
    }
  } finally {
    await new Promise(resolve=>server.close(resolve));
    await rm(folder,{recursive:true,force:true});
  }
});
