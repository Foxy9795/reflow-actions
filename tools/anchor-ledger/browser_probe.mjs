import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import assert from "node:assert/strict";

const packagePath = process.env.PLAYWRIGHT_MODULE;
const { chromium } = await import(packagePath ? pathToFileURL(packagePath) : "playwright");
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM || undefined,
  args: ["--disable-dev-shm-usage"],
});
const observations = {};
try {
  const externalOnly = process.argv.includes("--external-only");
  const savedHash = externalOnly ? "#configuration" : "#rotate-secrets";
  const page = await browser.newPage();
  for (const version of ["old", "candidate", "fixed"]) {
    const fixture = externalOnly ? resolve("example", "external-" + (version === "candidate" ? "new" : version), "index.html")
                                 : resolve("example", version, "guide/index.html");
    await page.goto(pathToFileURL(fixture).href + savedHash);
    observations[version] = await page.locator(":target").count();
  }
  assert.deepEqual(observations, {old: 1, candidate: 0, fixed: 1});
  console.log(JSON.stringify({browser: "Chromium "+browser.version(),
    saved_fragment: savedHash, matched_targets: observations}, null, 2));
} finally {
  await browser.close();
}
