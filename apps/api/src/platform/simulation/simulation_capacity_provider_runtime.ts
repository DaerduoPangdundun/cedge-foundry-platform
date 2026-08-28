import type { GovernedExternalTaskRunRecord } from "#shared";
import {
  reconcileSimulationWorkerFleetCapacity,
  type SimulationCapacityProviderAdapter,
  type SimulationCapacityReceipt
} from "./simulation_worker_fleet_capacity_provider.js";
import type { SimulationCapacityProviderTaskClient } from "./simulation_capacity_provider_task_client.js";

export interface SimulationCapacityProviderRuntimeOptions {
  adapter: SimulationCapacityProviderAdapter;
  client: SimulationCapacityProviderTaskClient;
  workerId: string;
  workerVersion: string;
  workerStartedAt: string;
  leaseMs: number;
  offlineAfterMs: number;
  hostname?: string;
  processId?: number;
  now?: () => string;
  delay?: (ms: number, signal?: AbortSignal) => Promise<void>;
}

export async function runSimulationCapacityProviderCycle(
  options: SimulationCapacityProviderRuntimeOptions,
  signal?: AbortSignal
): Promise<{ status: "empty" | "processed" | "draining"; run?: GovernedExternalTaskRunRecord }> {
  const presence = await options.client.heartbeatWorker({
    workerId: options.workerId,
    startedAt: options.workerStartedAt,
    offlineAfterMs: options.offlineAfterMs,
    version: options.workerVersion,
    ...(options.hostname ? { hostname: options.hostname } : {}),
    ...(options.processId ? { processId: options.processId } : {})
  });
  if (presence.worker.desiredState !== "active") return { status: "draining" };
  const claim = await options.client.claim({ workerId: options.workerId, leaseMs: options.leaseMs });
  if (!claim.claimed || !claim.run) return { status: "empty" };
  await reconcileClaim(options, claim.run, signal);
  return { status: "processed", run: claim.run };
}

async function reconcileClaim(
  options: SimulationCapacityProviderRuntimeOptions,
  run: GovernedExternalTaskRunRecord,
  signal?: AbortSignal
): Promise<void> {
  const leaseToken = required(run.leaseToken, "governed task leaseToken");
  let receipt: SimulationCapacityReceipt | undefined;
  while (!signal?.aborted) {
    const reconciliation = await reconcileSimulationWorkerFleetCapacity({
      adapter: options.adapter,
      run,
      ...(receipt ? { priorReceipt: receipt } : {}),
      now: options.now,
      signal
    });
    receipt = reconciliation.result;
    if (reconciliation.status === "succeeded") {
      await options.client.complete(run.runId, {
        workerId: options.workerId,
        leaseToken,
        status: "succeeded",
        exitCode: 0,
        summary: reconciliation.summary,
        result: { ...reconciliation.result }
      });
      return;
    }
    if (reconciliation.status === "failed") {
      await options.client.complete(run.runId, {
        workerId: options.workerId,
        leaseToken,
        status: "failed",
        retryable: reconciliation.retryable,
        error: reconciliation.error,
        result: { ...reconciliation.result }
      });
      return;
    }
    const heartbeat = await options.client.heartbeat(run.runId, {
      workerId: options.workerId,
      leaseToken,
      leaseMs: options.leaseMs
    });
    if (heartbeat.run.cancellationRequestedAt) {
      await options.client.complete(run.runId, {
        workerId: options.workerId,
        leaseToken,
        status: "cancelled",
        summary: "Capacity reconciliation stopped after governed cancellation.",
        result: { ...reconciliation.result }
      });
      return;
    }
    await options.client.heartbeatWorker({
      workerId: options.workerId,
      startedAt: options.workerStartedAt,
      offlineAfterMs: options.offlineAfterMs,
      version: options.workerVersion,
      ...(options.hostname ? { hostname: options.hostname } : {}),
      ...(options.processId ? { processId: options.processId } : {})
    });
    await (options.delay ?? abortableDelay)(reconciliation.retryAfterMs, signal);
  }
  throw signal?.reason ?? new Error("capacity provider reconciliation aborted");
}

function required(value: string | undefined, label: string): string {
  if (!value?.trim()) throw new Error(`${label} is required`);
  return value.trim();
}

function abortableDelay(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(signal.reason);
    const timer = setTimeout(resolve, ms);
    signal?.addEventListener("abort", () => { clearTimeout(timer); reject(signal.reason); }, { once: true });
  });
}
