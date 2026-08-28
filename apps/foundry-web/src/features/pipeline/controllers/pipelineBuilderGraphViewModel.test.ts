import { describe, expect, it, vi } from "vitest";
import type { PipelineNode } from "../core/pipelineTypes";
import { buildPipelineBuilderGraphContentProps } from "./pipelineBuilderGraphViewModel";
import type { PipelineBuilderRuntimeViewModelArgs } from "./pipelineBuilderRuntimeViewModelTypes";

describe("pipelineBuilderGraphViewModel", () => {
  it("clears the requested initial transform kind when closing the transform editor", () => {
    const setTransformEditorInitialKind = vi.fn();
    const setTransformEditorNodeId = vi.fn();
    const node = pipelineNode("sync-documents");

    const props = buildPipelineBuilderGraphContentProps({
      i18n: { t: (key: string) => key },
      graphEdges: [],
      graphNodes: [],
      dataConnection: { sources: [] },
      transformEditorInitialKind: "splitString",
      transformEditorNode: node,
      transformEditorNodeId: node.id,
      transformEditorPreview: null,
      transformPathName: "Transform path",
      setTransformEditorInitialKind,
      setTransformEditorNodeId
    } as unknown as PipelineBuilderRuntimeViewModelArgs);

    props.transformEditorProps?.onClose();

    expect(setTransformEditorInitialKind).toHaveBeenCalledWith(null);
    expect(setTransformEditorNodeId).toHaveBeenCalledWith(null);
  });
});

function pipelineNode(id: string): PipelineNode {
  return {
    id,
    kind: "sync",
    label: "Windchill documents",
    localPreview: {
      kind: "tabular",
      fileName: "documents.csv",
      sizeBytes: 128,
      datasetName: "documents",
      columns: [{ key: "Name", label: "Name", type: "TEXT" }],
      rows: [["CAD Document"]],
      rowCount: 1
    },
    payload: {},
    status: "ready",
    syncId: "sync-documents",
    x: 0,
    y: 0,
    provenance: {
      confidence: "declared",
      sourceContract: "test"
    }
  } as PipelineNode;
}
