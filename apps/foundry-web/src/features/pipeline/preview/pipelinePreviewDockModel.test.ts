import { describe, expect, it } from "vitest";
import type { PipelinePreviewResponse } from "#shared/pipeline";
import type { I18nApi } from "../../../i18n";
import {
  buildPipelinePreviewDockModel,
  columnTypeIcon,
  previewDiagnosticLabel,
  type PreviewFilter,
  type PreviewSort
} from "./pipelinePreviewDockModel";
import type { PipelineNode, PreviewTab } from "../core/pipelineTypes";

const i18n = {
  number: (value: number) => String(value),
  t: (key: string, params?: { count?: string; mode?: string; strategy?: string; percentage?: number }) => {
    if (key === "pipeline.preview.previewingRows") return `previewing ${params?.count}`;
    if (key === "pipeline.preview.showingRows") return `showing ${params?.count}`;
    if (key === "pipeline.preview.calculatedRowCount") return `total ${params?.count}`;
    if (key === "pipeline.preview.noSelection") return "No selection";
    if (key === "pipeline.preview.datasetFallback") return "dataset";
    if (key === "pipeline.preview.provider.dataConnectionPreview") return "Data Connection";
    if (key === "pipeline.preview.provider.derivedJoinPreview") return "Derived join";
    if (key === "pipeline.preview.provider.modelStudioInferencePreview") return "Model inference";
    if (key === "pipeline.preview.provider.registryProjection") return "Registry projection";
    if (key === "pipeline.preview.actionability.actionableSnapshot") return "Actionable snapshot";
    if (key === "pipeline.preview.actionability.registryProjection") return "Registry projection";
    if (key === "pipeline.context.readMode.incremental") return "Incremental";
    if (key === "pipeline.context.readMode.snapshot") return "Snapshot";
    if (key === "pipeline.context.sampling.firstRows") return "First rows sample";
    if (key === "pipeline.context.sampling.profiledRows") return "Profiled sample";
    if (key === "pipeline.context.sampling.percentage") return `${params?.percentage}% sample`;
    if (key === "pipeline.preview.diagnostic.syncReadMode") return `Read mode: ${params?.mode}`;
    if (key === "pipeline.preview.diagnostic.samplingStrategy") return `Sampling: ${params?.strategy}`;
    if (key === "pipeline.location.defaultRoot") return "Pipeline workspace";
    if (key === "pipeline.location.projectFiles") return "Project files";
    if (key === "pipeline.location.transforms") return "Pipeline transforms";
    if (key === "pipeline.location.modelTraining") return "Model training";
    if (key === "pipeline.location.outputs") return "Pipeline outputs";
    return key;
  }
} as Pick<I18nApi, "number" | "t">;

function pipelineNode(input: Pick<PipelineNode, "id" | "kind" | "label"> & Partial<PipelineNode>): PipelineNode {
  return {
    subtitle: "",
    status: "ready",
    x: 0,
    y: 0,
    payload: { target: "output", syncs: [] },
    provenance: {
      sourceContract: "test",
      confidence: "declared"
    },
    ...input
  };
}

function previewResponse(input: Partial<PipelinePreviewResponse> = {}): PipelinePreviewResponse {
  return {
    ok: true,
    kind: "pipeline_preview",
    generatedAt: "2026-01-01T00:00:00.000Z",
    nodeKind: "sync",
    title: "Preview Dataset",
    datasetName: "preview_dataset",
    columns: [
      { key: "name", label: "Name", type: "String" },
      { key: "score", label: "Score", type: "Double" }
    ],
    rows: [
      ["b", "2"],
      ["a", "10"],
      ["a", "1"]
    ],
    rowCount: 3,
    masked: false,
    provenance: {
      provider: "registry_projection",
      actionable: false,
      actionability: "non_actionable_registry_projection",
      sourceIds: [],
      syncIds: [],
      security: { markings: [] },
      diagnostics: []
    },
    ...input
  };
}

function buildModel(input: {
  activeNode?: PipelineNode | null;
  calculateRowCount?: boolean;
  filters?: PreviewFilter[];
  graphNodes?: PipelineNode[];
  preview?: PipelinePreviewResponse | null;
  previewTab?: PreviewTab;
  profileColumnKey?: string | null;
  sort?: PreviewSort | null;
} = {}) {
  return buildPipelinePreviewDockModel({
    activeNode: input.activeNode ?? null,
    calculateRowCount: input.calculateRowCount ?? false,
    filters: input.filters ?? [],
    graphNodes: input.graphNodes ?? [],
    i18n,
    preview: input.preview ?? previewResponse(),
    previewTab: input.previewTab ?? "preview",
    profileColumnKey: input.profileColumnKey ?? null,
    sort: input.sort ?? null,
    sources: []
  });
}

describe("pipelinePreviewDockModel", () => {
  it("projects join preview labels, tabs, and graph summary outside the component", () => {
    const activeNode = pipelineNode({ id: "join-1", kind: "join", label: "Joined Orders" });
    const model = buildModel({
      activeNode,
      graphNodes: [
        pipelineNode({ id: "source-1", kind: "source", label: "Source" }),
        pipelineNode({ id: "sync-1", kind: "sync", label: "Sync" }),
        pipelineNode({ id: "model-1", kind: "trainedModel", label: "Model" }),
        pipelineNode({ id: "output-1", kind: "output", label: "Output" })
      ],
      preview: previewResponse({
        nodeKind: "join",
        rows: [["a", "1"], ["b", "2"]],
        rowCount: 20
      }),
      previewTab: "join"
    });

    expect(model.displayName).toBe("Preview Dataset");
    expect(model.datasetName).toBe("preview_dataset");
    expect(model.previewRowLabel).toBe("previewing 2");
    expect(model.graphSummary).toEqual({ sources: 1, syncs: 1, agents: 1 });
    expect(model.location).toBe("/Pipeline transforms/Joined Orders");
    expect(model.showColumnSidebar).toBe(true);
    expect(model.previewTabs.map((tab) => tab.id)).toEqual(["selection", "preview", "join", "suggestions"]);
  });

  it("applies filtering, sorting, and profile projection in the dock model", () => {
    const model = buildModel({
      filters: [{ columnKey: "name", mode: "include", values: ["a"] }],
      profileColumnKey: "name",
      sort: { columnKey: "score", direction: "desc" }
    });

    expect(model.visibleRowCount).toBe(2);
    expect(model.previewRowLabel).toBe("showing 2");
    expect(model.visibleRows).toEqual([
      ["a", "10"],
      ["a", "1"]
    ]);
    expect(model.previewProfile.column?.key).toBe("name");
    expect(model.previewProfile.quality.nonBlankCount).toBe(2);
  });

  it("labels sampled previews with the rendered row count instead of source total", () => {
    const model = buildModel({
      preview: previewResponse({
        rows: [
          ["a", "1"],
          ["b", "2"]
        ],
        rowCount: 25
      })
    });

    expect(model.visibleRowCount).toBe(2);
    expect(model.previewRowLabel).toBe("showing 2");
    expect(model.previewTotalRowCount).toBe(25);
  });

  it("uses the persisted user preference to expose the calculated total row count", () => {
    const model = buildModel({
      calculateRowCount: true,
      preview: previewResponse({ rows: [["a", "1"], ["b", "2"]], rowCount: 25 })
    });

    expect(model.previewRowLabel).toBe("total 25");
    expect(model.visibleRowCount).toBe(2);
  });

  it("summarizes preview provenance and trims diagnostics for the dock", () => {
    const model = buildModel({
      preview: previewResponse({
        provenance: {
          provider: "data_connection_preview",
          actionable: true,
          actionability: "actionable_snapshot",
          sourceIds: ["source-1"],
          syncIds: ["sync-1"],
          security: { markings: ["source:test"] },
          diagnostics: [
            "Sync read mode: incremental.",
            "Sampling strategy: firstRows.",
            "Connector artifact selected."
          ]
        }
      })
    });

    expect(model.previewProvenance).toEqual({
      actionable: true,
      actionabilityLabel: "Read mode: Incremental",
      diagnostics: [
        "Read mode: Incremental",
        "Sampling: First rows sample"
      ],
      providerLabel: "Data Connection"
    });
  });

  it("formats percentage sampling diagnostics", () => {
    expect(previewDiagnosticLabel("Sampling strategy: percentage:25.", i18n)).toBe("Sampling: 25% sample");
  });

  it("projects excluded profile values into filtered dock rows", () => {
    const model = buildModel({
      filters: [{ columnKey: "name", mode: "exclude", values: ["a"] }]
    });

    expect(model.visibleRowCount).toBe(1);
    expect(model.visibleRows).toEqual([["b", "2"]]);
  });

  it("detects batch inference preview modes and schema errors", () => {
    const activeNode = pipelineNode({
      id: "batch-node",
      kind: "sync",
      label: "Batch",
      localPreview: {
        kind: "tabular",
        fileName: "batch.csv",
        sizeBytes: 100,
        datasetName: "batch",
        columns: [],
        rows: [],
        rowCount: 0
      },
      localTransform: {
        sourceNodeId: "source",
        steps: [{ id: "batch-step", columnKey: "score", kind: "batchInference" }]
      }
    });

    const validModel = buildModel({ activeNode });
    expect(validModel.isBatchInferencePreview).toBe(true);
    expect(validModel.isTrainedModelPreview).toBe(true);
    expect(validModel.batchSchemaErrors).toEqual([]);

    const invalidModel = buildModel({
      activeNode: {
        ...activeNode,
        localTransform: {
          sourceNodeId: "source",
          steps: [{ id: "batch-step", columnKey: "score", kind: "batchInference", missingParameterIds: ["inputDataset"] }]
        }
      }
    });
    expect(invalidModel.isBatchInferencePreview).toBe(false);
    expect(invalidModel.batchSchemaErrors).toEqual(["inputDataset"]);
  });

  it("maps preview column types to Blueprint icons", () => {
    expect(columnTypeIcon("decimal")).toBe("numerical");
    expect(columnTypeIcon("timestamp")).toBe("time");
    expect(columnTypeIcon("bool")).toBe("confirm");
    expect(columnTypeIcon("String")).toBe("citation");
  });
});
