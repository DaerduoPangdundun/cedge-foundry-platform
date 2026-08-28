import { describe, expect, it } from "vitest";
import type { PipelinePreviewResponse } from "#shared/pipeline";
import {
  pipelinePreviewRequestForActiveNode,
  repairedJoinConfigForPreview
} from "./usePipelinePreviewController";
import type { JoinConfig, PipelineNode } from "../core/pipelineTypes";

function joinConfig(overrides: Partial<JoinConfig> = {}): JoinConfig {
  return {
    label: "Join orders",
    leftNodeId: "left",
    rightNodeId: "right",
    joinType: "left",
    leftKey: "missing_left",
    rightKey: "right_id",
    ...overrides
  };
}

function preview(): PipelinePreviewResponse {
  return {
    ok: true,
    kind: "pipeline_preview",
    generatedAt: "2026-06-03T00:00:00.000Z",
    nodeKind: "join",
    title: "Join preview",
    datasetName: "Orders joined",
    columns: [],
    rows: [],
    rowCount: 0,
    masked: false,
    inputs: {
      left: {
        sourceId: "left",
        columns: [
          { key: "left_id", label: "Left ID", type: "String" },
          { key: "left_name", label: "Left name", type: "String" }
        ]
      },
      right: {
        sourceId: "right",
        columns: [
          { key: "right_id", label: "Right ID", type: "String" }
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

describe("usePipelinePreviewController", () => {
  it("repairs join keys that are no longer present in the preview inputs", () => {
    expect(repairedJoinConfigForPreview(joinConfig(), preview())).toMatchObject({
      leftKey: "left_id",
      rightKey: "right_id"
    });
  });

  it("keeps auto and valid join keys unchanged", () => {
    const config = joinConfig({
      leftKey: "auto",
      rightKey: "right_id"
    });

    expect(repairedJoinConfigForPreview(config, preview())).toBe(config);
  });

  it("applies the selected sync sampling strategy to the preview request contract", () => {
    expect(pipelinePreviewRequestForActiveNode(syncNode(), {
      "sync-parts": "profiledRows"
    })).toEqual({
      nodeKind: "sync",
      syncId: "sync-parts",
      limit: 12,
      samplingStrategy: "profiledRows",
      syncReadMode: "snapshot"
    });
  });

  it("applies the selected sync read mode to the preview request contract", () => {
    expect(pipelinePreviewRequestForActiveNode(syncNode(), {}, {
      "sync-parts": "incremental"
    })).toEqual({
      nodeKind: "sync",
      syncId: "sync-parts",
      limit: 8,
      samplingStrategy: "none",
      syncReadMode: "incremental"
    });
  });

  it("uses the default sampling contract when a sync has no menu override", () => {
    expect(pipelinePreviewRequestForActiveNode(syncNode(), {})).toEqual({
      nodeKind: "sync",
      syncId: "sync-parts",
      limit: 8,
      samplingStrategy: "none",
      syncReadMode: "snapshot"
    });
  });
});

function syncNode(): PipelineNode {
  return {
    id: "sync:sync-parts",
    kind: "sync",
    label: "Parts sync",
    subtitle: "Windchill",
    status: "ready",
    x: 10,
    y: 10,
    sourceId: "source-windchill",
    syncId: "sync-parts",
    payload: {
      id: "sync-parts",
      sourceId: "source-windchill",
      name: "Parts sync",
      target: "windchill_parts",
      mode: "incremental",
      schedule: "manual",
      status: "ready",
      description: "Parts sync",
      tools: [],
      blockers: []
    },
    previewRequest: {
      nodeKind: "sync",
      syncId: "sync-parts",
      limit: 8
    },
    provenance: {
      sourceContract: "data_connection",
      confidence: "declared"
    }
  };
}
