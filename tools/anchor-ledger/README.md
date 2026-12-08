# Anchor Ledger

A static HTML compatibility check for old bookmarks and inbound documentation links. It compares a **previously published build** against a **candidate build**, rather than inspecting only hyperlinks that happen to be present in the candidate. This makes old public anchors reviewable before deployment.

## Run it

Python 3.10+; no runtime dependencies or network access. Install from this checkout with `python -m pip install .`, or execute `python anchor_ledger.py` before installing.

```sh
python anchor_ledger.py example/old example/candidate
# 1 unapproved break, 0 broken candidate internal fragment links; exits 1
python anchor_ledger.py example/old example/fixed --format json
# 0 unapproved breaks; exits 0
python -B -m unittest discover -v
```

For CI, either compare the two build artifacts or persist a compact old-link contract during a successful release. The normal check runner then needs the new build and only that JSON, not old rendered pages:

```sh
anchor-ledger capture example/external-old > published-baseline.json
anchor-ledger published-baseline.json example/external-new
# exits 1: /#configuration vanished even though the visible content is unchanged
anchor-ledger published-baseline.json example/external-fixed
# exits 0: the legacy alias restores the old link
```

Do not refresh the baseline on a pull request to hide regressions. Capture only from the actual approved deployment; it includes the labels of public static headings, not pages or paragraphs. For a same-page replacement with one exact matching heading label, Anchor Ledger proposes a legacy ID alias. It never edits the candidate and omits suggestions for ambiguous titles or different paths. Keep the tool alongside your normal current-link checker: this tool checks old public fragment compatibility; it does not replace a whole-site link checker. Exit status 0 means no unapproved old fragment break under the stated policy; 1 means regression; 2 means invalid inputs. The diagnostic current internal-fragment count does not affect the exit status.

By default, the baseline includes heading/section/article IDs, legacy named anchors, and any IDs targeted by old same-site links. Use `--all-ids` to include every rendered static HTML ID, including some not intended as public links. Reports list an exact old URL, not a guessed replacement. Prefer restoring a stable heading ID or adding an alias after review. Scope excludes script-generated targets, template content, HTTP behavior, URLs that depend on runtime routing, host-specific clean-filename aliases, and non-UTF-8 documents. Use complete site trees for the candidate internal advisory; a sample tree makes links to uncollected pages look absent. Site root paths are conventional generated paths; directory index files are checked as paths ending in slash. Absolute URLs to external hosts are not followed.

## Policy

Optional file, passed via `--policy policy.json`:

```json
{
  "accept": {"/archive/#expired": "The archived service and its docs were retired"},
  "assume_moves": {"/old-guide/": "/guides/replacement/"}
}
```

Acceptance keys match the percent-encoded old URLs printed by the tool. Unused acceptances are surfaced. The optional route map says **assume** here because the checker cannot prove that your published redirect actually happens or preserves the fragment. Ship and test those redirects separately; an explicit accepted exception is preferable to a false claim of compatibility.

## Why this exists

[Docusaurus issue #3322](https://github.com/facebook/docusaurus/issues/3322) describes how changing a generated heading ID can break incoming links. [Docusaurus checks](https://docusaurus.io/docs/api/docusaurus-config#onbrokenanchors) and [Ferrolink](https://github.com/sebastian-software/ferrolink) check links in the built site; [MkDocs Redirects](https://github.com/mkdocs/mkdocs-redirects) implements configured page redirects. Existing tools can pair with or implement the same policy through custom baselines. Anchor Ledger's specific default is to test the old content anchors themselves, not just links present in the new build.

Run results and comparison commands: [EVIDENCE.md](EVIDENCE.md). This is an early release preview, not a package-registry or adoption claim.
