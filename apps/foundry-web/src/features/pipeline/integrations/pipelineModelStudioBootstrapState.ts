import { localTransformNodeId } from "../local/pipelineLocalTransforms";
import { localUploadNodeId } from "../local/pipelineLocalUploads";
import {
  cropInferenceColumns,
  cropInferenceRows,
  cropModelOutputColumns,
  cropModelOutputRows,
  modelMissingParameterIds
} from "./pipelineModelStudioBootstrapDemoData";
import type {
  ModelStudioPipelineBootstrap,
  ModelStudioPipelineBootstrapState
} from "./pipelineModelStudioBootstrapTypes";
import type {
  PipelineDatasetReference,
  PipelineLocalFilePreview,
  PipelineLocalTransformRecord,
  PipelineLocalUploadRecord,
  PipelineTransformStep
} from "../core/pipelineTypes";

function storageSegment(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9:_-]+/g, "-").replace(/^-|-$/g, "").slice(0, 96) || "model-studio";
}

function schemaTypeForPreview(type: string): string {
  if (type === "integer") return "Integer";
  if (type === "double") return "Double";
  if (type === "boolean") return "Boolean";
  if (type === "timestamp") return "Timestamp";
  return "String";
}

function columnsFromModelSchema(
  schema: ModelStudioPipelineBootstrap["modelInputSchema"],
  datasetName: string,
  datasetReference?: PipelineDatasetReference
): PipelineLocalFilePreview["columns"] | null {
  if (!schema?.length) return null;
  return schema.map((field) => ({
    key: field.id,
    label: field.label,
    type: schemaTypeForPreview(field.type),
    origin: datasetName,
    ...(datasetReference?.sourceId ? { sourceId: datasetReference.sourceId } : {}),
    ...(datasetReference?.resourceId ? { ontologyDataSourceId: datasetReference.resourceId } : {})
  }));
}

function missingParameterIdsForInput(
  schema: ModelStudioPipelineBootstrap["modelInputSchema"],
  columns: PipelineLocalFilePreview["columns"]
): string[] {
  const requiredIds = schema?.length
    ? schema.filter((field) => field.required).map((field) => field.id)
    : modelMissingParameterIds;
  const availableColumnIds = new Set(columns.map((column) => column.key.toLowerCase()));
  return requiredIds.filter((id) => !availableColumnIds.has(id.toLowerCase()));
}

function rowsForColumns(columns: PipelineLocalFilePreview["columns"], baseRows: string[][]): string[][] {
  return baseRows.map((row, rowIndex) =>
    columns.map((_column, columnIndex) => row[columnIndex] ?? String(rowIndex + columnIndex + 1))
  );
}

function inputPreviewForBootstrap(bootstrap: ModelStudioPipelineBootstrap): PipelineLocalFilePreview {
  const datasetName = bootstrap.inputDatasetName || "input_df";
  const columns = columnsFromModelSchema(bootstrap.inputDataset?.schema ?? bootstrap.modelInputSchema, datasetName, bootstrap.inputDataset)
    ?? cropInferenceColumns.map((column) => ({
      ...column,
      origin: datasetName,
      ...(bootstrap.inputDataset?.sourceId ? { sourceId: bootstrap.inputDataset.sourceId } : {}),
      ...(bootstrap.inputDataset?.resourceId ? { ontologyDataSourceId: bootstrap.inputDataset.resourceId } : {})
    }));
  return {
    kind: "tabular",
    fileName: `${datasetName}.dataset`,
    sizeBytes: 4096,
    columns,
    rows: rowsForColumns(columns, cropInferenceRows),
    rowCount: cropInferenceRows.length,
    datasetName,
    ...(bootstrap.inputDataset ? { datasetReference: bootstrap.inputDataset } : {})
  };
}

function outputPreviewForBootstrap(bootstrap: ModelStudioPipelineBootstrap): PipelineLocalFilePreview {
  const datasetName = bootstrap.outputDatasetName || "output_df";
  const columns = columnsFromModelSchema(bootstrap.modelOutputSchema, datasetName)
    ?? cropModelOutputColumns.map((column) => ({ ...column, origin: datasetName }));
  return {
    kind: "tabular",
    fileName: `${datasetName}.dataset`,
    sizeBytes: 8192,
    columns,
    rows: rowsForColumns(columns, cropModelOutputRows),
    rowCount: cropModelOutputRows.length,
    datasetName
  };
}

export function modelStudioPipelineBootstrapState(bootstrap: ModelStudioPipelineBootstrap): ModelStudioPipelineBootstrapState {
  const inputDatasetResourceId = bootstrap.inputDataset?.resourceId ?? bootstrap.inputDataset?.sourceId ?? bootstrap.inputDataset?.datasetId;
  const resourceId = inputDatasetResourceId
    ? `model-studio-dataset:${storageSegment(inputDatasetResourceId)}`
    : `model-studio:${storageSegment(bootstrap.resourceId ?? bootstrap.pipelineName)}`;
  const inputNodeId = localUploadNodeId(resourceId, 0);
  const modelNodeId = localTransformNodeId(inputNodeId);
  const createdAt = bootstrap.createdAt || new Date().toISOString();
  const inputPreview = inputPreviewForBootstrap(bootstrap);
  const outputPreview = outputPreviewForBootstrap(bootstrap);
  const missingParameterIds = missingParameterIdsForInput(bootstrap.modelInputSchema, inputPreview.columns);
  const step: PipelineTransformStep = {
    id: "batch-inference",
    kind: "batchInference",
    columnKey: inputPreview.datasetName,
    modelId: bootstrap.modelId,
    modelName: bootstrap.modelName,
    modelVersionId: bootstrap.modelVersionId,
    ...(bootstrap.modelResource ? { modelResource: bootstrap.modelResource } : {}),
    ...(bootstrap.modelArtifactUri ? { modelArtifactUri: bootstrap.modelArtifactUri } : {}),
    ...(bootstrap.modelInputSchema?.length ? { modelInputSchema: bootstrap.modelInputSchema } : {}),
    ...(bootstrap.modelOutputSchema?.length ? { modelOutputSchema: bootstrap.modelOutputSchema } : {}),
    inputDatasetName: inputPreview.datasetName,
    ...(bootstrap.inputDataset ? { inputDataset: bootstrap.inputDataset } : {}),
    outputDatasetName: outputPreview.datasetName,
    ...(missingParameterIds.length ? { missingParameterIds } : {})
  };
  const localUploads: PipelineLocalUploadRecord[] = [{
    resourceId,
    resourceName: bootstrap.inputDataset?.name ?? bootstrap.inputDatasetName ?? bootstrap.resourceName ?? bootstrap.pipelineName,
    uploadedAt: createdAt,
    ...(bootstrap.inputDataset ? { sourceDataset: bootstrap.inputDataset } : {}),
    files: [inputPreview]
  }];
  const localTransforms: PipelineLocalTransformRecord[] = [{
    id: modelNodeId,
    sourceNodeId: inputNodeId,
    label: "Model",
    createdAt,
    steps: [step],
    preview: outputPreview
  }];
  const nodePositions = {
    [inputNodeId]: { x: 32, y: 42 },
    [modelNodeId]: { x: 56, y: 42 }
  };
  return {
    activeNodeId: modelNodeId,
    localUploads,
    localTransforms,
    nodePositions,
    layout: {
      pipelineStarted: true,
      pipelineStartMode: "uploadLocal",
      previewCollapsed: false,
      outputsCollapsed: false,
      nodePositions,
      viewport: { x: 0, y: 0, zoom: 1 },
      activeNodeId: modelNodeId,
      previewTab: "selection",
      outputsPanelMode: "outputs",
      outputFolderSelected: false,
      localDeploymentStatus: "idle"
    }
  };
}
