import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  isSimulationCapabilitiesResponse,
  isSimulationCommittedTickResponse,
  isSimulationEventsResponse,
  isSimulationMetricRollupQueryResult,
  isSimulationMetricSeriesQueryResult,
  isSimulationMetricsResponse,
  isSimulationProposalEvidenceResponse,
  isSimulationRunResponse,
  isSimulationRunsResponse,
  isSimulationScenarioResponse,
  isSimulationScenariosResponse,
  isSimulationSpatialRegionMembershipResponse,
  isSimulationSpatialRegionsResponse,
  isSimulationStateResponse,
  isSimulationTickPreviewResponse,
  isSimulationTownAdvanceResponse,
  isSimulationTownBackgroundAdvanceResponse,
  isSimulationTownBootstrapResponse,
  isSimulationTownDraftPreviewResponse,
  isSimulationTownResidentDetailResponse,
  isSimulationTownResidentsResponse,
  isSimulationTownSnapshotResponse,
  isSimulationTownStatusResponse,
  isSimulationTownWorldResponse,
  isSimulationWorkerCallbackResponse,
  isSimulationWorkerClaimResponse,
  isSimulationWorkerJobEnqueueResponse,
  isSimulationWorkerJobListResponse,
  isSimulationWorkerJobResponse,
  isSimulationWorkerOutputReplayResponse,
  isSimulationWorkerResultListResponse,
  isSimulationWorkerResultResponse
} from "./simulation.js";

describe("simulation tick response guards", () => {
  it("accepts backend ledger committed tick responses", () => {
    assert.equal(isSimulationCommittedTickResponse({
      ok: true,
      kind: "simulation_tick",
      authority: "backend_ledger",
      committed: true
    }), true);
  });

  it("rejects preview-shaped responses as committed ticks", () => {
    assert.equal(isSimulationCommittedTickResponse({
      ok: true,
      kind: "simulation_tick_preview",
      authority: "backend_preview",
      committed: false
    }), false);
  });

  it("accepts backend preview tick responses", () => {
    assert.equal(isSimulationTickPreviewResponse({
      ok: true,
      kind: "simulation_tick_preview",
      authority: "backend_preview",
      committed: false
    }), true);
  });

  it("rejects committed responses as previews", () => {
    assert.equal(isSimulationTickPreviewResponse({
      ok: true,
      kind: "simulation_tick",
      authority: "backend_ledger",
      committed: true
    }), false);
  });
});

describe("simulation ledger read response guards", () => {
  it("accepts events, metrics, and state ledger read responses", () => {
    assert.equal(isSimulationEventsResponse({
      items: [],
      kind: "simulation_events",
      page: { limit: 100, nextCursor: null }
    }), true);
    assert.equal(isSimulationMetricsResponse({
      kind: "simulation_metrics",
      items: [],
      page: { limit: 100, nextCursor: null }
    }), true);
    assert.equal(isSimulationStateResponse({
      kind: "simulation_state",
      items: [],
      page: { limit: 100, nextCursor: null }
    }), true);
  });

  it("rejects mismatched ledger read response shapes", () => {
    assert.equal(isSimulationEventsResponse({
      kind: "simulation_metrics",
      items: [], page: { limit: 100, nextCursor: null }
    }), false);
    assert.equal(isSimulationMetricsResponse({
      kind: "simulation_metrics", page: { limit: 100, nextCursor: null },
      states: []
    }), false);
    assert.equal(isSimulationStateResponse({
      events: [],
      kind: "simulation_state", page: { limit: 100, nextCursor: null }
    }), false);
  });
});

describe("simulation control response guards", () => {
  it("accepts capabilities and discovery responses", () => {
    assert.equal(isSimulationCapabilitiesResponse({
      capabilityId: "core.simulation",
      kind: "simulation_capabilities",
      readiness: {},
      surfaces: {},
      warnings: []
    }), true);
    assert.equal(isSimulationScenarioResponse({
      kind: "simulation_scenario",
      scenario: {}
    }), true);
    assert.equal(isSimulationScenariosResponse({
      kind: "simulation_scenarios",
      scenarios: []
    }), true);
    assert.equal(isSimulationRunResponse({
      kind: "simulation_run",
      run: {}
    }), true);
    assert.equal(isSimulationRunsResponse({
      kind: "simulation_runs",
      runs: []
    }), true);
  });

  it("rejects mismatched control response shapes", () => {
    assert.equal(isSimulationCapabilitiesResponse({
      capabilityId: "wrong",
      kind: "simulation_capabilities",
      readiness: {},
      surfaces: {},
      warnings: []
    }), false);
    assert.equal(isSimulationScenarioResponse({
      kind: "simulation_scenario",
      scenarios: []
    }), false);
    assert.equal(isSimulationScenariosResponse({
      kind: "simulation_scenario",
      scenario: {}
    }), false);
    assert.equal(isSimulationRunResponse({
      kind: "simulation_runs",
      runs: []
    }), false);
    assert.equal(isSimulationRunsResponse({
      kind: "simulation_run",
      run: {}
    }), false);
  });
});

describe("simulation derived read response guards", () => {
  it("accepts metric rollup, spatial, and proposal evidence responses", () => {
    assert.equal(isSimulationMetricRollupQueryResult({
      kind: "simulation_metric_rollup",
      points: [],
      sourceLimit: 1000,
      sourceMetricCount: 0,
      sourceTruncated: false
    }), true);
    assert.equal(isSimulationMetricSeriesQueryResult({
      kind: "simulation_metric_series",
      points: [],
      sourceLimit: 1000,
      sourceMetricCount: 0,
      sourceTruncated: false
    }), true);
    assert.equal(isSimulationSpatialRegionMembershipResponse({
      kind: "simulation_spatial_region_membership",
      members: [],
      sourceStateCount: 0,
      sourceTruncated: false
    }), true);
    assert.equal(isSimulationSpatialRegionsResponse({
      kind: "simulation_spatial_regions",
      regions: [{
        memberCount: 2,
        objectTypeIds: ["city_zone", "vehicle"],
        regionId: "north",
        zoneIds: ["zone-north"]
      }],
      sourceStateCount: 2,
      sourceTruncated: false
    }), true);
    assert.equal(isSimulationProposalEvidenceResponse({
      evidence: {},
      kind: "simulation_proposal_evidence"
    }), true);
  });

  it("rejects mismatched derived read response shapes", () => {
    assert.equal(isSimulationMetricRollupQueryResult({
      kind: "simulation_metrics",
      items: [], page: { limit: 100, nextCursor: null }
    }), false);
    assert.equal(isSimulationMetricRollupQueryResult({
      kind: "simulation_metric_rollup",
      points: []
    }), false);
    assert.equal(isSimulationMetricSeriesQueryResult({
      kind: "simulation_metric_rollup",
      points: [],
      sourceLimit: 1000,
      sourceMetricCount: 0,
      sourceTruncated: false
    }), false);
    assert.equal(isSimulationSpatialRegionMembershipResponse({
      kind: "simulation_spatial_region_membership",
      points: []
    }), false);
    assert.equal(isSimulationSpatialRegionMembershipResponse({
      kind: "simulation_spatial_region_membership",
      members: []
    }), false);
    assert.equal(isSimulationSpatialRegionsResponse({
      kind: "simulation_spatial_regions",
      regions: [{
        memberCount: "2",
        objectTypeIds: ["city_zone"],
        regionId: "north",
        zoneIds: []
      }],
      sourceStateCount: 1,
      sourceTruncated: false
    }), false);
    assert.equal(isSimulationProposalEvidenceResponse({
      evidence: [],
      kind: "simulation_proposal_evidence"
    }), false);
  });
});

describe("simulation town draft preview response guard", () => {
  it("accepts ontology-backed town draft preview responses with mapping audit", () => {
    assert.equal(isSimulationTownDraftPreviewResponse({
      ok: true,
      kind: "simulation_town_draft_preview",
      generatedAt: "2026-06-29T00:00:00.000Z",
      draft: {
        kind: "town_ontology_simulation_draft",
        lineage: {
          source: "saved_object_set",
          residentSource: "saved_object_set",
          resourceNetworkSource: "saved_object_set"
        },
        mapping: {
          demandCandidateCount: 1,
          demandDroppedCount: 0,
          demandMappedCount: 1,
          regionCandidateCount: 2,
          regionDroppedCount: 0,
          regionMappedCount: 2,
          residentCandidateCount: 1,
          residentDroppedCount: 0,
          residentMappedCount: 1,
          routeCandidateCount: 1,
          routeDroppedCount: 0,
          routeMappedCount: 1,
          sourceObjectCount: 5
        },
        readiness: {
          status: "ready",
          canBootstrap: true,
          issues: []
        },
        summary: {
          demandCount: 1,
          regionCount: 2,
          residentCount: 1,
          routeCount: 1,
          sourceObjectCount: 5
        },
        residents: [],
        resourceNetwork: {
          regions: [],
          routes: []
        }
      }
    }), true);
  });

  it("rejects town draft preview responses without mapping audit", () => {
    assert.equal(isSimulationTownDraftPreviewResponse({
      ok: true,
      kind: "simulation_town_draft_preview",
      generatedAt: "2026-06-29T00:00:00.000Z",
      draft: {
        kind: "town_ontology_simulation_draft",
        lineage: { source: "saved_object_set" },
        readiness: {
          status: "ready",
          canBootstrap: true,
          issues: []
        },
        summary: {
          demandCount: 0,
          regionCount: 0,
          residentCount: 0,
          routeCount: 0,
          sourceObjectCount: 0
        },
        residents: [],
        resourceNetwork: {
          regions: [],
          routes: []
        }
      }
    }), false);
  });
});

describe("simulation town status and advance response guards", () => {
  it("accepts aggregated town status and advance responses", () => {
    const townStatus = {
      ok: true,
      kind: "simulation_town_status",
      generatedAt: "2026-06-29T00:00:00.000Z",
      run: {
        kind: "simulation_run",
        run: {}
      },
      state: {
        kind: "simulation_state",
        items: [], page: { limit: 100, nextCursor: null }
      },
      metrics: {
        kind: "simulation_metrics",
        items: [], page: { limit: 100, nextCursor: null }
      },
      events: {
        items: [], page: { limit: 100, nextCursor: null },
        kind: "simulation_events"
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
    const townResidents = {
      ok: true,
      kind: "simulation_town_residents",
      generatedAt: "2026-06-29T00:00:00.000Z",
      run: {
        kind: "simulation_run",
        run: {}
      },
      residents: [],
      summary: {
        averageServiceNeed: 0,
        averageStress: 0,
        currentTick: 1,
        householdLinkedCount: 0,
        linkedOntologyCount: 0,
        residentCount: 0,
        riskCount: 0,
        runId: "run-one",
        traitReadyCount: 0,
        watchCount: 0
      }
    };
    const townSnapshot = {
      ok: true,
      kind: "simulation_town_snapshot",
      generatedAt: "2026-06-29T00:00:00.000Z",
      readiness: {
        status: "watch",
        issues: [{
          code: "town_snapshot.no_residents",
          severity: "error",
          message: "Town snapshot has no resident tracking records."
        }],
        nextActions: ["Map residents from the ontology draft or use the default town resident seed."]
      },
      run: {
        kind: "simulation_run",
        run: {}
      },
      summary: {
        averageServiceNeed: 0,
        averageStress: 0,
        currentTick: 1,
        eventCount: 0,
        householdCoverage: 0,
        metricCount: 0,
        ontologyCoverage: 0,
        residentCount: 0,
        riskCount: 0,
        runId: "run-one",
        stateCount: 0,
        traitCoverage: 0,
        watchCount: 0,
        workerQueue: {
          activeJobCount: 0,
          mode: "idle",
          nextTickIndex: 2
        }
      },
      townResidents,
      townStatus
    };
    assert.equal(isSimulationTownStatusResponse(townStatus), true);
    const townWorld = {
      ok: true,
      kind: "simulation_town_world",
      generatedAt: "2026-06-29T00:00:00.000Z",
      run: {
        kind: "simulation_run",
        run: {}
      },
      readiness: townSnapshot.readiness,
      summary: {
        currentTick: 1,
        districtCount: 1,
        facilityCount: 1,
        policyEffectCount: 1,
        recommendationCount: 1,
        residentCount: 0,
        resourceCount: 0,
        riskCount: 0,
        runId: "run-one",
        stateCount: 3,
        watchCount: 0
      },
      districts: [{
        districtId: "north-homes",
        label: "North Homes",
        position: { x: 1, y: 2 },
        size: { height: 4, width: 3 },
        state: { name: "North Homes" },
        updatedTickIndex: 1
      }],
      facilities: [{
        facilityId: "clinic",
        state: {},
        updatedTickIndex: 1
      }],
      policyEffects: [{
        effectId: "policy-effect-one",
        state: {},
        targetObjectIds: ["resident-one"],
        updatedTickIndex: 1
      }],
      recommendations: [{
        eventId: "event-one",
        eventType: "town.policy.recommendation",
        tickIndex: 1
      }],
      residents: [],
      resources: []
    };
    assert.equal(isSimulationTownWorldResponse(townWorld), true);
    assert.equal(isSimulationTownSnapshotResponse({
      ...townSnapshot,
      townWorld
    }), true);
    assert.equal(isSimulationTownResidentDetailResponse({
      ok: true,
      kind: "simulation_town_resident_detail",
      generatedAt: "2026-06-29T00:00:00.000Z",
      run: {
        kind: "simulation_run",
        run: {}
      },
      readiness: townSnapshot.readiness,
      resident: {
        residentId: "resident-one",
        serviceNeed: 0.72,
        status: "watch",
        stress: 0.68,
        updatedTickIndex: 1
      },
      summary: {
        cohortLinked: true,
        currentTick: 1,
        eventCount: 1,
        householdLinked: true,
        ontologyLinked: true,
        policyEffectCount: 1,
        residentId: "resident-one",
        runId: "run-one",
        status: "watch"
      },
      household: {
        objectId: "household-one",
        objectTypeId: "town_resident_household",
        state: {},
        updatedTickIndex: 1
      },
      policyEffects: [{
        effectId: "policy-effect-one",
        state: {},
        targetObjectIds: ["resident-one"],
        updatedTickIndex: 1
      }],
      recentEvents: [{
        eventId: "event-one",
        eventType: "town.resident.behavior.intent",
        tickIndex: 1
      }]
    }), true);
    assert.equal(isSimulationTownAdvanceResponse({
      ok: true,
      kind: "simulation_town_advance",
      generatedAt: "2026-06-29T00:00:00.000Z",
      tick: {
        authority: "backend_ledger",
        committed: true,
        kind: "simulation_tick"
      },
      townSnapshot,
      townResidents,
      townStatus,
      townWorld
    }), true);
    assert.equal(isSimulationTownBackgroundAdvanceResponse({
      ok: true,
      kind: "simulation_town_background_advance",
      generatedAt: "2026-06-29T00:00:00.000Z",
      job: {
        created: true,
        job: {},
        kind: "simulation_worker_job_enqueue"
      },
      townSnapshot,
      townResidents,
      townStatus,
      townWorld
    }), true);
    assert.equal(isSimulationTownSnapshotResponse(townSnapshot), true);
  });

  it("rejects malformed aggregated town responses", () => {
    assert.equal(isSimulationTownStatusResponse({
      kind: "simulation_town_status",
      run: {},
      summary: {}
    }), false);
    assert.equal(isSimulationTownAdvanceResponse({
      kind: "simulation_town_advance",
      tick: {
        authority: "backend_preview",
        committed: false,
        kind: "simulation_tick_preview"
      },
      townStatus: {}
    }), false);
    assert.equal(isSimulationTownBackgroundAdvanceResponse({
      kind: "simulation_town_background_advance",
      job: {
        kind: "simulation_worker_job_enqueue"
      },
      townStatus: {}
    }), false);
    assert.equal(isSimulationTownSnapshotResponse({
      kind: "simulation_town_snapshot",
      townResidents: {},
      townStatus: {}
    }), false);
    assert.equal(isSimulationTownWorldResponse({
      kind: "simulation_town_world",
      districts: [{
        districtId: "north-homes",
        state: "bad"
      }]
    }), false);
    assert.equal(isSimulationTownResidentDetailResponse({
      kind: "simulation_town_resident_detail",
      resident: {}
    }), false);
  });
});

describe("simulation town residents response guard", () => {
  it("accepts resident tracking read models", () => {
    assert.equal(isSimulationTownResidentsResponse({
      ok: true,
      kind: "simulation_town_residents",
      generatedAt: "2026-06-29T00:00:00.000Z",
      run: {
        kind: "simulation_run",
        run: {}
      },
      residents: [{
        behaviorIntent: "seek_care",
        cohortId: "cohort-elders",
        householdId: "household-one",
        identityReadiness: "linked",
        ontologyTypeId: "ontology:town.elder",
        residentId: "resident-one",
        routinePhase: "service",
        serviceNeed: 0.72,
        status: "watch",
        stress: 0.68,
        traits: {
          behaviorSeed: 42,
          tags: ["elder"]
        },
        updatedTickIndex: 3
      }],
      summary: {
        averageServiceNeed: 0.72,
        averageStress: 0.68,
        currentTick: 3,
        householdLinkedCount: 1,
        linkedOntologyCount: 1,
        residentCount: 1,
        riskCount: 0,
        runId: "run-one",
        traitReadyCount: 1,
        watchCount: 1
      }
    }), true);
  });

  it("rejects malformed resident tracking read models", () => {
    assert.equal(isSimulationTownResidentsResponse({
      ok: true,
      kind: "simulation_town_residents",
      generatedAt: "2026-06-29T00:00:00.000Z",
      run: {
        kind: "simulation_run",
        run: {}
      },
      residents: [{
        residentId: "resident-one",
        serviceNeed: 0.1,
        status: "unknown",
        stress: 0.2,
        updatedTickIndex: 1
      }],
      summary: {}
    }), false);
  });
});

describe("simulation town bootstrap response guard", () => {
  it("accepts committed town bootstrap responses", () => {
    const scenario = {
      ok: true,
      kind: "simulation_scenario",
      generatedAt: "2026-06-29T00:00:00.000Z",
      scenario: {}
    };
    const run = {
      ok: true,
      kind: "simulation_run",
      generatedAt: "2026-06-29T00:00:00.000Z",
      run: {}
    };
    const townStatus = {
      ok: true,
      kind: "simulation_town_status",
      generatedAt: "2026-06-29T00:00:00.000Z",
      run,
      state: {
        ok: true,
        kind: "simulation_state",
        generatedAt: "2026-06-29T00:00:00.000Z",
        runId: "run-one",
        items: [], page: { limit: 100, nextCursor: null }
      },
      metrics: {
        ok: true,
        kind: "simulation_metrics",
        generatedAt: "2026-06-29T00:00:00.000Z",
        runId: "run-one",
        items: [], page: { limit: 100, nextCursor: null }
      },
      events: {
        ok: true,
        kind: "simulation_events",
        generatedAt: "2026-06-29T00:00:00.000Z",
        runId: "run-one",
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
    const townResidents = {
      ok: true,
      kind: "simulation_town_residents",
      generatedAt: "2026-06-29T00:00:00.000Z",
      run,
      residents: [],
      summary: {
        averageServiceNeed: 0,
        averageStress: 0,
        currentTick: 1,
        householdLinkedCount: 0,
        linkedOntologyCount: 0,
        residentCount: 0,
        riskCount: 0,
        runId: "run-one",
        traitReadyCount: 0,
        watchCount: 0
      }
    };
    const townSnapshot = {
      ok: true,
      kind: "simulation_town_snapshot",
      generatedAt: "2026-06-29T00:00:00.000Z",
      readiness: {
        status: "ready",
        issues: [],
        nextActions: []
      },
      run,
      summary: {
        averageServiceNeed: 0,
        averageStress: 0,
        currentTick: 1,
        eventCount: 0,
        householdCoverage: 0,
        metricCount: 0,
        ontologyCoverage: 0,
        residentCount: 0,
        riskCount: 0,
        runId: "run-one",
        stateCount: 0,
        traitCoverage: 0,
        watchCount: 0,
        workerQueue: townStatus.summary.workerQueue
      },
      townResidents,
      townStatus
    };
    const townWorld = {
      ok: true,
      kind: "simulation_town_world",
      generatedAt: "2026-06-29T00:00:00.000Z",
      run,
      readiness: townSnapshot.readiness,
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
    assert.equal(isSimulationTownBootstrapResponse({
      ok: true,
      kind: "simulation_town_bootstrap",
      generatedAt: "2026-06-29T00:00:00.000Z",
      scenario,
      run,
      tick: {
        ok: true,
        kind: "simulation_tick",
        authority: "backend_ledger",
        committed: true
      },
      townSnapshot,
      townResidents,
      townStatus,
      townWorld
    }), true);
  });

  it("rejects town bootstrap responses without a committed tick", () => {
    assert.equal(isSimulationTownBootstrapResponse({
      ok: true,
      kind: "simulation_town_bootstrap",
      generatedAt: "2026-06-29T00:00:00.000Z",
      scenario: {
        kind: "simulation_scenario",
        scenario: {}
      },
      run: {
        kind: "simulation_run",
        run: {}
      }
    }), false);
  });
});

describe("simulation worker query response guards", () => {
  it("accepts worker job, result, and replay query responses", () => {
    assert.equal(isSimulationWorkerJobListResponse({
      jobs: [],
      kind: "simulation_worker_jobs"
    }), true);
    assert.equal(isSimulationWorkerJobResponse({
      job: null,
      kind: "simulation_worker_job"
    }), true);
    assert.equal(isSimulationWorkerResultListResponse({
      kind: "simulation_worker_results",
      results: []
    }), true);
    assert.equal(isSimulationWorkerResultResponse({
      kind: "simulation_worker_result",
      result: null
    }), true);
    assert.equal(isSimulationWorkerOutputReplayResponse({
      kind: "simulation_worker_output_replay",
      outcome: {},
      resultId: "result-one",
      runId: "run-one"
    }), true);
  });

  it("rejects mismatched worker query response shapes", () => {
    assert.equal(isSimulationWorkerJobListResponse({
      kind: "simulation_worker_job",
      job: null
    }), false);
    assert.equal(isSimulationWorkerJobResponse({
      jobs: [],
      kind: "simulation_worker_job"
    }), false);
    assert.equal(isSimulationWorkerResultListResponse({
      kind: "simulation_worker_results",
      result: null
    }), false);
    assert.equal(isSimulationWorkerResultResponse({
      kind: "simulation_worker_results",
      results: []
    }), false);
    assert.equal(isSimulationWorkerOutputReplayResponse({
      kind: "simulation_worker_output_replay",
      resultId: "result-one"
    }), false);
  });
});

describe("simulation worker write response guards", () => {
  it("accepts enqueue, claim, and callback responses", () => {
    assert.equal(isSimulationWorkerJobEnqueueResponse({
      created: true,
      job: {},
      kind: "simulation_worker_job_enqueue"
    }), true);
    assert.equal(isSimulationWorkerClaimResponse({
      claimed: true,
      job: {},
      kind: "simulation_worker_claim",
      leaseExpiresAt: "2026-06-29T00:00:00.000Z",
      leaseOwner: "worker-one",
      leaseToken: "lease-token"
    }), true);
    assert.equal(isSimulationWorkerClaimResponse({
      claimed: false,
      job: null,
      kind: "simulation_worker_claim"
    }), true);
    assert.equal(isSimulationWorkerCallbackResponse({
      kind: "simulation_worker_callback",
      ok: true,
      resultId: "result-one"
    }), true);
    assert.equal(isSimulationWorkerCallbackResponse({
      decision: { kind: "ready_to_commit" },
      job: {},
      kind: "committed",
      result: {}
    }), true);
  });

  it("rejects malformed worker write response shapes", () => {
    assert.equal(isSimulationWorkerJobEnqueueResponse({
      created: true,
      job: null,
      kind: "simulation_worker_job_enqueue"
    }), false);
    assert.equal(isSimulationWorkerClaimResponse({
      claimed: true,
      job: {},
      kind: "simulation_worker_claim",
      leaseOwner: "worker-one",
      leaseToken: "lease-token"
    }), false);
    assert.equal(isSimulationWorkerClaimResponse({
      claimed: false,
      job: {},
      kind: "simulation_worker_claim"
    }), false);
    assert.equal(isSimulationWorkerCallbackResponse({
      kind: "simulation_worker_result",
      result: null
    }), false);
    assert.equal(isSimulationWorkerCallbackResponse({
      decision: { kind: "ready_to_commit" },
      kind: "committed",
      result: {}
    }), false);
  });
});
