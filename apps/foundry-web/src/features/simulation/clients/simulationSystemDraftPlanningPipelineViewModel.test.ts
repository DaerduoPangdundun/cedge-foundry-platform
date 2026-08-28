import type { SimulationCapabilitiesResponse } from "#shared/simulation";
import { describe, expect, it } from "vitest";
import { snapshotSimulationSystemDraftPlanning } from "./simulationSystemDraftPlanningSnapshot";
import { planSimulationSystemDraftProfiles } from "./simulationSystemDraftPlanningOrchestrator";
import { runSimulationSystemDraftPlanningPipeline } from "./simulationSystemDraftPlanningPipeline";
import { viewModelForSimulationSystemDraftPlanningPipeline } from "./simulationSystemDraftPlanningPipelineViewModel";

describe("simulationSystemDraftPlanningPipelineViewModel", () => {
  it("summarizes a ready planning pipeline for UI entry points", () => {
    const pipeline = runSimulationSystemDraftPlanningPipeline(readyCapabilities(), {
      fixtureKeys: ["pipeline_table_extraction"],
      targetLevel: "basic_ready"
    });

    const viewModel = viewModelForSimulationSystemDraftPlanningPipeline(pipeline);

    expect(viewModel).toMatchObject({
      actionCount: 0,
      blockedSurfaceCount: 0,
      diffChangeCount: 0,
      fixtureCount: 1,
      primaryAction: "start_basic_loop",
      status: "ready",
      targetLevel: "basic_ready"
    });
    expect(viewModel.messages).toEqual(["simulation planning pipeline is ready"]);
    expect(viewModel.surfaces.map((surface) => surface.surface)).toEqual(["runtime", "store"]);
  });

  it("uses fixture upgrade as the primary action for degraded planning", () => {
    const pipeline = runSimulationSystemDraftPlanningPipeline(readyCapabilities(), {
      fixtureKeys: ["pipeline_table_extraction"],
      targetLevel: "async_ready"
    });

    const viewModel = viewModelForSimulationSystemDraftPlanningPipeline(pipeline);

    expect(viewModel.primaryAction).toBe("upgrade_fixtures");
    expect(viewModel.status).toBe("degraded");
    expect(viewModel.gapProfileCount).toBe(1);
    expect(viewModel.messages).toContain("1 simulation draft profiles need target upgrades");
  });

  it("uses review changes when snapshot policy warns", () => {
    const previousSnapshot = snapshotSimulationSystemDraftPlanning(
      planSimulationSystemDraftProfiles({
        fixtureKeys: ["pipeline_table_extraction"],
        targetLevel: "basic_ready"
      })
    );
    const pipeline = runSimulationSystemDraftPlanningPipeline(readyCapabilities(), {
      fixtureKeys: ["pipeline_table_extraction", "city_block"],
      previousSnapshot,
      targetLevel: "basic_ready"
    });

    const viewModel = viewModelForSimulationSystemDraftPlanningPipeline(pipeline);

    expect(viewModel.primaryAction).toBe("review_changes");
    expect(viewModel.diffChangeCount).toBeGreaterThan(0);
    expect(viewModel.messages).toContain("1 simulation profile changes");
  });

  it("surfaces blockers and blocked runtime surfaces", () => {
    const pipeline = runSimulationSystemDraftPlanningPipeline(
      readyCapabilities({ storeStatus: "not_ready" }),
      {
        fixtureKeys: ["pipeline_table_extraction"],
        targetLevel: "basic_ready"
      }
    );

    const viewModel = viewModelForSimulationSystemDraftPlanningPipeline(pipeline);

    expect(viewModel.primaryAction).toBe("inspect_blockers");
    expect(viewModel.blockedSurfaceCount).toBe(1);
    expect(viewModel.messages).toEqual(["simulation store is not_ready"]);
    expect(viewModel.surfaces).toContainEqual(expect.objectContaining({
      blocked: true,
      label: "store",
      status: "not_ready",
      surface: "store"
    }));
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
