# Reflow Actions

**Can a customer still complete the task when the screen gets narrow?**

Reflow Actions runs the same task contract at several viewport sizes. It clicks or uses real Tab navigation, follows a valid alternative like a More menu, and checks a visible outcome. It returns a failing exit code and can write JSON or JUnit for CI.

A page with no horizontal scrollbar can still hide an important control. In an archived experiment on two actual Grafana builds, a workflow test found a narrow-screen Sort regression that axe-core and two overflow-oriented checks missed. A handwritten Playwright test caught it too; this tool offers a shared, declarative test format, not a better browser engine. See [the release rerun](https://github.com/Foxy9795/reflow-actions/blob/0b2414fae2868d01bf891caf09fe8076fda5d6e6/evidence/RELEASE-VALIDATION.md) and [the original comparator evidence and caveats](https://github.com/Foxy9795/reflow-actions/blob/0b2414fae2868d01bf891caf09fe8076fda5d6e6/evidence/CONTRACT-VALIDATION.md).

## Related tools maintained here

Each tool keeps its own interface and setup. Start in its README; it does not need the other tools installed. File issues in this repository and include the tool name.

| Tool | What it does |
| --- | --- |
| [anchor-ledger](https://github.com/Foxy9795/reflow-actions/blob/0b2414fae2868d01bf891caf09fe8076fda5d6e6/tools/anchor-ledger/README.md) | Detect published documentation links that lose their targets. |
| [caption-access-studio](https://github.com/Foxy9795/reflow-actions/blob/0b2414fae2868d01bf891caf09fe8076fda5d6e6/tools/caption-access-studio/README.md) | Audit and retime captions offline. |
| [reading-path-studio](https://github.com/Foxy9795/reflow-actions/blob/0b2414fae2868d01bf891caf09fe8076fda5d6e6/tools/reading-path-studio/README.md) | Review scanned PDF reading order and export structured HTML. |

## Install a reviewed package tarball

In a separate Node.js project, install a reviewed local tarball. The filename
below describes this candidate, not a package assumed to be live on npm.

```sh
npm install --ignore-scripts ./reflow-actions-0.2.0-rc.2.tgz
node node_modules/reflow-actions/bin/reflow-actions.mjs validate node_modules/reflow-actions/examples/receipt.json
```

Installation resolves the pinned Playwright JavaScript dependency; a fully
offline install also requires a prepared npm cache and `--offline`. Contract
validation does not launch or download a browser. Before browser checks,
install a compatible Chromium, for example with `npx playwright install chromium`
after installation, or set `--browser /path/to/chromium` on the check command.
Chromium is not bundled. The receipt/Grafana examples and schema ship in
the package; contributor tests, evidence, and separately maintained
tools require the repository checkout.

## Run the receipt demo from a checkout

Requires Node.js 20+ and Chromium for browser checks. To validate a contract in
a fresh checkout before installing dependencies or a browser, run:

```sh
node bin/reflow-actions.mjs validate examples/receipt.json
```

For the browser demo, use the following setup. No npm registry publication is assumed.

```sh
git clone https://github.com/Foxy9795/reflow-actions.git
cd reflow-actions
npm ci
npx playwright install chromium
node examples/demo-server.mjs
```

In a second shell:

```sh
npm run check -- validate examples/receipt.json
npm run check -- check examples/receipt.json --base-url http://127.0.0.1:3117
```

The desktop can get a receipt directly. The 320px layout can get the same receipt through More actions. Both a mouse and a keyboard must work for this demo. Change the example path from `/?mode=menu` to `/?mode=missing` to see how a real task regression fails the build.

If dependencies are missing on Linux, run `npx playwright install --with-deps chromium`. To use a compatible local Chromium binary instead, add `--browser /path/to/chromium`.

## Write a contract

Copy [the receipt contract](https://github.com/Foxy9795/reflow-actions/blob/0b2414fae2868d01bf891caf09fe8076fda5d6e6/examples/receipt.json) or [the Grafana example](https://github.com/Foxy9795/reflow-actions/blob/0b2414fae2868d01bf891caf09fe8076fda5d6e6/examples/grafana.json). The [JSON schema](https://github.com/Foxy9795/reflow-actions/blob/0b2414fae2868d01bf891caf09fe8076fda5d6e6/contract.schema.json) helps editors flag misspellings, and the CLI checks IDs and cross-field constraints.

- Give each viewport and workflow a stable ID. Start narrow enough to check your controls, with a wide control case.
- Choose a readiness locator specific to the page, and name every supported route. Each attempt starts in a fresh browser context. There is no automatic task discovery.
- Prefer exact accessible locators like `{"role":"button","name":"Download receipt"}`; `{"label":"Email"}`, `{"testId":"receipt-status"}`, and CSS are supported. Interactive targets must resolve to one visible element.
- Require a visible outcome, optionally with the exact rendered text of an HTML element (whitespace normalized; hidden descendants do not count). Choose an outcome that isn't already true at page load, so it actually distinguishes success. Set `"requireInitialMismatch": true` on that outcome to enforce this: if it already matches immediately after readiness and before any actions, the case reports a setup error (exit 2). With text, existing visible text is allowed as long as it does not match; without text, the target must not start visible. This guards against stale success results; it does not prove that a later change was caused by the action.
- `"modes": ["pointer", "keyboard"]` adds a real Tab-and-activate pass. Use `"key": "Space"` for a step that requires Space; otherwise it uses Enter. The default is pointer only. Use `tabLimit` to tune the maximum steps.
- Opt in per keyboard step with `"keyboardMinViewportRatio": 0.9` to require at least 90% of the already focused element to intersect the emulated viewport, including overflow clipping, before pressing its key. Use a number greater than 0 and at most 1 in a workflow that includes keyboard mode. Reflow does not scroll the target for this check; native Tab scrolling still occurs as usual. A failed, timed-out, or defocused observation stops that attempt before activation. Pointer and non-opted-in steps keep their previous behavior. This is a single geometric observation, not a guarantee about overlays, focus-ring visibility, mobile visual viewport, or focus and position changing between the check and keypress.
- With `"noHorizontalOverflow": true`, the completed page also fails if its document overflows horizontally by more than one CSS pixel. Omit this flag for layouts with intentional document-level overflow.
- Adjust `timeoutMs` if your app needs longer to load or update. By default (`"outcomeMode": "sequential"`), outcomes and step targets are checked individually.
- Set `"outcomeMode": "co-visible"` to require distinct visibility-only `{target:{testId:"..."}}` outcomes together in one Playwright observation with one shared timeout. Only main-document body descendants count, including open shadow roots but not iframes. This is not persistence or application-level atomicity. Each flagged `requireInitialMismatch` outcome is checked individually in the same scope before actions. The runtime rejects repeated test IDs even when schema uniqueItems sees different flag values.

### Same-session resizing

This option is for this development checkout. It is not supported by the published
0.2.0-rc.2 tarball or the schema pinned in the receipt example above. Use
[the schema from this checkout](./contract.schema.json) for contracts that include it.

To test a layout change without losing page state, add one optional field to a workflow:

```json
"viewportTransition": {"from": "narrow", "to": "wide", "afterStep": 1}
```

Use two declared viewport IDs with different dimensions. As soon as the specified
1-based input action resolves, Reflow resizes the same page without reloading or
moving focus itself. It does not wait for arbitrary asynchronous application work;
when destination readiness matters, use a subsequent target that only becomes
visible once the destination is ready. Every alternative route must have at least
one later action. Final outcome and overflow checks use the destination viewport.
Alternative routes still start with a fresh context; each attempt can resize at most once.

An opted-in workflow runs this transition once per input mode rather than the
fresh-viewport matrix. Keep a separate workflow without this field to test fresh
loads too. Text and JUnit label the case `narrow → wide`. JSON keeps `viewport`
as the starting viewport and adds `viewportTransition: {to, afterStep}`; an
attempt includes that field only if its resize completed.

## CI and reports

Start the app and wait for its health endpoint, then run:

```sh
npm run check -- check examples/receipt.json --base-url http://127.0.0.1:3117 --format junit --output reflow.xml
```

Use `--format json` for a structured record of every viewport, mode and attempted route. Exit **0** means all checks passed, **1** means a ready page had a workflow failure, and **2** means the contract, browser, or page wasn't ready (or another setup problem). A setup error wins over a workflow failure when both occur.

For authenticated staging apps, provide a Playwright storage state with `--storage-state`. Use a test account, keep the state file out of Git and reports, and use only trusted sites and contracts. Tests actually click controls: point them at isolated test data, not a real checkout, billing endpoint, or production user session.

```sh
npm test
npm pack --dry-run
```

The checkout test suite launches the CLI and an isolated local HTTP server, and exercises pass, fail and setup-error paths in Chromium. You can set `REFLOW_TEST_BROWSER` to an installed Chromium binary.

## Scope

This is a preview for declared behavior in Chromium desktop viewport emulation, not a WCAG conformance checker. It doesn't replace screen reader, switch control, actual zoom, touch or multi-engine testing. Keyboard mode checks sequential focus and Enter/Space actions; composite keyboard navigation (arrow keys, roving focus, custom shortcuts), drag/drop, input typing, popups and iframe selectors aren't covered. Report files may contain contract selectors and browser diagnostic details; review before sharing.

MIT licensed. See [CONTRIBUTING.md](https://github.com/Foxy9795/reflow-actions/blob/0b2414fae2868d01bf891caf09fe8076fda5d6e6/CONTRIBUTING.md) to submit a reproducible workflow.
