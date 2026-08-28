import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import test from "node:test";

const execFileAsync = promisify(execFile);

test("source mirror external preflight status accepts complete artifacts", async () => {
  const outputDir = await mkdtemp(join(tmpdir(), "source-mirror-external-preflight-status-"));
  try {
    const preflight = await runPreflight(outputDir, readyEnv());
    const result = await runStatus(outputDir, [
      "--strict",
      "--require-ready",
      "--require-artifact-index",
      "--min-index-rows", "1",
      "--min-distinct-index-report-paths", "1",
      "--min-project-count", "1"
    ]);

    assert.equal(preflight.exitCode, 0);
    assert.equal(result.exitCode, 0);
    assert.equal(result.json.ok, true);
    assert.equal(result.json.summary.source.provider, "windchill-wrs");
    assert.equal(result.json.summary.source.baseUrlConfigured, true);
    assert.equal(result.json.summary.source.credentialsMode, "explicit");
    assert.equal(result.json.summary.source.projectCount, 1);
    assert.equal(result.json.summary.artifacts.verified, true);
    assert.equal(result.json.summary.artifacts.indexRows, 1);
    assert.equal(result.json.summary.artifacts.distinctIndexReportPaths, 1);
    assert.equal(JSON.stringify(result.json).includes("secret-password"), false);
  } finally {
    await rm(outputDir, { recursive: true, force: true });
  }
});

test("source mirror external preflight status rejects not-ready report when ready is required", async () => {
  const outputDir = await mkdtemp(join(tmpdir(), "source-mirror-external-preflight-status-"));
  try {
    await runPreflight(outputDir, {});
    const result = await runStatus(outputDir, ["--strict", "--require-ready"]);

    assert.equal(result.exitCode, 1);
    assert.equal(result.json.ok, false);
    assert.ok(result.json.findings.some((finding) => finding.code === "source_not_ready"));
    assert.ok(result.json.findings.some((finding) => finding.code === "project_scope_not_verified"));
    assert.ok(result.json.findings.some((finding) => finding.code === "warnings_not_verified"));
  } finally {
    await rm(outputDir, { recursive: true, force: true });
  }
});

test("source mirror external preflight status requires project scope in ready mode", async () => {
  const outputDir = await mkdtemp(join(tmpdir(), "source-mirror-external-preflight-status-"));
  try {
    await runPreflight(outputDir, {
      ...readyEnv(),
      PLATFORM_WINDCHILL_PROJECT_IDS: ""
    });
    const result = await runStatus(outputDir, ["--strict", "--require-ready"]);

    assert.equal(result.exitCode, 1);
    assert.equal(result.json.ok, false);
    assert.equal(result.json.summary.source.credentialsMode, "explicit");
    assert.equal(result.json.summary.source.projectCount, 0);
    assert.ok(result.json.findings.some((finding) => finding.code === "project_scope_not_verified"));
    assert.ok(result.json.findings.some((finding) => finding.code === "warnings_not_verified"));
  } finally {
    await rm(outputDir, { recursive: true, force: true });
  }
});

test("source mirror external preflight status rejects artifact index mismatch", async () => {
  const outputDir = await mkdtemp(join(tmpdir(), "source-mirror-external-preflight-status-"));
  try {
    const preflight = await runPreflight(outputDir, readyEnv());
    const indexPath = preflight.json.artifacts.indexPath;
    const row = JSON.parse((await readFile(indexPath, "utf8")).trim());
    await writeFile(indexPath, `${JSON.stringify({ ...row, projectCount: 0 })}\n`, "utf8");

    const result = await runStatus(outputDir, ["--strict", "--require-artifact-index"]);

    assert.equal(result.exitCode, 1);
    assert.equal(result.json.ok, false);
    assert.equal(result.json.summary.artifacts.verified, false);
    assert.ok(result.json.findings.some((finding) => finding.code === "artifact_index_not_verified"));
  } finally {
    await rm(outputDir, { recursive: true, force: true });
  }
});

test("source mirror external preflight status requires artifacts in ready mode", async () => {
  const outputDir = await mkdtemp(join(tmpdir(), "source-mirror-external-preflight-status-"));
  try {
    const preflight = await runPreflight(outputDir, readyEnv());
    const indexPath = preflight.json.artifacts.indexPath;
    const row = JSON.parse((await readFile(indexPath, "utf8")).trim());
    await writeFile(indexPath, `${JSON.stringify({ ...row, projectCount: 0 })}\n`, "utf8");

    const result = await runStatus(outputDir, ["--strict", "--require-ready"]);

    assert.equal(result.exitCode, 1);
    assert.equal(result.json.ok, false);
    assert.equal(result.json.summary.artifacts.verified, false);
    assert.ok(result.json.findings.some((finding) => finding.code === "artifact_index_not_verified"));
  } finally {
    await rm(outputDir, { recursive: true, force: true });
  }
});

test("source mirror external preflight status treats minimum index requirements as artifact verification", async () => {
  const outputDir = await mkdtemp(join(tmpdir(), "source-mirror-external-preflight-status-"));
  try {
    await runPreflight(outputDir, readyEnv());
    const result = await runStatus(outputDir, [
      "--strict",
      "--min-index-rows", "2",
      "--min-distinct-index-report-paths", "2"
    ]);

    assert.equal(result.exitCode, 1);
    assert.equal(result.json.ok, false);
    assert.equal(result.json.summary.artifacts.verified, false);
    assert.equal(result.json.summary.artifacts.indexRows, 1);
    assert.equal(result.json.summary.artifacts.distinctIndexReportPaths, 1);
  } finally {
    await rm(outputDir, { recursive: true, force: true });
  }
});

async function runPreflight(outputDir, env = {}) {
  return runCommand([
    "tools/storage/check_storage_source_mirror_external_preflight.mjs",
    "--output-dir", outputDir
  ], {
    ...cleanWindchillEnv(process.env),
    ...env
  });
}

async function runStatus(outputDir, args = []) {
  return runCommand([
    "tools/storage/check_storage_source_mirror_external_preflight_status.mjs",
    "--output-dir", outputDir,
    ...args
  ]);
}

async function runCommand(args, env = process.env) {
  try {
    const { stdout, stderr } = await execFileAsync(process.execPath, args, {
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

function readyEnv() {
  return {
    PLATFORM_WINDCHILL_SOURCE_BASE_URL: "https://alice:secret-password@windchill.example.test/",
    PLATFORM_WINDCHILL_SOURCE_USERNAME: "alice",
    PLATFORM_WINDCHILL_SOURCE_PASSWORD: "secret-password",
    PLATFORM_WINDCHILL_PROJECT_IDS: "project-a",
    PLATFORM_WINDCHILL_WRS_DOMAINS: "DataAdmin,ProdMgmt"
  };
}

function cleanWindchillEnv(env) {
  return Object.fromEntries(Object.entries(env).filter(([key]) =>
    !key.startsWith("PLATFORM_WINDCHILL") &&
    !key.startsWith("WINDCHILL")
  ));
}

function parseJson(output) {
  return JSON.parse(output.slice(output.indexOf("{")));
}
