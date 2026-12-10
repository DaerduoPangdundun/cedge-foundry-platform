import type {
  SimulationActionIntent,
  SimulationEvent,
  SimulationEventsQuery,
  SimulationMetric,
  SimulationMetricsQuery,
  SimulationObjectState,
  SimulationProjectScope,
  SimulationRun,
  SimulationRunId,
  SimulationScenario,
  SimulationScenarioId,
  SimulationStateQuery,
  SimulationTick
} from "#shared/simulation";

export interface SimulationLedgerCounts {
  ticks: number;
  intents: number;
  events: number;
  metrics: number;
  states: number;
}

export type SimulationObjectStateReference = Pick<SimulationObjectState, "objectTypeId" | "objectId">;

export interface SimulationTickCommit {
  expectedCurrentTick: number;
  run: SimulationRun;
  tick: SimulationTick;
  intents: SimulationActionIntent[];
  events: SimulationEvent[];
  metrics: SimulationMetric[];
  states: SimulationObjectState[];
}

export interface SimulationStore {
  listScenarios(scope?: SimulationProjectScope, limit?: number): Promise<SimulationScenario[]>;
  getScenario(scenarioId: SimulationScenarioId, scope?: SimulationProjectScope): Promise<SimulationScenario | null>;
  createScenario(scenario: SimulationScenario): Promise<void>;
  countRunsForScenario(scenarioId: SimulationScenarioId, scope?: SimulationProjectScope): Promise<number>;
  listRuns(scenarioId: SimulationScenarioId, scope?: SimulationProjectScope, limit?: number): Promise<SimulationRun[]>;
  getRun(runId: SimulationRunId, scope?: SimulationProjectScope): Promise<SimulationRun | null>;
  /** Enforces the supplied scenario limit in the same operation that creates the run. */
  createRun(run: SimulationRun, maxRunsPerScenario?: number): Promise<void>;
  ledgerCounts(runId: SimulationRunId, scope?: SimulationProjectScope): Promise<SimulationLedgerCounts>;
  hasState(runId: SimulationRunId, objectTypeId: string, objectId: string, scope?: SimulationProjectScope): Promise<boolean>;
  countExistingStates?(runId: SimulationRunId, objects: readonly SimulationObjectStateReference[], scope?: SimulationProjectScope): Promise<number>;
  commitTick(commit: SimulationTickCommit): Promise<void>;
  listEvents(runId: SimulationRunId, query: SimulationEventsQuery, limit: number, scope?: SimulationProjectScope): Promise<SimulationEvent[]>;
  listMetrics(runId: SimulationRunId, query: SimulationMetricsQuery, limit: number, scope?: SimulationProjectScope): Promise<SimulationMetric[]>;
  listState(runId: SimulationRunId, query: SimulationStateQuery, limit: number, scope?: SimulationProjectScope): Promise<SimulationObjectState[]>;
}

export {
  SimulationStoreConflictError,
  SimulationStoreNotFoundError
} from "./simulation_store_errors.js";
export { createMemorySimulationStore } from "./memory_simulation_store.js";
