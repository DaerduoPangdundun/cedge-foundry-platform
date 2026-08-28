import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { promisify } from "node:util";

import { testInternals } from "./check_storage_readiness_quick_status.mjs";

const execFileAsync = promisify(execFile);
const { coreContract, parseArgs, summarizeChecks, summarizeRequiredCheckCoverage } = testInternals;

test("storage readiness quick status summarizes checks and parses artifact options", () => {
  assert.deepEqual(summarizeChecks([
    { status: "ready" },
    { status: "not_ready" },
    { status: "not_ready" }
  ]), {
    total: 3,
    ready: 1,
    notReady: 2,
    warning: 0,
    failed: 0
  });

  assert.deepEqual(parseArgs(["--min-index-rows", "2", "--min-distinct-index-report-paths", "2"]), {
    maxFailed: 0,
    minDistinctIndexReportPaths: 2,
    minIndexRows: 2,
    outputDir: "artifacts/storage-readiness-quick",
    requireArtifactIndex: true,
    requireReady: false,
    requiredChecks: [],
    strict: false
  });

  assert.equal(parseArgs(["--require-ready"]).requireArtifactIndex, true);
  assert.deepEqual(parseArgs(["--require-check", "source", "--require-check", "object"]).requiredChecks, ["source", "object"]);
  assert.deepEqual(summarizeRequiredCheckCoverage([
    readyCheck("source")
  ], ["source", "object"]), {
    required: ["source", "object"],
    present: ["source"],
    missing: ["object"]
  });
});

test("storage readiness quick status accepts observation-mode not-ready checks with verified artifacts", async () => {
  const outputDir = await writeFixture({
    checks: [
      readyCheck("operator-repair-ui"),
      notReadyCheck("source-mirror-external-preflight", ["base_url_missing", "credentials_missing"]),
      notReadyCheck("object-store-real-bucket-preflight", ["backend_not_object_store"])
    ]
  });

  const { stdout } = await execFileAsync(process.execPath, [
    "tools/storage/check_storage_readiness_quick_status.mjs",
    "--output-dir", outputDir,
    "--strict",
    "--require-artifact-index",
    "--min-index-rows", "1",
    "--min-distinct-index-report-paths", "1"
  ]);
  const result = JSON.parse(stdout);

  assert.equal(result.ok, true);
  assert.equal(result.summary.quick.ready, 1);
  assert.equal(result.summary.quick.notReady, 2);
  assert.equal(result.summary.artifacts.verified, true);
  assert.deepEqual(result.findings, []);
});

test("storage readiness quick status rejects not-ready checks when ready is required", async () => {
  const outputDir = await writeFixture({
    checks: [
      readyCheck("operator-repair-ui"),
      notReadyCheck("source-mirror-external-preflight", ["base_url_missing"])
    ]
  });

  await assert.rejects(
    execFileAsync(process.execPath, [
      "tools/storage/check_storage_readiness_quick_status.mjs",
      "--output-dir", outputDir,
      "--strict",
      "--require-ready"
    ]),
    (error) => {
      const result = JSON.parse(error.stdout);
      assert.equal(result.ok, false);
      assert.equal(result.findings.some((finding) => finding.code === "readiness_not_ready"), true);
      return true;
    }
  );
});

test("storage readiness quick status rejects missing required checks", async () => {
  const outputDir = await writeFixture({
    checks: [
      readyCheck("source-mirror-external-preflight"),
      readyCheck("object-store-real-bucket-preflight")
    ]
  });

  await assert.rejects(
    execFileAsync(process.execPath, [
      "tools/storage/check_storage_readiness_quick_status.mjs",
      "--output-dir", outputDir,
      "--strict",
      "--require-check", "source-mirror-external-preflight",
      "--require-check", "incremental-persistence-semantics"
    ]),
    (error) => {
      const result = JSON.parse(error.stdout);
      assert.equal(result.ok, false);
      assert.equal(result.findings.some((finding) =>
        finding.code === "required_check_missing" &&
        finding.message.includes("incremental-persistence-semantics")
      ), true);
      return true;
    }
  );
});

test("storage readiness quick status rejects recorded required-check drift", async () => {
  const outputDir = await writeFixture({
    checks: [
      readyCheck("source-mirror-external-preflight"),
      readyCheck("object-store-real-bucket-preflight")
    ],
    requiredQuickCheckIds: [
      "source-mirror-external-preflight",
      "incremental-persistence-semantics",
      "object-store-real-bucket-preflight"
    ]
  });

  await assert.rejects(
    execFileAsync(process.execPath, [
      "tools/storage/check_storage_readiness_quick_status.mjs",
      "--output-dir", outputDir,
      "--strict",
      "--require-artifact-index",
      "--min-index-rows", "1"
    ]),
    (error) => {
      const result = JSON.parse(error.stdout);
      assert.equal(result.ok, false);
      assert.equal(result.findings.some((finding) =>
        finding.code === "required_check_missing" &&
        finding.message.includes("incremental-persistence-semantics")
      ), true);
      return true;
    }
  );
});

test("storage readiness quick status rejects required-check coverage drift", async () => {
  const outputDir = await writeFixture({
    checks: [
      readyCheck("source-mirror-external-preflight"),
      readyCheck("object-store-real-bucket-preflight")
    ],
    requiredQuickCheckIds: [
      "source-mirror-external-preflight",
      "object-store-real-bucket-preflight"
    ],
    staleRequiredCoverage: true
  });

  await assert.rejects(
    execFileAsync(process.execPath, [
      "tools/storage/check_storage_readiness_quick_status.mjs",
      "--output-dir", outputDir,
      "--strict",
      "--require-artifact-index",
      "--min-index-rows", "1"
    ]),
    (error) => {
      const result = JSON.parse(error.stdout);
      assert.equal(result.ok, false);
      assert.equal(result.findings.some((finding) => finding.code === "required_check_coverage_not_verified"), true);
      return true;
    }
  );
});

test("storage readiness quick status rejects observation artifacts when ready mode is required", async () => {
  const outputDir = await writeFixture({
    checks: [
      readyCheck("operator-repair-ui"),
      readyCheck("source-mirror-external-preflight"),
      readyCheck("object-store-real-bucket-preflight")
    ]
  });

  await assert.rejects(
    execFileAsync(process.execPath, [
      "tools/storage/check_storage_readiness_quick_status.mjs",
      "--output-dir", outputDir,
      "--strict",
      "--require-ready"
    ]),
    (error) => {
      const result = JSON.parse(error.stdout);
      assert.equal(result.ok, false);
      assert.equal(result.findings.some((finding) => finding.code === "readiness_mode_not_verified"), true);
      return true;
    }
  );
});

test("storage readiness quick status rejects failed checks and stale index tails", async () => {
  const outputDir = await writeFixture({
    checks: [
      readyCheck("operator-repair-ui"),
      failedCheck("object-store-real-bucket-preflight", ["preflight_crashed"])
    ],
    staleIndexTail: true
  });

  await assert.rejects(
    execFileAsync(process.execPath, [
      "tools/storage/check_storage_readiness_quick_status.mjs",
      "--output-dir", outputDir,
      "--strict",
      "--require-artifact-index",
      "--min-index-rows", "1"
    ]),
    (error) => {
      const result = JSON.parse(error.stdout);
      assert.equal(result.ok, false);
      assert.equal(result.findings.some((finding) => finding.code === "readiness_failed_checks"), true);
      assert.equal(result.findings.some((finding) => finding.code === "artifact_index_not_verified"), true);
      return true;
    }
  );
});

test("storage readiness quick status rejects index tail readiness mode drift", async () => {
  const outputDir = await writeFixture({
    checks: [
      readyCheck("operator-repair-ui"),
      readyCheck("source-mirror-external-preflight")
    ],
    requireReady: true,
    staleIndexMode: true
  });

  await assert.rejects(
    execFileAsync(process.execPath, [
      "tools/storage/check_storage_readiness_quick_status.mjs",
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

test("storage readiness quick core contract ignores volatile artifact paths", async () => {
  const outputDir = await writeFixture({
    checks: [readyCheck("operator-repair-ui")]
  });
  const latest = JSON.parse(await import("node:fs/promises").then((fs) => fs.readFile(join(outputDir, "quick-latest.json"), "utf8")));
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

async function writeFixture({
  checks,
  requireReady = false,
  requiredQuickCheckIds = [],
  staleIndexMode = false,
  staleIndexTail = false,
  staleRequiredCoverage = false
}) {
  const outputDir = await mkdtemp(join(tmpdir(), "foundry-storage-readiness-quick-status-"));
  const generatedAt = "2026-06-28T00:00:00.000Z";
  const reportPath = join(outputDir, "storage-readiness-quick-2026-06-28T00-00-00-000Z.json");
  const latestPath = join(outputDir, "quick-latest.json");
  const indexPath = join(outputDir, "quick-index.jsonl");
  const summary = summarizeChecks(checks);
  const requiredCheckCoverage = staleRequiredCoverage
    ? { required: requiredQuickCheckIds, present: [], missing: requiredQuickCheckIds }
    : summarizeRequiredCheckCoverage(checks, requiredQuickCheckIds);
  const findings = requiredCheckCoverage.missing.map((id) => ({
    code: "required_check_missing",
    message: `storage readiness quick gate skipped required check ${id}`
  }));
  const report = {
    ok: findings.length === 0 && summary.failed === 0 && (!requireReady || summary.notReady === 0),
    kind: "storage_readiness_quick_gate",
    generatedAt,
    strict: false,
    requireReady,
    requiredQuickCheckIds,
    requiredCheckCoverage,
    summary,
    checks,
    findings,
    artifacts: {
      outputDir,
      reportPath,
      latestPath,
      indexPath
    }
  };
  const indexRows = [
    JSON.stringify(staleIndexMode ? { ...indexRow(report), requireReady: !report.requireReady } : indexRow(report)),
    ...(staleIndexTail ? [JSON.stringify({
      ...indexRow(report),
      reportPath: join(outputDir, "storage-readiness-quick-stale.json")
    })] : [])
  ].join("\n");

  await writeFile(reportPath, `${JSON.stringify(report, null, 2)}\n`);
  await writeFile(latestPath, `${JSON.stringify(report, null, 2)}\n`);
  await writeFile(indexPath, `${indexRows}\n`);
  return outputDir;
}

function indexRow(report) {
  return {
    kind: "storage_readiness_quick_index",
    generatedAt: report.generatedAt,
    reportPath: report.artifacts.reportPath,
    ok: report.ok,
    requireReady: report.requireReady,
    requiredQuickCheckIds: report.requiredQuickCheckIds,
    requiredCheckCoverage: report.requiredCheckCoverage,
    summary: report.summary,
    findings: report.findings,
    checks: report.checks.map((check) => ({
      id: check.id,
      ok: check.ok,
      status: check.status,
      findings: check.findings
    }))
  };
}

function readyCheck(id) {
  return {
    id,
    command: "node tool.mjs",
    ok: true,
    status: "ready",
    exitCode: 0,
    summary: {},
    findings: []
  };
}

function notReadyCheck(id, findings) {
  return {
    id,
    command: "node tool.mjs",
    ok: true,
    status: "not_ready",
    exitCode: 0,
    summary: {},
    findings
  };
}

function failedCheck(id, findings) {
  return {
    id,
    command: "node tool.mjs",
    ok: false,
    status: "failed",
    exitCode: 1,
    summary: {},
    findings
  };
}
