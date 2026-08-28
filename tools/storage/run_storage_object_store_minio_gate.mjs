import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtemp } from "node:fs/promises";
import { Agent as HttpAgent } from "node:http";
import { Agent as HttpsAgent } from "node:https";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { promisify } from "node:util";
import {
  CreateBucketCommand,
  HeadBucketCommand,
  ListObjectsV2Command,
  S3Client
} from "@aws-sdk/client-s3";
import { NodeHttpHandler } from "@smithy/node-http-handler";

const execFileAsync = promisify(execFile);
const DEFAULT_BUCKET = "foundry-storage-harness";
const DEFAULT_CONTAINER_NAME = "foundry-storage-harness-minio";
const DEFAULT_CONSOLE_PORT = "19001";
const DEFAULT_IMAGE = "minio/minio:latest";
const DEFAULT_MINIO_ACCESS_KEY = "minioadmin";
const DEFAULT_MINIO_SECRET_KEY = "minioadmin123";
const DEFAULT_PORT = "19000";

async function main() {
  const options = parseArgs(process.argv.slice(2));
  if (!options.yes) {
    console.error(JSON.stringify({
      ok: false,
      kind: "storage_object_store_minio_gate",
      phase: "confirmation",
      finding: {
        code: "confirmation_required",
        message: "pass --yes to start a temporary MinIO container and run the real bucket gate"
      }
    }, null, 2));
    process.exitCode = 1;
    return;
  }

  const outputDir = options.outputDir ?? await mkdtemp(join(tmpdir(), "foundry-minio-object-store-gate-"));
  const endpoint = `http://127.0.0.1:${options.port}`;
  const consoleEndpoint = `http://127.0.0.1:${options.consolePort}`;
  const childEnv = minioStorageEnv(options, endpoint);
  let containerStarted = false;
  try {
    const dockerVersion = await runText("docker", ["--version"]);
    const containerId = await startMinio(options);
    containerStarted = true;
    await waitForMinioReady(endpoint, options.readyTimeoutMs);
    const bucket = await ensureBucket(options, endpoint);
    const gate = await runRealBucketGate(options, outputDir, childEnv);
    if (gate.exitCode !== 0) {
      console.error(JSON.stringify({
        ok: false,
        kind: "storage_object_store_minio_gate",
        phase: "real-bucket-gate",
        outputDir,
      minio: publicMinioSummary(options, endpoint, consoleEndpoint, containerId),
      gateEvidence: summarizeRealBucketGateEvidence(gate.json),
      child: gate.json
    }, null, 2));
      process.exitCode = gate.exitCode;
      return;
    }
    const faultHarness = await runFaultHarness(childEnv);
    if (faultHarness.exitCode !== 0) {
      console.error(JSON.stringify({
        ok: false,
        kind: "storage_object_store_minio_gate",
        phase: "fault-harness",
        outputDir,
        minio: publicMinioSummary(options, endpoint, consoleEndpoint, containerId),
        child: faultHarness.json
      }, null, 2));
      process.exitCode = faultHarness.exitCode;
      return;
    }
    const bucketCleanup = await listBucket(options, endpoint);
    const ok = bucketCleanup.keyCount === 0 && bucketCleanup.contents.length === 0;
    const result = {
      ok,
      kind: "storage_object_store_minio_gate",
      outputDir,
      docker: {
        version: dockerVersion.trim()
      },
      minio: publicMinioSummary(options, endpoint, consoleEndpoint, containerId),
      bucket,
      gateEvidence: summarizeRealBucketGateEvidence(gate.json, bucketCleanup),
      gate: gate.json,
      faultHarness: faultHarness.json,
      bucketCleanup
    };
    if (!ok) {
      console.error(JSON.stringify({
        ...result,
        phase: "bucket-cleanup",
        finding: {
          code: "bucket_not_empty",
          message: "temporary MinIO bucket still contains objects after the real bucket gate"
        }
      }, null, 2));
      process.exitCode = 1;
      return;
    }
    console.log(JSON.stringify(result, null, 2));
  } catch (error) {
    console.error(JSON.stringify({
      ok: false,
      kind: "storage_object_store_minio_gate",
      outputDir,
      phase: "minio-gate",
      error: error instanceof Error ? error.message : String(error)
    }, null, 2));
    process.exitCode = 1;
  } finally {
    if (containerStarted && !options.keepContainer) {
      await stopContainer(options.containerName);
    }
  }
}

function parseArgs(args) {
  return {
    bucket: stringArg(args, "--bucket") ?? DEFAULT_BUCKET,
    consolePort: stringArg(args, "--console-port") ?? DEFAULT_CONSOLE_PORT,
    containerName: stringArg(args, "--container-name") ?? DEFAULT_CONTAINER_NAME,
    image: stringArg(args, "--image") ?? DEFAULT_IMAGE,
    intervalMs: stringArg(args, "--interval-ms"),
    iterations: stringArg(args, "--iterations") ?? "2",
    keepContainer: args.includes("--keep-container"),
    minReadBytesPerSecond: stringArg(args, "--min-read-bytes-per-second"),
    minStreamBytesPerSecond: stringArg(args, "--min-stream-bytes-per-second"),
    minWriteBytesPerSecond: stringArg(args, "--min-write-bytes-per-second"),
    outputDir: stringArg(args, "--output-dir"),
    payloadBytes: stringArg(args, "--payload-bytes"),
    port: stringArg(args, "--port") ?? DEFAULT_PORT,
    readyTimeoutMs: Number(stringArg(args, "--ready-timeout-ms") ?? "30000"),
    requireFinishedWithinMs: stringArg(args, "--require-finished-within-ms") ?? "60000",
    requireMinDurationMs: stringArg(args, "--require-min-duration-ms"),
    repeatCount: positiveIntegerArg(args, "--repeat-count", 1),
    target: storageTarget(stringArg(args, "--target") ?? "both"),
    yes: args.includes("--yes")
  };
}

async function startMinio(options) {
  const { stdout } = await execFileAsync("docker", [
    "run",
    "--rm",
    "-d",
    "--name",
    options.containerName,
    "-p",
    `127.0.0.1:${options.port}:9000`,
    "-p",
    `127.0.0.1:${options.consolePort}:9001`,
    "-e",
    `MINIO_ROOT_USER=${DEFAULT_MINIO_ACCESS_KEY}`,
    "-e",
    `MINIO_ROOT_PASSWORD=${DEFAULT_MINIO_SECRET_KEY}`,
    options.image,
    "server",
    "/data",
    "--console-address",
    ":9001"
  ], { maxBuffer: 1024 * 1024 });
  return stdout.trim();
}

async function waitForMinioReady(endpoint, timeoutMs) {
  const started = Date.now();
  let lastError = "";
  while (Date.now() - started < timeoutMs) {
    try {
      const response = await fetch(`${endpoint}/minio/health/ready`);
      if (response.ok) return;
      lastError = `ready endpoint returned ${response.status}`;
    } catch (error) {
      lastError = error instanceof Error ? error.message : String(error);
    }
    await delay(500);
  }
  throw new Error(`MinIO did not become ready within ${timeoutMs}ms: ${lastError}`);
}

async function ensureBucket(options, endpoint) {
  const client = createClient(options, endpoint);
  try {
    await client.send(new CreateBucketCommand({ Bucket: options.bucket }));
  } catch (error) {
    if (!["BucketAlreadyOwnedByYou", "BucketAlreadyExists"].includes(error?.name)) {
      throw error;
    }
  }
  await client.send(new HeadBucketCommand({ Bucket: options.bucket }));
  return {
    ok: true,
    bucket: options.bucket,
    endpoint
  };
}

async function listBucket(options, endpoint) {
  const client = createClient(options, endpoint);
  const result = await client.send(new ListObjectsV2Command({ Bucket: options.bucket }));
  return {
    ok: true,
    keyCount: result.KeyCount ?? 0,
    contents: (result.Contents ?? []).map((object) => object.Key)
  };
}

function createClient(options, endpoint) {
  return new S3Client({
    credentials: {
      accessKeyId: DEFAULT_MINIO_ACCESS_KEY,
      secretAccessKey: DEFAULT_MINIO_SECRET_KEY
    },
    endpoint,
    forcePathStyle: true,
    region: "us-east-1",
    maxAttempts: 2,
    retryMode: "standard",
    requestHandler: new NodeHttpHandler({
      connectionTimeout: 2_000,
      requestTimeout: 30_000,
      socketTimeout: 15_000,
      throwOnRequestTimeout: true,
      httpAgent: new HttpAgent({ keepAlive: true, maxSockets: 8 }),
      httpsAgent: new HttpsAgent({ keepAlive: true, maxSockets: 8 })
    })
  });
}

async function runRealBucketGate(options, outputDir, env) {
  return runJson(process.execPath, realBucketGateArgs(options, outputDir), env);
}

async function runFaultHarness(env) {
  const tsxCli = join(process.cwd(), "node_modules", "tsx", "dist", "cli.mjs");
  return runJson(process.execPath, [
    tsxCli,
    "tools/storage/run_storage_object_store_fault_harness.ts"
  ], {
    ...env,
    PLATFORM_STORAGE_OBJECT_STORE_FAULT_HARNESS: "1"
  });
}

function realBucketGateArgs(options, outputDir) {
  return [
    "tools/storage/run_storage_object_store_real_bucket_gate.mjs",
    "--yes",
    "--iterations",
    options.iterations,
    "--output-dir",
    outputDir,
    "--require-finished-within-ms",
    options.requireFinishedWithinMs,
    "--repeat-count",
    String(options.repeatCount),
    "--target",
    options.target,
    ...optionPair("--require-min-duration-ms", options.requireMinDurationMs),
    ...optionPair("--payload-bytes", options.payloadBytes),
    ...optionPair("--interval-ms", options.intervalMs),
    ...optionPair("--min-write-bytes-per-second", options.minWriteBytesPerSecond),
    ...optionPair("--min-read-bytes-per-second", options.minReadBytesPerSecond),
    ...optionPair("--min-stream-bytes-per-second", options.minStreamBytesPerSecond)
  ];
}

function minioStorageEnv(options, endpoint) {
  return {
    ...process.env,
    PLATFORM_BLOB_BACKEND: "s3",
    PLATFORM_BLOB_S3_ACCESS_KEY_ID: DEFAULT_MINIO_ACCESS_KEY,
    PLATFORM_BLOB_S3_BUCKET: options.bucket,
    PLATFORM_BLOB_S3_ENDPOINT: endpoint,
    PLATFORM_BLOB_S3_FORCE_PATH_STYLE: "true",
    PLATFORM_BLOB_S3_REGION: "us-east-1",
    PLATFORM_BLOB_S3_SECRET_ACCESS_KEY: DEFAULT_MINIO_SECRET_KEY
  };
}

function publicMinioSummary(options, endpoint, consoleEndpoint, containerId) {
  return {
    bucket: options.bucket,
    consoleEndpoint,
    containerId,
    containerName: options.containerName,
    endpoint,
    image: options.image,
    port: Number(options.port),
    target: options.target,
    region: "us-east-1",
    forcePathStyle: true
  };
}

function summarizeRealBucketGateEvidence(gateJson, bucketCleanup) {
  const statusSummary = gateJson?.status?.summary ?? gateJson?.child?.summary ?? {};
  return {
    repeatCount: numberField(gateJson?.repeatCount),
    repeatArtifacts: gateJson?.repeatArtifacts,
    repeatPerformance: gateJson?.repeatPerformance,
    bucketCleanup: bucketCleanup === undefined
      ? undefined
      : {
        verified: bucketCleanup.keyCount === 0 && Array.isArray(bucketCleanup.contents) && bucketCleanup.contents.length === 0,
        keyCount: numberField(bucketCleanup.keyCount),
        contents: Array.isArray(bucketCleanup.contents) ? bucketCleanup.contents : []
      },
    status: {
      completedIterations: numberField(statusSummary.completedIterations),
      totalBytes: numberField(statusSummary.totalBytes),
      durationMs: numberField(statusSummary.durationMs),
      progressArtifactsVerified: statusSummary.progressArtifacts?.verified === true,
      artifactIndexVerified: statusSummary.artifactIndex?.verified === true,
      artifactIndexRows: numberField(statusSummary.artifactIndex?.indexRows),
      artifactIndexDistinctReportPaths: numberField(statusSummary.artifactIndex?.distinctIndexReportPaths)
    }
  };
}

function numberField(value) {
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

async function runText(command, args) {
  const { stdout, stderr } = await execFileAsync(command, args, { maxBuffer: 1024 * 1024 });
  return stdout || stderr;
}

async function runJson(command, args, env) {
  try {
    const { stdout, stderr } = await execFileAsync(command, args, {
      env,
      maxBuffer: 64 * 1024 * 1024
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

async function stopContainer(containerName) {
  try {
    await execFileAsync("docker", ["stop", containerName], { maxBuffer: 1024 * 1024 });
  } catch {
    // Best effort cleanup; the primary gate result should stay visible.
  }
}

function optionPair(name, value) {
  return value === undefined ? [] : [name, value];
}

function stringArg(args, name) {
  const index = args.indexOf(name);
  return index === -1 ? undefined : args[index + 1];
}

function positiveIntegerArg(args, name, fallback) {
  const value = Number(stringArg(args, name));
  return Number.isFinite(value) && value > 0 ? Math.floor(value) : fallback;
}

function storageTarget(value) {
  if (["blob", "project-resource", "both"].includes(value)) return value;
  throw new Error("--target must be blob, project-resource, or both");
}

function parseJson(output) {
  const start = output.indexOf("{");
  assert.notEqual(start, -1, output);
  return JSON.parse(output.slice(start));
}

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export const testInternals = {
  parseArgs,
  realBucketGateArgs,
  summarizeRealBucketGateEvidence,
  storageTarget
};

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error(JSON.stringify({
      ok: false,
      kind: "storage_object_store_minio_gate",
      error: error instanceof Error ? error.message : String(error)
    }, null, 2));
    process.exitCode = 1;
  });
}
