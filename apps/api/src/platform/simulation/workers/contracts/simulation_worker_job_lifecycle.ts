import type { SimulationWorkerCoordinatorDecision } from "../process/simulation_worker_coordinator.js";
import type {
  SimulationWorkerJobRecord as SharedSimulationWorkerJobRecord,
  SimulationWorkerQueryJobStatus
} from "#shared/simulation";
import { SimulationServiceError } from "../../contracts/simulation_errors.js";

export type SimulationWorkerJobStatus = SimulationWorkerQueryJobStatus;
export type SimulationWorkerJobRecord = SharedSimulationWorkerJobRecord;

export interface SimulationWorkerJobLeaseRequest {
  leaseExpiresAt: string;
  leaseOwner: string;
  leaseToken: string;
  now: string;
  /** Registration-declared capacity, enforced by the store at claim time. */
  maxConcurrency?: number;
}

export interface SimulationWorkerJobLeaseReleaseRequest {
  lastError: string;
  leaseToken: string;
  now: string;
}

export function leaseSimulationWorkerJob(
  job: SimulationWorkerJobRecord,
  request: SimulationWorkerJobLeaseRequest
): SimulationWorkerJobRecord {
  assertLeaseable(job);
  return {
    ...job,
    attempt: job.attempt + 1,
    leaseExpiresAt: request.leaseExpiresAt,
    leaseOwner: requiredText(request.leaseOwner, "leaseOwner"),
    leaseToken: requiredText(request.leaseToken, "leaseToken"),
    status: "leased",
    updatedAt: request.now
  };
}

/**
 * Compensates a claim that was persisted but could not be delivered to the
 * worker. Because no worker execution started, the claim must not consume an
 * attempt or leave an inaccessible lease behind.
 */
export function releaseSimulationWorkerJobLease(
  job: SimulationWorkerJobRecord,
  request: SimulationWorkerJobLeaseReleaseRequest
): SimulationWorkerJobRecord {
  if (job.status !== "leased") {
    throw new SimulationServiceError("simulation worker job is not leased", 409);
  }
  if (!job.leaseToken || job.leaseToken !== requiredText(request.leaseToken, "leaseToken")) {
    throw new SimulationServiceError("simulation worker job lease token mismatch", 409);
  }
  return {
    ...job,
    attempt: Math.max(0, job.attempt - 1),
    lastError: requiredText(request.lastError, "lastError"),
    leaseExpiresAt: undefined,
    leaseOwner: undefined,
    leaseToken: undefined,
    status: "queued",
    updatedAt: request.now
  };
}

export function applySimulationWorkerDecisionToJob(
  job: SimulationWorkerJobRecord,
  decision: SimulationWorkerCoordinatorDecision,
  now: string
): SimulationWorkerJobRecord {
  assertActiveForDecision(job);
  if (decision.runId !== job.runId || decision.tickIndex !== job.tickIndex) {
    throw new SimulationServiceError("simulation worker decision does not match job", 409);
  }
  switch (decision.kind) {
    case "ready_to_commit":
    case "already_committed":
      return completeJob(job, "succeeded", now, decision.outputHash, undefined, true);
    case "conflict":
      return completeJob(job, "conflict", now, decision.outputHash, decision.reason, true);
    case "not_ready":
      return retryOrFail(job, now, "worker result is not ready");
    case "failed_result":
      return retryOrFail(job, now, "worker result failed", decision.outputHash);
  }
}

export function cancelSimulationWorkerJob(job: SimulationWorkerJobRecord, now: string): SimulationWorkerJobRecord {
  assertNonTerminal(job);
  return completeJob(job, "cancelled", now);
}

export function expireSimulationWorkerJob(job: SimulationWorkerJobRecord, now: string): SimulationWorkerJobRecord {
  if (job.status !== "queued" && job.status !== "leased" && job.status !== "retry_wait") {
    throw new SimulationServiceError("terminal simulation worker job cannot expire", 409);
  }
  return completeJob(job, "expired", now);
}

function retryOrFail(
  job: SimulationWorkerJobRecord,
  now: string,
  lastError: string,
  outputHash?: string
): SimulationWorkerJobRecord {
  if (job.attempt < job.maxAttempts) {
    return {
      ...job,
      lastError,
      ...(outputHash ? { outputHash } : {}),
      status: "retry_wait",
      updatedAt: now
    };
  }
  return completeJob(job, "failed", now, outputHash, lastError, true);
}

function completeJob(
  job: SimulationWorkerJobRecord,
  status: Exclude<SimulationWorkerJobStatus, "queued" | "leased" | "retry_wait">,
  now: string,
  outputHash?: string,
  lastError?: string,
  preserveLease = false
): SimulationWorkerJobRecord {
  return {
    ...job,
    completedAt: now,
    lastError,
    leaseExpiresAt: preserveLease ? job.leaseExpiresAt : undefined,
    leaseOwner: preserveLease ? job.leaseOwner : undefined,
    leaseToken: preserveLease ? job.leaseToken : undefined,
    ...(outputHash ? { outputHash } : {}),
    status,
    updatedAt: now
  };
}

function assertLeaseable(job: SimulationWorkerJobRecord): void {
  if (job.status !== "queued" && job.status !== "retry_wait") {
    throw new SimulationServiceError("simulation worker job is not leaseable", 409);
  }
  if (job.attempt >= job.maxAttempts) {
    throw new SimulationServiceError("simulation worker job attempt limit exceeded", 409);
  }
}

function assertActiveForDecision(job: SimulationWorkerJobRecord): void {
  if (job.status !== "leased") {
    throw new SimulationServiceError("simulation worker job is not leased", 409);
  }
}

function assertNonTerminal(job: SimulationWorkerJobRecord): void {
  if (["succeeded", "failed", "cancelled", "expired", "conflict"].includes(job.status)) {
    throw new SimulationServiceError("terminal simulation worker job cannot transition", 409);
  }
}

function requiredText(value: string, field: string): string {
  const text = value.trim();
  if (!text) throw new SimulationServiceError(`simulation worker job ${field} is required`, 400);
  return text;
}
