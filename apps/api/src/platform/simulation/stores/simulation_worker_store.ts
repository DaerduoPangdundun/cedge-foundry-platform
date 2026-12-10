import type {
  SimulationProjectScope,
  SimulationWorkerFleetAlertTransitionEvent,
  SimulationWorkerFleetObservation,
  SimulationWorkerFleetTelemetryRetentionPolicy,
  SimulationWorkerOperationsResponse,
  SimulationWorkerRegistrationRecord
} from "#shared/simulation";
import type { NormalizedSimulationWorkerResultEnvelope } from "../workers/contracts/simulation_worker_contract.js";
import type { SimulationWorkerCoordinatorDecision } from "../workers/process/simulation_worker_coordinator.js";
import type {
  SimulationWorkerJobLeaseRequest,
  SimulationWorkerJobLeaseReleaseRequest,
  SimulationWorkerJobRecord,
  SimulationWorkerJobStatus
} from "../workers/contracts/simulation_worker_job_lifecycle.js";
import { SimulationServiceError } from "../contracts/simulation_errors.js";

export type SimulationWorkerResultRecordStatus =
  | "pending_commit"
  | "committed"
  | "duplicate"
  | "conflict"
  | "failed"
  | "not_ready";

export interface SimulationWorkerJobQuery {
  runId?: string;
  scenarioId?: string;
  status?: SimulationWorkerJobStatus | SimulationWorkerJobStatus[];
  tickIndex?: number;
}

export type SimulationWorkerJobClaimQuery = Omit<SimulationWorkerJobQuery, "status"> & {
  /** Exact implementation selectors advertised by the claiming worker. */
  capabilityKeys?: string[];
};

export interface SimulationWorkerJobStore {
  claimNextJob(
    query: SimulationWorkerJobClaimQuery,
    request: SimulationWorkerJobLeaseRequest,
    scope?: SimulationProjectScope
  ): Promise<SimulationWorkerJobRecord | null>;
  createJob(job: SimulationWorkerJobRecord, scope?: SimulationProjectScope): Promise<SimulationWorkerJobRecord>;
  getJob(jobId: string, scope?: SimulationProjectScope): Promise<SimulationWorkerJobRecord | null>;
  listJobs(query: SimulationWorkerJobQuery, limit: number, scope?: SimulationProjectScope): Promise<SimulationWorkerJobRecord[]>;
  leaseJob(jobId: string, request: SimulationWorkerJobLeaseRequest, scope?: SimulationProjectScope): Promise<SimulationWorkerJobRecord>;
  releaseJobLease(
    jobId: string,
    request: SimulationWorkerJobLeaseReleaseRequest,
    scope?: SimulationProjectScope
  ): Promise<SimulationWorkerJobRecord>;
  applyDecisionToJob(
    jobId: string,
    decision: SimulationWorkerCoordinatorDecision,
    now: string,
    scope?: SimulationProjectScope
  ): Promise<SimulationWorkerJobRecord>;
  cancelJob(jobId: string, now: string, scope?: SimulationProjectScope): Promise<SimulationWorkerJobRecord>;
  expireJob(jobId: string, now: string, scope?: SimulationProjectScope): Promise<SimulationWorkerJobRecord>;
}

export interface SimulationWorkerResultRecord {
  completedAt?: string;
  committedAt?: string;
  createdAt: string;
  decisionKind: SimulationWorkerCoordinatorDecision["kind"];
  diagnostics: NormalizedSimulationWorkerResultEnvelope["diagnostics"];
  durationMs?: number;
  inputHash?: string;
  jobId: string;
  outputHash: string;
  resultId: string;
  runId: string;
  status: SimulationWorkerResultRecordStatus;
  tickIndex: number;
  workerVersion: string;
}

export interface SimulationWorkerResultStore {
  createResult(result: SimulationWorkerResultRecord, scope?: SimulationProjectScope): Promise<SimulationWorkerResultRecord>;
  getResult(resultId: string, scope?: SimulationProjectScope): Promise<SimulationWorkerResultRecord | null>;
  getResultByOutputHash(
    runId: string,
    tickIndex: number,
    outputHash: string,
    scope?: SimulationProjectScope
  ): Promise<SimulationWorkerResultRecord | null>;
  listPendingCommit(limit: number, scope?: SimulationProjectScope): Promise<SimulationWorkerResultRecord[]>;
  listResultsForJob(jobId: string, limit: number, scope?: SimulationProjectScope): Promise<SimulationWorkerResultRecord[]>;
  listResultsForTick(runId: string, tickIndex: number, limit: number, scope?: SimulationProjectScope): Promise<SimulationWorkerResultRecord[]>;
  markResultCommitted(resultId: string, now: string, scope?: SimulationProjectScope): Promise<SimulationWorkerResultRecord>;
}

export interface SimulationWorkerRegistrationStore {
  getRegistration(workerId: string, scope?: SimulationProjectScope): Promise<SimulationWorkerRegistrationRecord | null>;
  listRegistrationPage(
    query: { afterWorkerId?: string; limit: number },
    scope?: SimulationProjectScope
  ): Promise<SimulationWorkerRegistrationRecord[]>;
  summarizeRegistrations(now: string, scope?: SimulationProjectScope): Promise<{
    total: number; ready: number; draining: number; blocked: number; expired: number;
  }>;
  putRegistration(
    registration: SimulationWorkerRegistrationRecord,
    expectedUpdatedAt: string | undefined,
    scope?: SimulationProjectScope
  ): Promise<SimulationWorkerRegistrationRecord>;
}

export interface SimulationWorkerOperationsStore {
  snapshot(
    input: { afterWorkerId?: string; limit: number; now: string },
    scope?: SimulationProjectScope
  ): Promise<Pick<SimulationWorkerOperationsResponse, "items" | "page" | "projectId" | "summary">>;
}

export interface SimulationWorkerTelemetryStore {
  recordObservation(
    observation: SimulationWorkerFleetObservation,
    retention: SimulationWorkerFleetTelemetryRetentionPolicy,
    scope?: SimulationProjectScope
  ): Promise<{
    observation: SimulationWorkerFleetObservation;
    replayed: boolean;
    transitions: SimulationWorkerFleetAlertTransitionEvent[];
  }>;
  listObservations(
    query: { beforeObservedAt?: string; beforeObservationId?: string; limit: number },
    scope?: SimulationProjectScope
  ): Promise<{
    observations: SimulationWorkerFleetObservation[];
    nextCursor?: { observedAt: string; observationId: string };
  }>;
  listAlertTransitions(
    query: { beforeTimestamp?: string; beforeEventId?: string; limit: number },
    scope?: SimulationProjectScope
  ): Promise<{
    events: SimulationWorkerFleetAlertTransitionEvent[];
    nextCursor?: { timestamp: string; eventId: string };
  }>;
}

export interface SimulationWorkerStores {
  jobs: SimulationWorkerJobStore;
  operations: SimulationWorkerOperationsStore;
  registrations: SimulationWorkerRegistrationStore;
  results: SimulationWorkerResultStore;
  telemetry: SimulationWorkerTelemetryStore;
}

export interface SimulationWorkerResultRecordInput {
  createdAt: string;
  decision: SimulationWorkerCoordinatorDecision;
  result: NormalizedSimulationWorkerResultEnvelope;
  resultId: string;
}

export function createSimulationWorkerResultRecord(
  input: SimulationWorkerResultRecordInput
): SimulationWorkerResultRecord {
  const { decision, result } = input;
  if (decision.runId !== result.runId || decision.tickIndex !== result.tickIndex) {
    throw new SimulationServiceError("simulation worker result decision mismatch", 409);
  }
  if (decision.outputHash !== result.outputHash) {
    throw new SimulationServiceError("simulation worker result output hash decision mismatch", 409);
  }
  return {
    completedAt: result.completedAt,
    createdAt: input.createdAt,
    decisionKind: decision.kind,
    diagnostics: result.diagnostics,
    durationMs: result.durationMs,
    inputHash: result.inputHash,
    jobId: result.jobId,
    outputHash: result.outputHash,
    resultId: input.resultId,
    runId: result.runId,
    status: resultStatusFromDecision(decision),
    tickIndex: result.tickIndex,
    workerVersion: result.workerVersion
  };
}

export function resultStatusFromDecision(
  decision: SimulationWorkerCoordinatorDecision
): SimulationWorkerResultRecordStatus {
  switch (decision.kind) {
    case "ready_to_commit":
      return "pending_commit";
    case "already_committed":
      return "duplicate";
    case "conflict":
      return "conflict";
    case "failed_result":
      return "failed";
    case "not_ready":
      return "not_ready";
  }
}
