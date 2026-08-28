import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { promisify } from "node:util";

import { testInternals } from "./check_storage_object_store_real_bucket_preflight_status.mjs";

const execFileAsync = promisify(execFile);
const { coreContract, parseArgs } = testInternals;

test("object-store real-bucket preflight status parses artifact options", () => {
  assert.deepEqual(parseArgs([
    "--min-index-rows", "2",
    "--min-distinct-index-report-paths", "2",
    "--require-ready",
    "--require-explicit-credentials",
    "--fail-on-warnings",
    "--strict"
  ]), {
    failOnWarnings: true,
    minDistinctIndexReportPaths: 2,
    minIndexRows: 2,
    outputDir: "artifacts/storage-object-store-series",
    requireArtifactIndex: true,
    requireExplicitCredentials: true,
    requireReady: true,
    strict: true
  });

  assert.equal(parseArgs(["--require-ready"]).requireArtifactIndex, true);
});

test("object-store real-bucket preflight status accepts verified ready artifacts", async () => {
  const outputDir = await writeFixture({});

  const { stdout } = await execFileAsync(process.execPath, [
    "tools/storage/check_storage_object_store_real_bucket_preflight_status.mjs",
    "--output-dir", outputDir,
    "--strict",
    "--require-artifact-index",
    "--min-index-rows", "1",
    "--min-distinct-index-report-paths", "1",
    "--require-ready",
    "--require-explicit-credentials",
    "--fail-on-warnings"
  ]);
  const result = JSON.parse(stdout);

  assert.equal(result.ok, true);
  assert.equal(result.summary.preflight.backend, "s3");
  assert.equal(result.summary.preflight.credentialsMode, "explicit");
  assert.equal(result.summary.artifacts.verified, true);
  assert.deepEqual(result.findings, []);
});

test("object-store real-bucket preflight status reports missing evidence as structured fail-closed state", async () => {
  const outputDir = await mkdtemp(join(tmpdir(), "storage-object-store-real-bucket-preflight-missing-"));
  const { stdout } = await execFileAsync(process.execPath, [
    "tools/storage/check_storage_object_store_real_bucket_preflight_status.mjs",
    "--output-dir", outputDir
  ]);
  const result = JSON.parse(stdout);
  assert.equal(result.ok, false);
  assert.equal(result.summary.preflight.ok, false);
  assert.equal(result.findings.some((finding) => finding.code === "preflight_evidence_missing"), true);

  await assert.rejects(
    execFileAsync(process.execPath, [
      "tools/storage/check_storage_object_store_real_bucket_preflight_status.mjs",
      "--output-dir", outputDir,
      "--strict"
    ]),
    (error) => {
      const strictResult = JSON.parse(error.stdout);
      assert.equal(strictResult.ok, false);
      assert.equal(strictResult.findings[0]?.code, "preflight_evidence_missing");
      return true;
    }
  );
});

test("object-store real-bucket preflight status rejects not-ready reports", async () => {
  const outputDir = await writeFixture({
    preflight: {
      ok: false,
      backend: "local-fs",
      bucketConfigured: false,
      credentialsMode: "ambient",
      endpointConfigured: false,
      findings: [{ code: "backend_not_object_store", message: "PLATFORM_BLOB_BACKEND must be s3 or oss" }],
      warnings: []
    }
  });

  await assert.rejects(
    execFileAsync(process.execPath, [
      "tools/storage/check_storage_object_store_real_bucket_preflight_status.mjs",
      "--output-dir", outputDir,
      "--strict",
      "--require-ready",
      "--require-explicit-credentials"
    ]),
    (error) => {
      const result = JSON.parse(error.stdout);
      assert.equal(result.findings.some((finding) => finding.code === "report_not_ready"), true);
      assert.equal(result.ok, false);
      assert.equal(result.findings.some((finding) => finding.code === "preflight_not_ready"), true);
      assert.equal(result.findings.some((finding) => finding.code === "backend_not_verified"), true);
      assert.equal(result.findings.some((finding) => finding.code === "bucket_not_verified"), true);
      assert.equal(result.findings.some((finding) => finding.code === "credentials_not_verified"), true);
      return true;
    }
  );
});

test("object-store real-bucket preflight status rejects warnings in ready mode", async () => {
  const outputDir = await writeFixture({
    preflight: {
      ...readyPreflight(),
      warnings: [{ code: "endpoint_without_path_style", message: "custom endpoint should use path style" }]
    }
  });

  await assert.rejects(
    execFileAsync(process.execPath, [
      "tools/storage/check_storage_object_store_real_bucket_preflight_status.mjs",
      "--output-dir", outputDir,
      "--strict",
      "--require-ready"
    ]),
    (error) => {
      const result = JSON.parse(error.stdout);
      assert.equal(result.ok, false);
      assert.equal(result.findings.some((finding) => finding.code === "warnings_not_empty"), true);
      return true;
    }
  );
});

test("object-store real-bucket preflight status rejects confirmation phase in ready mode", async () => {
  const outputDir = await writeFixture({
    ok: false,
    phase: "confirmation",
    preflight: readyPreflight()
  });

  await assert.rejects(
    execFileAsync(process.execPath, [
      "tools/storage/check_storage_object_store_real_bucket_preflight_status.mjs",
      "--output-dir", outputDir,
      "--strict",
      "--require-ready"
    ]),
    (error) => {
      const result = JSON.parse(error.stdout);
      assert.equal(result.ok, false);
      assert.equal(result.findings.some((finding) => finding.code === "report_not_ready"), true);
      assert.equal(result.findings.some((finding) => finding.code === "phase_not_verified"), true);
      return true;
    }
  );
});

test("object-store real-bucket preflight status rejects stale index tail", async () => {
  const outputDir = await writeFixture({ staleIndexTail: true });

  await assert.rejects(
    execFileAsync(process.execPath, [
      "tools/storage/check_storage_object_store_real_bucket_preflight_status.mjs",
      "--output-dir", outputDir,
      "--strict",
      "--require-artifact-index",
      "--min-index-rows", "1"
    ]),
    (error) => {
      const result = JSON.parse(error.stdout);
      assert.equal(result.ok, false);
      assert.equal(result.findings.some((finding) => finding.code === "artifact_index_not_verified"), true);
      return true;
    }
  );
});

test("object-store real-bucket preflight core contract ignores volatile artifact paths", async () => {
  const outputDir = await writeFixture({});
  const latest = JSON.parse(await readFile(join(outputDir, "real-bucket-preflight-latest.json"), "utf8"));
  const shifted = {
    ...latest,
    artifacts: {
      outputDir: "somewhere-else",
      reportPath: "somewhere-else/report.json",
      latestPath: "somewhere-else/latest.json",
      indexPath: "somewhere-else/index.jsonl"
    }
  };

  assert.deepEqual(coreContract(latest), coreContract(shifted));
});

async function writeFixture({ ok, phase = "preflight", preflight = readyPreflight(), staleIndexTail = false }) {
  const outputDir = await mkdtemp(join(tmpdir(), "storage-object-store-real-bucket-preflight-status-"));
  const reportPath = join(outputDir, "storage-object-store-real-bucket-preflight-2026-06-28T00-00-00-000Z.json");
  const latestPath = join(outputDir, "real-bucket-preflight-latest.json");
  const indexPath = join(outputDir, "real-bucket-preflight-index.jsonl");
  const report = {
    ok: ok ?? preflight.ok === true,
    kind: "storage_object_store_real_bucket_gate",
    phase,
    outputDir,
    warningFailure: false,
    preflight: {
      generatedAt: "2026-06-28T00:00:00.000Z",
      accessKeyConfigured: preflight.credentialsMode === "explicit",
      forcePathStyle: true,
      prefix: "preflight",
      region: "us-west-2",
      secretAccessKeyConfigured: preflight.credentialsMode === "explicit",
      ...preflight
    },
    artifacts: {
      outputDir,
      reportPath,
      latestPath,
      indexPath
    }
  };
  const indexRows = [
    JSON.stringify(indexRow(report)),
    ...(staleIndexTail ? [JSON.stringify({
      ...indexRow(report),
      reportPath: join(outputDir, "storage-object-store-real-bucket-preflight-stale.json")
    })] : [])
  ].join("\n");

  await writeFile(reportPath, `${JSON.stringify(report, null, 2)}\n`);
  await writeFile(latestPath, `${JSON.stringify(report, null, 2)}\n`);
  await writeFile(indexPath, `${indexRows}\n`);
  return outputDir;
}

function readyPreflight() {
  return {
    ok: true,
    backend: "s3",
    bucketConfigured: true,
    credentialsMode: "explicit",
    endpointConfigured: true,
    findings: [],
    warnings: []
  };
}

function indexRow(report) {
  return {
    kind: "storage_object_store_real_bucket_preflight_index",
    generatedAt: report.preflight.generatedAt,
    reportPath: report.artifacts.reportPath,
    ok: report.ok,
    phase: report.phase,
    warningFailure: report.warningFailure,
    backend: report.preflight.backend,
    bucketConfigured: report.preflight.bucketConfigured,
    credentialsMode: report.preflight.credentialsMode,
    endpointConfigured: report.preflight.endpointConfigured,
    findings: report.preflight.findings.map((finding) => finding.code),
    warnings: report.preflight.warnings.map((warning) => warning.code)
  };
}
