import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  isSimulationEventsResponse,
  isSimulationMetricsResponse,
  isSimulationRunResponse,
  isSimulationTownStatusResponse,
  isSimulationTownWorldResponse
} from "./simulation.js";

describe("simulation profile response guard boundaries", () => {
  const run = {
    kind: "simulation_run",
    run: {}
  };

  const townStatus = {
    ok: true,
    kind: "simulation_town_status",
    generatedAt: "2026-07-04T00:00:00.000Z",
    run,
    state: {
      kind: "simulation_state",
      items: [], page: { limit: 100, nextCursor: null }
    },
    metrics: {
      kind: "simulation_metrics",
      items: [], page: { limit: 100, nextCursor: null }
    },
    events: {
      kind: "simulation_events",
      items: [], page: { limit: 100, nextCursor: null }
    },
    summary: {
      currentTick: 1,
      districtCount: 0,
      eventCount: 0,
      facilityCount: 0,
      metricCount: 0,
      policyEffectCount: 0,
      recommendationCount: 0,
      residentCount: 0,
      resourceMetrics: [],
      residentRisk: {
        averageServiceNeed: 0,
        averageStress: 0,
        identityUnlinkedCount: 0,
        serviceNeedWatchCount: 0,
        stressWatchCount: 0
      },
      runId: "run-one",
      stateCount: 0,
      workerQueue: {
        activeJobCount: 0,
        mode: "idle",
        nextTickIndex: 2
      }
    }
  };

  const townWorld = {
    ok: true,
    kind: "simulation_town_world",
    generatedAt: "2026-07-04T00:00:00.000Z",
    run,
    readiness: {
      issues: [],
      nextActions: [],
      status: "ready"
    },
    summary: {
      currentTick: 1,
      districtCount: 0,
      facilityCount: 0,
      policyEffectCount: 0,
      recommendationCount: 0,
      residentCount: 0,
      resourceCount: 0,
      riskCount: 0,
      runId: "run-one",
      stateCount: 0,
      watchCount: 0
    },
    districts: [],
    facilities: [],
    policyEffects: [],
    recommendations: [],
    residents: [],
    resources: []
  };

  it("keeps town profile responses out of generic ledger/control guards", () => {
    assert.equal(isSimulationRunResponse(townStatus), false);
    assert.equal(isSimulationEventsResponse({
      ...townStatus.events,
      kind: "simulation_town_status"
    }), false);
    assert.equal(isSimulationMetricsResponse({
      ...townStatus.metrics,
      kind: "simulation_town_status"
    }), false);
  });

  it("keeps non-town profile kinds out of town read-model guards", () => {
    assert.equal(isSimulationTownStatusResponse({
      ...townStatus,
      kind: "simulation_city_status"
    }), false);
    assert.equal(isSimulationTownWorldResponse({
      ...townWorld,
      kind: "simulation_city_world"
    }), false);
  });

  it("still accepts explicitly town-shaped profile responses", () => {
    assert.equal(isSimulationTownStatusResponse(townStatus), true);
    assert.equal(isSimulationTownWorldResponse(townWorld), true);
  });
});
