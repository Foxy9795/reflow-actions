# Reflow Actions: actual Grafana regression check

We tested Grafana OSS official Linux amd64 versions 12.4.0 (d1729c53a7f44e2e58947eb44eb896c2fb1c30b3) and 12.4.4 (42cdc391) in clean, independent localhost-only instances with no production data, using Chromium 138 on Linux. Both archives came from Grafana’s official binary host. The dashboard screen used is `/dashboards`, the screen named in the maintainer’s [original report](https://github.com/grafana/grafana/issues/117846). The bug was fixed upstream by [PR #120038](https://github.com/grafana/grafana/pull/120038), backported as [PR #120678](https://github.com/grafana/grafana/pull/120678), and listed in the [12.4.4 release notes](https://github.com/grafana/grafana/releases/tag/v12.4.4).

The same browser journey in both builds and at both sizes first checks whether the document has horizontal overflow. Then it locates the named Sort combobox, performs a browser pointer hit/click, and requires the expected visible option list. It uses 320×256 CSS pixels as the reflow test condition; it is not identical to Windows Chrome's zoom control or a complete conformance check.

| Grafana version | Width | Document horizontal overflow | Sort menu can be opened |
| --- | --- | --- | --- |
| 12.4.0 | 1280 | No | Yes: A–Z and Z–A choices |
| 12.4.0 | 320 | No | **No**: control not reachable |
| 12.4.4 | 1280 | No | Yes: A–Z and Z–A choices |
| 12.4.4 | 320 | No | Yes: A–Z and Z–A choices |

This run establishes that a behavioral probe detected a real regression a document-overflow baseline could not flag. It does not establish that a generic automated script can find every responsive equivalent, that the tool matches other viewport-checked Playwright workflows, that restored sorting rearranges populated data, or that an already-fixed Grafana issue needs another patch. The follow-up product test is a second unrelated open-source application, a declared behavioral test checked against conventional Playwright, and an accessibility review.

## Reproduction in a disposable Linux environment

- Obtain the two releases from `https://dl.grafana.com/oss/release/grafana-12.4.0.linux-amd64.tar.gz` and `https://dl.grafana.com/oss/release/grafana-12.4.4.linux-amd64.tar.gz`. The downloaded archive SHA-256 digests were respectively `d4d0f07dab9b1c8f2d9227c60a3478614a436292e2aa60cba9105c98a2fc196c` and `b4e0329de128333d667a3df924faddedfd6ca7e1d9ff3b8d678800a09f0f79fd`.
- Extract each into a named directory `grafana-12.4.0` or `grafana-12.4.4`, under a directory named by `GRAFANA_BUILDS`. Use Node 20+, curl and a standalone Chromium build with software renderer libraries. Set `BROWSER_BIN` to the browser executable.
- Run `bash run-grafana.sh 12.4.0` then `bash run-grafana.sh 12.4.4` from the extracted evidence folder. The runner creates temporary app data in separate directories, restricts Grafana to 127.0.0.1:31853, stops each service on exit, and sends browser requests only to the original local pages. This runner uses anonymous Admin for the isolated test fixture; never expose the test services to a network.
