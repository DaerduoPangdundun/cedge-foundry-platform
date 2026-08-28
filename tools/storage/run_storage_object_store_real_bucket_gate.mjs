import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);
const DEFAULT_OUTPUT_DIR = "artifacts/storage-object-store-series";

async function main() {
  const options = parseArgs(process.argv.slice(2));
  const preflight = realBucketPreflight(process.env);
  if (!preflight.ok || (options.failOnWarnings && preflight.warnings.length)) {
    const output = await withPreflightArtifacts(options.outputDir, {
      ok: false,
      kind: "storage_object_store_real_bucket_gate",
      phase: "preflight",
      outputDir: options.outputDir,
      warningFailure: preflight.ok && options.failOnWarnings,
      preflight
    });
    console.error(JSON.stringify(output, null, 2));
    process.exitCode = 1;
    return;
  }
  if (options.preflightOnly) {
    const output = await withPreflightArtifacts(options.outputDir, {
      ok: true,
      kind: "storage_object_store_real_bucket_gate",
      phase: "preflight",
      outputDir: options.outputDir,
      preflight
    });
    console.log(JSON.stringify(output, null, 2));
    return;
  }
  if (!options.yes) {
    const output = await withPreflightArtifacts(options.outputDir, {
      ok: false,
      kind: "storage_object_store_real_bucket_gate",
      phase: "confirmation",
      outputDir: options.outputDir,
      preflight,
      finding: finding("confirmation_required", "pass --yes to run the real bucket write/read/stream/delete gate")
    });
    console.error(JSON.stringify(output, null, 2));
    process.exitCode = 1;
    return;
  }
  const tsxCli = join(process.cwd(), "node_modules", "tsx", "dist", "cli.mjs");
  const seriesArgs = [
    tsxCli,
    "tools/storage/run_storage_object_store_series_harness.ts",
    "--target",
    options.target,
    "--require-config",
    "--output-dir",
    options.outputDir,
    ...forwardedHarnessArgs(options)
  ];
  const seriesRuns = [];
  for (let index = 1; index <= options.repeatCount; index += 1) {
    const series = await runChild(process.execPath, seriesArgs, childEnv(options));
    seriesRuns.push(series);
    if (series.exitCode === 0) continue;
    console.error(JSON.stringify({
      ok: false,
      kind: "storage_object_store_real_bucket_gate",
      phase: "series-harness",
      outputDir: options.outputDir,
      repeatCount: options.repeatCount,
      repeatIteration: index,
      seriesRuns: seriesRuns.map((run) => run.json),
      child: series.json
    }, null, 2));
    process.exitCode = series.exitCode;
    return;
  }
  const latestSeries = seriesRuns.at(-1);

  const status = await runChild(process.execPath, [
    "tools/storage/check_storage_object_store_series_status.mjs",
    "--output-dir",
    options.outputDir,
    "--profile",
    "real-bucket",
    "--strict",
    ...forwardedStatusArgs(options)
  ]);
  const repeatArtifacts = buildRepeatArtifactEvidence(
    seriesRuns.map((run) => run.json),
    status.json,
    options.repeatCount
  );
  const repeatPerformance = buildRepeatPerformanceEvidence(
    seriesRuns.map((run) => run.json),
    options
  );
  if (status.exitCode !== 0) {
    console.error(JSON.stringify({
      ok: false,
      kind: "storage_object_store_real_bucket_gate",
      phase: "status",
      outputDir: options.outputDir,
      repeatCount: options.repeatCount,
      repeatArtifacts,
      repeatPerformance,
      series: latestSeries.json,
      seriesRuns: seriesRuns.map((run) => run.json),
      child: status.json
    }, null, 2));
    process.exitCode = status.exitCode;
    return;
  }
  if (repeatPerformance.findings.length > 0) {
    console.error(JSON.stringify({
      ok: false,
      kind: "storage_object_store_real_bucket_gate",
      phase: "repeat-evidence",
      outputDir: options.outputDir,
      repeatCount: options.repeatCount,
      repeatArtifacts,
      repeatPerformance,
      series: latestSeries.json,
      seriesRuns: seriesRuns.map((run) => run.json),
      status: status.json
    }, null, 2));
    process.exitCode = 1;
    return;
  }

  console.log(JSON.stringify({
    ok: true,
    kind: "storage_object_store_real_bucket_gate",
    outputDir: options.outputDir,
    repeatCount: options.repeatCount,
    repeatArtifacts,
    repeatPerformance,
    preflight,
    series: latestSeries.json,
    seriesRuns: seriesRuns.map((run) => run.json),
    status: status.json
  }, null, 2));
}

function parseArgs(args) {
  return {
    failOnWarnings: args.includes("--fail-on-warnings"),
    intervalMs: stringArg(args, "--interval-ms"),
    iterations: stringArg(args, "--iterations"),
    minReadBytesPerSecond: stringArg(args, "--min-read-bytes-per-second"),
    minStreamBytesPerSecond: stringArg(args, "--min-stream-bytes-per-second"),
    minWriteBytesPerSecond: stringArg(args, "--min-write-bytes-per-second"),
    outputDir: stringArg(args, "--output-dir") ?? process.env.PLATFORM_STORAGE_OBJECT_STORE_SERIES_OUTPUT_DIR ?? DEFAULT_OUTPUT_DIR,
    payloadBytes: stringArg(args, "--payload-bytes"),
    preflightOnly: args.includes("--preflight-only"),
    requireFinishedWithinMs: stringArg(args, "--require-finished-within-ms"),
    requireMinDurationMs: stringArg(args, "--require-min-duration-ms"),
    repeatCount: positiveIntegerArg(args, "--repeat-count", 1),
    target: storageTarget(stringArg(args, "--target") ?? "both"),
    yes: args.includes("--yes")
  };
}

function childEnv(options) {
  const payloadBytes = Number(options.payloadBytes);
  return {
    ...process.env,
    ...(options.payloadBytes === undefined
      ? {}
      : {
        ...(options.target === "blob" ? {} : {
          PLATFORM_PROJECT_RESOURCE_MAX_UPLOADED_FILE_BYTES: Number.isFinite(payloadBytes) && payloadBytes > 0
            ? String(Math.floor(payloadBytes))
            : process.env.PLATFORM_PROJECT_RESOURCE_MAX_UPLOADED_FILE_BYTES
        }),
        PLATFORM_STORAGE_OBJECT_STORE_HARNESS_BYTES: options.payloadBytes,
        ...(options.target === "blob" && Number.isFinite(payloadBytes) && payloadBytes > 0 ? {
          PLATFORM_STORAGE_OBJECT_STORE_HARNESS_MAX_BYTES: String(Math.max(
            Math.floor(payloadBytes),
            Number(process.env.PLATFORM_STORAGE_OBJECT_STORE_HARNESS_MAX_BYTES) || 0
          ))
        } : {})
      })
  };
}

function forwardedHarnessArgs(options) {
  return [
    ...optionPair("--iterations", options.iterations),
    ...optionPair("--interval-ms", options.intervalMs)
  ];
}

function forwardedStatusArgs(options) {
  return [
    ...optionPair("--require-finished-within-ms", options.requireFinishedWithinMs),
    ...optionPair("--require-min-duration-ms", options.requireMinDurationMs),
    ...optionPair("--require-completed-iterations-exact", expectedCompletedIterations(options)),
    ...optionPair("--require-target-completed-iterations-exact", expectedTargetCompletedIterations(options)),
    ...optionPair("--require-payload-bytes", options.payloadBytes),
    ...optionPair("--require-target-total-bytes-exact", expectedTargetTotalBytes(options)),
    ...optionPair("--require-total-bytes-exact", expectedTotalBytes(options)),
    ...optionPair("--min-index-rows", String(options.repeatCount)),
    ...optionPair("--min-distinct-index-report-paths", String(options.repeatCount)),
    ...optionPair("--require-target", options.target),
    ...(requiresBufferedReadSkip(options) ? ["--require-buffered-read-skipped"] : []),
    ...optionPair("--min-write-bytes-per-second", options.minWriteBytesPerSecond),
    ...optionPair("--min-read-bytes-per-second", options.minReadBytesPerSecond),
    ...optionPair("--min-stream-bytes-per-second", options.minStreamBytesPerSecond)
  ];
}

function expectedTotalBytes(options) {
  const targetTotalBytes = expectedTargetTotalBytes(options);
  if (targetTotalBytes === undefined) return undefined;
  return String(Number(targetTotalBytes) * targetCount(options));
}

function expectedCompletedIterations(options) {
  const targetCompletedIterations = expectedTargetCompletedIterations(options);
  if (targetCompletedIterations === undefined) return undefined;
  return String(Number(targetCompletedIterations) * targetCount(options));
}

function targetCount(options) {
  return options.target === "both" ? 2 : 1;
}

function requiresBufferedReadSkip(options) {
  const payloadBytes = Number(options.payloadBytes);
  return options.target === "blob" && Number.isFinite(payloadBytes) && payloadBytes > 64 * 1024 * 1024;
}

function storageTarget(value) {
  if (["blob", "project-resource", "both"].includes(value)) return value;
  throw new Error("--target must be blob, project-resource, or both");
}

function expectedTargetCompletedIterations(options) {
  if (options.iterations === undefined) return undefined;
  const iterations = Number(options.iterations);
  if (!Number.isFinite(iterations) || iterations <= 0) return undefined;
  return String(Math.floor(iterations));
}

function expectedTargetTotalBytes(options) {
  if (options.payloadBytes === undefined || options.iterations === undefined) return undefined;
  const payloadBytes = Number(options.payloadBytes);
  const iterations = Number(options.iterations);
  if (!Number.isFinite(payloadBytes) || payloadBytes <= 0 || !Number.isFinite(iterations) || iterations <= 0) {
    return undefined;
  }
  return String(Math.floor(payloadBytes) * Math.floor(iterations));
}

function optionPair(name, value) {
  return value === undefined ? [] : [name, value];
}

async function withPreflightArtifacts(outputDir, result) {
  const artifacts = await writePreflightArtifacts(outputDir, result);
  return {
    ...result,
    artifacts
  };
}

async function writePreflightArtifacts(outputDir, result) {
  await mkdir(outputDir, { recursive: true });
  const reportPath = join(outputDir, `storage-object-store-real-bucket-preflight-${safeTimestamp(result.preflight.generatedAt ?? new Date().toISOString())}.json`);
  const latestPath = join(outputDir, "real-bucket-preflight-latest.json");
  const indexPath = join(outputDir, "real-bucket-preflight-index.jsonl");
  const artifacts = {
    outputDir,
    reportPath,
    latestPath,
    indexPath
  };
  const report = {
    ...result,
    artifacts
  };
  await writeFile(reportPath, `${JSON.stringify(report, null, 2)}\n`, "utf8");
  await writeFile(latestPath, `${JSON.stringify(report, null, 2)}\n`, "utf8");
  await writeFile(indexPath, `${JSON.stringify(preflightIndexRow(report))}\n`, { encoding: "utf8", flag: "a" });
  return artifacts;
}

function preflightIndexRow(report) {
  return {
    kind: "storage_object_store_real_bucket_preflight_index",
    generatedAt: report.preflight.generatedAt,
    reportPath: report.artifacts?.reportPath,
    ok: report.ok === true,
    phase: report.phase,
    warningFailure: report.warningFailure === true,
    backend: report.preflight?.backend,
    bucketConfigured: report.preflight?.bucketConfigured === true,
    credentialsMode: report.preflight?.credentialsMode,
    endpointConfigured: report.preflight?.endpointConfigured === true,
    findings: Array.isArray(report.preflight?.findings) ? report.preflight.findings.map((finding) => finding.code).filter(Boolean) : [],
    warnings: Array.isArray(report.preflight?.warnings) ? report.preflight.warnings.map((warning) => warning.code).filter(Boolean) : []
  };
}

function safeTimestamp(value) {
  return value.replace(/[:.]/g, "-");
}

function stringArg(args, name) {
  const index = args.indexOf(name);
  return index === -1 ? undefined : args[index + 1];
}

function positiveIntegerArg(args, name, fallback) {
  const value = Number(stringArg(args, name));
  return Number.isFinite(value) && value > 0 ? Math.floor(value) : fallback;
}

function buildRepeatArtifactEvidence(seriesRuns, statusJson, repeatCount) {
  const reportPaths = seriesRuns
    .map((run) => run?.artifacts?.reportPath)
    .filter((value) => typeof value === "string" && value.length > 0);
  const statusArtifactIndex = statusJson?.summary?.artifactIndex ?? {};
  const latestSeriesReportPath = reportPaths.at(-1);
  return {
    repeatCount,
    reportPaths,
    distinctReportPaths: new Set(reportPaths).size,
    latestSeriesReportPath,
    statusReportPath: statusArtifactIndex.reportPath,
    latestSeriesReportMatched: Boolean(latestSeriesReportPath && latestSeriesReportPath === statusArtifactIndex.reportPath),
    statusIndexRows: numberField(statusArtifactIndex.indexRows),
    statusDistinctIndexReportPaths: numberField(statusArtifactIndex.distinctIndexReportPaths),
    statusLatestIndexReportPath: statusArtifactIndex.latestIndexReportPath
  };
}

function buildRepeatPerformanceEvidence(seriesRuns, options) {
  const findings = [];
  const expectedRunCompletedIterations = optionalNumber(expectedCompletedIterations(options));
  const expectedTargetIterations = optionalNumber(expectedTargetCompletedIterations(options));
  const expectedRunTotalBytes = optionalNumber(expectedTotalBytes(options));
  const expectedTargetBytes = optionalNumber(expectedTargetTotalBytes(options));
  const requiredMinDurationMs = optionalNumber(options.requireMinDurationMs);
  const minWriteBytesPerSecond = optionalNumber(options.minWriteBytesPerSecond);
  const minReadBytesPerSecond = optionalNumber(options.minReadBytesPerSecond);
  const minStreamBytesPerSecond = optionalNumber(options.minStreamBytesPerSecond);
  const runs = seriesRuns.map((run, index) => {
    const runIndex = index + 1;
    const durationMs = numberField(run?.durationMs);
    const completedIterations = numberField(run?.completedIterations);
    const totalBytes = numberField(run?.totalBytes);
    if (expectedRunCompletedIterations !== undefined && completedIterations !== expectedRunCompletedIterations) {
      findings.push(finding(
        "repeat_completed_iterations_not_verified",
        `run ${runIndex} completedIterations ${completedIterations} does not match required completedIterations ${expectedRunCompletedIterations}`
      ));
    }
    if (expectedRunTotalBytes !== undefined && totalBytes !== expectedRunTotalBytes) {
      findings.push(finding(
        "repeat_total_bytes_not_verified",
        `run ${runIndex} totalBytes ${totalBytes} does not match required totalBytes ${expectedRunTotalBytes}`
      ));
    }
    if (requiredMinDurationMs !== undefined && durationMs < requiredMinDurationMs) {
      findings.push(finding(
        "repeat_duration_not_verified",
        `run ${runIndex} durationMs ${durationMs} is below ${requiredMinDurationMs}`
      ));
    }
    return {
      runIndex,
      completedIterations,
      durationMs,
      totalBytes,
      targets: repeatTargetPerformance(
        Array.isArray(run?.targets) ? run.targets : [],
        runIndex,
        {
          expectedTargetBytes,
          expectedTargetIterations,
          minReadBytesPerSecond,
          minStreamBytesPerSecond,
          minWriteBytesPerSecond
        },
        findings
      )
    };
  });
  const targetNames = [...new Set(runs.flatMap((run) => run.targets.map((target) => target.target)))];
  return {
    ok: findings.length === 0,
    repeatCount: options.repeatCount,
    runCount: runs.length,
    totalBytes: runs.reduce((sum, run) => sum + run.totalBytes, 0),
    totalDurationMs: runs.reduce((sum, run) => sum + run.durationMs, 0),
    minDurationMs: minNumber(runs.map((run) => run.durationMs)),
    maxDurationMs: maxNumber(runs.map((run) => run.durationMs)),
    targets: targetNames.map((targetName) => repeatTargetAggregate(runs, targetName)),
    runs,
    findings
  };
}

function repeatTargetPerformance(targets, runIndex, thresholds, findings) {
  return targets.map((target) => {
    const summary = {
      completedIterations: numberField(target?.completedIterations),
      readBytesPerSecond: numberField(target?.averageReadBytesPerSecond),
      streamBytesPerSecond: numberField(target?.averageStreamBytesPerSecond),
      target: target?.target,
      totalBytes: numberField(target?.totalBytes),
      writeBytesPerSecond: numberField(target?.averageWriteBytesPerSecond)
    };
    if (thresholds.expectedTargetIterations !== undefined && summary.completedIterations !== thresholds.expectedTargetIterations) {
      findings.push(finding(
        "repeat_target_iterations_not_verified",
        `run ${runIndex} target ${summary.target} completedIterations ${summary.completedIterations} does not match required target completedIterations ${thresholds.expectedTargetIterations}`
      ));
    }
    if (thresholds.expectedTargetBytes !== undefined && summary.totalBytes !== thresholds.expectedTargetBytes) {
      findings.push(finding(
        "repeat_target_total_bytes_not_verified",
        `run ${runIndex} target ${summary.target} totalBytes ${summary.totalBytes} does not match required target totalBytes ${thresholds.expectedTargetBytes}`
      ));
    }
    assertRepeatThroughput(findings, runIndex, summary.target, "write", summary.writeBytesPerSecond, thresholds.minWriteBytesPerSecond);
    assertRepeatThroughput(findings, runIndex, summary.target, "read", summary.readBytesPerSecond, thresholds.minReadBytesPerSecond);
    assertRepeatThroughput(findings, runIndex, summary.target, "stream", summary.streamBytesPerSecond, thresholds.minStreamBytesPerSecond);
    return summary;
  });
}

function assertRepeatThroughput(findings, runIndex, target, kind, actual, threshold) {
  if (threshold === undefined || actual >= threshold) return;
  findings.push(finding(
    "repeat_throughput_not_verified",
    `run ${runIndex} target ${target} ${kind}BytesPerSecond ${actual} is below ${threshold}`
  ));
}

function repeatTargetAggregate(runs, targetName) {
  const targetRuns = runs
    .map((run) => run.targets.find((target) => target.target === targetName))
    .filter(Boolean);
  return {
    target: targetName,
    runCount: targetRuns.length,
    completedIterations: targetRuns.reduce((sum, target) => sum + target.completedIterations, 0),
    totalBytes: targetRuns.reduce((sum, target) => sum + target.totalBytes, 0),
    minReadBytesPerSecond: minNumber(targetRuns.map((target) => target.readBytesPerSecond)),
    minStreamBytesPerSecond: minNumber(targetRuns.map((target) => target.streamBytesPerSecond)),
    minWriteBytesPerSecond: minNumber(targetRuns.map((target) => target.writeBytesPerSecond))
  };
}

function optionalNumber(value) {
  if (value === undefined) return undefined;
  const numeric = Number(value);
  return Number.isFinite(numeric) ? numeric : undefined;
}

function minNumber(values) {
  const numeric = values.filter((value) => Number.isFinite(value));
  return numeric.length ? Math.min(...numeric) : 0;
}

function maxNumber(values) {
  const numeric = values.filter((value) => Number.isFinite(value));
  return numeric.length ? Math.max(...numeric) : 0;
}

function numberField(value) {
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

function realBucketPreflight(env) {
  const backend = (env.PLATFORM_BLOB_BACKEND ?? "local-fs").trim();
  const findings = [];
  const warnings = [];
  if (backend !== "s3" && backend !== "oss") {
    findings.push(finding("backend_not_object_store", "PLATFORM_BLOB_BACKEND must be s3 or oss"));
  }
  const prefix = backend === "oss" ? "PLATFORM_BLOB_OSS" : "PLATFORM_BLOB_S3";
  const bucket = env[`${prefix}_BUCKET`]?.trim() ?? "";
  const accessKeyConfigured = Boolean(env[`${prefix}_ACCESS_KEY_ID`]?.trim());
  const secretAccessKeyConfigured = Boolean(env[`${prefix}_SECRET_ACCESS_KEY`]?.trim());
  const endpointConfigured = Boolean(env[`${prefix}_ENDPOINT`]?.trim());
  const forcePathStyle = env[`${prefix}_FORCE_PATH_STYLE`]?.trim().toLowerCase() === "true";
  if ((backend === "s3" || backend === "oss") && !bucket) {
    findings.push(finding("bucket_missing", `${prefix}_BUCKET is required`));
  }
  if ((backend === "s3" || backend === "oss") && accessKeyConfigured !== secretAccessKeyConfigured) {
    findings.push(finding("credentials_incomplete", `${prefix}_ACCESS_KEY_ID and ${prefix}_SECRET_ACCESS_KEY must be configured together`));
  }
  if ((backend === "s3" || backend === "oss") && endpointConfigured && !forcePathStyle) {
    warnings.push(finding("endpoint_without_path_style", `${prefix}_FORCE_PATH_STYLE=true is often required for S3-compatible custom endpoints`));
  }
  return {
    ok: findings.length === 0,
    generatedAt: new Date().toISOString(),
    accessKeyConfigured,
    backend,
    bucketConfigured: Boolean(bucket),
    credentialsMode: credentialsMode(accessKeyConfigured, secretAccessKeyConfigured),
    endpointConfigured,
    forcePathStyle,
    prefix: env[`${prefix}_PREFIX`]?.trim() ?? "",
    region: env[`${prefix}_REGION`]?.trim() || "us-east-1",
    secretAccessKeyConfigured,
    findings,
    warnings
  };
}

function credentialsMode(accessKeyConfigured, secretAccessKeyConfigured) {
  if (accessKeyConfigured && secretAccessKeyConfigured) return "explicit";
  if (accessKeyConfigured || secretAccessKeyConfigured) return "incomplete";
  return "ambient";
}

function finding(code, message) {
  return { code, message };
}

async function runChild(command, args, env = process.env) {
  try {
    const { stdout, stderr } = await execFileAsync(command, args, {
      env,
      maxBuffer: 32 * 1024 * 1024
    });
    return {
      exitCode: 0,
      json: parseJson(stdout || stderr)
    };
  } catch (error) {
    const output = `${error.stdout ?? ""}${error.stderr ?? ""}`;
    return {
      exitCode: Number(error.code ?? 1),
      json: parseJson(output || error.message || "")
    };
  }
}

export const testInternals = {
  buildRepeatArtifactEvidence,
  buildRepeatPerformanceEvidence,
  forwardedStatusArgs,
  parseArgs,
  realBucketPreflight,
  requiresBufferedReadSkip,
  storageTarget,
  targetCount
};

function parseJson(output) {
  const start = output.indexOf("{");
  assert.notEqual(start, -1, output);
  return JSON.parse(output.slice(start));
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error(JSON.stringify({
      ok: false,
      kind: "storage_object_store_real_bucket_gate",
      error: error instanceof Error ? error.message : String(error)
    }, null, 2));
    process.exitCode = 1;
  });
}
