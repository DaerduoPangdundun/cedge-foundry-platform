import { describe, expect, it } from "vitest";

import { simulationLedgerConnectionDetail, townDraftBootstrapBlockDetail } from "./useTownSimulation";
import type { SimulationLedgerSnapshot, TownDraftPreviewSnapshot } from "./simulationApiClient";

describe("townDraftBootstrapBlockDetail", () => {
  it("allows partial drafts when strict readiness is disabled", () => {
    expect(townDraftBootstrapBlockDetail(townDraftPreview("partial", true), false)).toBeUndefined();
  });

  it("blocks partial drafts when strict readiness is required", () => {
    expect(townDraftBootstrapBlockDetail(townDraftPreview("partial", true), true)).toBe(
      "Town draft partial; strict readiness required; issues=town_draft.default_source"
    );
  });

  it("blocks drafts that cannot bootstrap even without strict readiness", () => {
    expect(townDraftBootstrapBlockDetail(townDraftPreview("blocked", false), false)).toBe(
      "Town draft blocked; bootstrap blocked; issues=town_draft.default_source"
    );
  });
});

describe("simulationLedgerConnectionDetail", () => {
  it("uses backend town snapshot summary when available", () => {
    expect(simulationLedgerConnectionDetail(ledgerSnapshotWithTownSummary())).toBe(
      "backend_ledger / 4 committed ticks / 48 states / 19 metrics / 12 residents / residents risk:2 watch:3 / readiness:watch(1) / coverage ontology:75% household:67% traits:50% / queue:queued(1)"
    );
  });

  it("includes backend town-world projection scale when present", () => {
    const ledger = ledgerSnapshotWithTownSummary();
    expect(simulationLedgerConnectionDetail({
      ...ledger,
      townWorld: {
        ok: true,
        kind: "simulation_town_world",
        generatedAt: "2026-06-29T00:00:00.000Z",
        run: ledger.run,
        readiness: ledger.townSnapshot!.readiness,
        summary: {
          currentTick: 4,
          districtCount: 6,
          facilityCount: 5,
          policyEffectCount: 1,
          recommendationCount: 2,
          residentCount: 12,
          resourceCount: 5,
          riskCount: 2,
          runId: "run-town",
          stateCount: 48,
          watchCount: 3
        },
        districts: [],
        facilities: [],
        policyEffects: [],
        recommendations: [],
        residents: [],
        resources: []
      }
    })).toContain(" / world:6d/5f");
  });
});

function townDraftPreview(
  status: "blocked" | "partial" | "ready",
  canBootstrap: boolean
): TownDraftPreviewSnapshot {
  return {
    loadedAt: "2026-06-29T00:00:00.000Z",
    preview: {
      ok: true,
      kind: "simulation_town_draft_preview",
      generatedAt: "2026-06-29T00:00:00.000Z",
      draft: {
        kind: "town_ontology_simulation_draft",
        lineage: { source: "saved_object_set" },
        mapping: {
          demandCandidateCount: 0,
          demandDroppedCount: 0,
          demandMappedCount: 0,
          regionCandidateCount: 0,
          regionDroppedCount: 0,
          regionMappedCount: 0,
          residentCandidateCount: 0,
          residentDroppedCount: 0,
          residentMappedCount: 0,
          routeCandidateCount: 0,
          routeDroppedCount: 0,
          routeMappedCount: 0,
          sourceObjectCount: 0
        },
        readiness: {
          status,
          canBootstrap,
          issues: [{
            code: "town_draft.default_source",
            message: "Town draft is using the default sandbox instead of a saved ObjectSet.",
            severity: "warning"
          }]
        },
        resourceNetwork: {
          regions: [],
          routes: []
        },
        residents: [],
        summary: {
          demandCount: 0,
          regionCount: 0,
          residentCount: 0,
          routeCount: 0,
          sourceObjectCount: 0
        }
      }
    }
  };
}

function ledgerSnapshotWithTownSummary(): SimulationLedgerSnapshot {
  const run = {
    ok: true as const,
    kind: "simulation_run" as const,
    generatedAt: "2026-06-29T00:00:00.000Z",
    run: {
      clockMode: "manual" as const,
      createdAt: "2026-06-29T00:00:00.000Z",
      currentTick: 4,
      ledger: {
        authority: "backend_ledger" as const,
        committedTicks: 4
      },
      parameters: {},
      runId: "run-town",
      scenarioId: "scenario-town",
      snapshot: {
        frozenAt: "2026-06-29T00:00:00.000Z",
        snapshotId: "snapshot-town"
      },
      status: "running" as const,
      updatedAt: "2026-06-29T00:00:00.000Z"
    }
  };
  const townStatus = {
    ok: true as const,
    kind: "simulation_town_status" as const,
    generatedAt: "2026-06-29T00:00:00.000Z",
    run,
    state: {
      ok: true as const,
      kind: "simulation_state" as const,
      generatedAt: "2026-06-29T00:00:00.000Z",
      runId: "run-town",
      states: []
    },
    metrics: {
      ok: true as const,
      kind: "simulation_metrics" as const,
      generatedAt: "2026-06-29T00:00:00.000Z",
      metrics: [],
      runId: "run-town"
    },
    events: {
      ok: true as const,
      kind: "simulation_events" as const,
      events: [],
      generatedAt: "2026-06-29T00:00:00.000Z",
      runId: "run-town"
    },
    summary: {
      currentTick: 4,
      districtCount: 0,
      eventCount: 7,
      facilityCount: 0,
      metricCount: 19,
      policyEffectCount: 0,
      recommendationCount: 0,
      residentCount: 12,
      resourceMetrics: [],
      residentRisk: {
        averageServiceNeed: 0.52,
        averageStress: 0.49,
        identityUnlinkedCount: 0,
        serviceNeedWatchCount: 3,
        stressWatchCount: 2
      },
      runId: "run-town",
      stateCount: 48,
      workerQueue: {
        activeJobCount: 1,
        latestJobStatus: "queued" as const,
        mode: "active" as const,
        nextTickIndex: 5
      }
    }
  };
  const townResidents = {
    ok: true as const,
    kind: "simulation_town_residents" as const,
    generatedAt: "2026-06-29T00:00:00.000Z",
    residents: [],
    run,
    summary: {
      averageServiceNeed: 0.52,
      averageStress: 0.49,
      currentTick: 4,
      householdLinkedCount: 8,
      linkedOntologyCount: 9,
      residentCount: 12,
      riskCount: 2,
      runId: "run-town",
      traitReadyCount: 6,
      watchCount: 3
    }
  };
  return {
    events: townStatus.events,
    loadedAt: "2026-06-29T00:00:00.000Z",
    metrics: townStatus.metrics,
    run,
    state: townStatus.state,
    townResidents,
    townSnapshot: {
      ok: true as const,
      kind: "simulation_town_snapshot" as const,
      generatedAt: "2026-06-29T00:00:00.000Z",
      readiness: {
        status: "watch" as const,
        issues: [{
          code: "town_snapshot.residents_at_risk",
          message: "2 resident(s) are in risk state.",
          severity: "warning" as const
        }],
        nextActions: ["Review resident risk records before committing another policy tick."]
      },
      run,
      summary: {
        averageServiceNeed: 0.52,
        averageStress: 0.49,
        currentTick: 4,
        eventCount: 7,
        householdCoverage: 0.667,
        metricCount: 19,
        ontologyCoverage: 0.75,
        residentCount: 12,
        riskCount: 2,
        runId: "run-town",
        stateCount: 48,
        traitCoverage: 0.5,
        watchCount: 3,
        workerQueue: townStatus.summary.workerQueue
      },
      townResidents,
      townStatus
    },
    townStatus
  };
}
