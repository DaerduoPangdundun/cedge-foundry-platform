import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);
const tsxCli = join(process.cwd(), "node_modules", "tsx", "dist", "cli.mjs");

export async function runHarness(script, env, args = []) {
  try {
    const { stdout, stderr } = await execFileAsync(process.execPath, [tsxCli, script, ...args], {
      env: {
        ...process.env,
        PLATFORM_BLOB_BACKEND: "",
        PLATFORM_BLOB_S3_BUCKET: "",
        PLATFORM_BLOB_OSS_BUCKET: "",
        PLATFORM_STORAGE_OBJECT_STORE_HARNESS_BYTES: "",
        PLATFORM_STORAGE_OBJECT_STORE_SERIES_ITERATIONS: "",
        PLATFORM_STORAGE_OBJECT_STORE_SERIES_TARGET: "",
        ...env
      },
      maxBuffer: 1024 * 1024
    });
    return {
      exitCode: 0,
      json: parseJson(stdout || stderr)
    };
  } catch (error) {
    const output = `${error.stdout ?? ""}${error.stderr ?? ""}`;
    return {
      exitCode: error.code,
      json: parseJson(output || error.message || "")
    };
  }
}

export async function runNodeScript(script, args = [], env = {}) {
  try {
    const { stdout, stderr } = await execFileAsync(process.execPath, [script, ...args], {
      env: {
        ...process.env,
        PLATFORM_BLOB_BACKEND: "",
        PLATFORM_BLOB_S3_BUCKET: "",
        PLATFORM_BLOB_OSS_BUCKET: "",
        ...env
      },
      maxBuffer: 1024 * 1024
    });
    return {
      exitCode: 0,
      json: parseJson(stdout || stderr)
    };
  } catch (error) {
    const output = `${error.stdout ?? ""}${error.stderr ?? ""}`;
    return {
      exitCode: error.code,
      json: parseJson(output || error.message || "")
    };
  }
}

export async function writeSeriesLatest(outputDir, overrides) {
  await writeFile(join(outputDir, "series-latest.json"), JSON.stringify({
    ok: true,
    kind: "storage_object_store_series_harness",
    startedAt: "2026-06-27T00:00:00.000Z",
    finishedAt: "2026-06-27T00:00:01.000Z",
    durationMs: 1000,
    intervalMs: 0,
    ...overrides
  }, null, 2), "utf8");
}

export async function writeSeriesArtifactIndex(outputDir, options = {}) {
  const latestPath = join(outputDir, "series-latest.json");
  const reportPath = join(outputDir, "storage-object-store-series-test-report.json");
  const indexPath = join(outputDir, "series-index.jsonl");
  const latest = JSON.parse(await readFile(latestPath, "utf8"));
  const withArtifacts = {
    ...latest,
    artifacts: {
      outputDir,
      reportPath,
      latestPath,
      indexPath,
      ...options.latestArtifacts
    }
  };
  await writeFile(reportPath, JSON.stringify({
    ...withArtifacts,
    ...(options.timestampedArtifacts ? {
      artifacts: {
        ...withArtifacts.artifacts,
        ...options.timestampedArtifacts
      }
    } : {}),
    ...(options.timestampedReportTargets ? { targets: options.timestampedReportTargets } : {})
  }, null, 2), "utf8");
  await writeFile(latestPath, JSON.stringify(withArtifacts, null, 2), "utf8");
  const indexEntry = {
    completedIterations: withArtifacts.completedIterations,
    durationMs: withArtifacts.durationMs,
    finishedAt: withArtifacts.finishedAt,
    ok: withArtifacts.ok,
    requestedIterations: withArtifacts.requestedIterations,
    startedAt: withArtifacts.startedAt,
    targets: options.indexTargets ?? (Array.isArray(withArtifacts.targets)
      ? withArtifacts.targets.map((target) => ({
        completedIterations: target.completedIterations,
        reason: target.reason,
        skipped: target.skipped,
        target: target.target,
        totalBytes: target.totalBytes
      }))
      : []),
    totalBytes: withArtifacts.totalBytes,
    reportPath
  };
  const staleIndexEntry = {
    ...indexEntry,
    reportPath: join(outputDir, "stale-report.json")
  };
  const driftedLatestIndexEntry = {
    ...indexEntry,
    totalBytes: indexEntry.totalBytes + 1
  };
  const historicalIndexRows = Array.from({ length: options.prependHistoricalIndexRows ?? 0 }, (_, index) => ({
    ...indexEntry,
    finishedAt: `2026-06-26T23:59:${String(index).padStart(2, "0")}.000Z`,
    reportPath: join(outputDir, `historical-report-${index + 1}.json`),
    startedAt: `2026-06-26T23:58:${String(index).padStart(2, "0")}.000Z`
  }));
  const extraIndexRows = [
    ...(options.appendStaleIndexRow ? [staleIndexEntry] : []),
    ...(options.appendLatestIndexRowSummaryDrift ? [driftedLatestIndexEntry] : [])
  ];
  await writeFile(indexPath, `${[...historicalIndexRows, indexEntry, ...extraIndexRows].map((row) => JSON.stringify(row)).join("\n")}\n`, "utf8");
}

export async function writeSeriesProgressArtifacts(outputDir, targets, options = {}) {
  const latest = JSON.parse(await readFile(join(outputDir, "series-latest.json"), "utf8"));
  const startedAt = "2026-06-27T00:00:00.000Z";
  const requestedIterations = options.requestedIterations ?? 1;
  const startTargets = options.startTargets ?? targets;
  const seriesStartedTargets = options.seriesStartedTargets ?? startTargets;
  const runPlan = options.runPlan ?? {
    backend: "s3",
    bucketConfigured: true,
    endpointConfigured: false,
    outputDir,
    payloadBytes: "",
    requireConfig: true
  };
  await writeFile(join(outputDir, "series-start.json"), JSON.stringify({
    ok: true,
    kind: "storage_object_store_series_start",
    startedAt,
    requestedIterations,
    intervalMs: 0,
    targets: startTargets,
    runPlan
  }, null, 2), "utf8");
  const rows = [];
  if (options.prependProgressBeforeSeriesStarted) {
    rows.push({
      kind: "storage_object_store_series_progress",
      recordedAt: startedAt,
      event: "target_started",
      startedAt,
      target: "blob",
      requestedIterations
    });
  }
  rows.push(
    {
      kind: "storage_object_store_series_progress",
      recordedAt: startedAt,
      event: "series_started",
      startedAt,
      requestedIterations,
      intervalMs: 0,
      targets: seriesStartedTargets,
      runPlan
    }
  );
  if (options.duplicateSeriesStarted) {
    rows.push({
      kind: "storage_object_store_series_progress",
      recordedAt: startedAt,
      event: "series_started",
      startedAt,
      requestedIterations,
      intervalMs: 0,
      targets: seriesStartedTargets,
      runPlan
    });
  }
  const progressTargets = options.reverseTargetProgressOrder ? [...targets].reverse() : targets;
  for (const target of progressTargets) {
    rows.push({
      kind: "storage_object_store_series_progress",
      recordedAt: startedAt,
      event: "target_started",
      startedAt,
      target,
      requestedIterations: options.targetStartedRequestedIterationsMismatch && target === "blob"
        ? requestedIterations + 1
        : requestedIterations
    });
    const iterationStarted = {
      kind: "storage_object_store_series_progress",
      recordedAt: startedAt,
      event: "iteration_started",
      iteration: 1,
      startedAt,
      target
    };
    const iterationOutcome = options.skipped ? {
      kind: "storage_object_store_series_progress",
      recordedAt: startedAt,
      event: "iteration_skipped",
      iteration: 1,
      startedAt,
      target,
      skipped: true,
      reason: "PLATFORM_BLOB_BACKEND is local-fs"
    } : {
      kind: "storage_object_store_series_progress",
      recordedAt: startedAt,
      event: "iteration_completed",
      iteration: 1,
      startedAt,
      target,
      ...progressCompletedEvidence(target, options)
    };
    if (options.omitIterationStartedForTarget !== target) {
      if (options.putIterationStartedAfterCompletedForTarget === target) {
        rows.push(iterationOutcome);
        rows.push(iterationStarted);
      } else {
        rows.push(iterationStarted);
        rows.push(iterationOutcome);
      }
    } else {
      rows.push(iterationOutcome);
    }
    rows.push({
      kind: "storage_object_store_series_progress",
      recordedAt: startedAt,
      event: "target_finished",
      completedIterations: options.skipped ? 0 : 1,
      ...(options.skipped ? { reason: "PLATFORM_BLOB_BACKEND is local-fs" } : {
        totalBytes: options.targetMismatch && target === "blob" ? 2048 : options.payloadBytes ?? 1024
      }),
      skipped: options.skipped === true,
      startedAt,
      target
    });
    if (options.appendTargetProgressAfterTargetFinished && target === "blob") {
      rows.push({
        kind: "storage_object_store_series_progress",
        recordedAt: startedAt,
        event: "iteration_completed",
        iteration: 2,
        startedAt,
        target,
        ...progressCompletedEvidence(target, options)
      });
    }
  }
  if (!options.omitSeriesFinished) {
    const seriesFinishedRow = {
      kind: "storage_object_store_series_progress",
      recordedAt: latest.finishedAt,
      event: "series_finished",
      startedAt: latest.startedAt ?? startedAt,
      finishedAt: latest.finishedAt,
      durationMs: latest.durationMs,
      requestedIterations: latest.requestedIterations,
      completedIterations: latest.completedIterations,
      totalBytes: options.seriesFinishedTotalBytesMismatch ? latest.totalBytes + 1 : latest.totalBytes
    };
    rows.push(seriesFinishedRow);
    if (options.duplicateSeriesFinished) {
      rows.push({ ...seriesFinishedRow });
    }
    if (options.appendProgressAfterSeriesFinished) {
      rows.push({
        kind: "storage_object_store_series_progress",
        recordedAt: latest.finishedAt,
        event: "target_finished",
        completedIterations: 1,
        skipped: false,
        startedAt,
        target: "blob",
        totalBytes: 1024
      });
    }
  }
  if (options.appendStrayTargetProgressRow) {
    rows.splice(Math.max(rows.length - 1, 1), 0, {
      kind: "storage_object_store_series_progress",
      recordedAt: startedAt,
      event: "iteration_completed",
      iteration: 1,
      startedAt,
      target: "extra-target",
      ...progressCompletedEvidence("extra-target", options)
    });
  }
  if (options.includeSeriesFailed) {
    rows.push({
      kind: "storage_object_store_series_progress",
      recordedAt: latest.finishedAt,
      event: "series_failed",
      startedAt: latest.startedAt ?? startedAt,
      finishedAt: latest.finishedAt,
      durationMs: latest.durationMs,
      requestedIterations: latest.requestedIterations,
      completedIterations: latest.completedIterations,
      totalBytes: latest.totalBytes,
      error: "simulated failed series row"
    });
  }
  if (options.unsupportedProgressEvent) {
    rows.push({
      kind: "storage_object_store_series_progress",
      recordedAt: latest.finishedAt,
      event: "unsupported_progress_event",
      startedAt: latest.startedAt ?? startedAt
    });
  }
  const sequencedRows = rows.map((row, index) => ({
    sequence: index + 1,
    ...row
  }));
  if (options.breakProgressSequence && sequencedRows[2]) {
    sequencedRows[2].sequence += 1;
  }
  if (options.invalidRecordedAt && sequencedRows[1]) {
    sequencedRows[1].recordedAt = "not-a-date";
  }
  if (options.nonMonotonicRecordedAt && sequencedRows[2]) {
    sequencedRows[2].recordedAt = "2026-06-26T23:59:59.000Z";
  }
  if (options.unsupportedProgressKind && sequencedRows[0]) {
    sequencedRows[0].kind = "storage_object_store_series_report";
  }
  await writeFile(join(outputDir, "series-progress.jsonl"), `${sequencedRows.map((row) => JSON.stringify(row)).join("\n")}\n`, "utf8");
}

export function progressCompletedEvidence(target, options = {}) {
  const suffix = target === "project-resource" ? "b" : "a";
  const payloadBytes = options.payloadBytes ?? 1024;
  const sha256 = options.progressMismatch && target === "blob"
    ? "c".repeat(64)
    : suffix.repeat(64);
  return {
    blobRef: `s3://platform-blobs/foundry-platform/object-store-harness/${sha256}`,
    payloadBytes,
    sha256
  };
}

export function repeatSeriesRun(index, options = {}) {
  const payloadBytes = options.payloadBytes ?? 1024;
  const iterations = options.iterations ?? 2;
  const targetBytes = options.targetBytes ?? payloadBytes * iterations;
  const totalBytes = options.totalBytes ?? targetBytes * 2;
  const target = (name) => ({
    averageReadBytesPerSecond: options.read ?? 100,
    averageStreamBytesPerSecond: options.stream ?? 100,
    averageWriteBytesPerSecond: options.write ?? 100,
    completedIterations: options.targetCompletedIterations ?? iterations,
    target: name,
    totalBytes: options.targetTotalBytes ?? targetBytes
  });
  return {
    completedIterations: options.completedIterations ?? iterations * 2,
    durationMs: options.durationMs ?? 100,
    reportIndex: index,
    targets: [target("blob"), target("project-resource")],
    totalBytes
  };
}

export function realBucketTarget(target, backend, suffix, options = {}) {
  const sha256 = suffix.repeat(64);
  const payloadBytes = options.payloadBytes ?? 1024;
  const baseIteration = {
    backend,
    blobRef: `${backend}://platform-blobs/foundry-platform/object-store-harness/${sha256}`,
    bucket: "foundry-storage-harness",
    headObjectMs: 12,
    iteration: 1,
    payloadBytes,
    sha256,
    ...(options.bufferedReadSkipped === undefined ? {} : {
      bufferedReadSkipped: options.bufferedReadSkipped
    })
  };
  if (target === "project-resource") {
    return {
      averageReadBytesPerSecond: 2048,
      averageStreamBytesPerSecond: 2048,
      averageWriteBytesPerSecond: 2048,
      completedIterations: 1,
      iterations: [{
        ...baseIteration,
        cleanup: {
          deletedBlobs: 1,
          jobStatus: "succeeded",
          remainingBlobs: 0,
          workerStatus: "completed"
        },
        objectMetadata: {
          fileId: `file-${suffix}`,
          projectId: `project-${suffix}`,
          resourceId: `resource-${suffix}`,
          sha256,
          sizeBytes: String(payloadBytes),
          storageArea: "blobs"
        },
        project: {
          fileId: `file-${suffix}`,
          projectId: `project-${suffix}`,
          resourceId: `resource-${suffix}`
        }
      }],
      skipped: false,
      target,
      payloadBytes,
      totalBytes: payloadBytes
    };
  }
  return {
    averageReadBytesPerSecond: 2048,
    averageStreamBytesPerSecond: 2048,
    averageWriteBytesPerSecond: 2048,
    completedIterations: 1,
    iterations: [{
      ...baseIteration,
      cleanup: {
        deleted: true,
        remainingBlobs: 0,
        secondDeleteDeleted: false
      },
      objectMetadata: {
        harness: "storage_object_store_harness",
        sha256,
        sizeBytes: String(payloadBytes),
        storageArea: "blobs"
      }
    }],
    skipped: false,
    target,
    payloadBytes,
    totalBytes: payloadBytes
  };
}

export function parseJson(output) {
  const start = output.indexOf("{");
  assert.notEqual(start, -1, output);
  return JSON.parse(output.slice(start));
}
