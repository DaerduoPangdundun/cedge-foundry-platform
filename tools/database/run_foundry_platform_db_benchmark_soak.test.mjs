import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import {
  benchmarkSoakBenchmarkArgs,
  benchmarkSoakCleanupArgs,
  benchmarkSoakSeriesArtifactPaths,
  defaultBenchmarkSoakOptions,
  parseBenchmarkSoakArgs,
  parseJsonOutput,
  runCommand,
  runBenchmarkSoakSeries,
  summarizeBenchmarkSoakSeries,
  writeBenchmarkSoakSeriesArtifacts,
  summarizeBenchmarkSoak
} from "./run_foundry_platform_db_benchmark_soak.mjs";

test("parseBenchmarkSoakArgs defaults to dry-run mixed workload", () => {
  const options = parseBenchmarkSoakArgs([]);

  assert.equal(options.execute, false);
  assert.equal(options.strict, false);
  assert.equal(options.profile, defaultBenchmarkSoakOptions.profile);
  assert.equal(options.batches, defaultBenchmarkSoakOptions.batches);
  assert.equal(options.batchSize, defaultBenchmarkSoakOptions.batchSize);
  assert.equal(options.concurrency, defaultBenchmarkSoakOptions.concurrency);
  assert.equal(options.namespace, defaultBenchmarkSoakOptions.namespace);
  assert.equal(options.minOperationsPerSecond, 0);
  assert.equal(options.minSeriesTotalOperations, 0);
  assert.equal(options.commandTimeoutMs, defaultBenchmarkSoakOptions.commandTimeoutMs);
  assert.equal(options.maxCommandOutputBytes, defaultBenchmarkSoakOptions.maxCommandOutputBytes);
  assert.equal(options.iterations, defaultBenchmarkSoakOptions.iterations);
  assert.equal(options.intervalMs, defaultBenchmarkSoakOptions.intervalMs);
  assert.equal(options.writeArtifacts, true);
  assert.equal(options.outputDir, defaultBenchmarkSoakOptions.outputDir);
  assert.equal(options.resumeStartedAt, undefined);
});

test("parseBenchmarkSoakArgs accepts explicit real soak options", () => {
  const options = parseBenchmarkSoakArgs([
    "--yes",
    "--strict",
    "--profile",
    "control-plane",
    "--batches",
    "24",
    "--batch-size",
    "50",
    "--concurrency",
    "6",
    "--namespace",
    "postgres-benchmark-soak-route",
    "--organization-id",
    "route-org",
    "--space-id",
    "route-space",
    "--min-ops-per-second",
    "100",
    "--min-total-operations",
    "100000",
    "--min-series-total-operations",
    "300000",
    "--min-worker-count",
    "6",
    "--command-timeout-ms",
    "120000",
    "--max-command-output-bytes",
    "4194304",
    "--iterations",
    "3",
    "--interval-ms",
    "250",
    "--no-write",
    "--output-dir",
    "artifacts/custom-soak-series",
    "--resume-started-at",
    "2026-06-20T00:00:00.000Z"
  ]);

  assert.equal(options.execute, true);
  assert.equal(options.strict, true);
  assert.equal(options.profile, "control-plane");
  assert.equal(options.batches, 24);
  assert.equal(options.batchSize, 50);
  assert.equal(options.concurrency, 6);
  assert.equal(options.namespace, "postgres-benchmark-soak-route");
  assert.equal(options.organizationId, "route-org");
  assert.equal(options.spaceId, "route-space");
  assert.equal(options.minOperationsPerSecond, 100);
  assert.equal(options.minTotalOperations, 100_000);
  assert.equal(options.minSeriesTotalOperations, 300_000);
  assert.equal(options.minWorkerCount, 6);
  assert.equal(options.commandTimeoutMs, 120_000);
  assert.equal(options.maxCommandOutputBytes, 4_194_304);
  assert.equal(options.iterations, 3);
  assert.equal(options.intervalMs, 250);
  assert.equal(options.writeArtifacts, false);
  assert.equal(options.outputDir, "artifacts/custom-soak-series");
  assert.equal(options.resumeStartedAt, "2026-06-20T00:00:00.000Z");
});

test("benchmark soak command args run dry-run plans and current-schema apply", () => {
  const options = parseBenchmarkSoakArgs(["--batches", "2", "--batch-size", "3", "--concurrency", "2"]);
  const dryRunArgs = benchmarkSoakBenchmarkArgs(options, true);
  const applyArgs = benchmarkSoakBenchmarkArgs(options, false);
  const cleanupArgs = benchmarkSoakCleanupArgs(options, false);

  assert.deepEqual(dryRunArgs.slice(0, 5), ["--prefix", "apps/api", "run", "postgres:benchmark", "--"]);
  assert.equal(dryRunArgs.includes("--dry-run"), true);
  assert.equal(applyArgs.includes("--assume-schema-current"), true);
  assert.equal(cleanupArgs.includes("--cleanup"), true);
  assert.equal(cleanupArgs.includes("--yes"), true);
  assert.deepEqual(applyArgs.slice(applyArgs.indexOf("--batches"), applyArgs.indexOf("--batches") + 2), ["--batches", "2"]);
  assert.deepEqual(applyArgs.slice(applyArgs.indexOf("--concurrency"), applyArgs.indexOf("--concurrency") + 2), ["--concurrency", "2"]);
});

test("parseJsonOutput ignores npm preface lines", () => {
  const parsed = parseJsonOutput([
    "",
    "> foundry-platform-app@0.1.0 db:benchmark",
    "> npm --prefix apps/api run postgres:benchmark -- --dry-run",
    "",
    "{",
    "  \"dryRun\": true,",
    "  \"totalOperations\": 12",
    "}"
  ].join("\n"));

  assert.deepEqual(parsed, {
    dryRun: true,
    totalOperations: 12
  });
});

test("runCommand terminates a child that exceeds its deadline", async () => {
  const result = await runCommand(
    process.execPath,
    ["-e", "setInterval(() => undefined, 1000)"],
    { timeoutMs: 50, maxOutputBytes: 1024 }
  );

  assert.equal(result.exitCode, 1);
  assert.equal(result.timedOut, true);
  assert.equal(result.outputLimitExceeded, false);
});

test("runCommand terminates and bounds a child that floods output", async () => {
  const result = await runCommand(
    process.execPath,
    ["-e", "process.stdout.write('x'.repeat(4096)); setInterval(() => undefined, 1000)"],
    { timeoutMs: 5_000, maxOutputBytes: 1_024 }
  );

  assert.equal(result.exitCode, 1);
  assert.equal(result.timedOut, false);
  assert.equal(result.outputLimitExceeded, true);
  assert.equal(Buffer.byteLength(result.stdout, "utf8"), 1_024);
  assert.equal(result.capturedOutputBytes, 1_024);
});

test("summarizeBenchmarkSoak reports dry-run write impact without cleanup requirements", () => {
  const options = parseBenchmarkSoakArgs([]);
  const summary = summarizeBenchmarkSoak({
    execute: false,
    options,
    benchmark: {
      exitCode: 0,
      parsed: {
        totalOperations: 312,
        concurrencyPlan: { workerCount: 4 },
        writeImpact: { status: "ok" }
      }
    }
  });

  assert.equal(summary.status, "ok");
  assert.equal(summary.execute, false);
  assert.equal(summary.totalOperations, 312);
  assert.equal(summary.workerCount, 4);
  assert.equal(summary.lockStatus, "skipped");
  assert.deepEqual(summary.findings, []);
});

test("summarizeBenchmarkSoak reports throughput and cleanup findings", () => {
  const options = parseBenchmarkSoakArgs([
    "--yes",
    "--min-ops-per-second",
    "500",
    "--min-total-operations",
    "100",
    "--min-worker-count",
    "8"
  ]);
  const summary = summarizeBenchmarkSoak({
    execute: true,
    options,
    benchmark: {
      exitCode: 0,
      parsed: {
        totalOperations: 64,
        operationsPerSecond: 120,
        concurrencyPlan: { workerCount: 4 },
        writeImpact: { status: "attention" }
      }
    },
    lockStatus: { exitCode: 0, parsed: { status: "ok" } },
    cleanupApply: { exitCode: 0, parsed: { cleanup: true } },
    cleanupHygiene: { exitCode: 0, parsed: { cleanup: true } },
    cleanupVerify: {
      exitCode: 0,
      parsed: {
        cleanup: true,
        after: {
          projects: 1,
          events: 0
        }
      }
    }
  });

  assert.equal(summary.status, "critical");
  assert.equal(summary.operationsPerSecond, 120);
  assert.equal(summary.cleanupResidualRows, 1);
  assert.equal(summary.minTotalOperations, 100);
  assert.equal(summary.minWorkerCount, 8);
  assert.deepEqual(summary.findings.map((finding) => finding.code), [
    "write_impact_attention",
    "throughput_below_minimum",
    "total_operations_below_minimum",
    "worker_count_below_minimum",
    "cleanup_residual_rows"
  ]);
});

test("summarizeBenchmarkSoak derives real run write impact from batch detail", () => {
  const options = parseBenchmarkSoakArgs(["--yes"]);
  const summary = summarizeBenchmarkSoak({
    execute: true,
    options,
    benchmark: {
      exitCode: 0,
      parsed: {
        totalOperations: 104,
        operationsPerSecond: 400,
        concurrencyPlan: { workerCount: 2 },
        batchesDetail: [
          { impactStatus: "ok" },
          { impactStatus: "ok" }
        ]
      }
    },
    lockStatus: { exitCode: 0, parsed: { status: "ok" } },
    cleanupApply: { exitCode: 0, parsed: { cleanup: true } },
    cleanupHygiene: { exitCode: 0, parsed: { cleanup: true } },
    cleanupVerify: {
      exitCode: 0,
      parsed: {
        cleanup: true,
        after: {
          projects: 0,
          events: 0
        }
      }
    }
  });

  assert.equal(summary.status, "ok");
  assert.equal(summary.writeImpactStatus, "ok");
  assert.equal(summary.totalOperations, 104);
});

test("summarizeBenchmarkSoak fails when cleanup hygiene cannot run", () => {
  const options = parseBenchmarkSoakArgs(["--yes"]);
  const summary = summarizeBenchmarkSoak({
    execute: true,
    options,
    benchmark: {
      exitCode: 0,
      parsed: {
        totalOperations: 104,
        operationsPerSecond: 400,
        concurrencyPlan: { workerCount: 2 },
        writeImpact: { status: "ok" }
      }
    },
    lockStatus: { exitCode: 0, parsed: { status: "ok" } },
    cleanupApply: { exitCode: 0, parsed: { cleanup: true } },
    cleanupHygiene: { exitCode: 1, parsed: { cleanup: true } },
    cleanupVerify: {
      exitCode: 0,
      parsed: {
        cleanup: true,
        after: {
          projects: 0,
          events: 0
        }
      }
    }
  });

  assert.equal(summary.status, "critical");
  assert.deepEqual(summary.findings.map((finding) => finding.code), ["cleanup_hygiene_failed"]);
});

test("summarizeBenchmarkSoak preserves command timeout and output-budget evidence", () => {
  const options = parseBenchmarkSoakArgs(["--yes"]);
  const summary = summarizeBenchmarkSoak({
    execute: true,
    options,
    benchmark: {
      exitCode: 1,
      timedOut: true,
      outputLimitExceeded: true
    }
  });

  assert.equal(summary.status, "critical");
  assert.deepEqual(summary.findings.map((finding) => finding.code), [
    "benchmark_timeout",
    "benchmark_output_limit",
    "benchmark_failed"
  ]);
});

test("summarizeBenchmarkSoakSeries aggregates repeated soak snapshots", () => {
  const summary = summarizeBenchmarkSoakSeries([
    {
      iteration: 1,
      status: "ok",
      totalOperations: 104,
      operationsPerSecond: 500,
      workerCount: 2,
      cleanupResidualRows: 0
    },
    {
      iteration: 2,
      status: "attention",
      totalOperations: 96,
      operationsPerSecond: 250,
      workerCount: 2,
      cleanupResidualRows: 0
    }
  ], {
    minSeriesTotalOperations: 250
  });

  assert.equal(summary.status, "attention");
  assert.equal(summary.iterations, 2);
  assert.equal(summary.okSnapshots, 1);
  assert.equal(summary.attentionSnapshots, 1);
  assert.equal(summary.totalOperations, 200);
  assert.equal(summary.operationsPerSecondMin, 250);
  assert.equal(summary.operationsPerSecondMax, 500);
  assert.equal(summary.operationsPerSecondAverage, 375);
  assert.deepEqual(summary.findings.map((finding) => finding.code), [
    "benchmark_soak_series_snapshot_not_ok",
    "benchmark_soak_series_total_operations_below_minimum"
  ]);
});

test("writeBenchmarkSoakSeriesArtifacts writes report, latest pointer, and JSONL index", async () => {
  const dir = await mkdtemp(join(tmpdir(), "foundry-benchmark-soak-series-"));
  try {
    const report = {
      startedAt: "2026-06-20T00:00:00.000Z",
      completedAt: "2026-06-20T00:00:10.000Z",
      strict: true,
      execute: true,
      profile: "mixed-object-file",
      batches: 2,
      batchSize: 3,
      concurrency: 2,
      namespace: "postgres-benchmark-soak",
      organizationId: "benchmark",
      spaceId: "postgres",
      minOperationsPerSecond: 100,
      minTotalOperations: 100,
      minSeriesTotalOperations: 200,
      minWorkerCount: 2,
      iterations: 2,
      intervalMs: 0,
      writeArtifacts: true,
      outputDir: dir,
      snapshots: [],
      summary: {
        status: "ok",
        iterations: 2,
        okSnapshots: 2,
        attentionSnapshots: 0,
        criticalSnapshots: 0,
        totalOperations: 208,
        operationsPerSecondMin: 400,
        operationsPerSecondMax: 500,
        operationsPerSecondAverage: 450,
        workerCountMin: 2,
        workerCountMax: 2,
        cleanupResidualRowsMax: 0,
        findings: []
      }
    };
    const written = await writeBenchmarkSoakSeriesArtifacts(report, { outputDir: dir });
    const paths = benchmarkSoakSeriesArtifactPaths(dir, report.startedAt);
    const reportJson = JSON.parse(await readFile(paths.reportPath, "utf8"));
    const latestJson = JSON.parse(await readFile(paths.latestPath, "utf8"));
    const indexRows = (await readFile(paths.indexPath, "utf8")).trim().split(/\r?\n/).map((line) => JSON.parse(line));

    assert.equal(written.artifacts.reportPath, paths.reportPath);
    assert.equal(paths.indexPath.endsWith("soak-series-index.jsonl"), true);
    assert.equal(reportJson.summary.totalOperations, 208);
    assert.equal(latestJson.startedAt, report.startedAt);
    assert.equal(indexRows.length, 1);
    assert.equal(indexRows[0].iterations, 2);
    assert.equal(indexRows[0].totalOperations, 208);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("runBenchmarkSoakSeries runs compact repeated snapshots without database work when stubbed", async () => {
  const result = await runBenchmarkSoakSeries({
    ...parseBenchmarkSoakArgs(["--iterations", "2", "--no-write", "--min-series-total-operations", "200"]),
    runSnapshot: async (_options) => ({
      checkedAt: "2026-06-20T00:00:00.000Z",
      summary: {
        status: "ok",
        execute: false,
        profile: "mixed-object-file",
        batches: 2,
        batchSize: 3,
        concurrency: 2,
        namespace: "postgres-benchmark-soak",
        totalOperations: 104,
        operationsPerSecond: 500,
        writeImpactStatus: "ok",
        workerCount: 2,
        lockStatus: "skipped",
        cleanupResidualRows: 0,
        findings: []
      }
    })
  });

  assert.equal(result.writeArtifacts, false);
  assert.equal(result.summary.status, "ok");
  assert.equal(result.summary.iterations, 2);
  assert.equal(result.summary.totalOperations, 208);
  assert.equal(result.snapshots.length, 2);
  assert.equal(result.snapshots[0].totalOperations, 104);
});

function okBenchmarkSoakSnapshot(checkedAt = "2026-06-20T00:00:00.000Z") {
  return {
    checkedAt,
    summary: {
      status: "ok",
      execute: false,
      profile: "mixed-object-file",
      batches: 2,
      batchSize: 3,
      concurrency: 2,
      namespace: "postgres-benchmark-soak",
      totalOperations: 104,
      operationsPerSecond: 500,
      writeImpactStatus: "ok",
      workerCount: 2,
      lockStatus: "skipped",
      cleanupResidualRows: 0,
      findings: []
    }
  };
}

test("strict benchmark soak series aborts immediately after the first non-ok snapshot", async () => {
  const dir = await mkdtemp(join(tmpdir(), "foundry-benchmark-soak-series-fail-fast-"));
  try {
    let calls = 0;
    const report = await runBenchmarkSoakSeries({
      ...parseBenchmarkSoakArgs([
        "--yes",
        "--strict",
        "--iterations",
        "3",
        "--interval-ms",
        "0",
        "--output-dir",
        dir
      ]),
      runSnapshot: async () => {
        calls += 1;
        const snapshot = okBenchmarkSoakSnapshot();
        snapshot.summary.status = "attention";
        snapshot.summary.writeImpactStatus = "attention";
        return snapshot;
      }
    });
    const paths = benchmarkSoakSeriesArtifactPaths(dir, report.startedAt);
    const progressRows = (await readFile(paths.progressPath, "utf8"))
      .trim()
      .split(/\r?\n/)
      .map((line) => JSON.parse(line));

    assert.equal(calls, 1);
    assert.equal(report.snapshots.length, 1);
    assert.equal(report.abortedAtIteration, 1);
    assert.notEqual(report.summary.status, "ok");
    assert.deepEqual(progressRows.map((row) => row.event), [
      "series_started",
      "snapshot_started",
      "snapshot_completed",
      "series_aborted",
      "series_completed"
    ]);
    assert.equal(progressRows.find((row) => row.event === "series_aborted")?.reason, "strict_snapshot_not_ok");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("runBenchmarkSoakSeries resumes successful completed snapshots from progress JSONL", async () => {
  const dir = await mkdtemp(join(tmpdir(), "foundry-benchmark-soak-series-resume-"));
  try {
    const startedAt = "2026-06-20T04:00:00.000Z";
    const options = parseBenchmarkSoakArgs([
      "--iterations",
      "3",
      "--interval-ms",
      "0",
      "--output-dir",
      dir,
      "--min-series-total-operations",
      "300"
    ]);
    let firstRunCalls = 0;
    await assert.rejects(
      () => runBenchmarkSoakSeries({
        ...options,
        startedAt,
        runSnapshot: async () => {
          firstRunCalls += 1;
          if (firstRunCalls > 1) {
            throw new Error("simulated benchmark soak interruption");
          }
          return okBenchmarkSoakSnapshot();
        }
      }),
      /simulated benchmark soak interruption/
    );

    let resumedCalls = 0;
    const report = await runBenchmarkSoakSeries({
      ...options,
      resumeStartedAt: startedAt,
      runSnapshot: async () => {
        resumedCalls += 1;
        return okBenchmarkSoakSnapshot();
      }
    });
    const paths = benchmarkSoakSeriesArtifactPaths(dir, startedAt);
    const progressRows = (await readFile(paths.progressPath, "utf8"))
      .trim()
      .split(/\r?\n/)
      .map((line) => JSON.parse(line));

    assert.equal(report.startedAt, startedAt);
    assert.equal(report.summary.status, "ok");
    assert.equal(report.summary.iterations, 3);
    assert.equal(report.summary.totalOperations, 312);
    assert.equal(firstRunCalls, 2);
    assert.equal(resumedCalls, 2);
    assert.equal(report.snapshots[0].iteration, 1);
    assert.equal(report.snapshots[0].resumed, true);
    assert.deepEqual(progressRows.map((row) => row.event), [
      "series_started",
      "snapshot_started",
      "snapshot_completed",
      "snapshot_started",
      "series_resumed",
      "snapshot_reused",
      "snapshot_started",
      "snapshot_completed",
      "snapshot_started",
      "snapshot_completed",
      "series_completed"
    ]);
    assert.deepEqual(progressRows.find((row) => row.event === "series_resumed")?.reusedIterations, [1]);
    assert.equal(progressRows.find((row) => row.event === "snapshot_reused")?.iteration, 1);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("runBenchmarkSoakSeries refuses to resume when the series command plan changed", async () => {
  const dir = await mkdtemp(join(tmpdir(), "foundry-benchmark-soak-series-resume-mismatch-"));
  try {
    const startedAt = "2026-06-20T04:30:00.000Z";
    const options = parseBenchmarkSoakArgs([
      "--iterations",
      "2",
      "--interval-ms",
      "0",
      "--output-dir",
      dir
    ]);
    let firstRunCalls = 0;
    await assert.rejects(
      () => runBenchmarkSoakSeries({
        ...options,
        startedAt,
        runSnapshot: async () => {
          firstRunCalls += 1;
          if (firstRunCalls > 1) {
            throw new Error("simulated benchmark soak interruption");
          }
          return okBenchmarkSoakSnapshot();
        }
      }),
      /simulated benchmark soak interruption/
    );

    await assert.rejects(
      () => runBenchmarkSoakSeries({
        ...options,
        strict: true,
        resumeStartedAt: startedAt,
        runSnapshot: async () => okBenchmarkSoakSnapshot()
      }),
      /benchmark soak series resume manifest does not match command plan/
    );
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
