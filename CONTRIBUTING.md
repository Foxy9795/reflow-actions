# Contributing

Use Node 20 or later. Run `npm ci`, `npx playwright install chromium`, and `npm test`. Browser cases must use an isolated local server and synthetic data.

When reporting a missed regression, share the smallest runnable example, the contract, expected and actual path/outcome, Chromium version, and viewport. Remove credentials, personal data, browser storage state and private URLs from reports. If an issue only occurs with zoom, a screen reader, or a different browser, say so so it is not mistaken for established product coverage.

Changes to the contract format should update the runtime validator, editor schema, documentation, and tests together.
