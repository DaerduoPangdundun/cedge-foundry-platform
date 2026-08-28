import {
  simulationWorkerProfileCapabilityKey,
  type SimulationWorkerProfileCapability,
  type SimulationWorkerRegistrationRecord,
  type SimulationWorkerResultEnvelope
} from "#shared/simulation";
import type {
  SimulationWorkerProcessClient,
  SimulationWorkerProfileExecutor
} from "./simulation_worker_process_contract.js";
import { SimulationWorkerProcessClientError } from "./simulation_worker_process_contract.js";

export interface SimulationWorkerProcessTimerHandle { cancel(): void }
export interface SimulationWorkerProcessTimerDriver {
  schedule(intervalMs: number, task: () => void): SimulationWorkerProcessTimerHandle;
}

export interface SimulationWorkerProcessRuntimeStatus {
  state: "created" | "starting" | "ready" | "backing_off" | "blocked" | "draining" | "stopped";
  workerId: string;
  projectId: string;
  principalId?: string;
  registrationLeaseExpiresAt?: string;
  inFlight: number;
  claims: number;
  completed: number;
  failed: number;
  emptyPolls: number;
  consecutiveFailures: number;
  lastHeartbeatAt?: string;
  lastClaimAt?: string;
  lastCompletedAt?: string;
  lastError?: string;
  nextEligibleAt?: string;
  startedAt?: string;
  stoppedAt?: string;
}

export interface SimulationWorkerProcessRuntime {
  start(): Promise<SimulationWorkerProcessRuntimeStatus>;
  trigger(): Promise<void>;
  stop(): Promise<SimulationWorkerProcessRuntimeStatus>;
  status(): SimulationWorkerProcessRuntimeStatus;
}

export function createSimulationWorkerProcessRuntime(input: {
  client: SimulationWorkerProcessClient;
  executors: ReadonlyMap<string, SimulationWorkerProfileExecutor>;
  projectId: string;
  workerId: string;
  workerVersion: string;
  poolId: string;
  labels: Record<string, string>;
  maxConcurrency: number;
  claimLeaseMs: number;
  pollIntervalMs: number;
  maxBackoffMs: number;
  now: () => string;
  timer: SimulationWorkerProcessTimerDriver;
  random?: () => number;
}): SimulationWorkerProcessRuntime {
  const capabilities = [...input.executors.values()].map((executor) => executor.capability);
  const capabilityKeys = capabilities.map(simulationWorkerProfileCapabilityKey).sort();
  let state: SimulationWorkerProcessRuntimeStatus["state"] = "created";
  let principalId: string | undefined;
  let registration: SimulationWorkerRegistrationRecord | undefined;
  let timerHandle: SimulationWorkerProcessTimerHandle | undefined;
  let current: Promise<void> | undefined;
  let heartbeatCurrent: Promise<void> | undefined;
  let claims = 0, completed = 0, failed = 0, emptyPolls = 0, consecutiveFailures = 0;
  let lastHeartbeatAt: string | undefined, lastClaimAt: string | undefined;
  let lastCompletedAt: string | undefined, lastError: string | undefined;
  let nextEligibleAt: string | undefined, startedAt: string | undefined, stoppedAt: string | undefined;

  function status(): SimulationWorkerProcessRuntimeStatus {
    return clean({ state, workerId: input.workerId, projectId: input.projectId, principalId,
      registrationLeaseExpiresAt: registration?.lease.expiresAt, inFlight: current ? 1 : 0,
      claims, completed, failed, emptyPolls, consecutiveFailures, lastHeartbeatAt, lastClaimAt,
      lastCompletedAt, lastError, nextEligibleAt, startedAt, stoppedAt });
  }

  async function ensureRegistration(): Promise<void> {
    const nowMs = Date.parse(input.now());
    const renewAt = registration ? Date.parse(registration.lease.expiresAt) - registration.lease.heartbeatIntervalSeconds * 1_000 : 0;
    if (registration && nowMs < renewAt) return;
    const response = await input.client.register({ capabilities, labels: input.labels,
      maxConcurrency: input.maxConcurrency, poolId: input.poolId, workerId: input.workerId,
      workerVersion: input.workerVersion });
    registration = response.registration;
    await heartbeat("ready");
  }

  async function heartbeat(statusValue: "ready" | "draining" | "blocked"): Promise<void> {
    if (!registration) return;
    const response = await input.client.heartbeat({ capabilityKeys, leaseId: registration.lease.leaseId,
      status: statusValue, workerId: input.workerId });
    if (!response.accepted) throw new Error(`simulation worker heartbeat rejected: ${response.error}`);
    registration = response.registration;
    lastHeartbeatAt = response.generatedAt;
  }

  async function cycle(): Promise<void> {
    await ensureRegistration();
    await maintainHeartbeat("ready");
    if (state === "blocked" || state === "draining" || state === "stopped") return;
    const response = await input.client.claim({ capabilities, leaseMs: input.claimLeaseMs,
      registrationLeaseId: registration!.lease.leaseId, workerId: input.workerId });
    lastClaimAt = input.now();
    if (!response.claimed) {
      emptyPolls += 1;
      resetBackoff();
      state = "ready";
      return;
    }
    claims += 1;
    const capabilityKey = response.matchedCapabilityKey;
    const executor = capabilityKey ? input.executors.get(capabilityKey) : undefined;
    if (!executor || !response.execution) {
      throw new Error("claimed simulation job has no supported executor or immutable execution context");
    }
    const startedMs = Date.parse(input.now());
    let envelope: SimulationWorkerResultEnvelope;
    try {
      envelope = await executor.execute({ execution: response.execution, job: response.job,
        projectId: input.projectId, workerVersion: input.workerVersion });
    } catch (error) {
      envelope = failedEnvelope(response.job, input.workerVersion, input.now(), error, startedMs);
    }
    await input.client.callback({ envelope, leaseToken: response.leaseToken, workerId: input.workerId });
    if (envelope.status === "completed") completed += 1;
    else failed += 1;
    lastCompletedAt = input.now();
    // Re-read through the public snapshot after the awaited callback. The callback
    // path may asynchronously block the worker even though this cycle began ready.
    if (status().state !== "blocked") {
      resetBackoff();
      state = "ready";
    }
  }

  async function trigger(): Promise<void> {
    if (state === "created" || state === "blocked" || state === "stopped") return;
    if (current) {
      await maintainHeartbeat(state === "draining" ? "draining" : "ready");
      return current;
    }
    if (state === "draining") return;
    const now = input.now();
    if (nextEligibleAt && Date.parse(now) < Date.parse(nextEligibleAt)) return;
    current = cycle().catch((error: unknown) => registerFailure(error, now)).finally(() => { current = undefined; });
    await current;
  }

  async function maintainHeartbeat(statusValue: "ready" | "draining"): Promise<void> {
    if (!registration || !heartbeatDue(input.now(), registration, lastHeartbeatAt)) return;
    if (!heartbeatCurrent) {
      heartbeatCurrent = heartbeat(statusValue)
        .catch((error: unknown) => {
          if (error instanceof SimulationWorkerProcessClientError && error.failureKind !== "retryable") {
            registerFailure(error, input.now());
          } else {
            lastError = message(error).slice(0, 500);
          }
        })
        .finally(() => { heartbeatCurrent = undefined; });
    }
    await heartbeatCurrent;
  }

  return {
    async start() {
      if (state !== "created" && state !== "stopped") return status();
      state = "starting";
      stoppedAt = undefined;
      startedAt = input.now();
      try {
        principalId = (await input.client.verifyMachineIdentity()).principalId;
        await ensureRegistration();
        state = "ready";
      } catch (error) {
        state = "stopped";
        stoppedAt = input.now();
        throw error;
      }
      timerHandle = input.timer.schedule(input.pollIntervalMs, () => { void trigger(); });
      void trigger();
      return status();
    },
    trigger,
    async stop() {
      if (state === "stopped") return status();
      state = "draining";
      try { await heartbeat("draining"); } catch (error) { lastError = message(error); }
      await current;
      await heartbeatCurrent;
      timerHandle?.cancel();
      state = "stopped";
      stoppedAt = input.now();
      return status();
    },
    status
  };

  function registerFailure(error: unknown, failedAt: string): void {
    failed += 1;
    consecutiveFailures += 1;
    lastError = message(error).slice(0, 500);
    if (error instanceof SimulationWorkerProcessClientError && error.failureKind !== "retryable") {
      nextEligibleAt = undefined;
      timerHandle?.cancel();
      state = "blocked";
      return;
    }
    const base = input.pollIntervalMs * (2 ** Math.min(consecutiveFailures - 1, 20));
    const jitter = 0.75 + (input.random ?? Math.random)() * 0.5;
    nextEligibleAt = new Date(Date.parse(failedAt) + Math.min(Math.round(base * jitter), input.maxBackoffMs)).toISOString();
    state = "backing_off";
  }
  function resetBackoff(): void { consecutiveFailures = 0; lastError = undefined; nextEligibleAt = undefined; }
}

export function createNodeSimulationWorkerProcessTimerDriver(): SimulationWorkerProcessTimerDriver {
  return { schedule(intervalMs, task) { const handle = setInterval(task, intervalMs); return { cancel: () => clearInterval(handle) }; } };
}

function failedEnvelope(job: { jobId: string; runId: string; tickIndex: number; inputHash?: string }, workerVersion: string, completedAt: string, error: unknown, startedMs: number): SimulationWorkerResultEnvelope {
  return { jobId: job.jobId, runId: job.runId, tickIndex: job.tickIndex, status: "failed", workerVersion,
    ...(job.inputHash ? { inputHash: job.inputHash } : {}), completedAt,
    durationMs: Math.max(0, Date.parse(completedAt) - startedMs), diagnostics: [{ severity: "error",
      code: "simulation.worker.execution_failed", message: message(error).slice(0, 1000), source: "worker", workerVersion }] };
}

function clean(value: SimulationWorkerProcessRuntimeStatus): SimulationWorkerProcessRuntimeStatus {
  return Object.fromEntries(Object.entries(value).filter(([, item]) => item !== undefined)) as unknown as SimulationWorkerProcessRuntimeStatus;
}
function message(error: unknown): string { return error instanceof Error ? error.message : String(error); }

function heartbeatDue(now: string, registration: SimulationWorkerRegistrationRecord, lastHeartbeatAt?: string): boolean {
  const intervalMs = registration.lease.heartbeatIntervalSeconds * 1_000;
  const lastMs = lastHeartbeatAt ? Date.parse(lastHeartbeatAt) : 0;
  return Date.parse(now) >= Math.min(lastMs + intervalMs, Date.parse(registration.lease.expiresAt) - intervalMs);
}
