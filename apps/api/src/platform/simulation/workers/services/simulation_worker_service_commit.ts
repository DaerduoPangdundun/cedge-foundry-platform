import type {
  SimulationActionIntent,
  SimulationEvent,
  SimulationLimits,
  SimulationMetric,
  SimulationObjectState,
  SimulationRun,
  SimulationTick
} from "#shared/simulation";
import type { SimulationWorkerCommitHandoff } from "../contracts/simulation_worker_commit_handoff.js";
import type {
  SimulationLedgerCounts,
  SimulationStore,
  SimulationTickCommit
} from "../../stores/simulation_store.js";
import type {
  SimulationWorkerResultRecord,
  SimulationWorkerResultStore
} from "../../stores/simulation_worker_store.js";
import { SimulationServiceError } from "../../contracts/simulation_errors.js";
import { normalizeSimulationRunnerDiagnostics } from "../../runtime/simulation_runner_diagnostics.js";
import {
  buildSimulationObjectStates,
  normalizeSimulationEvents,
  normalizeSimulationMetrics
} from "../../runtime/simulation_tick_builder.js";
import { nextSimulationRunLedgerSummary } from "../../services/simulation_run_ledger.js";

export type SimulationWorkerServiceCommitStore = Pick<SimulationStore, "countExistingStates" | "hasState" | "ledgerCounts">;
export type SimulationWorkerServiceCommitLedgerStore = SimulationWorkerServiceCommitStore & Pick<SimulationStore, "commitTick">;
export type SimulationWorkerServiceCommitResultStore = Pick<SimulationWorkerResultStore, "markResultCommitted">;

export interface SimulationWorkerServiceTickCommitInput {
  completedAt: string;
  handoff: SimulationWorkerCommitHandoff;
  limits: SimulationLimits;
  run: SimulationRun;
  simTime: string;
  startedAt: string;
  store: SimulationWorkerServiceCommitStore;
  tickId: string;
}

export interface SimulationWorkerServiceTickCommit {
  commit: SimulationTickCommit;
  events: SimulationEvent[];
  intents: SimulationActionIntent[];
  metrics: SimulationMetric[];
  run: SimulationRun;
  states: SimulationObjectState[];
  tick: SimulationTick;
}

export interface CommitSimulationWorkerServiceTickInput extends Omit<SimulationWorkerServiceTickCommitInput, "store"> {
  committedAt: string;
  ledgerStore: SimulationWorkerServiceCommitLedgerStore;
  resultStore: SimulationWorkerServiceCommitResultStore;
}

export interface CommitSimulationWorkerServiceTickResult extends SimulationWorkerServiceTickCommit {
  committedResult: SimulationWorkerResultRecord;
}

export async function commitSimulationWorkerServiceTick(
  input: CommitSimulationWorkerServiceTickInput
): Promise<CommitSimulationWorkerServiceTickResult> {
  const built = await buildSimulationWorkerServiceTickCommit({
    ...input,
    store: input.ledgerStore
  });
  await input.ledgerStore.commitTick(built.commit);
  const committedResult = await input.resultStore.markResultCommitted(
    input.handoff.resultId,
    input.committedAt,
    input.run
  );
  return {
    ...built,
    committedResult
  };
}

export async function buildSimulationWorkerServiceTickCommit(
  input: SimulationWorkerServiceTickCommitInput
): Promise<SimulationWorkerServiceTickCommit> {
  assertHandoffMatchesRun(input.handoff, input.run);

  const output = input.handoff.runnerOutput;
  assertOutputWithinPerTickLimits(output, input.limits);
  const ledgerCounts = await input.store.ledgerCounts(input.run.runId, input.run);
  if (ledgerCounts.events + Math.max(1, output.events.length) > input.limits.maxEventsPerRun) {
    throw new SimulationServiceError("simulation run event limit exceeded", 409);
  }
  if (ledgerCounts.metrics + Math.max(1, output.metrics.length) > input.limits.maxMetricsPerRun) {
    throw new SimulationServiceError("simulation run metric limit exceeded", 409);
  }

  const run = nextWorkerRun(input.run, input.handoff.tickIndex, input.startedAt, input.completedAt, ledgerCounts);
  const events = normalizeSimulationEvents(run, input.tickId, input.handoff.tickIndex, output.events, input.startedAt);
  const metrics = normalizeSimulationMetrics(
    run,
    input.tickId,
    input.handoff.tickIndex,
    input.simTime,
    output.metrics,
    events,
    input.startedAt
  );
  const states = await buildSimulationObjectStates({
    limits: input.limits,
    patches: output.statePatches,
    run,
    store: input.store,
    storedStateCount: ledgerCounts.states,
    tickIndex: input.handoff.tickIndex,
    updatedAt: input.startedAt
  });
  const diagnostics = normalizeSimulationRunnerDiagnostics(output.diagnostics, {
    counts: {
      events: output.events.length,
      metrics: output.metrics.length,
      statePatches: output.statePatches.length
    },
    limits: input.limits,
    runnerMode: "worker"
  });
  const intents: SimulationActionIntent[] = [];
  const tick: SimulationTick = {
    completedAt: input.completedAt,
    diagnostics,
    durationMs: Math.max(0, new Date(input.completedAt).valueOf() - new Date(input.startedAt).valueOf()),
    eventCount: events.length,
    inputCount: intents.length,
    metricCount: metrics.length,
    runId: run.runId,
    simTime: input.simTime,
    startedAt: input.startedAt,
    statePatchCount: states.length,
    status: "completed",
    tickId: input.tickId,
    tickIndex: input.handoff.tickIndex
  };

  return {
    commit: {
      events,
      expectedCurrentTick: input.handoff.expectedCurrentTick,
      intents,
      metrics,
      run,
      states,
      tick
    },
    events,
    intents,
    metrics,
    run,
    states,
    tick
  };
}

function assertHandoffMatchesRun(handoff: SimulationWorkerCommitHandoff, run: SimulationRun): void {
  if (handoff.runId !== run.runId) {
    throw new SimulationServiceError("simulation worker service commit run mismatch", 409);
  }
  if (handoff.expectedCurrentTick !== run.currentTick || handoff.tickIndex <= run.currentTick) {
    throw new SimulationServiceError("simulation worker service commit tick mismatch", 409);
  }
}

function assertOutputWithinPerTickLimits(
  output: SimulationWorkerCommitHandoff["runnerOutput"],
  limits: SimulationLimits
): void {
  if (output.events.length > limits.maxEventsPerTick) {
    throw new SimulationServiceError("simulation tick event limit exceeded", 409);
  }
  if (output.metrics.length > limits.maxMetricsPerTick) {
    throw new SimulationServiceError("simulation tick metric limit exceeded", 409);
  }
  if (output.statePatches.length > limits.maxStatePatchesPerTick) {
    throw new SimulationServiceError("simulation tick state patch limit exceeded", 409);
  }
}

function nextWorkerRun(
  run: SimulationRun,
  tickIndex: number,
  startedAt: string,
  completedAt: string,
  ledgerCounts: Pick<SimulationLedgerCounts, "ticks">
): SimulationRun {
  return {
    ...clone(run),
    currentTick: tickIndex,
    ledger: nextSimulationRunLedgerSummary(ledgerCounts, tickIndex, completedAt),
    startedAt: run.startedAt ?? startedAt,
    status: "running",
    updatedAt: completedAt
  };
}

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}
