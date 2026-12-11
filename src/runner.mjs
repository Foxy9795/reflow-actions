import {chromium} from 'playwright';
import {validate} from './contract.mjs';

const locator = (page, target) => {
  if (typeof target === 'string') return page.locator('css=' + target);
  if (target.role) return page.getByRole(target.role, {name: target.name, exact: true});
  if (target.label) return page.getByLabel(target.label, {exact: true});
  return page.getByTestId(target.testId);
};
const scrub = error => String(error?.message ?? error).replace(/\x1b\[[0-9;]*m/g, '').slice(0, 1000);
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
const compact = text => text.replace(/\s+/g, ' ').trim();
async function visibleTarget(loc, timeout) {
  const end = Date.now() + timeout;
  do {
    const visible = await loc.filter({visible: true}).all();
    if (visible.length > 1) throw new Error('more than one visible target');
    if (visible.length === 1) return loc.filter({visible: true});
    await delay(40);
  } while (Date.now() < end);
  throw new Error('no visible target');
}
async function requireKeyboardViewport(loc, minimum, timeout) {
  let timer;
  const expired = () => new Error('keyboard viewport observation timed out; key was not pressed');
  const deadline = new Promise((_, reject) => { timer = setTimeout(() => reject(expired()), timeout); });
  const inspect = async () => {
    const target = await loc.elementHandle({timeout});
    try {
      const sample = await target.evaluate(el => new Promise(resolve => {
        if (!el.isConnected || !el.matches(':focus')) return resolve({focused: false});
        const observer = new IntersectionObserver(([entry]) => {
          observer.disconnect();
          const focused = el.isConnected && el.matches(':focus');
          const intersects = entry.isIntersecting && entry.intersectionRect.width > 0 &&
            entry.intersectionRect.height > 0;
          resolve({focused, ratio: intersects ? entry.intersectionRatio : 0});
        }, {root: null});
        observer.observe(el);
      }));
      const focused = sample.focused &&
        await target.evaluate(el => el.isConnected && el.matches(':focus'));
      if (!focused) throw new Error('keyboard focus moved before viewport check completed; key was not pressed');
      if (!(sample.ratio >= minimum)) {
        throw new Error(`keyboard target viewport ratio ${sample.ratio.toFixed(3)} is below ${minimum}; key was not pressed`);
      }
    } finally {
      await target.dispose();
    }
  };
  try {
    await Promise.race([inspect(), deadline]);
  } finally {
    clearTimeout(timer);
  }
}
async function keyboardStep(page, loc, key, tabLimit, minimum, timeout) {
  if (!(await loc.isEnabled())) throw new Error('target is disabled');
  for (let tabs = 0; tabs <= tabLimit; tabs++) {
    if (await loc.evaluate(el => el.matches(':focus'))) {
      if (minimum !== undefined) await requireKeyboardViewport(loc, minimum, timeout);
      await page.keyboard.press(key);
      return tabs;
    }
    if (tabs < tabLimit) await page.keyboard.press('Tab');
  }
  throw new Error(`target was not reachable within ${tabLimit} Tab presses`);
}
async function rawKeyboardStep(page, source, step, tabLimit, result) {
  const within = Object.hasOwn(step.expectFocus, 'within');
  const expected = locator(page, within ? step.expectFocus.within : step.expectFocus.target)
    .filter({visible: true});
  for (let tabs = 0; tabs <= tabLimit; tabs++) {
    const focus = await source.evaluateAll(elements => elements.map(el => el.isConnected && el.matches(':focus')));
    if (focus.length !== 1) throw new Error('keyboard source no longer matches exactly one visible target');
    if (focus[0]) {
      result.tabs = tabs;
      await page.keyboard.press(step.press);
      const match = await expected.evaluateAll((elements, selector) =>
        elements.map(el => el.isConnected && el.matches(selector)), within ? ':focus-within' : ':focus');
      if (match.length !== 1) {
        throw new Error(`after ${step.press}, expected exactly one visible focus ${within ? 'region' : 'target'}; found ${match.length}`);
      }
      if (!match[0]) throw new Error(`after ${step.press}, focus did not ${within ? 'land within the expected region' : 'land on the expected target'}`);
      return;
    }
    if (tabs < tabLimit) await page.keyboard.press('Tab');
  }
  throw new Error(`target was not reachable within ${tabLimit} Tab presses`);
}
async function outcomeMatches(loc, text) {
  if (text === undefined) return (await loc.count()) > 0;
  const candidates = await loc.evaluateAll(elements => elements.map(el => el.innerText));
  return candidates.some(candidate => typeof candidate === 'string' && compact(candidate) === compact(text));
}
async function expectOutcome(page, outcome, timeout) {
  const loc = locator(page, outcome.target).filter({visible: true});
  const end = Date.now() + timeout;
  do {
    if (await outcomeMatches(loc, outcome.text)) return;
    await delay(40);
  } while (Date.now() < end);
  throw new Error(outcome.text === undefined ? 'outcome did not become visible' : 'expected visible exact outcome text did not appear');
}
function coVisibleRoot(page, outcomes) {
  // Each observation is a single native Playwright locator query. Nested
  // has filters remain in the main document body and can see open shadows.
  // No per-target awaits: a sequence of different visible states is not a pass.
  return outcomes.reduce((body, {target}) =>
    body.filter({has: page.getByTestId(target.testId).filter({visible: true})}),
  page.locator('body'));
}
async function expectCoVisibleOutcomes(page, outcomes, timeout) {
  const root = coVisibleRoot(page, outcomes);
  try {
    await root.waitFor({state:'attached', timeout});
  } catch (error) {
    if (error.name !== 'TimeoutError') throw error;
    throw new Error('co-visible outcomes did not appear together within ' + timeout + 'ms');
  }
}
async function attempt(browser, viewport, workflow, route, mode, origin, options) {
  const context = await browser.newContext({viewport: {width: viewport.width, height: viewport.height},
    storageState: options.storageState, locale: options.locale ?? 'en-US', serviceWorkers: 'block'});
  const page = await context.newPage();
  page.setDefaultTimeout(options.timeout);
  const record = {route: route.id, steps: [], status: 'failed'};
  try {
    const url = new URL(workflow.path, origin);
    await context.route('**/*', handler => {
      const request = handler.request();
      // Prevent ordinary top-level navigation to another origin. Only use trusted test sites.
      if (request.isNavigationRequest() && (() => {
        try { return request.frame() === page.mainFrame(); } catch { return true; }
      })() && new URL(request.url()).origin !== origin) return handler.abort();
      return handler.continue();
    });
    const response = await page.goto(url.href, {waitUntil: 'domcontentloaded'});
    if (!response?.ok()) throw new Error(`initial page did not load successfully (HTTP ${response?.status() ?? '?'})`);
    if (new URL(page.url()).origin !== origin) throw new Error('initial navigation redirected outside the requested origin');
    await visibleTarget(locator(page, workflow.ready), options.timeout);
    for (const [index, outcome] of workflow.outcomes.entries()) {
      if (outcome.requireInitialMismatch &&
          (workflow.outcomeMode === 'co-visible'
            ? (await coVisibleRoot(page, [outcome]).count()) > 0
            : await outcomeMatches(locator(page, outcome.target).filter({visible: true}), outcome.text))) {
        throw new Error(`outcome ${index + 1} already matched before actions; reset the initial state or change the assertion`);
      }
    }
    record.ready = true;
    for (const step of route.steps) {
      const result = {target: step.target, passed: false};
      if (step.press !== undefined) Object.assign(result, {press: step.press, expectFocus: step.expectFocus});
      record.steps.push(result);
      const element = await visibleTarget(locator(page, step.target), options.timeout);
      if (mode === 'pointer') await element.click();
      else if (step.press !== undefined) await rawKeyboardStep(page, element, step, options.tabLimit, result);
      else result.tabs = await keyboardStep(page, element, step.key ?? 'Enter', options.tabLimit,
        step.keyboardMinViewportRatio, options.timeout);
      result.passed = true;
    }
    if (workflow.outcomeMode === 'co-visible') {
      await expectCoVisibleOutcomes(page, workflow.outcomes, options.timeout);
    } else {
      for (const outcome of workflow.outcomes) await expectOutcome(page, outcome, options.timeout);
    }
    if (new URL(page.url()).origin !== origin) throw new Error('action navigated outside the requested origin');
    record.overflowPx = await page.evaluate(() => Math.max(0, document.documentElement.scrollWidth - document.documentElement.clientWidth));
    if (workflow.noHorizontalOverflow && record.overflowPx > 1) {
      throw new Error(`document overflows horizontally by ${record.overflowPx}px`);
    }
    record.status = 'passed';
  } catch (error) {
    record.error = scrub(error);
  } finally {
    await context.close();
  }
  return record;
}
export async function run(contract, options) {
  validate(contract);
  const origin = parseBaseUrl(options.baseUrl);
  const browser = await chromium.launch({executablePath: options.browserPath});
  const results = [];
  try {
    for (const workflow of contract.workflows) {
      for (const viewport of contract.viewports) {
        for (const mode of workflow.modes ?? ['pointer']) {
          const attempts = [];
          for (const route of workflow.routes) {
            const result = await attempt(browser, viewport, workflow, route, mode, origin, {
              ...options, timeout: contract.timeoutMs ?? 3000, tabLimit: contract.tabLimit ?? 40
            });
            attempts.push(result);
            // A bad target environment is not evidence of a responsive workflow regression.
            if (!result.ready || result.status === 'passed') break;
          }
          const selected = attempts.find(item => item.status === 'passed');
          results.push({workflow: workflow.id, viewport, mode, status: selected ? 'passed' :
            attempts.some(item => !item.ready) ? 'error' : 'failed', ...(selected ? {route: selected.route} : {}), attempts});
        }
      }
    }
    return {version: 1, browserVersion: browser.version(), results};
  } finally {
    await browser.close();
  }
}
export function parseBaseUrl(raw) {
  const base = new URL(raw);
  if (!['http:', 'https:'].includes(base.protocol) || base.username || base.password ||
      base.pathname !== '/' || base.search || base.hash) {
    throw new Error('--base-url must be an HTTP(S) origin without credentials, path, query or fragment');
  }
  return base.origin;
}
