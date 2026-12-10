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
import { simulationObjectStateKey } from "../runtime/simulation_runtime_helpers.js";
import type { SimulationStore } from "./simulation_store.js";
import {
  SimulationStoreConflictError,
  SimulationStoreNotFoundError
} from "./simulation_store_errors.js";

interface SimulationRunLedger {
  ticks: SimulationTick[];
  intents: SimulationActionIntent[];
  events: SimulationEvent[];
  metrics: SimulationMetric[];
  statesByObject: Map<string, SimulationObjectState>;
}

function scopeMatches(record: SimulationProjectScope, scope: SimulationProjectScope = {}): boolean {
  return (!scope.projectId || record.projectId === scope.projectId)
    && (!scope.resourceId || record.resourceId === scope.resourceId)
    && (!scope.resourceType || record.resourceType === scope.resourceType)
    && (!scope.organizationId || record.organizationId === scope.organizationId)
    && (!scope.spaceId || record.spaceId === scope.spaceId);
}

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function applyListLimit<T>(records: T[], limit?: number): T[] {
  return typeof limit === "number" ? records.slice(0, Math.max(0, limit)) : records;
}

function emptyLedger(): SimulationRunLedger {
  return {
    ticks: [],
    intents: [],
    events: [],
    metrics: [],
    statesByObject: new Map()
  };
}

export function createMemorySimulationStore(): SimulationStore {
  const scenarios = new Map<string, SimulationScenario>();
  const runs = new Map<string, SimulationRun>();
  const ledgers = new Map<string, SimulationRunLedger>();

  function ledgerForRun(run: SimulationRun): SimulationRunLedger {
    const key = simulationRecordKey(run, run.runId);
    let ledger = ledgers.get(key);
    if (!ledger) {
      ledger = emptyLedger();
      ledgers.set(key, ledger);
    }
    return ledger;
  }

  return {
    async listScenarios(scope, limit) {
      return clone(applyListLimit(
        Array.from(scenarios.values())
          .filter((scenario) => scopeMatches(scenario, scope))
          .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt) || right.scenarioId.localeCompare(left.scenarioId)),
        limit
      ));
    },

    async getScenario(scenarioId, scope) {
      const scenario = uniqueScopedRecord(scenarios, "scenarioId", scenarioId, scope);
      return scenario ? clone(scenario) : null;
    },

    async createScenario(scenario) {
      const key = simulationRecordKey(scenario, scenario.scenarioId);
      if (scenarios.has(key)) throw new SimulationStoreConflictError("simulation scenario already exists");
      scenarios.set(key, clone(scenario));
    },

    async countRunsForScenario(scenarioId, scope) {
      let count = 0;
      for (const run of runs.values()) {
        if (run.scenarioId === scenarioId && scopeMatches(run, scope)) count += 1;
      }
      return count;
    },

    async listRuns(scenarioId, scope, limit) {
      return clone(applyListLimit(
        Array.from(runs.values())
          .filter((run) => run.scenarioId === scenarioId && scopeMatches(run, scope))
          .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt) || right.runId.localeCompare(left.runId)),
        limit
      ));
    },

    async getRun(runId, scope) {
      const run = uniqueScopedRecord(runs, "runId", runId, scope);
      return run ? clone(run) : null;
    },

    async createRun(run, maxRunsPerScenario) {
      const key = simulationRecordKey(run, run.runId);
      if (runs.has(key)) throw new SimulationStoreConflictError("simulation run already exists");
      if (maxRunsPerScenario !== undefined) {
        const scenarioKey = simulationRecordKey(run, run.scenarioId);
        let scenarioRuns = 0;
        for (const existing of runs.values()) {
          if (simulationRecordKey(existing, existing.scenarioId) === scenarioKey) scenarioRuns += 1;
        }
        if (scenarioRuns >= maxRunsPerScenario) throw new SimulationStoreConflictError("simulation scenario run limit exceeded");
      }
      runs.set(key, clone(run));
      ledgers.set(key, emptyLedger());
    },

    async ledgerCounts(runId, scope) {
      const run = uniqueScopedRecord(runs, "runId", runId, scope);
      if (!run) {
        return {
          ticks: 0,
          intents: 0,
          events: 0,
          metrics: 0,
          states: 0
        };
      }
      const ledger = ledgerForRun(run);
      return {
        ticks: ledger.ticks.length,
        intents: ledger.intents.length,
        events: ledger.events.length,
        metrics: ledger.metrics.length,
        states: ledger.statesByObject.size
      };
    },

    async hasState(runId, objectTypeId, objectId, scope) {
      const run = uniqueScopedRecord(runs, "runId", runId, scope);
      if (!run) return false;
      return ledgerForRun(run).statesByObject.has(simulationObjectStateKey(objectTypeId, objectId));
    },

    async countExistingStates(runId, objects, scope) {
      const run = uniqueScopedRecord(runs, "runId", runId, scope);
      if (!run) return 0;
      const stored = ledgerForRun(run).statesByObject;
      const keys = new Set(objects.map(({ objectTypeId, objectId }) => simulationObjectStateKey(objectTypeId, objectId)));
      return [...keys].filter(key => stored.has(key)).length;
    },

    async commitTick(commit) {
      const key = simulationRecordKey(commit.run, commit.run.runId);
      const storedRun = runs.get(key);
      if (!storedRun) {
        throw new SimulationStoreNotFoundError();
      }
      if (
        storedRun.currentTick !== commit.expectedCurrentTick ||
        commit.tick.tickIndex <= storedRun.currentTick
      ) {
        throw new SimulationStoreConflictError();
      }
      const ledger = ledgerForRun(storedRun);
      ledger.intents.push(...clone(commit.intents));
      ledger.events.push(...clone(commit.events));
      ledger.metrics.push(...clone(commit.metrics));
      ledger.ticks.push(clone(commit.tick));
      for (const state of commit.states) {
        ledger.statesByObject.set(simulationObjectStateKey(state.objectTypeId, state.objectId), clone(state));
      }
      runs.set(key, clone(commit.run));
    },

    async listEvents(runId, query, limit, scope) {
      const run = uniqueScopedRecord(runs, "runId", runId, scope);
      if (!run) return [];
      const events = ledgerForRun(run).events
        .filter((event) => query.fromTick === undefined || event.tickIndex >= query.fromTick)
        .filter((event) => query.toTick === undefined || event.tickIndex <= query.toTick)
        .filter((event) => !query.eventType || event.eventType === query.eventType)
        .slice(-limit);
      return clone(events);
    },

    async listMetrics(runId, query, limit, scope) {
      const run = uniqueScopedRecord(runs, "runId", runId, scope);
      if (!run) return [];
      const metrics = ledgerForRun(run).metrics
        .filter((metric) => query.fromTick === undefined || metric.tickIndex >= query.fromTick)
        .filter((metric) => query.toTick === undefined || metric.tickIndex <= query.toTick)
        .filter((metric) => !query.metricKey || metric.metricKey === query.metricKey)
        .filter((metric) => !query.scopeType || metric.scopeType === query.scopeType)
        .filter((metric) => !query.scopeId || metric.scopeId === query.scopeId)
        .slice(-limit);
      return clone(metrics);
    },

    async listState(runId, query, limit, scope) {
      const run = uniqueScopedRecord(runs, "runId", runId, scope);
      if (!run) return [];
      const states = Array.from(ledgerForRun(run).statesByObject.values())
        .filter((state) => !query.objectTypeId || state.objectTypeId === query.objectTypeId)
        .filter((state) => !query.objectId || state.objectId === query.objectId)
        .slice(0, limit);
      return clone(states);
    }
  };
}

function simulationRecordKey(record: SimulationProjectScope, id: string): string {
  return `${record.organizationId ?? ""}\0${record.spaceId ?? ""}\0${id}`;
}

function uniqueScopedRecord<T extends SimulationProjectScope, K extends keyof T>(
  records: Map<string, T>,
  idField: K,
  id: T[K],
  scope?: SimulationProjectScope
): T | null {
  const matches = Array.from(records.values())
    .filter((record) => record[idField] === id && scopeMatches(record, scope));
  return matches.length === 1 ? matches[0] : null;
}
