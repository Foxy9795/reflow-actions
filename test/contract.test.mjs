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

const visibilityOutcomes = [{target:{testId:'receipt'}},{target:{testId:'confirmation'}}];
test('co-visible and sequential modes can coexist without changing contract version', () => {
  const cfg = structuredClone(sample);
  cfg.workflows[0].outcomeMode = 'sequential';
  cfg.workflows.push({...structuredClone(cfg.workflows[0]),id:'together',
    outcomeMode:'co-visible',outcomes:visibilityOutcomes});
  assert.deepEqual(validate(cfg),cfg);
});
for (const [name, mutate, error] of [
  ['unknown mode', w => w.outcomeMode = 'parallel', /expected sequential or co-visible/],
  ['null mode', w => w.outcomeMode = null, /expected sequential or co-visible/],
  ['CSS outcome', w => w.outcomes[0].target = '.receipt', /co-visible outcomes require/],
  ['role outcome', w => w.outcomes[0].target = {role:'alert',name:'Notice'}, /co-visible outcomes require/],
  ['label outcome', w => w.outcomes[0].target = {label:'Status'}, /co-visible outcomes require/],
  ['text outcome', w => w.outcomes[0].text = 'Exact', /visibility-only/],
  ['duplicate test ID', w => w.outcomes[1].target.testId = 'receipt', /duplicate entry/],
  ['empty group', w => w.outcomes = [], /expected between/],
  ['too many outcomes', w => w.outcomes = Array.from({length:31}, (_,i) => ({target:{testId:'t'+i}})), /expected between/],
]) test('co-visible rejects ' + name, () => {
  const cfg = structuredClone(sample);
  const workflow = cfg.workflows[0];
  workflow.outcomeMode = 'co-visible';
  workflow.outcomes = structuredClone(visibilityOutcomes);
  mutate(workflow);
  assert.throws(() => validate(cfg),error);
});

test('RC initial-mismatch spelling stays canonical, including grouped visibility', () => {
  const cfg=structuredClone(sample);
  const w=cfg.workflows[0];
  w.outcomeMode='co-visible';
  w.outcomes=[{target:{testId:'one'},requireInitialMismatch:true},
    {target:{testId:'two'},requireInitialMismatch:false}];
  assert.deepEqual(validate(cfg),cfg);
  w.outcomes[1].target.testId='one';
  assert.throws(()=>validate(cfg),/duplicate entry/);
  w.outcomes[1].target.testId='two';
  w.outcomes[1].mustBeAbsentBeforeSteps=true;
  assert.throws(()=>validate(cfg),/unknown key/);
});
