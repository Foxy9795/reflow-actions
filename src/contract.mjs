const record = value => value && typeof value === 'object' && !Array.isArray(value);
const nonempty = value => typeof value === 'string' && value.trim().length > 0;
const id = value => nonempty(value) && /^[a-z][a-z0-9-]*$/.test(value);
const mode = value => value === 'pointer' || value === 'keyboard';
const smallInt = (value, max) => Number.isInteger(value) && value >= 1 && value <= max;
function ensure(condition, path, message) {
  if (!condition) throw new Error(`${path}: ${message}`);
}
function shape(value, keys, path) {
  ensure(record(value), path, 'expected an object');
  for (const key of Object.keys(value)) ensure(keys.includes(key), path, `unknown key "${key}"`);
}
function list(value, max, path) {
  ensure(Array.isArray(value) && value.length >= 1 && value.length <= max, path,
    `expected between 1 and ${max} entries`);
}
function unique(value, path) {
  ensure(new Set(value).size === value.length, path, 'duplicate entry');
}
function locator(value, path) {
  if (nonempty(value)) return;
  shape(value, ['role', 'name', 'label', 'testId'], path);
  const keys = Object.keys(value).sort().join(',');
  ensure((keys === 'name,role' || keys === 'label' || keys === 'testId') &&
    Object.values(value).every(nonempty), path, 'use CSS, {role,name}, {label}, or {testId}');
}
export function validate(value) {
  shape(value, ['$schema', 'version', 'viewports', 'workflows', 'timeoutMs', 'tabLimit'], 'contract');
  ensure(value.version === 1, 'version', 'expected 1');
  ensure(value.$schema === undefined || typeof value.$schema === 'string', '$schema', 'expected a string');
  ensure(value.timeoutMs === undefined || smallInt(value.timeoutMs, 60000),
    'timeoutMs', 'expected 1–60000 milliseconds');
  ensure(value.tabLimit === undefined || smallInt(value.tabLimit, 500), 'tabLimit', 'expected 1–500');
  list(value.viewports, 30, 'viewports');
  for (const [i, v] of value.viewports.entries()) {
    const p = `viewports[${i}]`;
    shape(v, ['id', 'width', 'height'], p);
    ensure(id(v.id) && smallInt(v.width, 8192) && smallInt(v.height, 8192), p,
      'expected a slug id and positive integer dimensions up to 8192');
  }
  unique(value.viewports.map(v => v.id), 'viewports');
  list(value.workflows, 50, 'workflows');
  for (const [i, w] of value.workflows.entries()) {
    const p = `workflows[${i}]`;
    shape(w, ['id', 'path', 'ready', 'modes', 'routes', 'outcomes', 'outcomeMode', 'noHorizontalOverflow', 'viewportTransition'], p);
    ensure(id(w.id), p + '.id', 'expected a lowercase slug');
    ensure(typeof w.path === 'string' && /^\/(?![\\/])/.test(w.path) && !/[\\\x00-\x20]/.test(w.path),
      p + '.path', 'expected an origin-relative path starting with one slash');
    locator(w.ready, p + '.ready');
    const modes = w.modes === undefined ? ['pointer'] : w.modes;
    list(modes, 2, p + '.modes');
    ensure(modes.every(mode), p + '.modes', 'expected pointer or keyboard');
    unique(modes, p + '.modes');
    ensure(w.noHorizontalOverflow === undefined || typeof w.noHorizontalOverflow === 'boolean', p, 'noHorizontalOverflow must be boolean');
    const transition = w.viewportTransition;
    if (transition !== undefined) {
      const q = p + '.viewportTransition';
      shape(transition, ['from', 'to', 'afterStep'], q);
      const from = value.viewports.find(v => v.id === transition.from);
      const to = value.viewports.find(v => v.id === transition.to);
      ensure(from !== undefined && to !== undefined, q, 'from and to must name declared viewports');
      ensure(from !== to && (from.width !== to.width || from.height !== to.height),
        q, 'from and to must have different dimensions');
      ensure(smallInt(transition.afterStep, 29), q + '.afterStep', 'expected an integer between 1 and 29');
    }
    list(w.routes, 12, p + '.routes');
    for (const [j, route] of w.routes.entries()) {
      const q = `${p}.routes[${j}]`;
      shape(route, ['id', 'steps'], q);
      ensure(id(route.id), q, 'expected a lowercase slug id');
      list(route.steps, 30, q + '.steps');
      if (transition !== undefined) ensure(transition.afterStep < route.steps.length,
        q + '.steps', 'viewportTransition.afterStep must be before the final step in every route');
      for (const [k, step] of route.steps.entries()) {
        const s = `${q}.steps[${k}]`;
        shape(step, ['target', 'key', 'keyboardMinViewportRatio'], s);
        locator(step.target, s + '.target');
        ensure(step.key === undefined || step.key === 'Enter' || step.key === 'Space', s + '.key', 'expected Enter or Space');
        if (step.keyboardMinViewportRatio !== undefined) {
          const ratio = step.keyboardMinViewportRatio;
          ensure(Number.isFinite(ratio) && ratio > 0 && ratio <= 1, s + '.keyboardMinViewportRatio',
            'expected a finite number greater than 0 and at most 1');
          ensure(modes.includes('keyboard'), s + '.keyboardMinViewportRatio', 'requires keyboard mode');
        }
      }
    }
    unique(w.routes.map(r => r.id), p + '.routes');
    ensure(w.outcomeMode === undefined || ['sequential','co-visible'].includes(w.outcomeMode),
      p + '.outcomeMode', 'expected sequential or co-visible');
    list(w.outcomes, 30, p + '.outcomes');
    for (const [j, outcome] of w.outcomes.entries()) {
      const q = `${p}.outcomes[${j}]`;
      shape(outcome, ['target', 'text', 'requireInitialMismatch'], q);
      locator(outcome.target, q + '.target');
      ensure(outcome.text === undefined || nonempty(outcome.text), q + '.text', 'expected nonempty text');
      ensure(outcome.requireInitialMismatch === undefined || typeof outcome.requireInitialMismatch === 'boolean',
        q + '.requireInitialMismatch', 'expected a boolean');
      if (w.outcomeMode === 'co-visible') {
        ensure(record(outcome.target) && nonempty(outcome.target.testId),
          q + '.target', 'co-visible outcomes require {testId}');
        ensure(outcome.text === undefined, q + '.text', 'co-visible outcomes are visibility-only');
      }
    }
    if (w.outcomeMode === 'co-visible') unique(w.outcomes.map(o => o.target.testId), p + '.outcomes');
  }
  unique(value.workflows.map(w => w.id), 'workflows');
  return value;
}
