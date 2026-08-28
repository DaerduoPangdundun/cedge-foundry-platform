import { readFile } from "node:fs/promises";
import { join } from "node:path";

const DEFAULT_OUTPUT_DIR = "artifacts/storage-object-store-series";

async function main() {
  const options = parseArgs(process.argv.slice(2));
  const latestPath = join(options.outputDir, "series-latest.json");
  const report = JSON.parse(await readFile(latestPath, "utf8"));
  const targets = Array.isArray(report.targets) ? report.targets : [];
  const reportTargets = targets.map((target) => target?.target).filter(Boolean);
  const findings = [];

  if (report.ok !== true) {
    findings.push(finding("report_not_ok", "series report ok field is not true"));
  }
  if (numberField(report.completedIterations) < options.minCompletedIterations) {
    findings.push(finding(
      "insufficient_completed_iterations",
      `completedIterations ${numberField(report.completedIterations)} is below ${options.minCompletedIterations}`
    ));
  }
  if (
    options.requiredCompletedIterationsExact !== undefined &&
    numberField(report.completedIterations) !== options.requiredCompletedIterationsExact
  ) {
    findings.push(finding(
      "completed_iterations_not_verified",
      `completedIterations ${numberField(report.completedIterations)} does not match required completedIterations ${options.requiredCompletedIterationsExact}`
    ));
  }
  if (numberField(report.totalBytes) < options.minTotalBytes) {
    findings.push(finding(
      "insufficient_total_bytes",
      `totalBytes ${numberField(report.totalBytes)} is below ${options.minTotalBytes}`
    ));
  }
  if (
    options.requiredTotalBytesExact !== undefined &&
    numberField(report.totalBytes) !== options.requiredTotalBytesExact
  ) {
    findings.push(finding(
      "total_bytes_not_verified",
      `totalBytes ${numberField(report.totalBytes)} does not match required totalBytes ${options.requiredTotalBytesExact}`
    ));
  }
  if (options.requireFinishedWithinMs !== undefined) {
    const finishedAtMs = Date.parse(String(report.finishedAt ?? ""));
    if (!Number.isFinite(finishedAtMs)) {
      findings.push(finding("missing_finished_at", "series report finishedAt is missing or invalid"));
    } else {
      const ageMs = Date.now() - finishedAtMs;
      if (ageMs > options.requireFinishedWithinMs) {
        findings.push(finding(
          "stale_evidence",
          `series report ageMs ${ageMs} exceeds ${options.requireFinishedWithinMs}`
        ));
      }
    }
  }
  if (options.requireMinDurationMs !== undefined) {
    const durationMs = reportDurationMs(report);
    if (durationMs < options.requireMinDurationMs) {
      findings.push(finding(
        "insufficient_duration",
        `durationMs ${durationMs} is below ${options.requireMinDurationMs}`
      ));
    }
  }
  if (options.requiredTargets.length && !sameStringArray(reportTargets, options.requiredTargets)) {
    findings.push(finding(
      "target_set_not_verified",
      `series report targets ${reportTargets.join(",")} do not match required targets ${options.requiredTargets.join(",")}`
    ));
  }
  for (const target of options.requiredTargets) {
    const summary = targets.find((candidate) => candidate?.target === target);
    if (!summary) {
      findings.push(finding("missing_target", `missing target ${target}`));
      continue;
    }
    if (!options.allowSkipped && summary.skipped === true) {
      findings.push(finding("target_skipped", `target ${target} was skipped`));
    }
    if (numberField(summary.completedIterations) < options.minCompletedIterationsPerTarget) {
      findings.push(finding(
        "insufficient_target_iterations",
        `target ${target} completedIterations ${numberField(summary.completedIterations)} is below ${options.minCompletedIterationsPerTarget}`
      ));
    }
    if (
      options.requiredTargetCompletedIterationsExact !== undefined &&
      summary.skipped !== true &&
      numberField(summary.completedIterations) !== options.requiredTargetCompletedIterationsExact
    ) {
      findings.push(finding(
        "target_completed_iterations_not_verified",
        `target ${target} completedIterations ${numberField(summary.completedIterations)} does not match required target completedIterations ${options.requiredTargetCompletedIterationsExact}`
      ));
    }
    assertMinimumThroughput(findings, summary, target, "write", options.minWriteBytesPerSecond);
    assertMinimumThroughput(findings, summary, target, "read", options.minReadBytesPerSecond);
    assertMinimumThroughput(findings, summary, target, "stream", options.minStreamBytesPerSecond);
    if (options.requiredBackends.length && summary.skipped !== true) {
      assertBackendEvidence(findings, summary, target, options.requiredBackends);
    }
    if (options.requireIterationIntegrity && summary.skipped !== true) {
      assertIterationIntegrity(findings, summary, target);
    }
    if (options.requiredPayloadBytes !== undefined && summary.skipped !== true) {
      assertPayloadBytes(findings, summary, target, options.requiredPayloadBytes);
    }
    if (options.requiredTargetTotalBytesExact !== undefined && summary.skipped !== true) {
      assertTargetTotalBytes(findings, summary, target, options.requiredTargetTotalBytesExact);
    }
    if (options.requireObjectMetadata && summary.skipped !== true) {
      assertObjectMetadata(findings, summary, target);
    }
    if (options.requireUniqueObjects && summary.skipped !== true) {
      assertUniqueObjects(findings, summary, target);
    }
    if (options.requireCleanup && summary.skipped !== true) {
      assertCleanup(findings, summary, target);
    }
    if (options.requireBufferedReadSkipped && target === "blob" && summary.skipped !== true) {
      assertBufferedReadSkipped(findings, summary);
    }
  }
  const progressEvidence = options.requireProgressArtifacts
    ? await progressArtifactEvidence(options.outputDir, report, targets, options.requiredTargets, options, findings)
    : undefined;
  const artifactIndexSummary = options.requireArtifactIndex
    ? await artifactIndexEvidence(options.outputDir, report, latestPath, options, findings)
    : undefined;

  const result = {
    ok: findings.length === 0,
    kind: "storage_object_store_series_status",
    outputDir: options.outputDir,
    latestPath,
    strict: options.strict,
    summary: {
      completedIterations: numberField(report.completedIterations),
      durationMs: reportDurationMs(report),
      finishedAt: report.finishedAt,
      requestedIterations: numberField(report.requestedIterations),
      startedAt: report.startedAt,
      targets: targets.map((target) => ({
        completedIterations: numberField(target.completedIterations),
        reason: target.reason,
        skipped: target.skipped === true,
        target: target.target,
        totalBytes: numberField(target.totalBytes),
        throughput: {
          readBytesPerSecond: numberField(target.averageReadBytesPerSecond),
          streamBytesPerSecond: numberField(target.averageStreamBytesPerSecond),
          writeBytesPerSecond: numberField(target.averageWriteBytesPerSecond)
        }
      })),
      totalBytes: numberField(report.totalBytes),
      progressArtifacts: progressEvidence,
      artifactIndex: artifactIndexSummary
    },
    findings
  };
  console.log(JSON.stringify(result, null, 2));
  if (options.strict && findings.length) {
    process.exitCode = 1;
  }
}

function parseArgs(args) {
  const profile = stringArg(args, "--profile", "");
  const requireTarget = stringArg(args, "--require-target", "");
  const realBucketProfile = profile === "real-bucket";
  if (profile && !realBucketProfile) {
    throw new Error("--profile must be real-bucket");
  }
  return {
    allowSkipped: args.includes("--allow-skipped"),
    minCompletedIterations: nonNegativeIntegerArg(args, "--min-completed-iterations", realBucketProfile ? 1 : 0),
    minCompletedIterationsPerTarget: nonNegativeIntegerArg(args, "--min-completed-iterations-per-target", realBucketProfile ? 1 : 0),
    minReadBytesPerSecond: nonNegativeIntegerArg(args, "--min-read-bytes-per-second", 0),
    minDistinctIndexReportPaths: nonNegativeIntegerArg(args, "--min-distinct-index-report-paths", 0),
    minIndexRows: nonNegativeIntegerArg(args, "--min-index-rows", 0),
    minStreamBytesPerSecond: nonNegativeIntegerArg(args, "--min-stream-bytes-per-second", 0),
    minTotalBytes: nonNegativeIntegerArg(args, "--min-total-bytes", realBucketProfile ? 1 : 0),
    minWriteBytesPerSecond: nonNegativeIntegerArg(args, "--min-write-bytes-per-second", 0),
    outputDir: stringArg(args, "--output-dir", process.env.PLATFORM_STORAGE_OBJECT_STORE_SERIES_OUTPUT_DIR || DEFAULT_OUTPUT_DIR),
    profile,
    requireArtifactIndex: realBucketProfile ||
      args.includes("--require-artifact-index") ||
      nonNegativeIntegerArg(args, "--min-index-rows", 0) > 0 ||
      nonNegativeIntegerArg(args, "--min-distinct-index-report-paths", 0) > 0,
    requireBufferedReadSkipped: args.includes("--require-buffered-read-skipped"),
    requiredCompletedIterationsExact: optionalPositiveIntegerArg(args, "--require-completed-iterations-exact"),
    requiredBackends: requiredBackends(stringArg(args, "--require-backend", realBucketProfile ? "s3,oss" : "")),
    requireCleanup: realBucketProfile || args.includes("--require-cleanup"),
    requireFinishedWithinMs: optionalNonNegativeIntegerArg(args, "--require-finished-within-ms"),
    requireMinDurationMs: optionalNonNegativeIntegerArg(args, "--require-min-duration-ms"),
    requireIterationIntegrity: realBucketProfile || args.includes("--require-iteration-integrity"),
    requireObjectMetadata: realBucketProfile || args.includes("--require-object-metadata"),
    requireObjectStoreRunPlan: realBucketProfile || args.includes("--require-object-store-run-plan"),
    requiredPayloadBytes: optionalPositiveIntegerArg(args, "--require-payload-bytes"),
    requiredTargetCompletedIterationsExact: optionalPositiveIntegerArg(args, "--require-target-completed-iterations-exact"),
    requiredTargetTotalBytesExact: optionalPositiveIntegerArg(args, "--require-target-total-bytes-exact"),
    requiredTotalBytesExact: optionalPositiveIntegerArg(args, "--require-total-bytes-exact"),
    requireProgressArtifacts: realBucketProfile || args.includes("--require-progress-artifacts"),
    requireUniqueObjects: realBucketProfile || args.includes("--require-unique-objects"),
    requiredTargets: requiredTargets(requireTarget || (realBucketProfile ? "both" : "")),
    strict: args.includes("--strict")
  };
}

function requiredTargets(value) {
  if (!value) return [];
  if (value === "blob") return ["blob"];
  if (value === "project-resource") return ["project-resource"];
  if (value === "both") return ["blob", "project-resource"];
  return value.split(",").map((item) => item.trim()).filter(Boolean);
}

function requiredBackends(value) {
  return value.split(",").map((item) => item.trim()).filter(Boolean);
}

function stringArg(args, name, fallback) {
  const index = args.indexOf(name);
  return index === -1 ? fallback : args[index + 1] ?? fallback;
}

function nonNegativeIntegerArg(args, name, fallback) {
  const index = args.indexOf(name);
  if (index === -1) return fallback;
  const value = Number(args[index + 1]);
  if (!Number.isFinite(value)) return fallback;
  return Math.max(0, Math.floor(value));
}

function optionalNonNegativeIntegerArg(args, name) {
  const index = args.indexOf(name);
  if (index === -1) return undefined;
  const value = Number(args[index + 1]);
  return Number.isFinite(value) ? Math.max(0, Math.floor(value)) : undefined;
}

function optionalPositiveIntegerArg(args, name) {
  const index = args.indexOf(name);
  if (index === -1) return undefined;
  const value = Number(args[index + 1]);
  return Number.isFinite(value) && value > 0 ? Math.floor(value) : undefined;
}

function numberField(value) {
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

function reportDurationMs(report) {
  const explicit = numberField(report.durationMs);
  if (explicit > 0) return explicit;
  const startedAtMs = Date.parse(String(report.startedAt ?? ""));
  const finishedAtMs = Date.parse(String(report.finishedAt ?? ""));
  if (!Number.isFinite(startedAtMs) || !Number.isFinite(finishedAtMs)) return 0;
  return Math.max(0, finishedAtMs - startedAtMs);
}

function assertMinimumThroughput(findings, summary, target, kind, minimum) {
  if (minimum <= 0) return;
  const field = `average${kind[0].toUpperCase()}${kind.slice(1)}BytesPerSecond`;
  const actual = numberField(summary[field]);
  if (actual < minimum) {
    findings.push(finding(
      `insufficient_${kind}_throughput`,
      `target ${target} ${field} ${actual} is below ${minimum}`
    ));
  }
}

function assertBackendEvidence(findings, summary, target, allowedBackends) {
  const iterations = Array.isArray(summary.iterations) ? summary.iterations : [];
  if (!iterations.length) {
    findings.push(finding("missing_backend_iterations", `target ${target} has no iterations to verify backend`));
    return;
  }
  for (const iteration of iterations) {
    const label = `target ${target} iteration ${iteration?.iteration ?? "unknown"}`;
    const backend = typeof iteration?.backend === "string" ? iteration.backend : "";
    const bucket = typeof iteration?.bucket === "string" ? iteration.bucket : "";
    const blobRef = typeof iteration?.blobRef === "string" ? iteration.blobRef : "";
    if (!allowedBackends.includes(backend)) {
      findings.push(finding("backend_not_verified", `${label} backend ${backend || "(missing)"} is not one of ${allowedBackends.join(",")}`));
      continue;
    }
    if (!bucket || !blobRef.startsWith(`${backend}://platform-blobs/`)) {
      findings.push(finding("backend_not_verified", `${label} is missing bucket or ${backend} blobRef evidence`));
    }
  }
}

function assertIterationIntegrity(findings, summary, target) {
  const iterations = Array.isArray(summary.iterations) ? summary.iterations : [];
  if (!iterations.length) {
    findings.push(finding("missing_iteration_integrity", `target ${target} has no iterations to verify object integrity`));
    return;
  }
  for (const iteration of iterations) {
    const label = `target ${target} iteration ${iteration?.iteration ?? "unknown"}`;
    const payloadBytes = numberField(iteration?.payloadBytes);
    const blobRef = typeof iteration?.blobRef === "string" ? iteration.blobRef : "";
    const sha256 = typeof iteration?.sha256 === "string" ? iteration.sha256 : "";
    const headObjectMs = numberField(iteration?.headObjectMs);
    if (payloadBytes <= 0 || !blobRef || !/^[a-f0-9]{64}$/.test(sha256) || headObjectMs <= 0) {
      findings.push(finding("iteration_integrity_not_verified", `${label} is missing payload/blobRef/sha256/headObject evidence`));
    }
  }
}

function assertPayloadBytes(findings, summary, target, expectedPayloadBytes) {
  const summaryPayloadBytes = numberField(summary.payloadBytes);
  if (summaryPayloadBytes !== expectedPayloadBytes) {
    findings.push(finding(
      "payload_bytes_not_verified",
      `target ${target} summary payloadBytes ${summaryPayloadBytes} does not match required payloadBytes ${expectedPayloadBytes}`
    ));
  }
  const iterations = Array.isArray(summary.iterations) ? summary.iterations : [];
  if (!iterations.length) {
    findings.push(finding("payload_bytes_not_verified", `target ${target} has no iterations to verify payloadBytes`));
    return;
  }
  for (const iteration of iterations) {
    const actual = numberField(iteration?.payloadBytes);
    if (actual !== expectedPayloadBytes) {
      findings.push(finding(
        "payload_bytes_not_verified",
        `target ${target} iteration ${iteration?.iteration ?? "unknown"} payloadBytes ${actual} does not match required payloadBytes ${expectedPayloadBytes}`
      ));
    }
  }
}

function assertTargetTotalBytes(findings, summary, target, expectedTargetTotalBytes) {
  const actual = numberField(summary.totalBytes);
  if (actual !== expectedTargetTotalBytes) {
    findings.push(finding(
      "target_total_bytes_not_verified",
      `target ${target} totalBytes ${actual} does not match required target totalBytes ${expectedTargetTotalBytes}`
    ));
  }
}

function assertObjectMetadata(findings, summary, target) {
  const iterations = Array.isArray(summary.iterations) ? summary.iterations : [];
  if (!iterations.length) {
    findings.push(finding("missing_object_metadata_iterations", `target ${target} has no iterations to verify object metadata`));
    return;
  }
  for (const iteration of iterations) {
    const label = `target ${target} iteration ${iteration?.iteration ?? "unknown"}`;
    const metadata = objectField(iteration?.objectMetadata);
    const payloadBytes = numberField(iteration?.payloadBytes);
    const sha256 = typeof iteration?.sha256 === "string" ? iteration.sha256 : "";
    if (
      metadata.sha256 !== sha256 ||
      metadata.sizeBytes !== String(payloadBytes) ||
      metadata.storageArea !== "blobs"
    ) {
      findings.push(finding("object_metadata_not_verified", `${label} metadata sha256/sizeBytes/storageArea does not match the payload`));
      continue;
    }
    if (target === "blob" && metadata.harness !== "storage_object_store_harness") {
      findings.push(finding("object_metadata_not_verified", `${label} metadata harness marker is missing`));
    }
    if (target === "project-resource") {
      const project = objectField(iteration?.project);
      if (
        !metadata.projectId ||
        !metadata.resourceId ||
        !metadata.fileId ||
        metadata.projectId !== project.projectId ||
        metadata.resourceId !== project.resourceId ||
        metadata.fileId !== project.fileId
      ) {
        findings.push(finding("object_metadata_not_verified", `${label} metadata project/resource/file ids do not match the resource evidence`));
      }
    }
  }
}

function assertUniqueObjects(findings, summary, target) {
  const iterations = Array.isArray(summary.iterations) ? summary.iterations : [];
  if (!iterations.length) {
    findings.push(finding("missing_unique_object_iterations", `target ${target} has no iterations to verify unique objects`));
    return;
  }
  const blobRefs = new Set();
  const sha256s = new Set();
  for (const iteration of iterations) {
    const label = `target ${target} iteration ${iteration?.iteration ?? "unknown"}`;
    const blobRef = typeof iteration?.blobRef === "string" ? iteration.blobRef : "";
    const sha256 = typeof iteration?.sha256 === "string" ? iteration.sha256 : "";
    if (!blobRef || !sha256) {
      findings.push(finding("unique_object_not_verified", `${label} is missing blobRef or sha256 evidence`));
      continue;
    }
    if (blobRefs.has(blobRef) || sha256s.has(sha256)) {
      findings.push(finding("unique_object_not_verified", `${label} reused blobRef or sha256 from an earlier iteration`));
      continue;
    }
    blobRefs.add(blobRef);
    sha256s.add(sha256);
  }
}

function assertCleanup(findings, summary, target) {
  const iterations = Array.isArray(summary.iterations) ? summary.iterations : [];
  if (!iterations.length) {
    findings.push(finding("missing_cleanup_iterations", `target ${target} has no iterations to verify cleanup`));
    return;
  }
  for (const iteration of iterations) {
    const cleanup = iteration?.cleanup ?? {};
    const label = `target ${target} iteration ${iteration?.iteration ?? "unknown"}`;
    if (target === "blob") {
      if (cleanup.deleted !== true || cleanup.secondDeleteDeleted !== false || numberField(cleanup.remainingBlobs) !== 0) {
        findings.push(finding("cleanup_not_verified", `${label} did not prove delete/second-delete/list cleanup`));
      }
      continue;
    }
    if (target === "project-resource") {
      if (
        cleanup.workerStatus !== "completed" ||
        cleanup.jobStatus !== "succeeded" ||
        numberField(cleanup.deletedBlobs) < 1 ||
        numberField(cleanup.remainingBlobs) !== 0
      ) {
        findings.push(finding("cleanup_not_verified", `${label} did not prove project-resource cleanup worker success`));
      }
      continue;
    }
    findings.push(finding("cleanup_target_unknown", `target ${target} cleanup contract is unknown`));
  }
}

function assertBufferedReadSkipped(findings, summary) {
  const iterations = Array.isArray(summary.iterations) ? summary.iterations : [];
  if (!iterations.length || iterations.some((iteration) => iteration?.bufferedReadSkipped !== true)) {
    findings.push(finding(
      "buffered_read_skip_not_verified",
      "blob iterations did not prove that oversized reads stayed on the streaming path"
    ));
  }
}

async function progressArtifactEvidence(outputDir, report, targets, requiredTargets, options, findings) {
  const startPath = join(outputDir, "series-start.json");
  const progressPath = join(outputDir, "series-progress.jsonl");
  let start;
  let progressRows;
  try {
    start = JSON.parse(await readFile(startPath, "utf8"));
  } catch (error) {
    findings.push(finding("missing_progress_artifacts", `series start artifact is missing or invalid at ${startPath}`));
  }
  try {
    const progressText = await readFile(progressPath, "utf8");
    progressRows = progressText
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean)
      .map((line) => JSON.parse(line));
  } catch (error) {
    findings.push(finding("missing_progress_artifacts", `series progress artifact is missing or invalid at ${progressPath}`));
  }
  if (!start || !progressRows) {
    return {
      progressPath,
      startPath,
      verified: false
    };
  }

  const startTargets = Array.isArray(start.targets) ? start.targets : [];
  const reportTargets = targets.map((target) => target?.target).filter(Boolean);
  const targetStartOrder = progressRows
    .filter((row) => row?.event === "target_started")
    .map((row) => row?.target)
    .filter(Boolean);
  const startRunPlan = objectField(start.runPlan);
  if (start.kind !== "storage_object_store_series_start") {
    findings.push(finding("progress_artifacts_mismatch", "series start artifact has the wrong kind"));
  }
  if (start.startedAt !== report.startedAt) {
    findings.push(finding("progress_artifacts_mismatch", "series start artifact startedAt does not match latest report"));
  }
  if (numberField(start.requestedIterations) !== numberField(report.requestedIterations)) {
    findings.push(finding("progress_artifacts_mismatch", "series start artifact requestedIterations does not match latest report"));
  }
  if (!sameStringArray(startTargets, reportTargets)) {
    findings.push(finding(
      "progress_start_targets_not_verified",
      `series start artifact targets ${startTargets.join(",")} do not match latest report targets ${reportTargets.join(",")}`
    ));
  }
  if (targetStartOrder.length && !sameStringArray(targetStartOrder, startTargets)) {
    findings.push(finding(
      "progress_target_order_not_verified",
      `series progress target_started order ${targetStartOrder.join(",")} does not match start targets ${startTargets.join(",")}`
    ));
  }
  assertProgressTargetRowsMatchStartTargets(findings, progressRows, startTargets);
  if (!startRunPlan.outputDir || startRunPlan.outputDir !== outputDir) {
    findings.push(finding("run_plan_not_verified", "series start artifact runPlan.outputDir does not match the requested output directory"));
  }
  if (options.requireObjectStoreRunPlan) {
    const backend = typeof startRunPlan.backend === "string" ? startRunPlan.backend : "";
    if (!options.requiredBackends.includes(backend)) {
      findings.push(finding("run_plan_not_verified", `series runPlan backend ${backend || "(missing)"} is not one of ${options.requiredBackends.join(",")}`));
    }
    if (startRunPlan.bucketConfigured !== true) {
      findings.push(finding("run_plan_not_verified", "series runPlan does not prove an object-store bucket was configured"));
    }
    if (startRunPlan.requireConfig !== true) {
      findings.push(finding("run_plan_not_verified", "series runPlan does not prove --require-config was enabled"));
    }
  }
  if (
    options.requiredPayloadBytes !== undefined &&
    String(startRunPlan.payloadBytes ?? "") !== String(options.requiredPayloadBytes)
  ) {
    findings.push(finding(
      "run_plan_not_verified",
      `series runPlan payloadBytes ${String(startRunPlan.payloadBytes ?? "") || "(missing)"} does not match required payloadBytes ${options.requiredPayloadBytes}`
    ));
  }
  for (const target of requiredTargets) {
    const summary = targets.find((candidate) => candidate?.target === target);
    if (!summary) continue;
    if (!startTargets.includes(target)) {
      findings.push(finding("progress_artifacts_mismatch", `series start artifact is missing target ${target}`));
    }
  }

  const eventNames = progressRows.map((row) => row?.event);
  assertProgressTargetOrder(findings, progressRows, requiredTargets);
  assertProgressEventVocabulary(findings, progressRows);
  assertProgressSequence(findings, progressRows);
  const progressTiming = assertProgressRecordedAt(findings, progressRows);
  if (progressRows[0]?.event !== "series_started") {
    findings.push(finding("progress_lifecycle_not_verified", "series progress first row must be series_started"));
  }
  const seriesStartedRows = progressRows.filter((row) => row?.event === "series_started");
  if (!eventNames.includes("series_started")) {
    findings.push(finding("progress_artifacts_mismatch", "series progress artifact is missing series_started"));
  } else if (seriesStartedRows.length > 1) {
    findings.push(finding("progress_artifacts_mismatch", "series progress artifact contains duplicate series_started rows"));
  }
  const seriesFinishedRows = progressRows.filter((row) => row?.event === "series_finished");
  const seriesFinished = seriesFinishedRows[0];
  if (!seriesFinished) {
    findings.push(finding("progress_artifacts_mismatch", "series progress artifact is missing series_finished"));
  } else {
    if (seriesFinishedRows.length > 1) {
      findings.push(finding("progress_artifacts_mismatch", "series progress artifact contains duplicate series_finished rows"));
    }
    if (progressRows.at(-1) !== seriesFinished) {
      findings.push(finding("progress_artifacts_mismatch", "series progress artifact series_finished is not the final row"));
    }
    assertProgressSeriesFinishedMatchesLatest(findings, report, seriesFinished);
  }
  const seriesStarted = progressRows.find((row) => row?.event === "series_started");
  const progressRunPlan = objectField(seriesStarted?.runPlan);
  const progressStartTargets = Array.isArray(seriesStarted?.targets) ? seriesStarted.targets : [];
  if (!sameStringArray(progressStartTargets, startTargets)) {
    findings.push(finding(
      "progress_series_targets_not_verified",
      `series_started targets ${progressStartTargets.join(",")} do not match start targets ${startTargets.join(",")}`
    ));
  }
  if (!progressRunPlan.outputDir || JSON.stringify(progressRunPlan) !== JSON.stringify(startRunPlan)) {
    findings.push(finding("run_plan_not_verified", "series progress runPlan does not match the start artifact runPlan"));
  }
  const failedRows = progressRows.filter((row) => row?.event === "iteration_failed" || row?.event === "series_failed");
  if (failedRows.length) {
    findings.push(finding("progress_artifacts_failed_iterations", `series progress artifact contains ${failedRows.length} failed rows`));
  }
  for (const target of requiredTargets) {
    const summary = targets.find((candidate) => candidate?.target === target);
    if (!summary) continue;
    const targetRows = progressRows.filter((row) => row?.target === target);
    if (!targetRows.some((row) => row.event === "target_started")) {
      findings.push(finding("progress_artifacts_mismatch", `series progress artifact is missing target_started for ${target}`));
    } else {
      assertProgressTargetStartedMatchesLatest(findings, target, report, targetRows);
    }
    const targetFinished = targetRows.find((row) => row.event === "target_finished");
    if (!targetFinished) {
      findings.push(finding("progress_artifacts_mismatch", `series progress artifact is missing target_finished for ${target}`));
    } else {
      assertProgressTargetFinishedMatchesLatest(findings, target, summary, targetFinished);
    }
    assertProgressTargetLifecycle(findings, target, targetRows);
    if (summary.skipped === true) {
      if (!targetRows.some((row) => row.event === "iteration_skipped")) {
        findings.push(finding("progress_artifacts_mismatch", `series progress artifact is missing iteration_skipped for ${target}`));
      } else {
        assertProgressSkippedIterationLifecycle(findings, target, targetRows);
      }
      continue;
    }
    const completedRows = targetRows.filter((row) => row.event === "iteration_completed");
    if (completedRows.length !== numberField(summary.completedIterations)) {
      findings.push(finding(
        "progress_artifacts_mismatch",
        `series progress artifact completed rows ${completedRows.length} do not match target ${target} completedIterations ${numberField(summary.completedIterations)}`
      ));
      continue;
    }
    assertProgressCompletedIterationLifecycle(findings, target, completedRows, targetRows);
    assertProgressIterationsMatchLatest(findings, target, summary, completedRows);
  }
  return {
    progressEvents: progressRows.length,
    progressRecordedAt: progressTiming,
    progressSequences: progressRows.map((row) => numberField(row?.sequence)),
    progressPath,
    runPlan: startRunPlan,
    startTargets,
    startPath,
    targetStartOrder,
    verified: !findings.some((item) =>
      String(item.code).startsWith("progress_artifacts") ||
      String(item.code).startsWith("progress_series") ||
      item.code === "progress_start_targets_not_verified" ||
      item.code === "progress_series_targets_not_verified" ||
      item.code === "progress_kind_not_verified" ||
      item.code === "progress_target_set_not_verified" ||
      item.code === "progress_target_order_not_verified" ||
      item.code === "progress_target_started_mismatch" ||
      item.code === "progress_iteration_lifecycle_not_verified" ||
      item.code === "progress_event_not_verified" ||
      item.code === "progress_lifecycle_not_verified" ||
      item.code === "progress_iteration_mismatch" ||
      item.code === "progress_recorded_at_not_verified" ||
      item.code === "progress_sequence_not_verified" ||
      item.code === "progress_series_mismatch" ||
      item.code === "progress_target_mismatch" ||
      item.code === "missing_progress_artifacts" ||
      item.code === "run_plan_not_verified"
    )
  };
}

function sameStringArray(left, right) {
  return left.length === right.length && left.every((value, index) => value === right[index]);
}

function assertProgressTargetRowsMatchStartTargets(findings, progressRows, startTargets) {
  const unexpectedTargets = [...new Set(progressRows
    .map((row) => row?.target)
    .filter((target) => target && !startTargets.includes(target)))];
  if (unexpectedTargets.length) {
    findings.push(finding(
      "progress_target_set_not_verified",
      `series progress contains targets ${unexpectedTargets.join(",")} outside start targets ${startTargets.join(",")}`
    ));
  }
}

function assertProgressTargetOrder(findings, progressRows, requiredTargets) {
  if (!requiredTargets.length) return;
  const actual = progressRows
    .filter((row) => row?.event === "target_started")
    .map((row) => row?.target)
    .filter((target) => requiredTargets.includes(target));
  if (actual.length !== requiredTargets.length) return;
  if (actual.some((target, index) => target !== requiredTargets[index])) {
    findings.push(finding(
      "progress_target_order_not_verified",
      `series progress target_started order ${actual.join(",")} does not match required order ${requiredTargets.join(",")}`
    ));
  }
}

function assertProgressSkippedIterationLifecycle(findings, target, targetRows) {
  const skippedRows = targetRows.filter((row) => row.event === "iteration_skipped");
  for (const skipped of skippedRows) {
    const iteration = numberField(skipped.iteration);
    const started = targetRows.find((row) =>
      row.event === "iteration_started" && numberField(row.iteration) === iteration
    );
    if (!started) {
      findings.push(finding(
        "progress_iteration_lifecycle_not_verified",
        `target ${target} skipped iteration ${iteration} is missing iteration_started`
      ));
      continue;
    }
    if (numberField(started.sequence) >= numberField(skipped.sequence)) {
      findings.push(finding(
        "progress_iteration_lifecycle_not_verified",
        `target ${target} skipped iteration ${iteration} starts after its skipped row`
      ));
    }
  }
}

function assertProgressCompletedIterationLifecycle(findings, target, completedRows, targetRows) {
  for (const completed of completedRows) {
    const iteration = numberField(completed.iteration);
    const started = targetRows.find((row) =>
      row.event === "iteration_started" && numberField(row.iteration) === iteration
    );
    if (!started) {
      findings.push(finding(
        "progress_iteration_lifecycle_not_verified",
        `target ${target} completed iteration ${iteration} is missing iteration_started`
      ));
      continue;
    }
    if (numberField(started.sequence) >= numberField(completed.sequence)) {
      findings.push(finding(
        "progress_iteration_lifecycle_not_verified",
        `target ${target} completed iteration ${iteration} starts after its completed row`
      ));
    }
  }
}

function assertProgressEventVocabulary(findings, progressRows) {
  const allowedEvents = new Set([
    "series_started",
    "target_started",
    "iteration_started",
    "iteration_completed",
    "iteration_skipped",
    "iteration_failed",
    "target_finished",
    "series_finished",
    "series_failed"
  ]);
  for (const [index, row] of progressRows.entries()) {
    if (row?.kind !== "storage_object_store_series_progress") {
      findings.push(finding(
        "progress_kind_not_verified",
        `series progress row ${index + 1} has unsupported kind ${String(row?.kind || "(missing)")}`
      ));
    }
    const event = typeof row?.event === "string" ? row.event : "";
    if (!allowedEvents.has(event)) {
      findings.push(finding(
        "progress_event_not_verified",
        `series progress row ${index + 1} has unsupported event ${event || "(missing)"}`
      ));
    }
  }
}

function assertProgressRecordedAt(findings, progressRows) {
  let firstRecordedAt = "";
  let lastRecordedAt = "";
  let previousMs = -Infinity;
  for (const [index, row] of progressRows.entries()) {
    const label = `series progress row ${index + 1}`;
    const recordedAt = typeof row?.recordedAt === "string" ? row.recordedAt : "";
    const recordedAtMs = Date.parse(recordedAt);
    if (!recordedAt || !Number.isFinite(recordedAtMs)) {
      findings.push(finding(
        "progress_recorded_at_not_verified",
        `${label} has missing or invalid recordedAt`
      ));
      continue;
    }
    if (!firstRecordedAt) firstRecordedAt = recordedAt;
    lastRecordedAt = recordedAt;
    if (recordedAtMs < previousMs) {
      findings.push(finding(
        "progress_recorded_at_not_verified",
        `${label} recordedAt is earlier than the previous progress row`
      ));
    }
    previousMs = Math.max(previousMs, recordedAtMs);
  }
  return {
    firstRecordedAt,
    lastRecordedAt
  };
}

function assertProgressTargetLifecycle(findings, target, targetRows) {
  if (!targetRows.length) return;
  const first = targetRows[0];
  const last = targetRows.at(-1);
  if (first?.event !== "target_started") {
    findings.push(finding(
      "progress_lifecycle_not_verified",
      `target ${target} progress first row must be target_started`
    ));
  }
  if (last?.event !== "target_finished") {
    findings.push(finding(
      "progress_lifecycle_not_verified",
      `target ${target} progress last row must be target_finished`
    ));
  }
}

function assertProgressSequence(findings, progressRows) {
  for (const [index, row] of progressRows.entries()) {
    const expected = index + 1;
    if (numberField(row?.sequence) !== expected) {
      findings.push(finding(
        "progress_sequence_not_verified",
        `series progress row ${expected} has sequence ${numberField(row?.sequence)}`
      ));
      return;
    }
  }
}

function assertProgressSeriesFinishedMatchesLatest(findings, report, seriesFinished) {
  if (String(seriesFinished.finishedAt ?? "") !== String(report.finishedAt ?? "")) {
    findings.push(finding(
      "progress_series_mismatch",
      "series progress series_finished finishedAt does not match latest report"
    ));
  }
  if (numberField(seriesFinished.durationMs) !== reportDurationMs(report)) {
    findings.push(finding(
      "progress_series_mismatch",
      "series progress series_finished durationMs does not match latest report"
    ));
  }
  if (numberField(seriesFinished.completedIterations) !== numberField(report.completedIterations)) {
    findings.push(finding(
      "progress_series_mismatch",
      "series progress series_finished completedIterations does not match latest report"
    ));
  }
  if (numberField(seriesFinished.totalBytes) !== numberField(report.totalBytes)) {
    findings.push(finding(
      "progress_series_mismatch",
      "series progress series_finished totalBytes does not match latest report"
    ));
  }
}

function assertProgressTargetFinishedMatchesLatest(findings, target, summary, targetFinished) {
  if (numberField(targetFinished.completedIterations) !== numberField(summary.completedIterations)) {
    findings.push(finding(
      "progress_target_mismatch",
      `series progress target_finished completedIterations does not match latest target ${target}`
    ));
  }
  if ((targetFinished.skipped === true) !== (summary.skipped === true)) {
    findings.push(finding(
      "progress_target_mismatch",
      `series progress target_finished skipped state does not match latest target ${target}`
    ));
  }
  if (summary.skipped === true) {
    if (String(targetFinished.reason ?? "") !== String(summary.reason ?? "")) {
      findings.push(finding(
        "progress_target_mismatch",
        `series progress target_finished reason does not match latest target ${target}`
      ));
    }
    return;
  }
  if (numberField(targetFinished.totalBytes) !== numberField(summary.totalBytes)) {
    findings.push(finding(
      "progress_target_mismatch",
      `series progress target_finished totalBytes does not match latest target ${target}`
    ));
  }
}

function assertProgressTargetStartedMatchesLatest(findings, target, report, targetRows) {
  const targetStartedRows = targetRows.filter((row) => row.event === "target_started");
  if (targetStartedRows.length !== 1) {
    findings.push(finding(
      "progress_target_started_mismatch",
      `target ${target} progress must contain exactly one target_started row`
    ));
    return;
  }
  const targetStarted = targetStartedRows[0];
  if (numberField(targetStarted.requestedIterations) !== numberField(report.requestedIterations)) {
    findings.push(finding(
      "progress_target_started_mismatch",
      `target ${target} target_started requestedIterations does not match latest report`
    ));
  }
}

function assertProgressIterationsMatchLatest(findings, target, summary, completedRows) {
  const latestIterations = Array.isArray(summary.iterations) ? summary.iterations : [];
  const progressByIteration = new Map(completedRows.map((row) => [numberField(row.iteration), row]));
  for (const iteration of latestIterations) {
    const iterationNumber = numberField(iteration?.iteration);
    const progress = progressByIteration.get(iterationNumber);
    if (!progress) {
      findings.push(finding(
        "progress_iteration_mismatch",
        `series progress artifact is missing completed iteration ${iterationNumber} for target ${target}`
      ));
      continue;
    }
    const latestBlobRef = typeof iteration?.blobRef === "string" ? iteration.blobRef : "";
    const progressBlobRef = typeof progress.blobRef === "string" ? progress.blobRef : "";
    const latestSha256 = typeof iteration?.sha256 === "string" ? iteration.sha256 : "";
    const progressSha256 = typeof progress.sha256 === "string" ? progress.sha256 : "";
    if (
      progressBlobRef !== latestBlobRef ||
      progressSha256 !== latestSha256 ||
      numberField(progress.payloadBytes) !== numberField(iteration?.payloadBytes)
    ) {
      findings.push(finding(
        "progress_iteration_mismatch",
        `series progress artifact iteration ${iterationNumber} for target ${target} does not match latest blobRef/sha256/payloadBytes`
      ));
    }
  }
}

async function artifactIndexEvidence(outputDir, report, latestPath, options, findings) {
  const artifacts = objectField(report.artifacts);
  const reportPath = typeof artifacts.reportPath === "string" ? artifacts.reportPath : "";
  const indexPath = typeof artifacts.indexPath === "string" ? artifacts.indexPath : join(outputDir, "series-index.jsonl");
  assertArtifactPathEvidence(findings, artifacts, {
    indexPath,
    latestPath,
    outputDir,
    reportPath
  }, "latest report");
  if (!reportPath) {
    findings.push(finding("artifact_index_not_verified", "latest report is missing artifacts.reportPath"));
    return {
      indexPath,
      latestPath,
      reportPath,
      verified: false
    };
  }

  let timestampedReport;
  let indexRows;
  try {
    timestampedReport = JSON.parse(await readFile(reportPath, "utf8"));
  } catch (error) {
    findings.push(finding("artifact_index_not_verified", `timestamped report artifact is missing or invalid at ${reportPath}`));
  }
  try {
    const indexText = await readFile(indexPath, "utf8");
    indexRows = indexText
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean)
      .map((line) => JSON.parse(line));
  } catch (error) {
    findings.push(finding("artifact_index_not_verified", `series index artifact is missing or invalid at ${indexPath}`));
  }
  if (!timestampedReport || !indexRows) {
    return {
      indexPath,
      latestPath,
      reportPath,
      verified: false
    };
  }

  const distinctIndexReportPaths = new Set(indexRows
    .map((row) => typeof row?.reportPath === "string" ? row.reportPath : "")
    .filter(Boolean));
  if (indexRows.length < options.minIndexRows) {
    findings.push(finding(
      "artifact_index_not_verified",
      `series index rows ${indexRows.length} is below ${options.minIndexRows}`
    ));
  }
  if (distinctIndexReportPaths.size < options.minDistinctIndexReportPaths) {
    findings.push(finding(
      "artifact_index_not_verified",
      `series index distinct reportPaths ${distinctIndexReportPaths.size} is below ${options.minDistinctIndexReportPaths}`
    ));
  }

  if (timestampedReport.startedAt !== report.startedAt) {
    findings.push(finding("artifact_index_not_verified", "timestamped report startedAt does not match latest report"));
  }
  if (timestampedReport.finishedAt !== report.finishedAt) {
    findings.push(finding("artifact_index_not_verified", "timestamped report finishedAt does not match latest report"));
  }
  assertArtifactPathEvidence(findings, objectField(timestampedReport.artifacts), {
    indexPath,
    latestPath,
    outputDir,
    reportPath
  }, "timestamped report");
  if (numberField(timestampedReport.completedIterations) !== numberField(report.completedIterations)) {
    findings.push(finding("artifact_index_not_verified", "timestamped report completedIterations does not match latest report"));
  }
  if (numberField(timestampedReport.totalBytes) !== numberField(report.totalBytes)) {
    findings.push(finding("artifact_index_not_verified", "timestamped report totalBytes does not match latest report"));
  }
  if (reportDurationMs(timestampedReport) !== reportDurationMs(report)) {
    findings.push(finding("artifact_index_not_verified", "timestamped report durationMs does not match latest report"));
  }
  if (!sameJson(targetIndexSummary(timestampedReport.targets), targetIndexSummary(report.targets))) {
    findings.push(finding("artifact_index_not_verified", "timestamped report targets do not match latest report"));
  }
  const matchingIndex = indexRows.find((row) => row?.reportPath === reportPath);
  const latestIndex = indexRows.at(-1);
  if (!matchingIndex) {
    findings.push(finding("artifact_index_not_verified", "series index artifact does not reference the latest reportPath"));
  } else {
    assertIndexRowSummary(findings, matchingIndex, report, "series index");
  }
  if (latestIndex?.reportPath !== reportPath) {
    findings.push(finding("artifact_index_not_verified", "series index latest row does not reference the latest reportPath"));
  } else {
    assertIndexRowSummary(findings, latestIndex, report, "series index latest row");
  }
  return {
    distinctIndexReportPaths: distinctIndexReportPaths.size,
    indexPath,
    indexRows: indexRows.length,
    latestIndexReportPath: latestIndex?.reportPath,
    latestPath,
    reportPath,
    verified: !findings.some((item) => item.code === "artifact_index_not_verified")
  };
}

function assertArtifactPathEvidence(findings, artifacts, expected, label) {
  if (artifacts.outputDir !== expected.outputDir) {
    findings.push(finding("artifact_index_not_verified", `${label} artifacts.outputDir does not match checked outputDir`));
  }
  if (artifacts.reportPath !== expected.reportPath) {
    findings.push(finding("artifact_index_not_verified", `${label} artifacts.reportPath does not match latest reportPath`));
  }
  if (artifacts.latestPath !== expected.latestPath) {
    findings.push(finding("artifact_index_not_verified", `${label} artifacts.latestPath does not match checked latestPath`));
  }
  if (artifacts.indexPath !== expected.indexPath) {
    findings.push(finding("artifact_index_not_verified", `${label} artifacts.indexPath does not match checked indexPath`));
  }
}

function assertIndexRowSummary(findings, indexRow, report, label) {
  if (indexRow.startedAt !== report.startedAt) {
    findings.push(finding("artifact_index_not_verified", `${label} startedAt does not match latest report`));
  }
  if (numberField(indexRow.completedIterations) !== numberField(report.completedIterations)) {
    findings.push(finding("artifact_index_not_verified", `${label} completedIterations does not match latest report`));
  }
  if (numberField(indexRow.totalBytes) !== numberField(report.totalBytes)) {
    findings.push(finding("artifact_index_not_verified", `${label} totalBytes does not match latest report`));
  }
  if (numberField(indexRow.durationMs) !== reportDurationMs(report)) {
    findings.push(finding("artifact_index_not_verified", `${label} durationMs does not match latest report`));
  }
  if (!sameJson(targetIndexSummary(indexRow.targets), targetIndexSummary(report.targets))) {
    findings.push(finding("artifact_index_not_verified", `${label} targets do not match latest report`));
  }
}

function targetIndexSummary(targets) {
  return Array.isArray(targets)
    ? targets.map((target) => ({
      completedIterations: numberField(target?.completedIterations),
      reason: target?.reason,
      skipped: target?.skipped === true,
      target: target?.target,
      totalBytes: numberField(target?.totalBytes)
    }))
    : [];
}

function sameJson(left, right) {
  return JSON.stringify(left) === JSON.stringify(right);
}

function objectField(value) {
  return value && typeof value === "object" && !Array.isArray(value) ? value : {};
}

function finding(code, message) {
  return { code, message };
}

main().catch((error) => {
  console.error(JSON.stringify({
    ok: false,
    kind: "storage_object_store_series_status",
    error: error instanceof Error ? error.message : String(error)
  }, null, 2));
  process.exitCode = 1;
});

export const testInternals = {
  parseArgs,
  requiredBackends,
  requiredTargets
};
