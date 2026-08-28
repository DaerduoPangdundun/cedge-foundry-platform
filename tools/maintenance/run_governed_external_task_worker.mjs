import { spawn } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { hostname, tmpdir } from "node:os";
import { isAbsolute, join, relative, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const DEFAULT_API_BASE_URL = "http://127.0.0.1:8790";
const DEFAULT_REGISTRY = "config/governed-external-tasks.json";
const MAX_CAPTURE_CHARS = 64_000;
const WORKER_VERSION = "1";

export function parseGovernedTaskWorkerArgs(args) {
  return {
    apiBaseUrl: stringArg(args, "--api-base-url", process.env.FOUNDRY_GOVERNED_TASK_API_BASE_URL ?? DEFAULT_API_BASE_URL),
    registryPath: stringArg(args, "--registry", DEFAULT_REGISTRY),
    workerId: stringArg(args, "--worker-id", process.env.FOUNDRY_GOVERNED_TASK_WORKER_ID ?? "governed-task-worker"),
    watch: args.includes("--watch"),
    pollIntervalMs: integerArg(args, "--poll-interval-ms", 10_000, 1_000, 300_000),
    reconnectBackoffMs: integerArg(args, "--reconnect-backoff-ms", 5_000, 1_000, 300_000),
    help: args.includes("--help") || args.includes("-h")
  };
}

export function validateGovernedTaskRegistry(value, repoRoot) {
  if (!value || typeof value !== "object" || value.kind !== "governed_external_task_registry" || value.version !== 1) {
    throw new Error("governed external task registry must use kind governed_external_task_registry and version 1");
  }
  if (!Array.isArray(value.tasks) || !value.tasks.length) throw new Error("governed external task registry requires tasks");
  const ids = new Set();
  const commandTasks = value.tasks.filter((task) => (task?.workerKind ?? "generic_command") === "generic_command");
  if (!commandTasks.length) throw new Error("governed external task registry requires at least one generic_command task");
  return commandTasks.map((task) => {
    if (!task || typeof task !== "object") throw new Error("governed external task definition must be an object");
    if (typeof task.id !== "string" || !/^[a-zA-Z0-9_.:-]+$/.test(task.id)) throw new Error("governed external task id is invalid");
    if (ids.has(task.id)) throw new Error(`duplicate governed external task id: ${task.id}`);
    ids.add(task.id);
    const workingDirectory = resolve(repoRoot, task.workingDirectory ?? ".");
    assertContainedPath(repoRoot, workingDirectory, `working directory for ${task.id}`);
    validateCommand(task.command, task.args, `${task.id} command`);
    if (task.preflight) validateCommand(task.preflight.command, task.preflight.args, `${task.id} preflight`);
    return {
      ...task,
      maxConcurrentRuns: boundedInteger(task.maxConcurrentRuns, 1, 32, 1),
      workingDirectory,
      timeoutMs: boundedInteger(task.timeoutMs, 30_000, 24 * 60 * 60_000, 60 * 60_000),
      heartbeatMs: boundedInteger(task.heartbeatMs, 5_000, 5 * 60_000, 30_000),
      leaseMs: boundedInteger(task.leaseMs, 30_000, 10 * 60_000, 120_000),
      artifactRefs: Array.isArray(task.artifactRefs)
        ? task.artifactRefs.slice(0, 32).map((item) => String(item).slice(0, 1_000))
        : []
    };
  });
}

export async function runGovernedExternalTaskWorker(options, dependencies = {}) {
  const repoRoot = resolve(dependencies.repoRoot ?? process.cwd());
  const registryPath = resolve(repoRoot, options.registryPath);
  assertContainedPath(repoRoot, registryPath, "registry path");
  const registry = JSON.parse(await readFile(registryPath, "utf8"));
  const tasks = validateGovernedTaskRegistry(registry, repoRoot);
  const taskById = new Map(tasks.map((task) => [task.id, task]));
  const api = dependencies.api ?? createGovernedTaskApi(options.apiBaseUrl);
  const workerStartedAt = dependencies.workerStartedAt ?? new Date().toISOString();
  const workerMetadata = dependencies.workerMetadata ?? { hostname: hostname(), processId: process.pid, version: WORKER_VERSION };
  const wait = dependencies.delay ?? delay;
  const reportError = dependencies.onError ?? ((error) => console.error(`[governed-worker] ${error instanceof Error ? error.message : String(error)}`));
  const heartbeatWorker = () => api.post("/api/runtime/governed-tasks/workers/heartbeat", {
    workerId: options.workerId,
    supportedTaskIds: tasks.map((task) => task.id),
    startedAt: workerStartedAt,
    offlineAfterMs: Math.min(15 * 60_000, Math.max(30_000, options.pollIntervalMs * 3)),
    ...workerMetadata
  });
  let processed = 0;
  do {
    try {
      const presence = await heartbeatWorker();
      const desiredState = presence?.worker?.desiredState ?? "active";
      if (desiredState !== "active") {
        if (!options.watch) return { processed, status: desiredState };
        await wait(options.pollIntervalMs);
        continue;
      }
      const claim = await api.post("/api/runtime/governed-tasks/claim", {
        workerId: options.workerId,
        supportedTaskIds: tasks.map((task) => task.id),
        leaseMs: Math.max(...tasks.map((task) => task.leaseMs))
      });
      if (!claim.claimed || !claim.run) {
        if (!options.watch) return { processed, status: "empty" };
        await wait(options.pollIntervalMs);
        continue;
      }
      const task = taskById.get(claim.run.taskId);
      if (!task) throw new Error(`claimed task is not present in worker registry: ${claim.run.taskId}`);
      await executeClaimedTask(api, options.workerId, claim.run, task, heartbeatWorker, dependencies.executeCommand ?? executeCommand);
      processed += 1;
      if (!options.watch) return { processed, status: "processed" };
    } catch (error) {
      if (!options.watch) throw error;
      reportError(error);
      await wait(options.reconnectBackoffMs);
    }
  } while (options.watch);
  return { processed, status: "stopped" };
}

export async function executeClaimedTask(api, workerId, run, task, heartbeatWorker, commandExecutor) {
  let heartbeatFailure;
  let cancellationRequested;
  let heartbeatActive = false;
  let stopCurrentCommand;
  let inputDirectory;
  let inputFile;
  const heartbeat = setInterval(() => {
    if (heartbeatActive || heartbeatFailure) return;
    heartbeatActive = true;
    void Promise.all([
      api.post(`/api/runtime/governed-tasks/${encodeURIComponent(run.runId)}/heartbeat`, {
        workerId,
        leaseToken: run.leaseToken,
        leaseMs: task.leaseMs
      }),
      heartbeatWorker()
    ]).then(([runHeartbeat]) => {
      if (runHeartbeat?.run?.cancellationRequestedAt) {
        cancellationRequested = runHeartbeat.run;
        stopCurrentCommand?.();
      }
    }).catch((error) => {
      heartbeatFailure = error;
      stopCurrentCommand?.();
    }).finally(() => {
      heartbeatActive = false;
    });
  }, task.heartbeatMs);
  try {
    inputDirectory = await mkdtemp(join(tmpdir(), "foundry-governed-task-"));
    inputFile = join(inputDirectory, "immutable-request.json");
    const immutableRequest = JSON.stringify({
      schemaVersion: "platform.governed-external-task-input/v1",
      runId: run.runId,
      taskId: run.taskId,
      idempotencyKey: run.idempotencyKey,
      approvalId: run.approvalId,
      requestDigest: run.requestDigest,
      parameters: run.parameters ?? {}
    });
    if (Buffer.byteLength(immutableRequest, "utf8") > 64 * 1024) {
      throw new Error("governed task immutable request exceeds 64 KiB");
    }
    await writeFile(inputFile, immutableRequest, { encoding: "utf8", mode: 0o600, flag: "wx" });
    if (task.preflight) {
      const preflight = await commandExecutor(commandSpec(task.preflight, task.workingDirectory, inputFile), {
        timeoutMs: boundedInteger(task.preflight.timeoutMs, 5_000, 15 * 60_000, 120_000),
        onStopHandle: (stop) => { stopCurrentCommand = stop; }
      });
      stopCurrentCommand = undefined;
      if (cancellationRequested) {
        await completeCancellation(api, workerId, run, cancellationRequested);
        return;
      }
      if (heartbeatFailure) throw heartbeatFailure;
      if (preflight.exitCode !== 0) {
        await completeFailure(api, workerId, run, task, preflight, "Task preflight failed", true);
        return;
      }
    }
    const result = await commandExecutor(commandSpec(task, task.workingDirectory, inputFile), {
      timeoutMs: task.timeoutMs,
      onStopHandle: (stop) => { stopCurrentCommand = stop; }
    });
    stopCurrentCommand = undefined;
    if (cancellationRequested) {
      await completeCancellation(api, workerId, run, cancellationRequested);
      return;
    }
    if (heartbeatFailure) throw heartbeatFailure;
    if (result.exitCode === 0) {
      await api.post(`/api/runtime/governed-tasks/${encodeURIComponent(run.runId)}/complete`, {
        workerId,
        leaseToken: run.leaseToken,
        status: "succeeded",
        exitCode: 0,
        summary: outputSummary(result, "Task completed"),
        artifactRefs: task.artifactRefs
      });
      return;
    }
    await completeFailure(api, workerId, run, task, result, result.timedOut ? "Task timed out" : "Task command failed", task.retryOnFailure === true);
  } catch (error) {
    if (cancellationRequested) {
      await completeCancellation(api, workerId, run, cancellationRequested).catch(() => undefined);
      return;
    }
    await api.post(`/api/runtime/governed-tasks/${encodeURIComponent(run.runId)}/complete`, {
      workerId,
      leaseToken: run.leaseToken,
      status: "failed",
      retryable: true,
      error: error instanceof Error ? error.message : String(error)
    }).catch(() => undefined);
    throw error;
  } finally {
    clearInterval(heartbeat);
    stopCurrentCommand?.();
    if (inputDirectory) await rm(inputDirectory, { recursive: true, force: true }).catch(() => undefined);
  }
}

async function completeCancellation(api, workerId, run, cancellation) {
  await api.post(`/api/runtime/governed-tasks/${encodeURIComponent(run.runId)}/complete`, {
    workerId,
    leaseToken: run.leaseToken,
    status: "cancelled",
    summary: "Task stopped after a governed cancellation request.",
    error: cancellation.cancellationReason ?? "Governed cancellation requested."
  });
}

async function completeFailure(api, workerId, run, task, result, message, retryable) {
  await api.post(`/api/runtime/governed-tasks/${encodeURIComponent(run.runId)}/complete`, {
    workerId,
    leaseToken: run.leaseToken,
    status: "failed",
    retryable,
    exitCode: result.exitCode,
    summary: outputSummary(result, message),
    artifactRefs: task.artifactRefs,
    error: message
  });
}

export function executeCommand(spec, options) {
  return new Promise((resolvePromise, reject) => {
    const child = spawn(spec.command, spec.args, {
      cwd: spec.cwd,
      env: { ...process.env, ...(spec.env ?? {}) },
      shell: false,
      windowsHide: true,
      stdio: ["ignore", "pipe", "pipe"]
    });
    let stdout = "";
    let stderr = "";
    let timedOut = false;
    const append = (current, chunk) => `${current}${chunk}`.slice(-MAX_CAPTURE_CHARS);
    child.stdout.on("data", (chunk) => {
      const text = chunk.toString();
      stdout = append(stdout, text);
      process.stdout.write(text);
    });
    child.stderr.on("data", (chunk) => {
      const text = chunk.toString();
      stderr = append(stderr, text);
      process.stderr.write(text);
    });
    const stop = () => {
      if (!child.killed) child.kill("SIGTERM");
    };
    options.onStopHandle?.(stop);
    const timeout = setTimeout(() => {
      timedOut = true;
      stop();
    }, options.timeoutMs);
    child.once("error", (error) => {
      clearTimeout(timeout);
      reject(error);
    });
    child.once("exit", (code, signal) => {
      clearTimeout(timeout);
      resolvePromise({ exitCode: code ?? (timedOut ? 124 : 1), signal, timedOut, stdout, stderr });
    });
  });
}

function createGovernedTaskApi(apiBaseUrl) {
  const baseUrl = apiBaseUrl.replace(/\/$/, "");
  const apiKey = process.env.FOUNDRY_GOVERNED_TASK_API_KEY?.trim();
  const cookie = process.env.FOUNDRY_GOVERNED_TASK_COOKIE?.trim();
  if (!apiKey && !cookie) {
    throw new Error("FOUNDRY_GOVERNED_TASK_API_KEY or FOUNDRY_GOVERNED_TASK_COOKIE is required");
  }
  return {
    post: async (path, body) => {
      const response = await fetch(`${baseUrl}${path}`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}),
          ...(cookie ? { Cookie: cookie } : {})
        },
        body: JSON.stringify(body)
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(`governed task API ${response.status}: ${payload.error ?? response.statusText}`);
      return payload;
    }
  };
}

function commandSpec(definition, cwd, inputFile) {
  return {
    command: resolveCommand(definition.command),
    args: definition.args.map(String),
    cwd,
    env: { FOUNDRY_GOVERNED_TASK_INPUT_FILE: inputFile }
  };
}

function resolveCommand(command) {
  if (typeof command === "string" && command.trim()) return command.trim();
  if (!command || typeof command !== "object") throw new Error("command must be a string or platform map");
  const resolved = command[process.platform] ?? command.default;
  if (typeof resolved !== "string" || !resolved.trim()) throw new Error(`command is not configured for ${process.platform}`);
  return resolved.trim();
}

function validateCommand(command, args, label) {
  resolveCommand(command);
  if (!Array.isArray(args) || args.some((arg) => typeof arg !== "string")) throw new Error(`${label} args must be strings`);
}

function outputSummary(result, fallback) {
  const output = (result.stderr || result.stdout || fallback).trim();
  return output.slice(-4_000) || fallback;
}

function assertContainedPath(root, candidate, label) {
  const rel = relative(root, candidate);
  if (rel.startsWith("..") || isAbsolute(rel)) throw new Error(`${label} must stay inside the repository root`);
}

function boundedInteger(value, min, max, fallback) {
  if (value === undefined) return fallback;
  if (!Number.isInteger(value) || value < min || value > max) throw new Error(`value must be an integer between ${min} and ${max}`);
  return value;
}

function stringArg(args, name, fallback) {
  const index = args.indexOf(name);
  const value = index >= 0 ? args[index + 1] : undefined;
  return typeof value === "string" && value.trim() ? value.trim() : fallback;
}

function integerArg(args, name, fallback, min, max) {
  const index = args.indexOf(name);
  if (index < 0) return fallback;
  const value = Number(args[index + 1]);
  if (!Number.isInteger(value) || value < min || value > max) throw new Error(`${name} must be an integer between ${min} and ${max}`);
  return value;
}

function delay(ms) {
  return new Promise((resolvePromise) => setTimeout(resolvePromise, ms));
}

function printHelp() {
  console.log([
    "Governed external task worker",
    "",
    "Usage:",
    "  npm run governed-tasks:worker",
    "  npm run governed-tasks:worker -- --watch --worker-id platform-worker-1",
    "  npm run governed-tasks:worker -- --watch --reconnect-backoff-ms 5000",
    "  npm run governed-tasks:worker -- --registry config/governed-external-tasks.json",
    "",
    "The worker only executes task ids declared in the registry. The API process only queues and leases work.",
    "Set FOUNDRY_GOVERNED_TASK_API_KEY or FOUNDRY_GOVERNED_TASK_COOKIE for authentication."
  ].join("\n"));
}

async function main() {
  const options = parseGovernedTaskWorkerArgs(process.argv.slice(2));
  if (options.help) {
    printHelp();
    return;
  }
  const result = await runGovernedExternalTaskWorker(options);
  console.log(JSON.stringify({ kind: "governed_external_task_worker_result", workerId: options.workerId, ...result }, null, 2));
}

const isEntrypoint = process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href;
if (isEntrypoint) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  });
}
