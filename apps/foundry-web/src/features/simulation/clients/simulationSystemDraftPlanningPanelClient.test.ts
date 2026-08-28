import { afterEach, describe, expect, it, vi } from "vitest";
import {
  buildSimulationSystemDraftPlanningPanelData,
  loadSimulationSystemDraftPlanningPanelData
} from "./simulationSystemDraftPlanningPanelClient";
import { snapshotSimulationSystemDraftPlanning } from "./simulationSystemDraftPlanningSnapshot";
import { planSimulationSystemDraftProfiles } from "./simulationSystemDraftPlanningOrchestrator";
import { readySimulationCapabilities } from "./simulationSystemDraftTestCapabilities";

describe("simulationSystemDraftPlanningPanelClient", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("builds read-only panel data from supplied capabilities", () => {
    const capabilities = readySimulationCapabilities();

    const result = buildSimulationSystemDraftPlanningPanelData(capabilities, {
      fixtureKeys: ["pipeline_table_extraction"],
      targetLevel: "basic_ready"
    });

    expect(result.generatedAt).toBe(capabilities.generatedAt);
    expect(result.pipeline.status).toBe("ready");
    expect(result.viewModel.primaryAction).toBe("start_basic_loop");
    expect(result.viewModel.fixtureCount).toBe(1);
  });

  it("loads capabilities before building panel data", async () => {
    const fetchMock = vi.fn(async () => ({
      headers: new Headers({ "content-type": "application/json" }),
      json: async () => readySimulationCapabilities(),
      ok: true
    }));
    vi.stubGlobal("fetch", fetchMock);

    const result = await loadSimulationSystemDraftPlanningPanelData({
      fixtureKeys: ["pipeline_table_extraction"],
      targetLevel: "basic_ready"
    });

    expect(fetchMock).toHaveBeenCalledWith(
      "/api/v1/simulations/capabilities",
      expect.objectContaining({ credentials: "same-origin" })
    );
    expect(result.viewModel.status).toBe("ready");
  });

  it("carries snapshot regression into panel view model data", () => {
    const previousSnapshot = snapshotSimulationSystemDraftPlanning(
      planSimulationSystemDraftProfiles({
        fixtureKeys: ["pipeline_table_extraction"],
        targetLevel: "basic_ready"
      })
    );

    const result = buildSimulationSystemDraftPlanningPanelData(readySimulationCapabilities(), {
      baselineSource: "snapshot",
      fixtureKeys: ["pipeline_table_extraction", "city_block"],
      previousSnapshot,
      targetLevel: "basic_ready"
    });

    expect(result.baseline).toEqual({ source: "snapshot" });
    expect(result.pipeline.policy).toMatchObject({ allowMerge: true, status: "warn" });
    expect(result.viewModel.primaryAction).toBe("review_changes");
    expect(result.viewModel.diffChangeCount).toBeGreaterThan(0);
  });
});
