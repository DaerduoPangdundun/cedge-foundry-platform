import { afterEach, describe, expect, it, vi } from "vitest";
import { createProjectScopedSimulationUrl } from "./simulationClientUrl";
import {
  buildSimulationSystemDraftFixtureClosedLoopResponseBodies,
  runSimulationSystemDraftFixtureClosedLoop,
  simulationSystemDraftFixtureKeys
} from ".";

describe("simulationSystemDraftFixtureHarness", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("runs every system draft fixture through the minimal closed loop", async () => {
    for (const key of simulationSystemDraftFixtureKeys()) {
      const responseBodies = buildSimulationSystemDraftFixtureClosedLoopResponseBodies(key);
      const fetchMock = vi.fn(async () => jsonResponse(responseBodies.shift()));
      vi.stubGlobal("fetch", fetchMock);

      const run = await runSimulationSystemDraftFixtureClosedLoop(key, {
        scopedSimulationUrl: createProjectScopedSimulationUrl("project-one")
      });

      expect(run.settled.run.stopReason).toBe("completed");
      expect(run.settled.viewModel.status).toBe("completed");
      expect(run.summary).toMatchObject({
        mutatingStepCount: expectedMutatingStepCount(run.draft),
        readinessBlockerCount: 0,
        readinessWarningCount: 0,
        requestIssueCount: 0,
        scenarioId: run.draft.scenario.scenarioId,
        tickIndex: run.draft.tick?.tickIndex ?? 1
      });
      expect(run.summary?.eventCount).toBe(run.draft.events?.length ?? 0);
      expect(run.summary?.metricCount).toBe(run.draft.metrics?.length ?? 0);
      expect(run.summary?.objectStateCount).toBe(run.draft.statePatches?.length ?? 0);
      expect(responseBodies).toEqual([]);
      expect(fetchMock).toHaveBeenCalledTimes((run.summary?.planStepCount ?? 0) + 1);
    }
  });

  it("keeps derived evidence visible in closed-loop summaries", async () => {
    const responseBodies = buildSimulationSystemDraftFixtureClosedLoopResponseBodies("city_block");
    vi.stubGlobal("fetch", vi.fn(async () => jsonResponse(responseBodies.shift())));

    const run = await runSimulationSystemDraftFixtureClosedLoop("city_block", {
      scopedSimulationUrl: createProjectScopedSimulationUrl("project-one")
    });

    expect(run.summary).toMatchObject({
      rollupPointCount: 1,
      spatialMemberCount: 1
    });
    expect(run.settled.viewModel.timeline.map((item) => item.executionKind)).toEqual(["readiness", "run"]);
  });

  it("keeps worker and proposal evidence visible for table extraction fixtures", async () => {
    const responseBodies = buildSimulationSystemDraftFixtureClosedLoopResponseBodies("pipeline_table_extraction");
    vi.stubGlobal("fetch", vi.fn(async () => jsonResponse(responseBodies.shift())));

    const run = await runSimulationSystemDraftFixtureClosedLoop("pipeline_table_extraction", {
      scopedSimulationUrl: createProjectScopedSimulationUrl("project-one")
    });

    expect(run.summary).toMatchObject({
      mutatingStepCount: 6,
      proposalEvidenceRefCount: 4,
      workerJobCount: 1,
      workerResultCount: 1
    });
  });
});

function expectedMutatingStepCount(
  draft: Awaited<ReturnType<typeof runSimulationSystemDraftFixtureClosedLoop>>["draft"]
): number {
  return 3
    + (draft.workerWrite?.enqueue ? 1 : 0)
    + (draft.workerWrite?.claim ? 1 : 0)
    + (draft.workerWrite?.callback ? 1 : 0);
}

function jsonResponse(body: unknown): Response {
  if (!body) throw new Error("Missing fixture response body");
  return {
    ok: true,
    headers: new Headers({ "content-type": "application/json" }),
    json: async () => body
  } as Response;
}
