# Prototype contract validation

This is the archived prototype experiment. The public CLI uses the revised versioned format; see the [Grafana release contract](../examples/grafana.json).

One unchanged runner executes a JSON contract at 1280×1024 and 320×256. A contract names a ready element, optional setup actions, the main action, an optional disclosure path, and observable outcome text. It does not automatically discover tasks or alternative routes.

## Competitors on Grafana /dashboards

Official Grafana versions and reproduction are documented in GRAFANA-VALIDATION.md. Benchmark used Chromium 138, Node 24.22.3, axe-core 4.11.1, and playwright-core 1.54.2.

| Check | 12.4.0 at 320×256, Sort hidden | 12.4.4 at 320×256, Sort available |
| --- | --- | --- |
| axe-core | no violations; no rule tagged WCAG 1.4.10 | label and scrollable-region-focusable only |
| ACCESSIBILITY.md reflow-risk (actual published module) | no-overflow-detected | no-overflow-detected |
| SpecA11y reflow rule alone (actual published source) | no findings | no findings |
| Handwritten Playwright test | failed to open Sort | menu opened, both choices present |
| Reflow Actions contract | failed to open Sort | menu opened, both choices present |

Both workflow runners passed the wide control in both official builds. The difference from general accessibility scans is evidenced; we did not show more detection than conventional Playwright. The workflow contract centralizes multi-viewport action and outcome policy but does not prove a net authoring-time or maintenance savings.

## Independent synthetic workflow

The receipt portal uses a distinct contract with a setup action and outcome text. At 320×256 it distinguished a missing receipt action from a valid More-actions route. It also passed the directly accessible control, and all wide controls passed. This is a separate local example, not a second production app. Axe reported zero violations on those fixture screens; that alone does not claim conformance.

## Reproduce

Install `npm install --ignore-scripts --no-audit --no-fund axe-core@4.11.1 playwright-core@1.54.2`. Set `BROWSER_BIN` and `GRAFANA_BUILDS` as in GRAFANA-VALIDATION.md. Verify the contract via:

    bash run-grafana.sh 12.4.0 workflow-runner.mjs contract-grafana.json node_modules/axe-core/axe.min.js
    bash run-grafana.sh 12.4.4 workflow-runner.mjs contract-grafana.json node_modules/axe-core/axe.min.js
    bash run-portal.sh

For the comparator, place the two third-party sources alongside the harness (not bundled here):
- [Pinned ACCESSIBILITY.md reflow reference](https://raw.githubusercontent.com/mgifford/ACCESSIBILITY.md/1d0616298150263c5af44b30b06042cc7e5de1ec/examples/playwright/reflow-risk.mjs), as `reflow-risk-reference.mjs`.
- [Pinned SpecA11y reflow rule](https://raw.githubusercontent.com/OKlueck/SpecA11y/39fed7c96f80e6528d9f438cd69603f28f44ede2/packages/core/src/rules/perceivable/reflow.ts), as `speca11y-reference.ts`.

    bash run-grafana.sh 12.4.0 compare-playwright.mjs contract-grafana.json node_modules/axe-core/axe.min.js
    bash run-grafana.sh 12.4.4 compare-playwright.mjs contract-grafana.json node_modules/axe-core/axe.min.js

The exact JSON summary for each run is included. No service or credentials are needed; never expose the older Grafana test build or anonymous local configuration to a network.
