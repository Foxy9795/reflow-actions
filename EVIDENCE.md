# Pilot evidence

## Controlled browser example and comparator

The example models a public link at `/guide/#rotate-secrets`. The candidate renamed the fragment and updated all in-site links. The fixed build restored a legacy alias without rolling back the new heading ID.

- Anchor Ledger: old → candidate found **one** removed fragment and **zero** broken candidate internal fragment references; exit 1. Old → fixed has no regressions, exit 0.
- Actual Ferrolink 0.2.2 Node API `check({root})`: **zero issues on old, candidate and fixed**. This is a narrow observed difference, not a claim that Ferrolink is defective or that no other tool can build a history-based gate.
- Actual Chromium 138.0.7204.0 resolved the saved fragment in the old and alias-fixed fixtures, and found no target in the candidate. Raw measurements are in `browser-real.json`.
- The CLI suite exercises 12 cases including renamed sections, removed pages, Unicode URL components, explicit policy and stale waivers, legacy aliases, inert templates, local URL base behavior and avoiding symlinks.

To rerun the optional browser proof: install Playwright plus Chromium in a disposable local setup, then run `node browser_probe.mjs`. Optional `CHROMIUM` and `PLAYWRIGHT_MODULE` select existing compatible installations. The probe opens only synthetic local fixture files and checks `:target`.

To rerun the comparator: `npm install --no-audit --no-fund --no-save ferrolink@0.2.2`, then `node compare_ferrolink.mjs`. For the core checker and tests, no packages are needed.

## Two versions of real official documentation

A sample of four corresponding pages from [Python 3.11](https://docs.python.org/3.11/) and [Python 3.14](https://docs.python.org/3.14/) was downloaded and scanned locally: `asyncio-task.html`, `pathlib.html`, `sqlite3.html`, and `typing.html`, all under `library/`. **430** selected old anchors were checked; **10** are absent at the corresponding path and fragment in the newer sample, including `pathlib.html#methods` and `sqlite3.html#default-adapters-and-converters`. Different version trees intentionally have different content; this is evidence of what a rolling version would need to consider, not a report of ten Python bugs, deprecated feature errors, or broken 3.11 URLs. The sample cannot validate the current-link count for the whole documentation site. Upstream HTML is not redistributed; source URLs and byte fingerprints plus the actual missing fragments are in `real-docs-summary.json`.

## Release check: externally linked heading ID only

The external-old and external-new fixtures have identical visible headings and paragraphs, and no in-site links to the changed fragment. Only the explicit heading ID changed. The external-fixed fixture adds a compatibility alias while keeping the new heading ID.

| Tool on the same old and candidate fixture | Observed result |
| --- | --- |
| Anchor Ledger 0.1.0 with captured baseline | 1 old bookmark regression, 0 broken new in-site fragments; exit 1 |
| Documentation Checker 0.2.0 (ecd6cefaa7166cbe1d20c99070fd7770fd27a78b), compare defaults | 100% matched blocks, 0 findings at all severities |

See [comparator output](evidence/explicit-id-comparator.json). Repeat with the same [upstream tree](https://github.com/cledouarec/documentation-checker/tree/ecd6cefaa7166cbe1d20c99070fd7770fd27a78b), Python 3.14, and documentation-checker compare example/external-old example/external-new -o audit-report. This is not a claim about every option, every check, or every comparator. Chromium independently checks whether the saved bookmark resolves; see [browser output](evidence/browser-explicit-id.json). To rerun, use the same optional Playwright setup described above, then run node browser_probe.mjs --external-only.

The v0.1.0 test suite includes 16 CLI tests and covers repeatable manifest comparisons, bad and ambiguous manifests, conservative alias advice, and the prior static URL handling. The archive does not contain the isolated competitor installation, dependencies, upstream docs, or browser binary.
