import { describe, expect, it } from "vitest";
import { createI18n } from "../../../i18n";
import {
  clampPipelineDeployPanelWidth,
  pipelineDeployDefaultSingleOutputSyncIds,
  pipelineDeployJoinPlanItems,
  pipelineDeployNextSelectedSyncIdsForOutputToggle,
  pipelineDeployOutputGroups,
  pipelineDeployReportPlanItems,
  pipelineDeployReportOutputNodes,
  pipelineDeployRunningOutputCount,
  pipelineDeploySelectedOutputNodes,
  pipelineDeployUnionPlanItems
} from "./PipelineDeployPanel";
import {
  formatPipelineDeploymentDuration,
  formatPipelineDeploymentRecordedDuration,
  formatPipelineDeploymentTimestamp,
  pipelineDeployScopeSummary,
  pipelineDeploymentScopeSummary
} from "./pipelineDeploymentPresentation";
import type { PipelineNode } from "../core/pipelineTypes";

describe("PipelineDeployPanel formatting", () => {
  it("keeps the resizable deploy panel within safe canvas bounds", () => {
    expect(clampPipelineDeployPanelWidth(200, 1_600)).toBe(360);
    expect(clampPipelineDeployPanelWidth(470, 1_600)).toBe(470);
    expect(clampPipelineDeployPanelWidth(900, 1_600)).toBe(520);
    expect(clampPipelineDeployPanelWidth(500, 820)).toBe(400);
  });

  it("formats deployment runtime from actual run metadata", () => {
    const i18n = createI18n("en-US");

    expect(formatPipelineDeploymentDuration(145_000, i18n)).toBe("2m 25s");
    expect(formatPipelineDeploymentDuration(250, i18n)).toBe("<1s");
    expect(formatPipelineDeploymentTimestamp("2026-06-28T12:29:00.000Z", i18n)).toContain("2026");
  });

  it("does not invent a deployment duration when run start metadata is missing", () => {
    const i18n = createI18n("en-US");

    expect(formatPipelineDeploymentRecordedDuration(0, false, i18n)).toBe("Time unavailable");
    expect(formatPipelineDeploymentRecordedDuration(145_000, false, i18n)).toBe("2m 25s");
  });

  it("uses an explicit unavailable label when no deployment timestamp exists", () => {
    const i18n = createI18n("zh-CN");

    expect(formatPipelineDeploymentTimestamp(null, i18n)).toBe("时间不可用");
  });

  it("describes whether deployment is scoped to all outputs or selected jobs", () => {
    const i18n = createI18n("en-US");

    expect(pipelineDeployScopeSummary({
      i18n,
      outputCount: 8,
      selectedOutputCount: 8,
      singleJobsSelected: false
    })).toBe("8 outputs selected");
    expect(pipelineDeployScopeSummary({
      i18n,
      outputCount: 8,
      selectedOutputCount: 1,
      singleJobsSelected: true
    })).toBe("1 selected output");
  });

  it("summarizes deployed joins beside outputs and syncs", () => {
    const i18n = createI18n("en-US");

    expect(pipelineDeploymentScopeSummary({
      mode: "selectedOutputs",
      joinCount: 2,
      joinIds: ["join-a", "join-b"],
      outputCount: 1,
      outputIds: ["output-a"],
      syncCount: 1,
      syncIds: ["sync-a"]
    }, i18n)).toBe("Selected outputs: 1, syncs: 1, joins: 2");
  });

  it("surfaces union transforms in the deployment scope summary", () => {
    const i18n = createI18n("en-US");

    expect(pipelineDeploymentScopeSummary({
      mode: "allOutputs",
      joinCount: 0,
      joinIds: [],
      unionCount: 2,
      unionIds: ["union-a", "union-b"],
      outputCount: 0,
      outputIds: [],
      syncCount: 0,
      syncIds: []
    }, i18n)).toBe("All outputs: 0, syncs: 0, joins: 0, unions: 2");
  });

  it("uses the scoped output count while a selected deployment is running", () => {
    expect(pipelineDeployRunningOutputCount({
      mode: "selectedOutputs",
      joinCount: 1,
      joinIds: ["join-a"],
      outputCount: 1,
      outputIds: ["output:documents"],
      syncCount: 1,
      syncIds: ["sync-documents"]
    }, 8)).toBe(1);
    expect(pipelineDeployRunningOutputCount(undefined, 8)).toBe(8);
  });

  it("describes running deployment work without inventing per-task progress", () => {
    const i18n = createI18n("en-US");

    expect(i18n.t("pipeline.deployPanel.runningTaskOf", { total: i18n.number(8) })).toBe("Building 8 outputs");
    expect(i18n.t("pipeline.deployPanel.buildingOutputs", {
      built: i18n.number(8),
      total: i18n.number(8)
    })).toBe("Building selected outputs (8)");
  });

  it("derives selected sync ids when deploy output checkboxes change", () => {
    const documents = outputNode("output:documents", "sync-documents");
    const cad = outputNode("output:cad", "sync-cad");
    const defaultSyncIds = pipelineDeployDefaultSingleOutputSyncIds(documents, [documents, cad]);

    expect(defaultSyncIds).toEqual(["sync-documents"]);
    expect(pipelineDeployNextSelectedSyncIdsForOutputToggle({
      defaultSingleOutputSyncIds: defaultSyncIds,
      node: cad,
      selectedSyncIds: ["sync-documents"]
    })).toEqual(["sync-documents", "sync-cad"]);
    expect(pipelineDeployNextSelectedSyncIdsForOutputToggle({
      defaultSingleOutputSyncIds: defaultSyncIds,
      node: documents,
      selectedSyncIds: ["sync-documents"]
    })).toEqual(["sync-documents"]);
  });

  it("lists selected output nodes for the deployment changes review", () => {
    const documents = outputNode("output:documents", "sync-documents");
    const cad = outputNode("output:cad", "sync-cad");

    expect(pipelineDeploySelectedOutputNodes([documents, cad], ["sync-cad"]).map((node) => node.id))
      .toEqual(["output:cad"]);
    expect(pipelineDeploySelectedOutputNodes([documents, cad], []).map((node) => node.id))
      .toEqual(["output:documents", "output:cad"]);
  });

  it("separates configured job groups from independent outputs in deployment settings", () => {
    const documents = outputNode("output:documents", "sync-documents");
    const cad = outputNode("output:cad", "sync-cad");

    const presentation = pipelineDeployOutputGroups([documents, cad], {
      mode: "batch",
      computeProfile: "small",
      profileManagement: "fixed",
      nativeAcceleration: false,
      jobGroups: [{
        id: "group-documents",
        name: "Documents",
        outputIds: ["output:documents"],
        computeProfile: "medium"
      }]
    });

    expect(presentation.groups).toHaveLength(1);
    expect(presentation.groups[0]?.definition.name).toBe("Documents");
    expect(presentation.groups[0]?.outputNodes.map((node) => node.id)).toEqual(["output:documents"]);
    expect(presentation.singleOutputNodes.map((node) => node.id)).toEqual(["output:cad"]);
  });

  it("uses persisted deployment scope output ids for the build report list", () => {
    const documents = outputNode("output:documents", "sync-documents");
    const cad = outputNode("output:cad", "sync-cad");

    expect(pipelineDeployReportOutputNodes([documents, cad], [], {
      mode: "selectedOutputs",
      joinCount: 0,
      joinIds: [],
      outputCount: 1,
      outputIds: ["output:cad"],
      syncCount: 1,
      syncIds: ["sync-cad"]
    }).map((node) => node.id)).toEqual(["output:cad"]);
  });

  it("lists scoped joins beside outputs in deployment review plans", () => {
    const documents = outputNode("output:documents", "sync-documents");
    const cad = outputNode("output:cad", "sync-cad");
    const join = joinNode("join:documents-cad", "Documents + CAD");

    expect(pipelineDeployReportPlanItems({
      joinNodes: [join],
      outputNodes: [documents, cad],
      scope: {
        mode: "selectedOutputs",
        joinCount: 1,
        joinIds: ["join:documents-cad"],
        outputCount: 1,
        outputIds: ["output:cad"],
        syncCount: 1,
        syncIds: ["sync-cad"]
      },
      selectedSyncIds: []
    })).toEqual([
      { id: "output:cad", kind: "output", label: "output:cad" },
      { id: "join:documents-cad", kind: "join", label: "Documents + CAD" }
    ]);
  });

  it("falls back to join ids when an older deployment scope references a missing join node", () => {
    expect(pipelineDeployJoinPlanItems([], ["join:old"])).toEqual([
      { id: "join:old", kind: "join", label: "join:old" }
    ]);
  });

  it("lists union transforms in deployment plans", () => {
    const union = unionNode("union:orders", "Orders union");
    expect(pipelineDeployUnionPlanItems([union], [union.id])).toEqual([
      { id: "union:orders", kind: "union", label: "Orders union" }
    ]);
    expect(pipelineDeployReportPlanItems({
      joinNodes: [],
      unionNodes: [union],
      outputNodes: [],
      scope: {
        mode: "allOutputs",
        unionCount: 1,
        unionIds: [union.id],
        outputCount: 0,
        outputIds: [],
        syncCount: 0,
        syncIds: []
      },
      selectedSyncIds: []
    })).toEqual([{ id: union.id, kind: "union", label: "Orders union" }]);
  });
});

function outputNode(id: string, syncId: string): PipelineNode {
  return {
    id,
    kind: "output",
    label: id,
    subtitle: "1 sync contract",
    status: "ready",
    target: `platform://pipeline/${id}`,
    x: 0,
    y: 0,
    payload: {
      target: `platform://pipeline/${id}`,
      syncs: [{ id: syncId, sourceId: "source" }]
    },
    provenance: {
      confidence: "declared",
      sourceContract: "test"
    }
  } as PipelineNode;
}

function joinNode(id: string, label: string): PipelineNode {
  return {
    id,
    kind: "join",
    label,
    subtitle: "Join transform",
    status: "ready",
    x: 0,
    y: 0,
    payload: {
      join: {
        id,
        label,
        joinType: "left",
        leftKey: "object_id",
        leftNodeId: "output:documents",
        rightKey: "object_id",
        rightNodeId: "output:cad",
        x: 0,
        y: 0
      }
    },
    provenance: {
      confidence: "derived",
      sourceContract: "test"
    }
  } as PipelineNode;
}

function unionNode(id: string, label: string): PipelineNode {
  return {
    id,
    kind: "union",
    label,
    subtitle: "Union transform",
    status: "ready",
    x: 0,
    y: 0,
    payload: { union: { id, label, inputNodeIds: ["left", "right"] } },
    provenance: {
      confidence: "declared",
      sourceContract: "test"
    }
  } as PipelineNode;
}
