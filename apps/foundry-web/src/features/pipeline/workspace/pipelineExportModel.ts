import type {
  PipelineEdge,
  PipelineNode
} from "../core/pipelineTypes";
import type {
  PipelineLocalFilePreview,
  PipelineLocalOutputRecord,
  PipelineLocalTransformRecord,
  PipelineLocalUploadRecord,
  PipelineProjectBinding,
  PipelineWorkspaceState
} from "#shared/pipeline";

export type PipelineExportDiagnosticSeverity = "info" | "warning" | "error";

export interface PipelineExportDiagnostic {
  code: string;
  severity: PipelineExportDiagnosticSeverity;
  message: string;
}

export interface PipelineExportFile {
  path: string;
  mimeType: "application/json" | "text/markdown";
  content: string;
}

export interface PipelineExportBundle {
  ok: boolean;
  kind: "pipeline_definition_export";
  generatedAt: string;
  projectBinding: PipelineProjectBinding;
  branchName: string;
  fileName: string;
  files: PipelineExportFile[];
  diagnostics: PipelineExportDiagnostic[];
  summary: {
    nodes: number;
    edges: number;
    inputs: number;
    transforms: number;
    outputs: number;
  };
  compatibility: {
    codeRepositoryExport: "not_available";
    reason: string;
  };
}

type PreviewMetadata = Omit<PipelineLocalFilePreview, "rows" | "contentText" | "ocrBlocks"> & {
  rowsOmitted: true;
};

type ExportWorkspace = Omit<PipelineWorkspaceState, "localUploads" | "localTransforms" | "localOutputs" | "deployment"> & {
  localUploads: Array<Omit<PipelineLocalUploadRecord, "files"> & { files: PreviewMetadata[] }>;
  localTransforms: Array<Omit<PipelineLocalTransformRecord, "preview"> & { preview: PreviewMetadata }>;
  localOutputs: Array<Omit<PipelineLocalOutputRecord, "preview"> & { preview: PreviewMetadata }>;
};

function previewMetadata(preview: PipelineLocalFilePreview): PreviewMetadata {
  const { rows: _rows, contentText: _contentText, ocrBlocks: _ocrBlocks, ...metadata } = preview;
  return { ...metadata, rowsOmitted: true };
}

function exportWorkspace(workspace: PipelineWorkspaceState): ExportWorkspace {
  const { deployment: _deployment, ...definition } = workspace;
  return {
    ...definition,
    // Layout and deployment evidence are runtime concerns, not portable pipeline
    // definition. Keep the authored layout because it is useful when rehydrating
    // the definition, but deliberately omit sampled rows and deployment artifacts.
    localUploads: workspace.localUploads.map((upload) => ({
      ...upload,
      files: upload.files.map(previewMetadata)
    })),
    localTransforms: workspace.localTransforms.map((transform) => ({
      ...transform,
      preview: previewMetadata(transform.preview)
    })),
    localOutputs: workspace.localOutputs.map((output) => ({
      ...output,
      preview: previewMetadata(output.preview)
    }))
  };
}

function graphFile(nodes: PipelineNode[], edges: PipelineEdge[]): string {
  return JSON.stringify({
    nodes: nodes
      .map((node) => ({
        id: node.id,
        kind: node.kind,
        label: node.label,
        subtitle: node.subtitle,
        status: node.status,
        x: node.x,
        y: node.y,
        ...(node.sourceId ? { sourceId: node.sourceId } : {}),
        ...(node.syncId ? { syncId: node.syncId } : {}),
        ...(node.target ? { target: node.target } : {}),
        ...(node.operationalState ? { operationalState: node.operationalState } : {}),
        provenance: node.provenance
      }))
      .sort((left, right) => left.id.localeCompare(right.id)),
    edges: edges
      .map((edge) => ({
        id: edge.id,
        from: edge.from,
        to: edge.to,
        status: edge.status,
        relationType: edge.relationType,
        provenance: edge.provenance
      }))
      .sort((left, right) => left.id.localeCompare(right.id))
  }, null, 2);
}

function readmeFile(input: {
  branchName: string;
  generatedAt: string;
  projectBinding: PipelineProjectBinding;
  summary: PipelineExportBundle["summary"];
}): string {
  return [
    "# Pipeline Builder definition export",
    "",
    "This bundle contains the authored Pipeline Builder definition and a sanitized graph snapshot.",
    "Sample rows, OCR blocks, and preview content are intentionally omitted.",
    "",
    "## Binding",
    "",
    `- Project: ${input.projectBinding.projectId}`,
    `- Pipeline resource: ${input.projectBinding.resourceId}`,
    `- Branch: ${input.branchName}`,
    `- Generated at: ${input.generatedAt}`,
    "",
    "## Summary",
    "",
    `- Nodes: ${input.summary.nodes}`,
    `- Edges: ${input.summary.edges}`,
    `- Inputs: ${input.summary.inputs}`,
    `- Transforms: ${input.summary.transforms}`,
    `- Outputs: ${input.summary.outputs}`,
    "",
    "## Compatibility",
    "",
    "This runtime exports a governed definition bundle only. It does not write to a Code Repository or claim that a Java transform project was generated.",
    "Use the binding and graph files as the reviewable handoff for a repository-backed export once a governed target repository is configured.",
    ""
  ].join("\n");
}

function safeFileName(value: string): string {
  const normalized = value.trim().replace(/[^a-zA-Z0-9._-]+/g, "-").replace(/^-+|-+$/g, "");
  return normalized || "pipeline";
}

export function buildPipelineExportBundle({
  branchName = "main",
  generatedAt = new Date().toISOString(),
  graphEdges,
  graphNodes,
  workspace
}: {
  branchName?: string;
  generatedAt?: string;
  graphEdges: PipelineEdge[];
  graphNodes: PipelineNode[];
  workspace: PipelineWorkspaceState;
}): PipelineExportBundle {
  const summary = {
    nodes: graphNodes.length,
    edges: graphEdges.length,
    inputs: graphNodes.filter((node) => node.kind === "source" || node.kind === "sync").length,
    transforms: graphNodes.filter((node) => node.kind === "join" || node.kind === "union" || node.kind === "trainedModel").length
      + workspace.localTransforms.length,
    outputs: workspace.localOutputs.length + graphNodes.filter((node) => node.kind === "output").length
  };
  const diagnostics: PipelineExportDiagnostic[] = [
    {
      code: "code_repository_target_unconfigured",
      severity: "info",
      message: "No governed Code Repository target is configured; this export is a portable definition bundle."
    }
  ];
  const projectBinding = workspace.projectBinding;
  const exportName = safeFileName(projectBinding.resourceName ?? projectBinding.resourceId);
  const definition = JSON.stringify({
    kind: "pipeline_definition",
    version: 1,
    generatedAt,
    branchName,
    projectBinding,
    workspace: exportWorkspace(workspace)
  }, null, 2);
  const summaryForReadme = { ...summary };
  const files: PipelineExportFile[] = [
    {
      path: "pipeline-workspace.json",
      mimeType: "application/json",
      content: definition
    },
    {
      path: "pipeline-graph.json",
      mimeType: "application/json",
      content: graphFile(graphNodes, graphEdges)
    },
    {
      path: "README.md",
      mimeType: "text/markdown",
      content: readmeFile({ branchName, generatedAt, projectBinding, summary: summaryForReadme })
    }
  ];
  return {
    ok: !diagnostics.some((diagnostic) => diagnostic.severity === "error"),
    kind: "pipeline_definition_export",
    generatedAt,
    projectBinding,
    branchName,
    fileName: `${exportName}.pipeline-export.json`,
    files,
    diagnostics,
    summary,
    compatibility: {
      codeRepositoryExport: "not_available",
      reason: "A governed Code Repository target is not configured in this runtime."
    }
  };
}

export function downloadPipelineExportBundle(bundle: PipelineExportBundle): boolean {
  if (!bundle.ok || typeof window === "undefined" || typeof document === "undefined") return false;
  const payload = JSON.stringify(bundle, null, 2);
  const blob = new Blob([payload], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = bundle.fileName;
  anchor.rel = "noopener";
  anchor.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 0);
  return true;
}
