import { afterEach, describe, expect, it, vi } from "vitest";
import { createProjectScopedSimulationUrl } from "./simulationClientUrl";
import { loadSimulationShadowComparison, simulationShadowComparisonPath } from "./simulationShadowComparisonClient";

describe("simulationShadowComparisonClient", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("posts a project-scoped candidate/baseline comparison", async () => {
    const fetchMock = vi.fn(async () => ({ ok: true, headers: new Headers({ "content-type": "application/json" }), json: async () => ({ ok: true, kind: "simulation_shadow_comparison", generatedAt: "2026-07-22T00:00:00.000Z", runId: "candidate", baselineRunId: "baseline", comparisonMode: "scenario_delta", snapshotId: "snapshot-one", profileBinding: { profileId: "maritime.port_call_decision/v1", profileVersion: "1", inputSchemaVersion: "1", executionMode: "inline", rulePack: { id: "maritime", version: "1" }, parametersHash: "sha256:params" }, metrics: [] }) }));
    vi.stubGlobal("fetch", fetchMock);
    const result = await loadSimulationShadowComparison(createProjectScopedSimulationUrl("project-one"), "candidate", { baselineRunId: "baseline", comparisonMode: "scenario_delta", metricKeys: ["maritime.port_call.predicted_wait_minutes"] });
    expect(result.baselineRunId).toBe("baseline");
    expect(simulationShadowComparisonPath("run one")).toBe("/api/simulation-runs/run%20one/shadow-compare");
    expect(fetchMock).toHaveBeenCalledWith("/api/v1/simulation-runs/candidate/shadow-compare?projectId=project-one", expect.objectContaining({ method: "POST", credentials: "same-origin" }));
  });
});
