import { apiPost } from "../../../shared/api";
import { DATA_PIPELINE_RESOURCE_TYPE } from "../../../shared/project-resource-types";
import type { PlatformProjectResourceFileWriteResponse } from "#shared/projects";
import type { PlatformProjectResourceResponse } from "../../../shared/types";
import type {
  PendingPipelineUploadFile,
  PipelineDatasetReference,
  PipelineExecutionMode
} from "../core/pipelineTypes";

export function createPipelineWorkspaceResource({
  projectId,
  name,
  executionMode = "batch"
}: {
  projectId: string;
  name: string;
  executionMode?: PipelineExecutionMode;
}): Promise<PlatformProjectResourceResponse> {
  return apiPost<PlatformProjectResourceResponse>(`/api/projects/${encodeURIComponent(projectId)}/resources`, {
    name,
    kind: "workspace",
    resourceType: DATA_PIPELINE_RESOURCE_TYPE,
    icon: "flow-linear",
    status: "draft",
    section: "pipeline",
    metadata: {
      source: "pipeline-builder",
      createMode: "pipeline-create",
      executionMode
    }
  });
}

export function createPipelineUploadResource({
  projectId,
  name,
  pendingFiles,
  pipelineName,
  pipelineResourceId
}: {
  projectId: string;
  name: string;
  pendingFiles: PendingPipelineUploadFile[];
  pipelineName: string;
  pipelineResourceId?: string | null;
}): Promise<PlatformProjectResourceResponse> {
  const fileNames = pendingFiles.map((file) => file.fileName);
  return apiPost<PlatformProjectResourceResponse>(`/api/projects/${encodeURIComponent(projectId)}/resources`, {
    name,
    kind: "file",
    resourceType: "upload-files",
    icon: "upload",
    status: "draft",
    section: "datasetPreview",
    fileCount: fileNames.length,
    fileNames,
    files: pendingFiles.map((file) => ({
      fileName: file.fileName,
      ...(file.mimeType ? { mimeType: file.mimeType } : {}),
      sizeBytes: file.sizeBytes,
      contentBase64: file.contentBase64
    })),
    metadata: {
      source: "pipeline-builder-upload",
      pipelineName,
      ...(pipelineResourceId ? {
        pipelineResourceId,
        pipelineResourceType: DATA_PIPELINE_RESOURCE_TYPE
      } : {})
    }
  });
}

export function appendPipelineUploadResourceFiles({
  projectId,
  resourceId,
  pendingFiles
}: {
  projectId: string;
  resourceId: string;
  pendingFiles: PendingPipelineUploadFile[];
}): Promise<PlatformProjectResourceFileWriteResponse> {
  return apiPost<PlatformProjectResourceFileWriteResponse>(
    `/api/projects/${encodeURIComponent(projectId)}/resources/${encodeURIComponent(resourceId)}/files`,
    {
      files: pendingFiles.map((file) => ({
        fileName: file.fileName,
        ...(file.mimeType ? { mimeType: file.mimeType } : {}),
        sizeBytes: file.sizeBytes,
        contentBase64: file.contentBase64
      }))
    }
  );
}

export function createModelStudioPipelineResource({
  projectId,
  name,
  modelId,
  modelName,
  modelVersionId,
  modelResource,
  modelArtifactUri,
  modelInputSchema,
  modelOutputSchema,
  inputDatasetName,
  inputDataset,
  outputDatasetName
}: {
  projectId: string;
  name: string;
  modelId: string;
  modelName: string;
  modelVersionId: string;
  modelResource?: {
    projectId: string;
    resourceId: string;
    resourceType: string;
    resourceName?: string;
  };
  modelArtifactUri?: string;
  modelInputSchema?: unknown;
  modelOutputSchema?: unknown;
  inputDatasetName: string;
  inputDataset?: PipelineDatasetReference;
  outputDatasetName: string;
}): Promise<PlatformProjectResourceResponse> {
  return apiPost<PlatformProjectResourceResponse>(`/api/projects/${encodeURIComponent(projectId)}/resources`, {
    name,
    kind: "workspace",
    resourceType: DATA_PIPELINE_RESOURCE_TYPE,
    icon: "flow-linear",
    status: "draft",
    section: "pipeline",
    metadata: {
      source: "model-studio",
      modelId,
      modelName,
      modelVersionId,
      ...(modelResource ? { modelResource } : {}),
      ...(modelArtifactUri ? { modelArtifactUri } : {}),
      ...(modelInputSchema ? { modelInputSchema } : {}),
      ...(modelOutputSchema ? { modelOutputSchema } : {}),
      inputDatasetName,
      ...(inputDataset ? { inputDataset } : {}),
      outputDatasetName
    }
  });
}
