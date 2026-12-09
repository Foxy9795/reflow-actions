import test from 'node:test';
import assert from 'node:assert/strict';
import {cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';

test('CLI bootstraps with an unavailable browser runtime', t => {
  const checkout = mkdtempSync(join(tmpdir(), 'reflow-bootstrap-'));
  t.after(() => rmSync(checkout, {recursive: true, force: true}));
  for (const file of ['bin', 'src', 'examples']) {
    cpSync(new URL('../' + file, import.meta.url), join(checkout, file), {recursive: true});
  }
  // Node walks ancestor node_modules directories when TMPDIR is inside a checkout.
  // Shadow any ancestor Playwright with a local package whose entrypoint is absent,
  // so both the lazy-load assertion and the setup error exercise real resolution.
  const blocked = join(checkout, 'node_modules', 'playwright');
  mkdirSync(blocked, {recursive: true});
  writeFileSync(join(blocked, 'package.json'), JSON.stringify({
    name: 'playwright', exports: './unavailable.mjs'
  }));
  const invoke = (...args) => spawnSync(process.execPath, ['bin/reflow-actions.mjs', ...args], {
    cwd: checkout, encoding: 'utf8', timeout: 5000
  });

  const help = invoke('--help');
  assert.equal(help.status, 0, help.stderr);
  assert.match(help.stdout, /reflow-actions validate CONTRACT/);
  const good = invoke('validate', 'examples/receipt.json');
  assert.equal(good.status, 0, good.stderr);
  assert.match(good.stdout, /Contract is valid/);

  writeFileSync(join(checkout, 'invalid.json'), '{}');
  const bad = invoke('validate', 'invalid.json');
  assert.equal(bad.status, 2, bad.stderr);
  assert.match(bad.stderr, /reflow-actions:.*version: expected 1/);
  assert.equal(bad.stdout, '');

  const check = invoke('check', 'examples/receipt.json', '--base-url', 'http://127.0.0.1:3117');
  assert.equal(check.status, 2, check.stderr);
  assert.match(check.stderr, /^reflow-actions: Browser runtime unavailable.*npm ci/m);
  assert.equal(check.stdout, '');
});
