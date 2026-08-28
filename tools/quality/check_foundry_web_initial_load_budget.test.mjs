import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { readInitialAssetReferences, summarizeInitialLoad } from "./check_foundry_web_initial_load_budget.mjs";

test("readInitialAssetReferences separates entry, preload, and stylesheet assets", () => {
  assert.deepEqual(readInitialAssetReferences(`
    <script type="module" src="/assets/index.js"></script>
    <link href="/assets/vendor.js" rel="modulepreload">
    <link rel="modulepreload" href="/assets/i18n-en-US.js">
    <link rel="stylesheet" href="/assets/index.css">
  `), {
    entryScripts: ["/assets/index.js"],
    modulePreloads: ["/assets/vendor.js", "/assets/i18n-en-US.js"],
    stylesheets: ["/assets/index.css"]
  });
});

test("summarizeInitialLoad measures the emitted entry graph and enforces limits", async () => {
  const directory = await mkdtemp(join(tmpdir(), "foundry-initial-load-"));
  await mkdir(join(directory, "assets"));
  await Promise.all([
    writeFile(join(directory, "index.html"), `
      <script type="module" src="/assets/index.js"></script>
      <link rel="modulepreload" href="/assets/i18n-en-US.js">
      <link rel="stylesheet" href="/assets/index.css">
    `),
    writeFile(join(directory, "assets/index.js"), "export const entry = true;"),
    writeFile(join(directory, "assets/i18n-en-US.js"), "export const messages = {};"),
    writeFile(join(directory, "assets/index.css"), "body { color: black; }")
  ]);

  const report = await summarizeInitialLoad({
    distDir: directory,
    limits: { maxCssKb: 1, maxJsAssets: 1, maxJsKb: 1, maxLocalePreloads: 0 }
  });

  assert.equal(report.status, "attention");
  assert.equal(report.summary.jsAssets, 2);
  assert.equal(report.summary.cssAssets, 1);
  assert.equal(report.summary.localePreloads, 1);
  assert.deepEqual(report.violations, [
    "initial JS assets 2 exceeds 1",
    "initial locale preloads 1 exceeds 0"
  ]);
});

test("summarizeInitialLoad rejects forbidden feature chunks in the initial graph", async () => {
  const directory = await mkdtemp(join(tmpdir(), "foundry-initial-load-feature-boundary-"));
  await mkdir(join(directory, "assets"));
  await Promise.all([
    writeFile(join(directory, "index.html"), `
      <script type="module" src="/assets/index.js"></script>
      <link rel="modulepreload" href="/assets/shared-workshop-hash.js">
    `),
    writeFile(join(directory, "assets/index.js"), "export const entry = true;"),
    writeFile(join(directory, "assets/shared-workshop-hash.js"), "export const workshop = true;")
  ]);

  const report = await summarizeInitialLoad({
    distDir: directory,
    forbiddenJsPrefixes: ["shared-workshop-"]
  });

  assert.equal(report.status, "attention");
  assert.deepEqual(report.violations, [
    "initial JS asset shared-workshop-hash.js matches forbidden prefix shared-workshop-"
  ]);
});
