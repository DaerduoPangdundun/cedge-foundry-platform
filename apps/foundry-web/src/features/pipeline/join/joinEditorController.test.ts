import { describe, expect, it } from "vitest";
import type { PipelinePreviewResponse } from "#shared/pipeline";
import type { I18nApi } from "../../../i18n";
import type { JoinConfig } from "../core/pipelineTypes";
import { joinEditorVisibleColumns } from "./JoinEditor";
import { createJoinEditorController } from "./joinEditorController";

const i18n = {
  t: (key: string) => key
} as I18nApi;

function joinConfig(overrides: Partial<JoinConfig> = {}): JoinConfig {
  return {
    label: "Join",
    leftNodeId: "left",
    rightNodeId: "right",
    joinType: "left",
    leftKey: "id",
    rightKey: "id",
    ...overrides
  };
}

function joinPreview(): PipelinePreviewResponse {
  return {
    ok: true,
    kind: "pipeline_preview",
    generatedAt: "2026-06-29T00:00:00.000Z",
    nodeKind: "join",
    title: "Join preview",
    datasetName: "joined",
    columns: [],
    rows: [],
    rowCount: 0,
    masked: false,
    inputs: {
      left: {
        sourceId: "left",
        columns: [
          { key: "id", label: "ID", type: "String" },
          { key: "name", label: "Name", type: "String" }
        ]
      },
      right: {
        sourceId: "right",
        columns: [
          { key: "id", label: "ID", type: "String" },
          { key: "status", label: "Lifecycle status", type: "String" }
        ]
      }
    },
    provenance: {
      provider: "derived_join_preview",
      actionable: true,
      actionability: "actionable_snapshot",
      sourceIds: ["left", "right"],
      syncIds: [],
      security: { markings: [] },
      diagnostics: []
    }
  };
}

describe("joinEditorController", () => {
  it("filters visible join columns by schema metadata", () => {
    const columns = [
      { key: "Number", label: "Number", type: "CHAR" },
      { key: "LifecycleState", label: "Lifecycle state", type: "TEXT", origin: "Windchill" }
    ];

    expect(joinEditorVisibleColumns(columns, "life").map((column) => column.key)).toEqual(["LifecycleState"]);
    expect(joinEditorVisibleColumns(columns, "windchill").map((column) => column.key)).toEqual(["LifecycleState"]);
    expect(joinEditorVisibleColumns(columns, "").map((column) => column.key)).toEqual(["Number", "LifecycleState"]);
  });

  it("removes conflicting right output columns through a real update", () => {
    const updates: Partial<JoinConfig>[] = [];
    const controller = createJoinEditorController({
      config: joinConfig({ rightSelectedColumnKeys: ["id", "status"] }),
      i18n,
      preview: joinPreview(),
      onUpdate: (patch) => updates.push(patch)
    });

    controller.deselectConflictingRight();

    expect(updates).toEqual([{ rightSelectedColumnKeys: ["status"] }]);
  });

  it("keeps prefixed right columns selected when applying the suggested key", () => {
    const updates: Partial<JoinConfig>[] = [];
    const controller = createJoinEditorController({
      config: joinConfig({ leftKey: "auto", rightKey: "auto", rightPrefix: "right_" }),
      i18n,
      preview: joinPreview(),
      onUpdate: (patch) => updates.push(patch)
    });

    expect(controller.selectedRightKeys).toEqual(["id", "status"]);

    controller.applySuggestion();

    expect(updates).toEqual([{
      leftKey: "id",
      rightKey: "id",
      rightSelectedColumnKeys: ["id", "status"]
    }]);
  });
});
