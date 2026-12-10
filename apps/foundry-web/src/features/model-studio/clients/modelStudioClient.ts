import type {
  ModelStudioDirectDeploymentResponse,
  ModelStudioFunctionPublishResponse,
  ModelStudioModelRecord,
  ModelStudioModelVersionPromoteResponse,
  ModelStudioModelVersionRecord,
  ModelStudioProjectBinding,
  ModelStudioTrainingJobCreateResponse,
  ModelStudioWorkspaceResponse
} from "#shared";
import { apiGet, apiPost } from "../../../shared/api";
import type { FileExplorerRecord, Selection } from "../../../shared/types";
import {
  modelStudioDirectDeploymentPath,
  modelStudioModelVersionPromotePath,
  modelStudioPublishFunctionPath,
  modelStudioTrainingJobPath
} from "../shared/modelStudioScope";

export function loadModelStudioWorkspace(path: string): Promise<ModelStudioWorkspaceResponse> {
  return apiGet<ModelStudioWorkspaceResponse>(path);
}

export function startModelStudioDirectDeployment(input: {
  model: ModelStudioModelRecord;
  projectContext: FileExplorerRecord | null;
  selection: Selection;
  version: ModelStudioModelVersionRecord;
}): Promise<ModelStudioDirectDeploymentResponse> {
  return apiPost<ModelStudioDirectDeploymentResponse>(
    modelStudioDirectDeploymentPath(input.model, input.version, input.projectContext, input.selection),
    { ...(input.model.projectBinding ? { projectBinding: input.model.projectBinding } : {}) }
  );
}

export function publishModelStudioFunction(input: {
  apiName: string;
  deploymentId: string;
  functionName: string;
  model: ModelStudioModelRecord;
  projectContext: FileExplorerRecord | null;
  selection: Selection;
}): Promise<ModelStudioFunctionPublishResponse> {
  return apiPost<ModelStudioFunctionPublishResponse>(
    modelStudioPublishFunctionPath(input.model, input.deploymentId, input.projectContext, input.selection),
    { functionName: input.functionName, apiName: input.apiName }
  );
}

export function createModelStudioTrainingJob(input: {
  framework: string;
  inputDataset: ModelStudioTrainingJobCreateResponse["job"]["inputDataset"];
  evaluationDataset?: ModelStudioTrainingJobCreateResponse["job"]["inputDataset"];
  name: string;
  targetColumn?: string;
  featureColumns?: string[];
  projectBinding: ModelStudioProjectBinding | null;
  projectContext: FileExplorerRecord | null;
  taskType: string;
}): Promise<ModelStudioTrainingJobCreateResponse> {
  return apiPost<ModelStudioTrainingJobCreateResponse>(
    modelStudioTrainingJobPath(input.projectBinding, input.projectContext),
    {
      name: input.name,
      taskType: input.taskType,
      framework: input.framework,
      inputDataset: input.inputDataset,
      ...(input.evaluationDataset ? { evaluationDataset: input.evaluationDataset } : {}),
      ...(input.targetColumn ? { targetColumn: input.targetColumn } : {}),
      ...(input.featureColumns?.length ? { featureColumns: input.featureColumns } : {}),
      ...(input.projectBinding ? { projectBinding: input.projectBinding } : {})
    }
  );
}

export function promoteModelStudioVersion(input: {
  model: ModelStudioModelRecord;
  projectContext: FileExplorerRecord | null;
  selection: Selection;
  version: ModelStudioModelVersionRecord;
}): Promise<ModelStudioModelVersionPromoteResponse> {
  return apiPost<ModelStudioModelVersionPromoteResponse>(
    modelStudioModelVersionPromotePath(input.model, input.version, input.projectContext, input.selection),
    {
      ...(input.model.projectBinding ? { projectBinding: input.model.projectBinding } : {})
    }
  );
}
