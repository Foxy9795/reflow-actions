# Release candidate validation

The new installable CLI ran with Playwright 1.58.2 and headless Chromium 138.0.7204.0 in a disposable Linux workspace. The Playwright CDN was unavailable there, so the browser was supplied through the documented local-executable option; standard CI uses Playwright's bundled Chromium.

| Official Grafana version | Desktop, 1280×1024 | Narrow, 320×256 | CLI exit |
| --- | --- | --- | --- |
| 12.4.0 | Sort available | Sort unavailable | 1 |
| 12.4.4 | Sort available | Sort available | 0 |

Machine-readable results: [12.4.0](grafana-12.4.0-release.json), [12.4.4](grafana-12.4.4-release.json). “Available” means the CLI opened the menu and found both declared choices, not that it tested CRUD or real account data. The result demonstrates that the release CLI reproduces the prior experimental finding, not an unfixed Grafana issue.

To rerun: follow the official-build acquisition notes in [the original experiment](GRAFANA-VALIDATION.md), then, from the repo root with dependencies installed, use:

```sh
GRAFANA_BUILDS=/absolute/path/to/builds bash evidence/reproduce-release-grafana.sh
```

Optional variables: `BROWSER_BIN` (to override Playwright's Chromium) and `GRAFANA_PORT` (default 31857). Reproduction uses anonymous access only inside disposable hard-bound localhost instances. Never expose these old test instances to a network.

`npm test` covers strict contracts and six separate CLI/browser scenarios: legitimate alternative path, missing mobile action, loss of keyboard access without pointer loss, an incorrect outcome, unavailable app, and overflow. All use synthetic data and a fresh loopback server.
