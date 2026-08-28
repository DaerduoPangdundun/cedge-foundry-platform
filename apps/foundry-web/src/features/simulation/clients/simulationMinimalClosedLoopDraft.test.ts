import { describe, expect, it } from "vitest";
import {
  buildSimulationMinimalClosedLoopPreviewReportFromDraft,
  buildSimulationMinimalClosedLoopRequestFromDraft
} from "./simulationMinimalClosedLoopDraft";

describe("simulationMinimalClosedLoopDraft", () => {
  it("builds a minimal closed-loop request from a domain-neutral draft", () => {
    const request = buildSimulationMinimalClosedLoopRequestFromDraft({
      evidence: {
        events: {
          eventType: "object.changed",
          limit: 25
        },
        metrics: {
          metricKey: "object.count",
          scopeType: "object_type"
        },
        proposalEvidence: {
          objectTypeId: "generic_object"
        },
        rollup: {
          aggregation: "sum",
          bucketSizeTicks: 1,
          metricKey: "object.count"
        },
        spatial: {
          query: { objectTypeId: "generic_object" },
          regionId: "region-one"
        },
        state: {
          objectTypeId: "generic_object"
        }
      },
      events: [{
        eventType: "object.changed",
        payload: { changed: true }
      }],
      metrics: [{
        metricKey: "object.count",
        metricValue: 2
      }],
      scenario: {
        name: "Draft scenario",
        scenarioId: "scenario-draft"
      },
      statePatches: [{
        objectId: "object-one",
        objectTypeId: "generic_object",
        state: { count: 2 }
      }],
      tick: {
        actor: "tester",
        tickIndex: 1
      },
      workerQuery: {
        jobs: { limit: 10 },
        tickResults: {}
      },
      workerWrite: {
        enqueue: {
          jobId: "job-one",
          rulePackId: "rule-pack-one"
        }
      }
    });

    expect(request.scenario.scenarioId).toBe("scenario-draft");
    expect(request.tick).toMatchObject({
      actor: "tester",
      tickIndex: 1
    });
    expect(request.tick.events?.[0]?.eventType).toBe("object.changed");
    expect(request.tick.metrics?.[0]?.metricKey).toBe("object.count");
    expect(request.tick.statePatches?.[0]?.objectTypeId).toBe("generic_object");
    expect(request.eventQuery).toEqual({ eventType: "object.changed", limit: 25 });
    expect(request.metricQuery).toEqual({ metricKey: "object.count", scopeType: "object_type" });
    expect(request.rollupQuery?.metricKey).toBe("object.count");
    expect(request.spatialQuery?.regionId).toBe("region-one");
    expect(request.proposalEvidenceQuery).toEqual({ objectTypeId: "generic_object" });
    expect(request.workerQuery?.jobs).toEqual({ limit: 10 });
    expect(request.workerWrite?.enqueue?.jobId).toBe("job-one");
  });

  it("builds a preview report from a draft without mutating anything", () => {
    const report = buildSimulationMinimalClosedLoopPreviewReportFromDraft({
      evidence: {
        spatial: {
          regionId: " "
        }
      },
      scenario: {
        name: " "
      }
    });

    expect(report.stage).toBe("preview");
    expect(report.status).toBe("blocked");
    expect(report.canMutate).toBe(false);
    expect(report.preview.requestIssues).toEqual([
      "simulation scenario name is required",
      "simulation spatial regionId is required"
    ]);
    expect(report.surfaces.filter((surface) => surface.required).map((surface) => surface.surface)).toEqual([
      "runtime",
      "store",
      "spatial"
    ]);
  });

  it("uses an empty tick request when a draft only contains a scenario", () => {
    const request = buildSimulationMinimalClosedLoopRequestFromDraft({
      scenario: {
        name: "Only scenario"
      }
    });

    expect(request.tick).toEqual({});
    expect(request.eventQuery).toBeUndefined();
    expect(request.workerQuery).toBeUndefined();
  });
});
