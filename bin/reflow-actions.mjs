#!/usr/bin/env node
import {readFile, writeFile} from 'node:fs/promises';
import {parseArgs} from 'node:util';
import {validate} from '../src/contract.mjs';

const usage = `Usage:
  reflow-actions validate CONTRACT
  reflow-actions check CONTRACT --base-url ORIGIN [--browser PATH] [--storage-state FILE]
                       [--format text|json|junit] [--output FILE]

Exit codes: 0 passed, 1 workflow failed, 2 setup/readiness error.`;
const xml = value => String(value).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '').replace(/[&<>"']/g,
  char => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;'}[char]));
const viewportLabel = result => result.viewportTransition ?
  result.viewport.id + ' → ' + result.viewportTransition.to.id : result.viewport.id;
function formatReport(report, format) {
  if (format === 'json') return JSON.stringify(report, null, 2);
  if (format === 'junit') {
    const cases = report.results.map(result => {
      const problem = result.status === 'passed' ? '' : `<${result.status === 'error' ? 'error' : 'failure'}>${xml(result.attempts.map(attempt => attempt.route + ': ' + attempt.error).join('\n'))}</${result.status === 'error' ? 'error' : 'failure'}>`;
      return `  <testcase classname="${xml(result.workflow)}" name="${xml(viewportLabel(result) + ' / ' + result.mode)}">${problem}</testcase>`;
    });
    return `<?xml version="1.0" encoding="UTF-8"?>\n<testsuite name="Reflow Actions" tests="${cases.length}" failures="${report.results.filter(x => x.status === 'failed').length}" errors="${report.results.filter(x => x.status === 'error').length}">\n${cases.join('\n')}\n</testsuite>`;
  }
  return report.results.map(result => {
    const {width,height} = result.viewport;
    const to = result.viewportTransition?.to;
    const dimensions = to ? `${width}×${height} → ${to.width}×${to.height}` : `${width}×${height}`;
    const details = result.status === 'passed' ? `via ${result.route}` :
      result.attempts.map(attempt => `${attempt.route}: ${attempt.error?.split('\n')[0]}`).join('; ');
    return `${result.status.toUpperCase()} ${result.workflow} / ${viewportLabel(result)} (${dimensions}) / ${result.mode}: ${details}`;
  }).join('\n');
}
try {
  const {positionals, values} = parseArgs({allowPositionals: true, options: {
    'base-url': {type: 'string'}, browser: {type: 'string'}, 'storage-state': {type: 'string'},
    format: {type: 'string', default: 'text'}, output: {type: 'string'},
    help: {type: 'boolean', short: 'h'}
  }});
  const [command, file] = positionals;
  if (values.help || positionals.length === 0) console.log(usage);
  else {
    if (positionals.length !== 2 || !['check', 'validate'].includes(command)) throw new Error(usage);
    const contract = validate(JSON.parse(await readFile(file, 'utf-8')));
    if (command === 'validate') console.log('Contract is valid.');
    else {
      if (!values['base-url']) throw new Error('--base-url is required');
      if (!['text', 'json', 'junit'].includes(values.format)) throw new Error('unsupported --format');
      const {run} = await import('../src/runner.mjs').catch(error => {
        if (error.code === 'ERR_MODULE_NOT_FOUND') {
          throw new Error('Browser runtime unavailable. Run npm ci in this checkout, or reinstall the packaged CLI.', {cause: error});
        }
        throw error;
      });
      const report = await run(contract, {baseUrl: values['base-url'], browserPath: values.browser, storageState: values['storage-state']});
      const output = formatReport(report, values.format) + '\n';
      if (values.output) await writeFile(values.output, output);
      else process.stdout.write(output);
      process.exitCode = report.results.some(result => result.status === 'error') ? 2 :
        report.results.some(result => result.status === 'failed') ? 1 : 0;
    }
  }
} catch (error) {
  console.error('reflow-actions: ' + error.message);
  process.exitCode = 2;
}
