import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import test from "node:test";

const execFileAsync = promisify(execFile);

test("source mirror replay server status accepts complete artifacts", async () => {
  const outputDir = await mkdtemp(join(tmpdir(), "storage-source-mirror-status-"));
  try {
    const paths = await writeReplayServerArtifacts(outputDir);
    const result = await runStatus(outputDir, [
      "--strict",
      "--require-artifact-index",
      "--min-index-rows", "1",
      "--min-distinct-index-report-paths", "1",
      "--require-connector-calls-exact", "1",
      "--required-ticks", "4",
      "--min-live-duration-ms", "4000"
    ]);

    assert.equal(result.exitCode, 0);
    assert.equal(result.json.ok, true);
    assert.equal(result.json.summary.server.route, "/api/runtime/projections/scheduler");
    assert.equal(result.json.summary.lifecycle.projectionStarted, true);
    assert.equal(result.json.summary.lifecycle.materializationWorkerStarted, false);
    assert.equal(result.json.summary.liveWindow.durationMs, 4100);
    assert.equal(result.json.summary.liveWindow.timestampDeltaMs, 4100);
    assert.equal(result.json.summary.liveWindow.requiredTicks, 4);
    assert.equal(result.json.summary.firstReplayTick.checkpointReady, 1);
    assert.equal(result.json.summary.firstReplayTick.replayRequired, 0);
    assert.equal(result.json.summary.firstReplayTick.governedDatasetKernelReadStatus, "ready");
    assert.equal(result.json.summary.connector.calls, 1);
    assert.equal(result.json.summary.connector.dryRun, false);
    assert.deepEqual(result.json.summary.connector.objectRefs, ["entityset:ProdMgmt/Parts"]);
    assert.equal(result.json.summary.scheduler.ticks, 4);
    assert.equal(result.json.summary.scheduler.failures, 0);
    assert.equal(result.json.summary.scheduler.startedAfterStop, false);
    assert.equal(result.json.summary.artifacts.verified, true);
    assert.equal(result.json.summary.artifacts.reportPath, paths.reportPath);
    assert.equal(result.json.summary.artifacts.latestPath, paths.latestPath);
    assert.equal(result.json.summary.artifacts.indexPath, paths.indexPath);
    assert.equal(result.json.summary.artifacts.indexRows, 1);
    assert.equal(result.json.summary.artifacts.distinctIndexReportPaths, 1);
    assert.equal(result.json.summary.artifacts.latestIndexReportPath, paths.reportPath);
  } finally {
    await rm(outputDir, { recursive: true, force: true });
  }
});

test("source mirror replay server status rejects connector replay drift", async () => {
  const outputDir = await mkdtemp(join(tmpdir(), "storage-source-mirror-status-"));
  try {
    await writeReplayServerArtifacts(outputDir, {
      reportOverrides: {
        connector: { calls: 2, dryRun: true, objectRefs: [] },
        firstReplayTick: { calls: 2 }
      }
    });
    const result = await runStatus(outputDir, ["--strict"]);

    assert.equal(result.exitCode, 1);
    assert.equal(result.json.ok, false);
    assert.ok(result.json.findings.some((finding) => finding.code === "connector_replay_not_verified"));
    assert.ok(result.json.findings.some((finding) => finding.code === "first_replay_tick_not_verified"));
  } finally {
    await rm(outputDir, { recursive: true, force: true });
  }
});

test("source mirror replay server status rejects first replay not ready", async () => {
  const outputDir = await mkdtemp(join(tmpdir(), "storage-source-mirror-status-"));
  try {
    await writeReplayServerArtifacts(outputDir, {
      reportOverrides: {
        firstReplayTick: {
          checkpointReady: 0,
          replayRequired: 1,
          governedDatasetKernelReadStatus: "missing",
          mirroredRowsActive: 0
        }
      }
    });
    const result = await runStatus(outputDir, ["--strict"]);

    assert.equal(result.exitCode, 1);
    assert.equal(result.json.ok, false);
    assert.ok(result.json.findings.some((finding) => finding.code === "first_replay_tick_not_verified"));
  } finally {
    await rm(outputDir, { recursive: true, force: true });
  }
});

test("source mirror replay server status rejects insufficient live window", async () => {
  const outputDir = await mkdtemp(join(tmpdir(), "storage-source-mirror-status-"));
  try {
    await writeReplayServerArtifacts(outputDir, {
      reportOverrides: {
        liveWindow: {
          finishedAt: "2026-06-27T20:31:46.032Z",
          durationMs: 2000,
          requiredTicks: 3
        }
      }
    });
    const result = await runStatus(outputDir, [
      "--strict",
      "--min-live-duration-ms", "4000",
      "--required-ticks", "4"
    ]);

    assert.equal(result.exitCode, 1);
    assert.equal(result.json.ok, false);
    assert.ok(result.json.findings.some((finding) => finding.code === "live_window_not_verified"));
  } finally {
    await rm(outputDir, { recursive: true, force: true });
  }
});

test("source mirror replay server status rejects artifact index mismatch", async () => {
  const outputDir = await mkdtemp(join(tmpdir(), "storage-source-mirror-status-"));
  try {
    await writeReplayServerArtifacts(outputDir, {
      indexOverrides: {
        connectorCalls: 2
      }
    });
    const result = await runStatus(outputDir, ["--strict", "--require-artifact-index"]);

    assert.equal(result.exitCode, 1);
    assert.equal(result.json.ok, false);
    assert.equal(result.json.summary.artifacts.verified, false);
    assert.ok(result.json.findings.some((finding) => finding.code === "artifact_index_not_verified"));
  } finally {
    await rm(outputDir, { recursive: true, force: true });
  }
});

test("source mirror replay server status treats minimum index requirements as artifact verification", async () => {
  const outputDir = await mkdtemp(join(tmpdir(), "storage-source-mirror-status-"));
  try {
    await writeReplayServerArtifacts(outputDir);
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
    assert.ok(result.json.findings.some((finding) =>
      finding.code === "artifact_index_not_verified" &&
      finding.message.includes("index rows 1 is below 2")
    ));
  } finally {
    await rm(outputDir, { recursive: true, force: true });
  }
});

async function runStatus(outputDir, args = []) {
  try {
    const { stdout, stderr } = await execFileAsync(process.execPath, [
      "tools/storage/check_storage_source_mirror_replay_server_status.mjs",
      "--output-dir", outputDir,
      ...args
    ], {
      cwd: process.cwd(),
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

async function writeReplayServerArtifacts(outputDir, options = {}) {
  const generatedAt = "2026-06-27T20:31:44.032Z";
  const reportPath = join(outputDir, "storage-source-mirror-replay-server-2026-06-27T20-31-44-032Z.json");
  const latestPath = join(outputDir, "server-latest.json");
  const indexPath = join(outputDir, "server-index.jsonl");
  const report = mergeReport(baseReport({
    generatedAt,
    outputDir,
    reportPath,
    latestPath,
    indexPath
  }), options.reportOverrides ?? {});
  const indexRow = {
    kind: "storage_source_mirror_replay_server_index",
    generatedAt,
    reportPath,
    ok: true,
    durationMs: report.liveWindow.durationMs,
    connectorCalls: report.connector.calls,
    firstReplayCheckpointReady: report.firstReplayTick.checkpointReady,
    firstReplayReplayRequired: report.firstReplayTick.replayRequired,
    firstReplaySchedulerTicks: report.firstReplayTick.scheduler.ticks,
    schedulerTicks: report.scheduler.ticks,
    schedulerFailures: report.scheduler.failures,
    ...(options.indexOverrides ?? {})
  };

  await writeFile(reportPath, `${JSON.stringify(report, null, 2)}\n`, "utf8");
  await writeFile(latestPath, `${JSON.stringify(report, null, 2)}\n`, "utf8");
  await writeFile(indexPath, `${JSON.stringify(indexRow)}\n`, "utf8");
  return { indexPath, latestPath, reportPath };
}

function baseReport({ generatedAt, outputDir, reportPath, latestPath, indexPath }) {
  return {
    ok: true,
    kind: "storage_source_mirror_replay_server_harness",
    generatedAt,
    server: {
      baseUrl: "http://127.0.0.1:12345",
      route: "/api/runtime/projections/scheduler",
      fastifyApp: true,
      routeRegistry: true,
      authenticatedAdminSchedulerStatus: true
    },
    lifecycle: {
      projectionStarted: true,
      materializationWorkerStarted: false,
      agentJobStarted: false,
      simulationPendingRecoveryStarted: false
    },
    liveWindow: {
      startedAt: "2026-06-27T20:31:44.032Z",
      finishedAt: "2026-06-27T20:31:48.132Z",
      durationMs: 4100,
      requiredTicks: 4,
      minLiveDurationMs: 4000
    },
    schedulerAfterStart: {
      scheduler: {
        started: true,
        ticks: 0,
        skippedTicks: 0,
        failures: 0
      }
    },
    firstReplayTick: {
      scheduler: { ticks: 1, failures: 0 },
      calls: 1,
      checkpointReady: 1,
      replayRequired: 0,
      governedDatasetKernelReadStatus: "ready",
      mirroredRowsActive: 1
    },
    firstIdleTick: {
      scheduler: { ticks: 2, failures: 0 },
      calls: 1
    },
    secondIdleTick: {
      scheduler: { ticks: 3, failures: 0 },
      calls: 1
    },
    finalIdleTick: {
      scheduler: { ticks: 4, failures: 0 },
      calls: 1
    },
    connector: {
      calls: 1,
      dryRun: false,
      objectRefs: ["entityset:ProdMgmt/Parts"]
    },
    scheduler: {
      ticks: 4,
      failures: 0,
      startedAfterStop: false
    },
    artifacts: {
      outputDir,
      reportPath,
      latestPath,
      indexPath
    }
  };
}

function mergeReport(report, overrides) {
  return deepMerge(structuredClone(report), overrides);
}

function deepMerge(target, overrides) {
  for (const [key, value] of Object.entries(overrides)) {
    if (isPlainObject(value) && isPlainObject(target[key])) {
      target[key] = deepMerge(target[key], value);
    } else {
      target[key] = value;
    }
  }
  return target;
}

function isPlainObject(value) {
  return value && typeof value === "object" && !Array.isArray(value);
}

function parseJson(output) {
  return JSON.parse(output.slice(output.indexOf("{")));
}
