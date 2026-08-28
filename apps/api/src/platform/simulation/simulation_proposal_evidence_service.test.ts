import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type {
  SimulationEvent,
  SimulationMetric,
  SimulationObjectState,
  SimulationRun
} from "#shared/simulation";
import { SimulationServiceError } from "./simulation_errors.js";
import {
  createSimulationProposalEvidenceService,
  MAX_SIMULATION_PROPOSAL_EVIDENCE_LIMIT
} from "./simulation_proposal_evidence_service.js";

describe("simulation proposal evidence service", () => {
  it("builds a bounded evidence bundle from committed run ledger rows", async () => {
    const ledger = ledgerFixture({
      events: [eventFixture({ eventId: "event-one" })],
      metrics: [metricFixture({ metricId: "metric-one" })],
      states: [stateFixture({ objectId: "zone-one", objectTypeId: "city_zone", tickIndex: 2 })]
    });
    const service = createSimulationProposalEvidenceService({
      ledger,
      now: () => "2026-06-26T00:00:00.000Z"
    });

    const result = await service.buildEvidence({
      eventType: "city.zone.updated",
      limit: 50000,
      metricKey: "city.population",
      objectTypeId: "city_zone",
      run: runFixture(),
      runId: "run-one",
      scope: { projectId: "project-one" }
    });

    assert.equal(ledger.calls.events[0]?.limit, MAX_SIMULATION_PROPOSAL_EVIDENCE_LIMIT);
    assert.deepEqual(ledger.calls.events[0]?.query, { eventType: "city.zone.updated" });
    assert.deepEqual(ledger.calls.metrics[0]?.query, { metricKey: "city.population" });
    assert.deepEqual(ledger.calls.states[0]?.query, { objectId: undefined, objectTypeId: "city_zone" });
    assert.deepEqual(result.evidence, {
      eventIds: ["event-one"],
      generatedAt: "2026-06-26T00:00:00.000Z",
      metricIds: ["metric-one"],
      objectStateRefs: [{
        objectId: "zone-one",
        objectTypeId: "city_zone",
        tickIndex: 2
      }],
      ontologyVersion: "ontology-v1",
      runId: "run-one",
      scenarioId: "scenario-one",
      snapshotId: "snapshot-one"
    });
  });

  it("summarizes policy recommendation events as proposal actions", async () => {
    const ledger = ledgerFixture({
      events: [eventFixture({
        eventId: "event-service-rec",
        eventType: "town.policy.recommendation",
        payload: {
          actionTypeId: "town.policy.adjust_services",
          confidence: 0.72,
          estimatedCost: 3.2,
          parameters: {
            facilityIds: ["town-clinic"],
            focus: "service_capacity_queue",
            serviceWaitingCount: 3
          },
          priorityScore: 0.83,
          strategy: "conservative",
          targetObjectIds: ["town-clinic"],
          title: "Expand service capacity"
        },
        subjectObjectId: "town-clinic",
        subjectObjectTypeId: "town_facility"
      })]
    });
    const service = createSimulationProposalEvidenceService({
      ledger,
      now: () => "2026-06-26T00:00:00.000Z"
    });

    const result = await service.buildEvidence({
      eventType: "town.policy.recommendation",
      run: runFixture(),
      runId: "run-one"
    });

    assert.deepEqual(result.evidence.proposalActions, [{
      actionTypeId: "town.policy.adjust_services",
      confidence: 0.72,
      estimatedCost: 3.2,
      eventId: "event-service-rec",
      parameters: {
        facilityIds: ["town-clinic"],
        focus: "service_capacity_queue",
        serviceWaitingCount: 3
      },
      priorityScore: 0.83,
      strategy: "conservative",
      subjectObjectId: "town-clinic",
      subjectObjectTypeId: "town_facility",
      targetObjectIds: ["town-clinic"],
      title: "Expand service capacity"
    }]);
  });

  it("summarizes domain-neutral decision option recommendation events", async () => {
    const ledger = ledgerFixture({
      events: [eventFixture({
        eventId: "event-maritime-option",
        eventType: "simulation.decision_option.recommended",
        payload: {
          actionTypeId: "sg.maritime.propose_readiness_resolution",
          confidence: 0.84,
          parameters: { decisionOptionId: "option-B", runId: "run-one" },
          strategy: "switch_compatible_berth",
          targetObjectIds: ["port-call-one"],
          title: "Switch compatible berth"
        },
        subjectObjectId: "option-B",
        subjectObjectTypeId: "DecisionOption"
      })]
    });
    const service = createSimulationProposalEvidenceService({ ledger });

    const result = await service.buildEvidence({ run: runFixture(), runId: "run-one" });

    assert.equal(result.evidence.proposalActions?.[0]?.actionTypeId, "sg.maritime.propose_readiness_resolution");
    assert.equal(result.evidence.proposalActions?.[0]?.strategy, "switch_compatible_berth");
    assert.deepEqual(result.evidence.proposalActions?.[0]?.targetObjectIds, ["port-call-one"]);
  });

  it("rejects invalid evidence requests before reading ledger rows", async () => {
    const ledger = ledgerFixture({});
    const service = createSimulationProposalEvidenceService({ ledger });

    await assert.rejects(
      () => service.buildEvidence({
        limit: 0,
        run: runFixture(),
        runId: "run-one"
      }),
      (error) => error instanceof SimulationServiceError && error.status === 400
    );
    await assert.rejects(
      () => service.buildEvidence({
        run: runFixture(),
        runId: "other-run"
      }),
      (error) => error instanceof SimulationServiceError && error.status === 409
    );
    assert.equal(ledger.calls.events.length, 0);
    assert.equal(ledger.calls.metrics.length, 0);
    assert.equal(ledger.calls.states.length, 0);
  });
});

function ledgerFixture(rows: {
  events?: SimulationEvent[];
  metrics?: SimulationMetric[];
  states?: SimulationObjectState[];
}) {
  const calls = {
    events: [] as Array<{ limit: number; query: unknown; runId: string; scope: unknown }>,
    metrics: [] as Array<{ limit: number; query: unknown; runId: string; scope: unknown }>,
    states: [] as Array<{ limit: number; query: unknown; runId: string; scope: unknown }>
  };
  return {
    calls,
    async listEvents(runId: string, query: unknown, limit: number, scope: unknown) {
      calls.events.push({ limit, query, runId, scope });
      return rows.events ?? [];
    },
    async listMetrics(runId: string, query: unknown, limit: number, scope: unknown) {
      calls.metrics.push({ limit, query, runId, scope });
      return rows.metrics ?? [];
    },
    async listState(runId: string, query: unknown, limit: number, scope: unknown) {
      calls.states.push({ limit, query, runId, scope });
      return rows.states ?? [];
    }
  };
}

function runFixture(patch: Partial<SimulationRun> = {}): SimulationRun {
  return {
    clockMode: "manual",
    createdAt: "2026-06-26T00:00:00.000Z",
    currentTick: 2,
    parameters: {},
    runId: "run-one",
    scenarioId: "scenario-one",
    snapshot: {
      ontologyVersion: "ontology-v1",
      snapshotId: "snapshot-one"
    },
    status: "running",
    updatedAt: "2026-06-26T00:00:00.000Z",
    ...patch
  };
}

function eventFixture(patch: Partial<SimulationEvent> = {}): SimulationEvent {
  return {
    createdAt: "2026-06-26T00:00:00.000Z",
    eventId: "event-one",
    eventIndex: 0,
    eventType: "city.zone.updated",
    payload: {},
    runId: "run-one",
    tickId: "tick-one",
    tickIndex: 1,
    ...patch
  };
}

function metricFixture(patch: Partial<SimulationMetric> = {}): SimulationMetric {
  return {
    createdAt: "2026-06-26T00:00:00.000Z",
    dimensions: {},
    metricId: "metric-one",
    metricKey: "city.population",
    metricValue: 100,
    runId: "run-one",
    scopeType: "region",
    simTime: "2026-06-26T00:00:00.000Z",
    tickId: "tick-one",
    tickIndex: 1,
    ...patch
  };
}

function stateFixture(patch: Partial<SimulationObjectState> = {}): SimulationObjectState {
  return {
    derivedMetrics: {},
    objectId: "zone-one",
    objectTypeId: "city_zone",
    runId: "run-one",
    state: {},
    tickIndex: 1,
    updatedAt: "2026-06-26T00:00:00.000Z",
    ...patch
  };
}
