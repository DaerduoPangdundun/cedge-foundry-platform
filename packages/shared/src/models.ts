export type ModelStudioFramework = "sklearn" | "pytorch" | "onnx" | "xgboost" | "custom";
export type ModelStudioTaskType = "regression" | "classification" | "forecasting";
export type ModelStudioTrainingStatus = "draft" | "queued" | "running" | "succeeded" | "failed" | "canceled";
export type ModelStudioModelStatus = "draft" | "validated" | "published" | "archived";
export type ModelStudioRuntimeStatus = "not_configured" | "configured" | "unreachable";
export type ModelStudioRuntimeExecutionMode = "acceptance_scaffold" | "training_worker";

export {
  MODEL_RESOURCE_TYPE,
  MODEL_STUDIO_RESOURCE_TYPE,
  MODEL_TRAINING_JOB_RESOURCE_TYPE
} from "./model_resource.js";
export type { ModelStudioResourceType } from "./model_resource.js";

import type { ModelStudioResourceType } from "./model_resource.js";

export interface ModelStudioProjectBinding {
  projectId: string;
  resourceId: string;
  resourceType: ModelStudioResourceType;
  resourceName: string;
}

export interface ModelStudioSchemaField {
  id: string;
  label: string;
  type: "string" | "integer" | "double" | "boolean" | "timestamp";
  required: boolean;
}

export interface ModelStudioDatasetReference {
  datasetId: string;
  sourceId?: string;
  projectId?: string;
  resourceId?: string;
  resourceType?: string;
  name: string;
  path: string;
  rowCount?: number;
  schema: ModelStudioSchemaField[];
}

export interface ModelStudioMetric {
  id: string;
  label: string;
  value: number;
  unit?: string;
  direction?: "higher_is_better" | "lower_is_better";
}

export interface ModelStudioDatasetReleaseEvidence {
  projectId: string;
  resourceId: string;
  fileId: string;
  sha256: string;
}

export interface ModelStudioTrainingDatasetEvidence {
  input: ModelStudioDatasetReleaseEvidence;
  evaluation?: ModelStudioDatasetReleaseEvidence;
}

export interface ModelStudioRuntimeDescriptor {
  status: ModelStudioRuntimeStatus;
  endpoint?: string;
  isolation: "external_worker";
  executionMode: ModelStudioRuntimeExecutionMode;
  trainingExecutionSupported: boolean;
  liveInferenceSupported?: boolean;
  defaultFrameworks: ModelStudioFramework[];
  artifactRoot: string;
  diagnostics: string[];
}

export interface ModelStudioTrainingJobRecord {
  jobId: string;
  name: string;
  status: ModelStudioTrainingStatus;
  taskType: ModelStudioTaskType;
  framework: ModelStudioFramework;
  createdAt: string;
  updatedAt: string;
  createdBy: string;
  projectBinding?: ModelStudioProjectBinding;
  inputDataset: ModelStudioDatasetReference;
  evaluationDataset?: ModelStudioDatasetReference;
  targetColumn: string;
  featureColumns: string[];
  trainSplit: number;
  validationSplit: number;
  metrics: ModelStudioMetric[];
  outputModelId?: string;
  outputVersionId?: string;
  runtimeJobRef?: string;
  runtimeArtifactUri?: string;
  runtimeArtifactDigest?: string;
  runtimeDatasetEvidence?: ModelStudioTrainingDatasetEvidence;
  diagnostics: string[];
}

export interface ModelStudioModelVersionRecord {
  versionId: string;
  modelId: string;
  status: ModelStudioModelStatus;
  framework: ModelStudioFramework;
  createdAt: string;
  createdBy: string;
  artifactUri: string;
  artifactDigest?: string;
  datasetEvidence?: ModelStudioTrainingDatasetEvidence;
  adapter: {
    kind: "python" | "onnx" | "sklearn";
    entrypoint: string;
  };
  inputSchema: ModelStudioSchemaField[];
  outputSchema: ModelStudioSchemaField[];
  /** SHA-256 of the immutable registry contract for this exact model version. */
  contractDigest?: string;
  metrics: ModelStudioMetric[];
  trainingJobId?: string;
}

export interface ModelStudioModelRecord {
  modelId: string;
  name: string;
  description?: string;
  status: ModelStudioModelStatus;
  taskType: ModelStudioTaskType;
  createdAt: string;
  updatedAt: string;
  createdBy: string;
  projectBinding?: ModelStudioProjectBinding;
  latestVersionId?: string;
  versions: ModelStudioModelVersionRecord[];
  consumers: Array<{
    kind: "pipeline-builder" | "python-transform" | "live-inference";
    name: string;
    resourceId?: string;
  }>;
  deployments?: ModelStudioDirectDeploymentRecord[];
}

export interface ModelStudioPublishedFunctionReference {
  functionId: string;
  rid: string;
  apiName: string;
  version: string;
  publishedAt: string;
  publishedBy: string;
}

export interface ModelStudioDirectDeploymentRecord {
  deploymentId: string;
  branch: "main";
  modelId: string;
  modelVersionId: string;
  modelContractDigest: string;
  artifactUri: string;
  artifactDigest: string;
  status: "running" | "stopped";
  inputSchema: ModelStudioSchemaField[];
  outputSchema: ModelStudioSchemaField[];
  projectBinding: ModelStudioProjectBinding;
  createdAt: string;
  createdBy: string;
  updatedAt: string;
  function?: ModelStudioPublishedFunctionReference;
}

export interface ModelStudioWorkspaceResponse {
  ok: true;
  kind: "model_studio_workspace";
  generatedAt: string;
  runtime: ModelStudioRuntimeDescriptor;
  summary: {
    models: number;
    publishedModels: number;
    trainingJobs: number;
    runningJobs: number;
    failedJobs: number;
  };
  models: ModelStudioModelRecord[];
  trainingJobs: ModelStudioTrainingJobRecord[];
  nextActions: string[];
}

export interface ModelStudioRuntimeResponse {
  ok: true;
  kind: "model_studio_runtime";
  generatedAt: string;
  runtime: ModelStudioRuntimeDescriptor;
}

export interface ModelStudioTrainingJobCreateRequest {
  name?: string;
  taskType?: ModelStudioTaskType;
  framework?: ModelStudioFramework;
  inputDataset: Partial<ModelStudioDatasetReference>;
  evaluationDataset?: Partial<ModelStudioDatasetReference>;
  targetColumn?: string;
  featureColumns?: string[];
  trainSplit?: number;
  validationSplit?: number;
  projectBinding?: ModelStudioProjectBinding;
  actor?: string;
}

export interface ModelStudioTrainingJobCreateResponse {
  ok: true;
  kind: "model_studio_training_job";
  generatedAt: string;
  job: ModelStudioTrainingJobRecord;
  workspace: ModelStudioWorkspaceResponse;
}

export interface ModelStudioModelVersionPromoteRequest {
  projectBinding?: ModelStudioProjectBinding;
  actor?: string;
}

export interface ModelStudioModelVersionPromoteResponse {
  ok: true;
  kind: "model_studio_model_version_promotion";
  generatedAt: string;
  model: ModelStudioModelRecord;
  version: ModelStudioModelVersionRecord;
  workspace: ModelStudioWorkspaceResponse;
}

export interface ModelStudioDirectDeploymentStartRequest {
  projectBinding?: ModelStudioProjectBinding;
  actor?: string;
}

export interface ModelStudioDirectDeploymentResponse {
  ok: true;
  kind: "model_studio_direct_deployment";
  generatedAt: string;
  model: ModelStudioModelRecord;
  deployment: ModelStudioDirectDeploymentRecord;
  workspace: ModelStudioWorkspaceResponse;
}

export interface ModelStudioFunctionPublishRequest {
  functionName?: string;
  apiName?: string;
  actor?: string;
}

export interface ModelStudioFunctionPublishResponse {
  ok: true;
  kind: "model_studio_function_publication";
  generatedAt: string;
  model: ModelStudioModelRecord;
  deployment: ModelStudioDirectDeploymentRecord;
  function: ModelStudioPublishedFunctionReference;
  workspace: ModelStudioWorkspaceResponse;
}
