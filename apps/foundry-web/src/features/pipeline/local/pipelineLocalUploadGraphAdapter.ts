import type { DataConnectionSource as SharedDataConnectionSource } from "#shared/data-connection";
import type { I18nApi } from "../../../i18n";
import { localUploadNodeId } from "./pipelineLocalUploadModel";
import type {
  PipelineLocalUploadRecord,
  PipelineNode
} from "../core/pipelineTypes";

export type PipelineLocalUploadGraphLabels = {
  projectFiles: string;
  uploadHealthSummary: string;
};

export const defaultPipelineLocalUploadGraphLabels: PipelineLocalUploadGraphLabels = {
  projectFiles: "Project files",
  uploadHealthSummary: "Uploaded from pipeline workspace"
};

export function pipelineLocalUploadGraphLabels(i18n: Pick<I18nApi, "t">): PipelineLocalUploadGraphLabels {
  return {
    projectFiles: i18n.t("pipeline.location.projectFiles"),
    uploadHealthSummary: i18n.t("pipeline.diagnostics.localUploadHealthSummary")
  };
}

export function localUploadNodesFromRecords(
  records: PipelineLocalUploadRecord[],
  pathPrefix: string,
  labels: PipelineLocalUploadGraphLabels = defaultPipelineLocalUploadGraphLabels
): PipelineNode[] {
  let absoluteIndex = 0;
  return records.flatMap((record) => record.files.map((file, fileIndex) => {
    const nodeId = localUploadNodeId(record.resourceId, fileIndex);
    const columnIndex = Math.floor(absoluteIndex / 5);
    const rowIndex = absoluteIndex % 5;
    const nodeLabel = file.datasetName || file.fileName.replace(/\.[^/.]+$/, "");
    const sourceDataset = file.datasetReference ?? record.sourceDataset;
    const sourceProjectResource = sourceDataset?.projectId && sourceDataset.resourceId
      ? `${sourceDataset.projectId}/${sourceDataset.resourceId}`
      : sourceDataset?.sourceId ?? sourceDataset?.datasetId;
    absoluteIndex += 1;
    const source: SharedDataConnectionSource = {
      id: nodeId,
      name: nodeLabel,
      kind: "local_store",
      status: "ready",
      runtime: "local_store",
      system: sourceDataset?.resourceType ?? labels.projectFiles,
      description: sourceProjectResource ? `${file.fileName} (${sourceProjectResource})` : file.fileName,
      owner: labels.projectFiles,
      authMode: "local_runtime",
      endpoint: sourceDataset?.path ?? `${pathPrefix}/${record.resourceName}/${file.fileName}`,
      ontologyDataSources: file.columns.map((column) => column.key),
      capabilities: file.kind === "unstructured"
        ? ["uploaded_file", "unstructured_preview"]
        : ["uploaded_file", "csv_preview"],
      syncIds: [],
      agentIds: [],
      webhookIds: [],
      health: {
        configured: true,
        summary: labels.uploadHealthSummary,
        diagnostics: []
      }
    };
    const node: PipelineNode = {
      id: nodeId,
      kind: "source",
      label: nodeLabel,
      subtitle: file.fileName,
      status: "ready",
      x: 20 + columnIndex * 24,
      y: 24 + rowIndex * 12,
      sourceId: nodeId,
      payload: source,
      localPreview: file,
      localResourceId: record.resourceId,
      localResourceName: record.resourceName,
      localUploadedAt: record.uploadedAt,
      provenance: {
        sourceContract: "project_resource_upload",
        confidence: "declared"
      }
    };
    return node;
  }));
}
