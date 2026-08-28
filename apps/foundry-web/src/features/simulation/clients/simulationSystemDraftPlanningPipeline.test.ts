import type { SimulationCapabilitiesResponse } from "#shared/simulation";
import { describe, expect, it } from "vitest";
import { snapshotSimulationSystemDraftPlanning } from "./simulationSystemDraftPlanningSnapshot";
import { planSimulationSystemDraftProfiles } from "./simulationSystemDraftPlanningOrchestrator";
import { runSimulationSystemDraftPlanningPipeline } from "./simulationSystemDraftPlanningPipeline";

describe("simulationSystemDraftPlanningPipeline", () => {
  it("combines planning, snapshot, and runtime readiness in one pure pipeline", () => {
    const result = runSimulationSystemDraftPlanningPipeline(readyCapabilities(), {
      fixtureKeys: ["pipeline_table_extraction"],
      targetLevel: "basic_ready"
    });

    expect(result.status).toBe("ready");
    expect(result.readiness.canReachTarget).toBe(true);
    expect(result.snapshot.fixtureCount).toBe(1);
    expect(result.snapshot.targetLevel).toBe("basic_ready");
    expect(result.policy).toBeUndefined();
  });

  it("marks the pipeline degraded when planning needs upgrades but runtime can start", () => {
    const result = runSimulationSystemDraftPlanningPipeline(readyCapabilities(), {
      fixtureKeys: ["pipeline_table_extraction"],
      targetLevel: "async_ready"
    });

    expect(result.status).toBe("degraded");
    expect(result.readiness.canStartBasicLoop).toBe(true);
    expect(result.readiness.canReachTarget).toBe(false);
    expect(result.planning.gaps.totals.gapProfileCount).toBe(1);
  });

  it("runs snapshot regression policy when a previous snapshot is supplied", () => {
    const previousSnapshot = snapshotSimulationSystemDraftPlanning(
      planSimulationSystemDraftProfiles({
        fixtureKeys: ["pipeline_table_extraction"],
        targetLevel: "basic_ready"
      })
    );

    const result = runSimulationSystemDraftPlanningPipeline(readyCapabilities(), {
      fixtureKeys: ["pipeline_table_extraction", "city_block"],
      previousSnapshot,
      targetLevel: "basic_ready"
    });

    expect(result.status).toBe("changed");
    expect(result.diff?.summary.totalChangeCount).toBeGreaterThan(0);
    expect(result.diffViewModel?.severity).toBe("info");
    expect(result.policy).toMatchObject({ allowMerge: true, status: "warn" });
  });

  it("blocks when runtime cannot run the detached basic loop", () => {
    const result = runSimulationSystemDraftPlanningPipeline(
      readyCapabilities({ storeStatus: "not_ready" }),
      {
        fixtureKeys: ["pipeline_table_extraction"],
        targetLevel: "basic_ready"
      }
    );

    expect(result.status).toBe("blocked");
    expect(result.readiness.blockers).toEqual(["simulation store is not_ready"]);
  });

  it("blocks when snapshot regression policy fails", () => {
    const previousSnapshot = snapshotSimulationSystemDraftPlanning(
      planSimulationSystemDraftProfiles({
        fixtureKeys: ["pipeline_table_extraction"],
        targetLevel: "async_ready"
      })
    );

    const result = runSimulationSystemDraftPlanningPipeline(readyCapabilities(), {
      fixtureKeys: ["pipeline_table_extraction"],
      previousSnapshot,
      targetLevel: "basic_ready"
    });

    expect(result.status).toBe("blocked");
    expect(result.diffViewModel?.severity).toBe("critical");
    expect(result.policy).toMatchObject({ allowMerge: false, status: "fail" });
  });
});

function readyCapabilities(overrides: {
  storeStatus?: SimulationCapabilitiesResponse["readiness"]["store"]["status"];
} = {}): SimulationCapabilitiesResponse {
  return {
    adapters: {
      metricStore: "memory",
      persistence: "memory",
      proposalBridge: "none",
      ruleEngine: "none",
      snapshotMaterializer: "none",
      spatial: "semantic"
    },
    capabilityId: "core.simulation",
    generatedAt: "2026-06-26T00:00:00.000Z",
    isolation: {
      externalWrites: "proposal_only",
      mode: "detached",
      snapshotPolicy: "manual"
    },
    kind: "simulation_capabilities",
    limits: {
      defaultListLimit: 50,
      maxEventsPerRun: 1000,
      maxEventsPerTick: 100,
      maxListLimit: 200,
      maxMetricsPerRun: 1000,
      maxMetricsPerTick: 100,
      maxObjectStatesPerRun: 1000,
      maxRunnerDiagnosticMessageLength: 1000,
      maxRunnerDiagnosticsPerTick: 50,
      maxRunsPerScenario: 50,
      maxStatePatchesPerTick: 100
    },
    ok: true,
    readiness: {
      migrations: signal("ready", "memory"),
      runtime: signal("ready", "detached"),
      schema: signal("ready", "memory"),
      store: signal(overrides.storeStatus ?? "ready", "memory")
    },
    surfaces: {
      proposals: signal("ready", "read_only_evidence_bundle"),
      replayEvidence: signal("ready", "memory"),
      rollups: signal("ready", "memory"),
      spatial: signal("ready", "semantic"),
      workers: signal("ready", "memory")
    },
    warnings: []
  };
}

function signal(
  status: SimulationCapabilitiesResponse["readiness"]["runtime"]["status"],
  mode: string
): SimulationCapabilitiesResponse["readiness"]["runtime"] {
  return {
    details: `${mode} ${status}`,
    mode,
    status
  };
}
