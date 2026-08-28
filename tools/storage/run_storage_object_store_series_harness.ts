import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { appendFile, mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);
const DEFAULT_ITERATIONS = 3;
const MAX_ITERATIONS = 1000;
const REQUIRE_CONFIG = process.argv.includes("--require-config");
const DEFAULT_OUTPUT_DIR = "artifacts/storage-object-store-series";

type HarnessTarget = "blob" | "project-resource";

interface HarnessRunResult {
  exitCode: number;
  json: Record<string, any>;
}

interface TargetSummary {
  target: HarnessTarget;
  skipped: boolean;
  completedIterations: number;
  requestedIterations: number;
  reason?: string;
  payloadBytes?: number;
  totalBytes?: number;
  averageWriteBytesPerSecond?: number;
  averageReadBytesPerSecond?: number;
  averageStreamBytesPerSecond?: number;
  iterations: Array<Record<string, unknown>>;
}

interface SeriesRunContext {
  intervalMs: number;
  iterations: number;
  outputDir: string;
  startedAt: string;
  summaries: TargetSummary[];
  targets: HarnessTarget[];
}

let currentRunContext: SeriesRunContext | undefined;
let progressSequence = 0;

async function main() {
  const startedAtMs = Date.now();
  const startedAt = new Date().toISOString();
  const iterations = seriesIterations();
  const intervalMs = seriesIntervalMs();
  const targets = seriesTargets();
  const outputDir = seriesOutputDir();
  const summaries: TargetSummary[] = [];
  currentRunContext = {
    intervalMs,
    iterations,
    outputDir,
    startedAt,
    summaries,
    targets
  };
  await writeSeriesStartArtifact(outputDir, { startedAt, iterations, intervalMs, outputDir, targets });
  for (const target of targets) {
    summaries.push(await runTargetSeries(target, iterations, intervalMs, outputDir, startedAt));
  }

  const completedIterations = summaries.reduce((total, summary) => total + summary.completedIterations, 0);
  const totalBytes = summaries.reduce((total, summary) => total + (summary.totalBytes ?? 0), 0);
  const finishedAtMs = Date.now();
  const finishedAt = new Date(finishedAtMs).toISOString();
  const report = {
    ok: true,
    kind: "storage_object_store_series_harness",
    startedAt,
    finishedAt,
    durationMs: finishedAtMs - startedAtMs,
    requestedIterations: iterations,
    completedIterations,
    intervalMs,
    targets: summaries,
    totalBytes
  };
  const artifacts = await writeSeriesArtifacts(outputDir, report);
  await appendSeriesProgress(outputDir, {
    event: "series_finished",
    startedAt,
    finishedAt,
    durationMs: report.durationMs,
    requestedIterations: iterations,
    completedIterations,
    totalBytes
  });
  console.log(JSON.stringify({
    ...report,
    artifacts
  }, null, 2));
}

async function writeFailureArtifacts(error: unknown): Promise<Record<string, string> | undefined> {
  if (!currentRunContext) return undefined;
  const finishedAtMs = Date.now();
  const finishedAt = new Date(finishedAtMs).toISOString();
  const startedAtMs = Date.parse(currentRunContext.startedAt);
  const completedIterations = currentRunContext.summaries.reduce(
    (total, summary) => total + summary.completedIterations,
    0
  );
  const totalBytes = currentRunContext.summaries.reduce(
    (total, summary) => total + (summary.totalBytes ?? 0),
    0
  );
  const report = {
    ok: false,
    kind: "storage_object_store_series_harness",
    startedAt: currentRunContext.startedAt,
    finishedAt,
    durationMs: Number.isFinite(startedAtMs) ? finishedAtMs - startedAtMs : undefined,
    requestedIterations: currentRunContext.iterations,
    completedIterations,
    intervalMs: currentRunContext.intervalMs,
    targets: currentRunContext.summaries,
    requestedTargets: currentRunContext.targets,
    totalBytes,
    error: error instanceof Error ? error.message : String(error)
  };
  await appendSeriesProgress(currentRunContext.outputDir, {
    event: "series_failed",
    startedAt: currentRunContext.startedAt,
    finishedAt,
    durationMs: report.durationMs,
    requestedIterations: currentRunContext.iterations,
    completedIterations,
    totalBytes,
    error: report.error
  });
  return writeSeriesArtifacts(currentRunContext.outputDir, report);
}

async function runTargetSeries(
  target: HarnessTarget,
  iterations: number,
  intervalMs: number,
  outputDir: string,
  startedAt: string
): Promise<TargetSummary> {
  const rows: Array<Record<string, unknown>> = [];
  await appendSeriesProgress(outputDir, {
    event: "target_started",
    startedAt,
    target,
    requestedIterations: iterations
  });
  for (let iteration = 1; iteration <= iterations; iteration += 1) {
    await appendSeriesProgress(outputDir, {
      event: "iteration_started",
      iteration,
      startedAt,
      target
    });
    const result = await runHarness(target);
    if (result.exitCode !== 0) {
      await appendSeriesProgress(outputDir, {
        event: "iteration_failed",
        exitCode: result.exitCode,
        iteration,
        startedAt,
        target,
        output: result.json
      });
      throw new Error(`${target} harness failed on iteration ${iteration}: ${JSON.stringify(result.json)}`);
    }
    const output = result.json;
    if (output.skipped) {
      const summary = {
        iteration,
        skipped: true,
        reason: output.reason,
        payloadBytes: output.payloadBytes
      };
      await appendSeriesProgress(outputDir, {
        event: "iteration_skipped",
        startedAt,
        target,
        ...summary
      });
      await appendSeriesProgress(outputDir, {
        completedIterations: 0,
        event: "target_finished",
        reason: output.reason,
        skipped: true,
        startedAt,
        target
      });
      return {
        target,
        skipped: true,
        completedIterations: 0,
        requestedIterations: iterations,
        reason: String(output.reason ?? "skipped"),
        payloadBytes: Number(output.payloadBytes ?? 0),
        iterations: [summary]
      };
    }
    const summary = iterationSummary(iteration, output);
    rows.push(summary);
    await appendSeriesProgress(outputDir, {
      event: "iteration_completed",
      startedAt,
      target,
      ...summary
    });
    if (iteration < iterations && intervalMs > 0) {
      await sleep(intervalMs);
    }
  }

  const summary = summarizeTarget(target, iterations, rows);
  await appendSeriesProgress(outputDir, {
    completedIterations: summary.completedIterations,
    event: "target_finished",
    skipped: false,
    startedAt,
    target,
    totalBytes: summary.totalBytes
  });
  return summary;
}

async function runHarness(target: HarnessTarget): Promise<HarnessRunResult> {
  const tsxCli = join(process.cwd(), "node_modules", "tsx", "dist", "cli.mjs");
  const script = target === "project-resource"
    ? "tools/storage/run_storage_project_resource_object_store_harness.ts"
    : "tools/storage/run_storage_object_store_harness.ts";
  const args = [tsxCli, script, ...(REQUIRE_CONFIG ? ["--require-config"] : [])];
  try {
    const { stdout, stderr } = await execFileAsync(process.execPath, args, {
      env: process.env,
      maxBuffer: 16 * 1024 * 1024
    });
    return {
      exitCode: 0,
      json: parseJson(stdout || stderr)
    };
  } catch (error) {
    const candidate = error as { code?: number; stdout?: string; stderr?: string; message?: string };
    const output = `${candidate.stdout ?? ""}${candidate.stderr ?? ""}`;
    return {
      exitCode: Number(candidate.code ?? 1),
      json: parseJson(output || candidate.message || "")
    };
  }
}

function iterationSummary(iteration: number, output: Record<string, any>): Record<string, unknown> {
  return {
    iteration,
    backend: output.backend,
    bucket: output.bucket,
    endpointConfigured: output.endpointConfigured,
    payloadBytes: output.payload?.bytes,
    blobRef: output.blob?.blobRef,
    sha256: output.blob?.sha256,
    objectMetadata: output.blob?.objectMetadata,
    bufferedReadSkipped: output.readback?.bufferedReadSkipped,
    project: output.project,
    writeBytesPerSecond: output.timings?.writeBytesPerSecond ?? output.timings?.createBytesPerSecond,
    readBytesPerSecond: output.timings?.readBytesPerSecond,
    streamBytesPerSecond: output.timings?.streamBytesPerSecond,
    headObjectMs: output.timings?.headObjectMs,
    cleanup: output.cleanup
  };
}

function summarizeTarget(
  target: HarnessTarget,
  requestedIterations: number,
  rows: Array<Record<string, unknown>>
): TargetSummary {
  const totalBytes = rows.reduce((total, row) => total + numberField(row.payloadBytes), 0);
  return {
    target,
    skipped: false,
    completedIterations: rows.length,
    requestedIterations,
    payloadBytes: rows.length ? numberField(rows[0]?.payloadBytes) : undefined,
    totalBytes,
    averageWriteBytesPerSecond: average(rows.map((row) => numberField(row.writeBytesPerSecond))),
    averageReadBytesPerSecond: average(rows.map((row) => numberField(row.readBytesPerSecond))),
    averageStreamBytesPerSecond: average(rows.map((row) => numberField(row.streamBytesPerSecond))),
    iterations: rows
  };
}

function seriesIterations(): number {
  const fromArg = argValue("--iterations");
  const configured = Number(fromArg ?? process.env.PLATFORM_STORAGE_OBJECT_STORE_SERIES_ITERATIONS);
  if (!Number.isFinite(configured) || configured <= 0) return DEFAULT_ITERATIONS;
  if (configured > MAX_ITERATIONS) {
    throw new Error(`PLATFORM_STORAGE_OBJECT_STORE_SERIES_ITERATIONS must be <= ${MAX_ITERATIONS}`);
  }
  return Math.floor(configured);
}

function seriesIntervalMs(): number {
  const fromArg = argValue("--interval-ms");
  const configured = Number(fromArg ?? process.env.PLATFORM_STORAGE_OBJECT_STORE_SERIES_INTERVAL_MS);
  if (!Number.isFinite(configured) || configured <= 0) return 0;
  return Math.floor(configured);
}

function seriesTargets(): HarnessTarget[] {
  const configured = (argValue("--target") ?? process.env.PLATFORM_STORAGE_OBJECT_STORE_SERIES_TARGET ?? "").trim();
  const value = configured || "blob";
  if (value === "blob") return ["blob"];
  if (value === "project-resource") return ["project-resource"];
  if (value === "both") return ["blob", "project-resource"];
  throw new Error("PLATFORM_STORAGE_OBJECT_STORE_SERIES_TARGET must be blob, project-resource, or both");
}

function seriesOutputDir(): string {
  return argValue("--output-dir") ?? process.env.PLATFORM_STORAGE_OBJECT_STORE_SERIES_OUTPUT_DIR ?? DEFAULT_OUTPUT_DIR;
}

function argValue(name: string): string | undefined {
  const index = process.argv.indexOf(name);
  return index === -1 ? undefined : process.argv[index + 1];
}

function average(values: number[]): number | undefined {
  const filtered = values.filter((value) => Number.isFinite(value) && value > 0);
  if (!filtered.length) return undefined;
  return Math.round(filtered.reduce((total, value) => total + value, 0) / filtered.length);
}

function numberField(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

function parseJson(output: string): Record<string, any> {
  const start = output.indexOf("{");
  assert.notEqual(start, -1, output);
  return JSON.parse(output.slice(start));
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function writeSeriesArtifacts(
  outputDir: string,
  report: Record<string, any>
): Promise<{ outputDir: string; reportPath: string; latestPath: string; indexPath: string; startPath: string; progressPath: string }> {
  await mkdir(outputDir, { recursive: true });
  const stamp = String(report.startedAt).replace(/[:.]/g, "-");
  const reportPath = join(outputDir, `storage-object-store-series-${stamp}.json`);
  const latestPath = join(outputDir, "series-latest.json");
  const indexPath = join(outputDir, "series-index.jsonl");
  const startPath = join(outputDir, "series-start.json");
  const progressPath = join(outputDir, "series-progress.jsonl");
  const artifactSummary = {
    completedIterations: report.completedIterations,
    durationMs: report.durationMs,
    finishedAt: report.finishedAt,
    ok: report.ok,
    requestedIterations: report.requestedIterations,
    startedAt: report.startedAt,
    targets: Array.isArray(report.targets)
      ? report.targets.map((target: TargetSummary) => ({
        completedIterations: target.completedIterations,
        reason: target.reason,
        skipped: target.skipped,
        target: target.target,
        totalBytes: target.totalBytes
      }))
      : [],
    totalBytes: report.totalBytes
  };
  const reportWithArtifacts = {
    ...report,
    artifacts: {
      outputDir,
      reportPath,
      latestPath,
      indexPath,
      startPath,
      progressPath
    }
  };
  await writeFile(reportPath, JSON.stringify(reportWithArtifacts, null, 2), "utf8");
  await writeFile(latestPath, JSON.stringify(reportWithArtifacts, null, 2), "utf8");
  await appendFile(indexPath, `${JSON.stringify({
    ...artifactSummary,
    reportPath
  })}\n`, "utf8");
  return {
    outputDir,
    reportPath,
    latestPath,
    indexPath,
    startPath,
    progressPath
  };
}

async function writeSeriesStartArtifact(
  outputDir: string,
  input: {
    startedAt: string;
    iterations: number;
    intervalMs: number;
    outputDir: string;
    targets: HarnessTarget[];
  }
): Promise<void> {
  const runPlan = seriesRunPlan(input.outputDir);
  const progressPath = join(outputDir, "series-progress.jsonl");
  await mkdir(outputDir, { recursive: true });
  await writeFile(progressPath, "", "utf8");
  await writeFile(join(outputDir, "series-start.json"), JSON.stringify({
    ok: true,
    kind: "storage_object_store_series_start",
    startedAt: input.startedAt,
    requestedIterations: input.iterations,
    intervalMs: input.intervalMs,
    targets: input.targets,
    runPlan
  }, null, 2), "utf8");
  await appendSeriesProgress(outputDir, {
    event: "series_started",
    startedAt: input.startedAt,
    requestedIterations: input.iterations,
    intervalMs: input.intervalMs,
    targets: input.targets,
    runPlan
  });
}

async function appendSeriesProgress(outputDir: string, event: Record<string, unknown>): Promise<void> {
  await mkdir(outputDir, { recursive: true });
  await appendFile(join(outputDir, "series-progress.jsonl"), `${JSON.stringify({
    kind: "storage_object_store_series_progress",
    recordedAt: new Date().toISOString(),
    sequence: ++progressSequence,
    ...event
  })}\n`, "utf8");
}

function seriesRunPlan(outputDir: string): Record<string, unknown> {
  const backend = (process.env.PLATFORM_BLOB_BACKEND ?? "local-fs").trim() || "local-fs";
  const prefix = backend === "oss" ? "PLATFORM_BLOB_OSS" : "PLATFORM_BLOB_S3";
  return {
    backend,
    bucketConfigured: Boolean(process.env[`${prefix}_BUCKET`]?.trim()),
    endpointConfigured: Boolean(process.env[`${prefix}_ENDPOINT`]?.trim()),
    outputDir,
    payloadBytes: process.env.PLATFORM_STORAGE_OBJECT_STORE_HARNESS_BYTES?.trim() || "",
    requireConfig: REQUIRE_CONFIG
  };
}

main().catch((error: unknown) => {
  writeFailureArtifacts(error).then((artifacts) => {
    console.error(JSON.stringify({
      ok: false,
      kind: "storage_object_store_series_harness",
      error: error instanceof Error ? error.message : String(error),
      artifacts
    }, null, 2));
    process.exitCode = 1;
  }).catch((artifactError: unknown) => {
    console.error(JSON.stringify({
      ok: false,
      kind: "storage_object_store_series_harness",
      error: error instanceof Error ? error.message : String(error),
      artifactError: artifactError instanceof Error ? artifactError.message : String(artifactError)
    }, null, 2));
    process.exitCode = 1;
  });
});
