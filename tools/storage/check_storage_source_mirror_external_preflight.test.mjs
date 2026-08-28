import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import test from "node:test";

import { sourceMirrorExternalPreflight } from "./check_storage_source_mirror_external_preflight.mjs";

const execFileAsync = promisify(execFile);

test("source mirror external preflight reports missing explicit Windchill config", () => {
  const result = sourceMirrorExternalPreflight({});

  assert.equal(result.ok, false);
  assert.equal(result.source.baseUrlConfigured, false);
  assert.equal(result.source.credentialsMode, "missing");
  assert.deepEqual(result.findings.map((finding) => finding.code), [
    "base_url_missing",
    "credentials_missing"
  ]);
  assert.equal(result.warnings[0]?.code, "project_scope_missing");
});

test("source mirror external preflight redacts explicit credentials", () => {
  const result = sourceMirrorExternalPreflight({
    PLATFORM_WINDCHILL_SOURCE_BASE_URL: "https://alice:secret-password@windchill.example.test/",
    PLATFORM_WINDCHILL_SOURCE_USERNAME: "alice",
    PLATFORM_WINDCHILL_SOURCE_PASSWORD: "secret-password",
    PLATFORM_WINDCHILL_PROJECT_IDS: "project-a, project-b",
    PLATFORM_WINDCHILL_WRS_DOMAINS: "DataAdmin,ProdMgmt",
    PLATFORM_WINDCHILL_SOURCE_TIMEOUT_MS: "7000"
  });
  const serialized = JSON.stringify(result);

  assert.equal(result.ok, true);
  assert.equal(result.source.baseUrlOrigin, "PLATFORM_WINDCHILL_SOURCE_BASE_URL");
  assert.equal(result.source.target, "https://windchill.example.test/");
  assert.equal(result.source.publicEndpoint, "https://windchill.example.test/Windchill/servlet/odata");
  assert.equal(result.source.credentialsMode, "explicit");
  assert.equal(result.source.projectCount, 2);
  assert.deepEqual(result.source.domains, ["DataAdmin", "ProdMgmt"]);
  assert.equal(result.source.timeoutMs, 7000);
  assert.equal(serialized.includes("secret-password"), false);
  assert.equal(serialized.includes("alice:secret"), false);
  assert.deepEqual(result.findings, []);
});

test("source mirror external preflight rejects incomplete explicit credentials", () => {
  const result = sourceMirrorExternalPreflight({
    WINDCHILL_BASE_URL: "http://windchill.example.test",
    WINDCHILL_USERNAME: "wcadmin"
  });

  assert.equal(result.ok, false);
  assert.equal(result.source.credentialsMode, "incomplete");
  assert.equal(result.findings[0]?.code, "credentials_incomplete");
});

test("source mirror external preflight CLI can fail on warnings", async () => {
  const env = {
    ...process.env,
    PLATFORM_WINDCHILL_SOURCE_BASE_URL: "http://windchill.example.test",
    PLATFORM_WINDCHILL_SOURCE_USERNAME: "wcadmin",
    PLATFORM_WINDCHILL_SOURCE_PASSWORD: "manager"
  };
  delete env.PLATFORM_WINDCHILL_PROJECT_IDS;
  delete env.WINDCHILL_PROJECT_IDS;
  const result = await runPreflight(["--strict", "--fail-on-warnings"], env);

  assert.equal(result.exitCode, 1);
  assert.equal(result.json.ok, true);
  assert.equal(result.json.warningFailure, undefined);
  assert.equal(result.json.warnings[0]?.code, "project_scope_missing");
});

test("source mirror external preflight writes redacted artifacts", async () => {
  const outputDir = await mkdtemp(join(tmpdir(), "source-mirror-external-preflight-"));
  try {
    const result = await runPreflight(["--output-dir", outputDir], {
      ...process.env,
      PLATFORM_WINDCHILL_SOURCE_BASE_URL: "https://alice:secret-password@windchill.example.test/",
      PLATFORM_WINDCHILL_SOURCE_USERNAME: "alice",
      PLATFORM_WINDCHILL_SOURCE_PASSWORD: "secret-password",
      PLATFORM_WINDCHILL_PROJECT_IDS: "project-a"
    });

    assert.equal(result.exitCode, 0);
    assert.equal(result.json.ok, true);
    assert.equal(result.json.artifacts.outputDir, outputDir);
    const latest = JSON.parse(await readFile(result.json.artifacts.latestPath, "utf8"));
    const indexRows = (await readFile(result.json.artifacts.indexPath, "utf8")).trim().split(/\r?\n/).map((line) => JSON.parse(line));
    assert.equal(latest.artifacts.reportPath, result.json.artifacts.reportPath);
    assert.equal(indexRows.at(-1)?.reportPath, result.json.artifacts.reportPath);
    assert.equal(indexRows.at(-1)?.credentialsMode, "explicit");
    assert.equal(JSON.stringify(result.json).includes("secret-password"), false);
    assert.equal(JSON.stringify(latest).includes("secret-password"), false);
  } finally {
    await rm(outputDir, { recursive: true, force: true });
  }
});

async function runPreflight(args = [], env = process.env) {
  try {
    const { stdout, stderr } = await execFileAsync(process.execPath, [
      "tools/storage/check_storage_source_mirror_external_preflight.mjs",
      ...args
    ], {
      cwd: process.cwd(),
      env,
      windowsHide: true
    });
    return { exitCode: 0, json: parseJson(stdout), stderr };
  } catch (error) {
    return {
      exitCode: error.code ?? 1,
      json: parseJson(error.stdout),
      stderr: error.stderr
    };
  }
}

function parseJson(output) {
  return JSON.parse(output.slice(output.indexOf("{")));
}
