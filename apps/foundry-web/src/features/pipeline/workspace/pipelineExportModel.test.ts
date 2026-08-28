import { describe, expect, it, vi } from "vitest";
import type { PipelineWorkspaceState } from "#shared/pipeline";
import type { PipelineEdge, PipelineNode } from "../core/pipelineTypes";
import { buildPipelineExportBundle, downloadPipelineExportBundle } from "./pipelineExportModel";

const workspace: PipelineWorkspaceState = {
  version: 1,
  projectBinding: {
    projectId: "project-1",
    resourceId: "pipeline-1",
    resourceType: "data-pipeline",
    resourceName: "Orders / daily"
  },
  layout: {},
  localUploads: [{
    resourceId: "upload-1",
    resourceName: "orders.csv",
    uploadedAt: "2026-08-01T00:00:00.000Z",
    files: [{
      kind: "tabular",
      fileName: "orders.csv",
      mimeType: "text/csv",
      sizeBytes: 8,
      columns: [{ key: "id", label: "id", type: "String" }],
      rows: [["secret"]],
      rowCount: 1,
      datasetName: "orders",
      contentText: "secret"
    }]
  }],
  localTransforms: [],
  localJoins: [],
  localOutputs: [],
  parameters: [],
  customFunctions: []
};

const node = (id: string, kind: PipelineNode["kind"]): PipelineNode => ({
  id,
  kind,
  label: id,
  subtitle: kind,
  status: "ready",
  x: 0,
  y: 0,
  provenance: { sourceContract: "test", confidence: "declared" }
} as unknown as PipelineNode);

const edge: PipelineEdge = {
  id: "edge-1",
  from: "source-1",
  to: "sync-1",
  status: "ready",
  relationType: "source_syncs_to_output",
  provenance: { sourceContract: "test", confidence: "declared" }
};

describe("pipelineExportModel", () => {
  it("builds a portable definition bundle without preview rows or content", () => {
    const bundle = buildPipelineExportBundle({
      branchName: "feature/orders",
      generatedAt: "2026-08-01T00:00:00.000Z",
      graphEdges: [edge],
      graphNodes: [node("source-1", "source"), node("sync-1", "sync")],
      workspace
    });

    expect(bundle.ok).toBe(true);
    expect(bundle.fileName).toBe("Orders-daily.pipeline-export.json");
    expect(bundle.compatibility.codeRepositoryExport).toBe("not_available");
    const workspaceFile = bundle.files.find((file) => file.path === "pipeline-workspace.json");
    expect(workspaceFile?.content).not.toContain("secret");
    expect(workspaceFile?.content).toContain('"rowsOmitted": true');
    expect(bundle.files.find((file) => file.path === "pipeline-graph.json")?.content).toContain("source-1");
  });

  it("does not attempt a download when the browser context is unavailable", () => {
    const bundle = buildPipelineExportBundle({ graphEdges: [], graphNodes: [], workspace });
    expect(downloadPipelineExportBundle(bundle)).toBe(false);
  });

  it("downloads through a short-lived object URL in a browser", () => {
    const bundle = buildPipelineExportBundle({ graphEdges: [], graphNodes: [], workspace });
    const createObjectURL = vi.fn(() => "blob:pipeline");
    const revokeObjectURL = vi.fn();
    vi.stubGlobal("window", { setTimeout });
    vi.stubGlobal("URL", { createObjectURL, revokeObjectURL });
    const click = vi.fn();
    vi.stubGlobal("document", {
      createElement: () => ({ click, set href(_value: string) {}, set download(_value: string) {}, set rel(_value: string) {} })
    });

    expect(downloadPipelineExportBundle(bundle)).toBe(true);
    expect(createObjectURL).toHaveBeenCalledOnce();
    expect(click).toHaveBeenCalledOnce();
    vi.unstubAllGlobals();
  });
});
