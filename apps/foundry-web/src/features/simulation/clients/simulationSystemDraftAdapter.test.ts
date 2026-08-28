import { describe, expect, it } from "vitest";
import {
  buildSimulationMinimalClosedLoopDraftFromSystemDraft,
  buildSimulationMinimalClosedLoopPreviewReportFromSystemDraft,
  simulationSystemDraftIssues,
  simulationSystemDraftProvenance
} from "./simulationSystemDraftAdapter";

describe("simulationSystemDraftAdapter", () => {
  it("maps a system draft into a domain-neutral minimal closed-loop draft", () => {
    const draft = buildSimulationMinimalClosedLoopDraftFromSystemDraft({
      evidence: {
        events: {
          eventType: "table.row.changed"
        },
        state: {
          objectTypeId: "table_row"
        }
      },
      events: [{
        eventType: "table.imported",
        payload: {
          source: "pipeline"
        }
      }],
      metrics: [{
        metricKey: "row.count",
        metricValue: 42,
        scopeType: "object_type"
      }],
      objects: [{
        eventPayload: {
          columnCount: 8
        },
        eventType: "table.row.changed",
        metrics: [{
          metricKey: "row.quality",
          metricValue: 0.98,
          scopeId: "row-one",
          scopeType: "object"
        }],
        objectId: "row-one",
        objectTypeId: "table_row",
        state: {
          status: "normalized"
        }
      }],
      run: {
        clockMode: "manual",
        runId: "run-system-draft"
      },
      scenario: {
        name: "Extract table draft",
        parameters: {
          confidenceThreshold: 0.9
        },
        scenarioId: "scenario-system-draft"
      },
      source: {
        draftId: "draft-one",
        label: "Extract table",
        revision: "r2",
        systemId: "pipeline_builder"
      },
      tick: {
        actor: "adapter-test",
        tickIndex: 1
      },
      workerWrite: {
        enqueue: {
          jobId: "job-system-draft",
          rulePackId: "system-draft-worker"
        }
      }
    });

    expect(draft.scenario).toMatchObject({
      name: "Extract table draft",
      profile: "custom",
      scenarioId: "scenario-system-draft"
    });
    expect(draft.scenario.parameters?.simulationSystemDraft).toEqual({
      draftId: "draft-one",
      label: "Extract table",
      revision: "r2",
      systemId: "pipeline_builder"
    });
    expect(draft.run?.parameters?.simulationSystemDraft).toMatchObject({
      draftId: "draft-one",
      systemId: "pipeline_builder"
    });
    expect(draft.events?.map((event) => event.eventType)).toEqual([
      "table.imported",
      "table.row.changed"
    ]);
    expect(draft.events?.[0]?.payload?.simulationSystemDraft).toMatchObject({
      draftId: "draft-one",
      systemId: "pipeline_builder"
    });
    expect(draft.metrics?.map((metric) => metric.metricKey)).toEqual([
      "row.count",
      "row.quality"
    ]);
    expect(draft.statePatches?.[0]).toMatchObject({
      objectId: "row-one",
      objectTypeId: "table_row",
      state: {
        simulationSystemDraft: {
          draftId: "draft-one",
          systemId: "pipeline_builder"
        },
        status: "normalized"
      }
    });
    expect(draft.evidence?.state?.objectTypeId).toBe("table_row");
    expect(draft.workerWrite?.enqueue?.jobId).toBe("job-system-draft");
  });

  it("can omit provenance when callers need a clean simulation payload", () => {
    const draft = buildSimulationMinimalClosedLoopDraftFromSystemDraft({
      objects: [{
        objectId: "object-one",
        objectTypeId: "generic_object",
        state: {
          value: 1
        }
      }],
      source: {
        draftId: "clean-draft",
        systemId: "external_system"
      }
    }, {
      includeProvenance: false
    });

    expect(draft.scenario.parameters).toEqual({});
    expect(draft.run?.parameters).toEqual({});
    expect(draft.statePatches?.[0]?.state).toEqual({ value: 1 });
  });

  it("reports adapter issues separately from minimal closed-loop request issues", () => {
    const issues = simulationSystemDraftIssues({
      events: [{
        eventType: " "
      }],
      metrics: [{
        metricKey: "",
        metricValue: Number.NaN
      }],
      objects: [{
        metrics: [{
          metricKey: "object.metric",
          metricValue: Number.POSITIVE_INFINITY
        }],
        objectId: "",
        objectTypeId: " "
      }],
      source: {
        draftId: " ",
        systemId: ""
      }
    });

    expect(issues).toEqual([
      "simulation system draft source systemId is required",
      "simulation system draft source draftId is required",
      "simulation system draft object 0 objectId is required",
      "simulation system draft object 0 objectTypeId is required",
      "simulation system draft event 0 eventType is required",
      "simulation system draft metric 0 metricKey is required",
      "simulation system draft metric 0 metricValue must be finite",
      "simulation system draft metric 1 metricValue must be finite"
    ]);
  });

  it("builds preview reports from system drafts without runtime work", () => {
    const report = buildSimulationMinimalClosedLoopPreviewReportFromSystemDraft({
      evidence: {
        spatial: {
          regionId: " "
        }
      },
      source: {
        draftId: "preview-draft",
        systemId: "scenario_planner"
      }
    });

    expect(report.stage).toBe("preview");
    expect(report.status).toBe("blocked");
    expect(report.preview.requestIssues).toEqual([
      "simulation spatial regionId is required"
    ]);
    expect(report.preview.mutatingStepCount).toBe(3);
  });

  it("keeps provenance compact and deterministic", () => {
    expect(simulationSystemDraftProvenance({
      draftId: "draft-two",
      ownerId: "owner-one",
      systemId: "planner"
    })).toEqual({
      draftId: "draft-two",
      ownerId: "owner-one",
      systemId: "planner"
    });
  });
});
