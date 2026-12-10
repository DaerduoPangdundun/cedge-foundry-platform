import type {
  SimulationLimits,
  SimulationProjectScope,
  SimulationRun,
  SimulationTick
} from "#shared/simulation";
import type { NormalizedSimulationWorkerCallbackRequest } from "./simulation_worker_callback_contract.js";
import {
  decideSimulationWorkerResult,
  type SimulationWorkerCoordinatorDecision,
  type SimulationWorkerReadyToCommitDecision
} from "./simulation_worker_coordinator.js";
import {
  prepareSimulationWorkerCommitHandoff
} from "../contracts/simulation_worker_commit_handoff.js";
import type { SimulationWorkerJobRecord } from "../contracts/simulation_worker_job_lifecycle.js";
import type {
  NormalizedSimulationWorkerResultEnvelope
} from "../contracts/simulation_worker_contract.js";
import type {
  SimulationWorkerJobStore,
  SimulationWorkerResultRecord,
  SimulationWorkerResultStore
} from "../../stores/simulation_worker_store.js";
import {
  createSimulationWorkerResultRecord
} from "../../stores/simulation_worker_store.js";
import {
  commitSimulationWorkerServiceTick,
  type CommitSimulationWorkerServiceTickResult,
  type SimulationWorkerServiceCommitLedgerStore
} from "../services/simulation_worker_service_commit.js";
import { SimulationServiceError } from "../../contracts/simulation_errors.js";

export interface SimulationWorkerCallbackServiceStores {
  jobs: Pick<SimulationWorkerJobStore, "applyDecisionToJob" | "getJob">;
  ledger: SimulationWorkerServiceCommitLedgerStore;
  outputReplays?: SimulationWorkerCallbackOutputReplayWriter;
  results: Pick<
    SimulationWorkerResultStore,
    "createResult" | "getResultByOutputHash" | "markResultCommitted"
  >;
}

export interface SimulationWorkerCallbackOutputReplayWriter {
  putWorkerOutputReplay(input: {
    receivedAt: string;
    replayedResult: NormalizedSimulationWorkerResultEnvelope;
    resultId: string;
  }, scope?: SimulationProjectScope): Promise<NormalizedSimulationWorkerResultEnvelope>;
}

export interface HandleSimulationWorkerCallbackInput {
  callback: NormalizedSimulationWorkerCallbackRequest;
  committedAt: string;
  committedTick?: Pick<SimulationTick, "diagnostics" | "runId" | "tickIndex">;
  completedAt: string;
  decisionAt: string;
  limits: SimulationLimits;
  resultId: string;
  run: SimulationRun;
  scope?: SimulationProjectScope;
  simTime: string;
  startedAt: string;
  stores: SimulationWorkerCallbackServiceStores;
  tickId: string;
}

export interface SimulationWorkerCallbackServiceOutcome {
  decision: SimulationWorkerCoordinatorDecision;
  job: SimulationWorkerJobRecord;
  kind: "committed" | "recorded" | "replayed";
  result: SimulationWorkerResultRecord;
  serviceCommit?: CommitSimulationWorkerServiceTickResult;
}

export async function handleSimulationWorkerCallback(
  input: HandleSimulationWorkerCallbackInput
): Promise<SimulationWorkerCallbackServiceOutcome> {
  assertCallbackMatchesRun(input.callback, input.run);
  const scope = input.scope ?? input.run;
  const job = await requireCallbackJob(input.stores.jobs, input.callback, scope);
  assertCallbackMatchesJob(input.callback, job);
  assertCallbackMatchesLease(input.callback, job);
  const existingResult = await input.stores.results.getResultByOutputHash(
    input.callback.result.runId,
    input.callback.result.tickIndex,
    input.callback.result.outputHash,
    scope
  );
  if (existingResult) {
    assertExistingResultAcceptedBeforeLeaseExpiry(existingResult, job);
    return handleExistingCallbackResult({
      existingResult,
      input,
      job
    });
  }
  assertCallbackReceivedBeforeLeaseExpiry(input.callback, job);

  const decision = decideSimulationWorkerResult({
    committedTick: input.committedTick,
    result: input.callback.result,
    run: input.run
  });
  const updatedJob = await input.stores.jobs.applyDecisionToJob(
    job.jobId,
    decision,
    input.decisionAt,
    scope
  );
  const result = await input.stores.results.createResult(createSimulationWorkerResultRecord({
    createdAt: input.callback.receivedAt,
    decision,
    result: input.callback.result,
    resultId: input.resultId
  }), scope);
  await input.stores.outputReplays?.putWorkerOutputReplay({
    receivedAt: input.callback.receivedAt,
    replayedResult: input.callback.result,
    resultId: input.resultId
  }, scope);

  if (decision.kind !== "ready_to_commit") {
    return {
      decision,
      job: updatedJob,
      kind: "recorded",
      result
    };
  }

  const serviceCommit = await commitReadyCallback({
    decision,
    input,
    result
  });
  return {
    decision,
    job: updatedJob,
    kind: "committed",
    result: serviceCommit.committedResult,
    serviceCommit
  };
}

async function handleExistingCallbackResult(input: {
  existingResult: SimulationWorkerResultRecord;
  input: HandleSimulationWorkerCallbackInput;
  job: SimulationWorkerJobRecord;
}): Promise<SimulationWorkerCallbackServiceOutcome> {
  const decision = existingResultDecision({
    existingResult: input.existingResult,
    input: input.input
  });
  if (!shouldReplayExistingPendingResult(input.existingResult, decision, input.input)) {
    return {
      decision,
      job: input.job,
      kind: "replayed",
      result: input.existingResult
    };
  }

  await input.input.stores.outputReplays?.putWorkerOutputReplay({
    receivedAt: input.input.callback.receivedAt,
    replayedResult: input.input.callback.result,
    resultId: input.existingResult.resultId
  }, input.input.scope ?? input.input.run);
  const serviceCommit = await commitReadyCallback({
    decision,
    input: input.input,
    result: input.existingResult
  });
  return {
    decision,
    job: input.job,
    kind: "committed",
    result: serviceCommit.committedResult,
    serviceCommit
  };
}

async function commitReadyCallback(input: {
  decision: SimulationWorkerReadyToCommitDecision;
  input: HandleSimulationWorkerCallbackInput;
  result: SimulationWorkerResultRecord;
}): Promise<CommitSimulationWorkerServiceTickResult> {
  return commitSimulationWorkerServiceTick({
    committedAt: input.input.committedAt,
    completedAt: input.input.completedAt,
    handoff: prepareSimulationWorkerCommitHandoff({
      decision: input.decision,
      result: input.result,
      run: input.input.run
    }),
    ledgerStore: input.input.stores.ledger,
    limits: input.input.limits,
    resultStore: input.input.stores.results,
    run: input.input.run,
    simTime: input.input.simTime,
    startedAt: input.input.startedAt,
    tickId: input.input.tickId
  });
}

function assertCallbackMatchesRun(
  callback: NormalizedSimulationWorkerCallbackRequest,
  run: SimulationRun
): void {
  if (callback.result.runId !== run.runId) {
    throw new SimulationServiceError("simulation worker callback run mismatch", 409);
  }
}

async function requireCallbackJob(
  jobs: Pick<SimulationWorkerJobStore, "getJob">,
  callback: NormalizedSimulationWorkerCallbackRequest,
  scope?: SimulationProjectScope
): Promise<SimulationWorkerJobRecord> {
  const job = await jobs.getJob(callback.expectation.jobId ?? callback.result.jobId, scope);
  if (!job) throw new SimulationServiceError("simulation worker callback job not found", 404);
  return job;
}

function assertCallbackMatchesJob(
  callback: NormalizedSimulationWorkerCallbackRequest,
  job: SimulationWorkerJobRecord
): void {
  if (
    job.jobId !== callback.result.jobId ||
    job.runId !== callback.result.runId ||
    job.tickIndex !== callback.result.tickIndex
  ) {
    throw new SimulationServiceError("simulation worker callback job mismatch", 409);
  }
}

function assertCallbackMatchesLease(
  callback: NormalizedSimulationWorkerCallbackRequest,
  job: SimulationWorkerJobRecord
): void {
  if (!job.leaseToken) return;
  if (!callback.leaseToken) {
    throw new SimulationServiceError("simulation worker callback lease token is required", 403);
  }
  if (callback.leaseToken !== job.leaseToken) {
    throw new SimulationServiceError("simulation worker callback lease token mismatch", 403);
  }
  if (job.leaseOwner && callback.leaseOwner !== job.leaseOwner) {
    throw new SimulationServiceError("simulation worker callback lease owner mismatch", 403);
  }
}

function assertCallbackReceivedBeforeLeaseExpiry(
  callback: NormalizedSimulationWorkerCallbackRequest,
  job: SimulationWorkerJobRecord
): void {
  if (!job.leaseExpiresAt) return;
  if (compareIsoInstants(callback.receivedAt, job.leaseExpiresAt) > 0) {
    throw new SimulationServiceError("simulation worker callback lease expired", 409);
  }
}

function assertExistingResultAcceptedBeforeLeaseExpiry(
  result: SimulationWorkerResultRecord,
  job: SimulationWorkerJobRecord
): void {
  if (!job.leaseExpiresAt) return;
  if (compareIsoInstants(result.createdAt, job.leaseExpiresAt) > 0) {
    throw new SimulationServiceError("simulation worker result was accepted after lease expiry", 409);
  }
}

function existingResultDecision(input: {
  existingResult: SimulationWorkerResultRecord;
  input: HandleSimulationWorkerCallbackInput;
}): SimulationWorkerCoordinatorDecision {
  if (input.existingResult.status === "committed" || input.existingResult.status === "duplicate") {
    return {
      kind: "already_committed",
      outputHash: input.existingResult.outputHash,
      runId: input.existingResult.runId,
      tickIndex: input.existingResult.tickIndex
    };
  }
  return decideSimulationWorkerResult({
    committedTick: input.input.committedTick,
    result: input.input.callback.result,
    run: input.input.run
  });
}

function shouldReplayExistingPendingResult(
  existingResult: SimulationWorkerResultRecord,
  decision: SimulationWorkerCoordinatorDecision,
  input: HandleSimulationWorkerCallbackInput
): decision is SimulationWorkerReadyToCommitDecision {
  return existingResult.status === "pending_commit"
    && decision.kind === "ready_to_commit"
    && existingResult.jobId === input.callback.result.jobId;
}

function compareIsoInstants(left: string, right: string): number {
  const leftTime = Date.parse(left);
  const rightTime = Date.parse(right);
  if (!Number.isFinite(leftTime) || !Number.isFinite(rightTime)) {
    throw new SimulationServiceError("simulation worker callback lease time is invalid", 409);
  }
  return leftTime - rightTime;
}
