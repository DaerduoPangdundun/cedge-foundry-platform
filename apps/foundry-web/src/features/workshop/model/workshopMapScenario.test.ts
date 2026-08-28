import { describe, expect, it, vi } from "vitest";
import type { PlatformSavedObjectSetResponse } from "#shared/objects";
import type { SimulationScenarioResponse } from "#shared/simulation";
import { loadWorkshopMapScenarioRuntime } from "./workshopMapScenario";

describe("Workshop Map Scenario runtime", () => {
  it("drains the saved ObjectSet and exposes a stable regeneration version", async () => {
    const loadObjectSetPage = vi.fn()
      .mockResolvedValueOnce(objectSetPage(["vessel-1"], "next", "m1"))
      .mockResolvedValueOnce(objectSetPage(["vessel-2"], undefined, "m1"));
    const runtime = await loadWorkshopMapScenarioRuntime(
      "project-1",
      "scenario-1",
      undefined,
      {
        loadScenario: vi.fn().mockResolvedValue(scenarioResponse()),
        loadObjectSetPage
      }
    );
    expect(runtime.filter).toEqual({
      objectTypeId: "Vessel",
      objectIds: ["vessel-1", "vessel-2"]
    });
    expect(runtime.version).toBe("2026-07-25T10:00:00.000Z:m1");
    expect(loadObjectSetPage).toHaveBeenNthCalledWith(
      2,
      "project-1",
      "set-1",
      "next",
      undefined
    );
  });

  it("fails closed when the Scenario has no saved ObjectSet", async () => {
    const response = scenarioResponse();
    delete response.scenario.savedObjectSetId;
    await expect(loadWorkshopMapScenarioRuntime(
      "project-1",
      "scenario-1",
      undefined,
      {
        loadScenario: vi.fn().mockResolvedValue(response),
        loadObjectSetPage: vi.fn()
      }
    )).rejects.toThrow("no saved ObjectSet");
  });

  it("rejects cross-project Scenarios", async () => {
    const response = scenarioResponse();
    response.scenario.projectId = "project-2";
    await expect(loadWorkshopMapScenarioRuntime(
      "project-1",
      "scenario-1",
      undefined,
      {
        loadScenario: vi.fn().mockResolvedValue(response),
        loadObjectSetPage: vi.fn()
      }
    )).rejects.toThrow("outside this Workshop project");
  });
});

function scenarioResponse(savedObjectSetId = "set-1"): SimulationScenarioResponse {
  return {
    ok: true,
    kind: "simulation_scenario",
    generatedAt: "2026-07-25T10:00:00.000Z",
    scenario: {
      scenarioId: "scenario-1",
      name: "Harbor disruption",
      profile: "custom",
      status: "active",
      savedObjectSetId,
      allowedActionTypeIds: [],
      parameters: {},
      isolation: {
        mode: "detached",
        externalWrites: "proposal_only",
        snapshotPolicy: "object_set_snapshot"
      },
      projectId: "project-1",
      createdAt: "2026-07-25T09:00:00.000Z",
      updatedAt: "2026-07-25T10:00:00.000Z"
    }
  };
}

function objectSetPage(
  objectIds: string[],
  nextObjectIdsCursor: string | undefined,
  membershipVersion: string
): PlatformSavedObjectSetResponse {
  return {
    ok: true,
    kind: "saved_object_set",
    generatedAt: "2026-07-25T10:00:00.000Z",
    objectSet: {
      objectSetId: "set-1",
      sourceObjectSetId: "source-1",
      name: "Scenario vessels",
      query: { objectTypeId: "Vessel" },
      objectTypeId: "Vessel",
      total: objectIds.length,
      objectIds,
      membershipVersion,
      savedAt: "2026-07-25T09:00:00.000Z",
      updatedAt: "2026-07-25T10:00:00.000Z",
      ...(nextObjectIdsCursor ? { nextObjectIdsCursor } : {})
    },
    records: []
  };
}
