import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {validate} from '../src/contract.mjs';
import {parseBaseUrl} from '../src/runner.mjs';

const sample = JSON.parse(readFileSync(new URL('../examples/receipt.json', import.meta.url)));
test('accepts the receipt example', () => assert.deepEqual(validate(sample), sample));
for (const [name, mutation, error] of [
  ['duplicate viewports', cfg => cfg.viewports.push(cfg.viewports[0]), /duplicate/],
  ['unknown option', cfg => cfg.workflows[0].keys = true, /unknown key/],
  ['absolute workflow URL', cfg => cfg.workflows[0].path = 'https://example.com', /origin-relative/],
  ['protocol-relative URL', cfg => cfg.workflows[0].path = '//example.com', /origin-relative/],
  ['backslash URL', cfg => cfg.workflows[0].path = '/'+String.fromCharCode(92)+'example.com', /origin-relative/],
  ['non-boolean outcome precondition', cfg => cfg.workflows[0].outcomes[0].requireInitialMismatch = 'true', /requireInitialMismatch.*boolean/],
  ['null modes', cfg => cfg.workflows[0].modes = null, /modes.*expected between/],
  ['empty route', cfg => cfg.workflows[0].routes[0].steps = [], /expected between/],
  ['incorrect option', cfg => cfg.workflows[0].routes[0].steps[0].key = 'Escape', /expected Enter/],
  ['ambiguous locator', cfg => cfg.workflows[0].ready = {role:'heading',label:'name'}, /use CSS/],
  ['invalid viewport', cfg => cfg.viewports[0].width = -5, /positive/]
]) test('rejects ' + name, () => {
  const config = structuredClone(sample); mutation(config);
  assert.throws(() => validate(config), error);
});
test('base URL accepts only credential-free HTTP(S) origins', () => {
  assert.equal(parseBaseUrl('http://127.0.0.1:3117'), 'http://127.0.0.1:3117');
  for (const url of ['https://a:b@example.com','file:///etc','http://localhost/path','http://localhost/?foo=2']) {
    assert.throws(() => parseBaseUrl(url), /HTTP/);
  }
});
