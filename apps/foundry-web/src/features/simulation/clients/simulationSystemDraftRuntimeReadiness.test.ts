import type { SimulationCapabilitiesResponse } from "#shared/simulation";
import { describe, expect, it } from "vitest";
import { planSimulationSystemDraftProfiles } from "./simulationSystemDraftPlanningOrchestrator";
import {
  evaluateSimulationSystemDraftRuntimeReadiness,
  simulationRuntimeSurfacesForDraftTarget
} from "./simulationSystemDraftRuntimeReadiness";

describe("simulationSystemDraftRuntimeReadiness", () => {
  it("maps draft target levels to runtime surfaces without binding real-world objects", () => {
    expect(simulationRuntimeSurfacesForDraftTarget("basic_ready")).toEqual(["runtime", "store"]);
    expect(simulationRuntimeSurfacesForDraftTarget("derived_ready")).toEqual([
      "runtime",
      "store",
      "rollups",
      "spatial",
      "proposal_evidence"
    ]);
    expect(simulationRuntimeSurfacesForDraftTarget("async_ready")).toEqual([
      "runtime",
      "store",
      "rollups",
      "spatial",
      "proposal_evidence",
      "workers",
      "replay_evidence"
    ]);
  });

  it("is ready when runtime surfaces and draft planning already satisfy the target", () => {
    const planning = planSimulationSystemDraftProfiles({
      fixtureKeys: ["pipeline_table_extraction"],
      targetLevel: "basic_ready"
    });

    const result = evaluateSimulationSystemDraftRuntimeReadiness(readyCapabilities(), planning);

    expect(result.status).toBe("ready");
    expect(result.canStartBasicLoop).toBe(true);
    expect(result.canReachTarget).toBe(true);
    expect(result.blockedSurfaces).toEqual([]);
    expect(result.requiredSurfaces).toEqual(["runtime", "store"]);
  });

  it("is degraded when the basic loop can run but the planning target still has gaps", () => {
    const planning = planSimulationSystemDraftProfiles({
      fixtureKeys: ["pipeline_table_extraction"],
      targetLevel: "async_ready"
    });

    const result = evaluateSimulationSystemDraftRuntimeReadiness(readyCapabilities(), planning);

    expect(result.status).toBe("degraded");
    expect(result.canStartBasicLoop).toBe(true);
    expect(result.canReachTarget).toBe(false);
    expect(result.gapWarnings).toContain("1 simulation draft profiles need target upgrades");
  });

  it("blocks when the detached runtime or store cannot support the basic loop", () => {
    const planning = planSimulationSystemDraftProfiles({
      fixtureKeys: ["pipeline_table_extraction"],
      targetLevel: "basic_ready"
    });

    const result = evaluateSimulationSystemDraftRuntimeReadiness(
      readyCapabilities({
        runtimeStatus: "not_configured",
        storeStatus: "ready"
      }),
      planning
    );

    expect(result.status).toBe("blocked");
    expect(result.canStartBasicLoop).toBe(false);
    expect(result.blockers).toEqual(["simulation runtime is not_configured"]);
    expect(result.blockedSurfaces).toEqual([
      expect.objectContaining({ status: "not_configured", surface: "runtime" })
    ]);
  });

  it("reports target surface gaps without blocking a basic dry run", () => {
    const planning = planSimulationSystemDraftProfiles({
      fixtureKeys: ["city_block"],
      targetLevel: "async_ready"
    });

    const result = evaluateSimulationSystemDraftRuntimeReadiness(
      readyCapabilities({ replayEvidenceStatus: "not_configured", workersStatus: "not_ready" }),
      planning
    );

    expect(result.status).toBe("degraded");
    expect(result.canStartBasicLoop).toBe(true);
    expect(result.canReachTarget).toBe(false);
    expect(result.blockedSurfaces.map((surface) => surface.surface)).toEqual(["workers", "replay_evidence"]);
  });
});

function readyCapabilities(overrides: {
  replayEvidenceStatus?: SimulationCapabilitiesResponse["surfaces"]["replayEvidence"]["status"];
  runtimeStatus?: SimulationCapabilitiesResponse["readiness"]["runtime"]["status"];
  storeStatus?: SimulationCapabilitiesResponse["readiness"]["store"]["status"];
  workersStatus?: SimulationCapabilitiesResponse["surfaces"]["workers"]["status"];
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
      runtime: signal(overrides.runtimeStatus ?? "ready", "detached"),
      schema: signal("ready", "memory"),
      store: signal(overrides.storeStatus ?? "ready", "memory")
    },
    surfaces: {
      proposals: signal("ready", "read_only_evidence_bundle"),
      replayEvidence: signal(overrides.replayEvidenceStatus ?? "ready", "memory"),
      rollups: signal("ready", "memory"),
      spatial: signal("ready", "semantic"),
      workers: signal(overrides.workersStatus ?? "ready", "memory")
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
