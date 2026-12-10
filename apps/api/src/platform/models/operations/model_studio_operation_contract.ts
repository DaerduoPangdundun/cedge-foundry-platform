export const MODEL_STUDIO_OPERATIONS = {
  models: "platform.model-studio.models.list.v1",
  model: "platform.model-studio.model.inspect.v1",
  versions: "platform.model-studio.versions.list.v1",
  version: "platform.model-studio.version.inspect.v1",
  trainingJobs: "platform.model-studio.training-jobs.list.v1",
  trainingJob: "platform.model-studio.training-job.inspect.v1"
} as const;
export type ModelStudioOperationAction = keyof typeof MODEL_STUDIO_OPERATIONS;
const text = {type: "string", maxLength: 4096}, id = {type: "string", minLength: 1, maxLength: 512};
const sha = {type: "string", pattern: "^[a-f0-9]{64}$"};
const object = (properties: Record<string, unknown>, required = Object.keys(properties)) => ({type: "object", additionalProperties: false, properties, required});
const array = (items: unknown, maxItems: number) => ({type: "array", items, maxItems});
const modelStatus = {enum: ["draft", "validated", "published", "archived"]};
const task = {enum: ["regression", "classification", "forecasting"]};
const framework = {enum: ["sklearn", "pytorch", "onnx", "xgboost", "custom"]};
const metrics = array(object({id, label: text, value: {type: "number"}, unit: text, direction: {enum: ["higher_is_better", "lower_is_better"]}}, ["id", "label", "value"]), 64);
const fields = array(object({id, label: text, type: {enum: ["string", "integer", "double", "boolean", "timestamp"]}, required: {type: "boolean"}}), 256);
const model = object({modelId: id, resourceId: id, name: text, description: text, status: modelStatus, taskType: task,
  latestVersionId: id, versionCount: {type: "integer", minimum: 0}, updatedAt: text, sha256: sha},
  ["modelId", "resourceId", "name", "status", "taskType", "versionCount", "updatedAt", "sha256"]);
const version = object({versionId: id, modelId: id, status: modelStatus, framework, createdAt: text,
  inputSchema: fields, outputSchema: fields, metrics, sha256: sha});
const job = object({jobId: id, resourceId: id, name: text, status: {enum: ["draft", "queued", "running", "succeeded", "failed", "canceled"]},
  taskType: task, framework, createdAt: text, updatedAt: text, metrics, sha256: sha});
const page = object({limit: {type: "integer", minimum: 1, maximum: 100}, nextCursor: {type: ["string", "null"]}});
const coverage = object({mode: {const: "native_retained_window"}, complete: {const: false}});
export function modelStudioOperationInput(action: ModelStudioOperationAction) {
  const list = ["models", "versions", "trainingJobs"].includes(action);
  return object({
    ...(["model", "versions", "version"].includes(action) ? {modelId: id, modelSha256: sha} : {}),
    ...(action === "version" ? {versionId: id} : {}),
    ...(action === "trainingJob" ? {jobId: id, sha256: sha} : {}),
    ...(list ? {limit: {type: "integer", minimum: 1, maximum: 100}, cursor: {type: "string", minLength: 1, maxLength: 8192}} : {})
  }, [...(["model", "versions", "version"].includes(action) ? ["modelId"] : []),
    ...(action === "version" ? ["versionId"] : []), ...(action === "trainingJob" ? ["jobId"] : [])]);
}
export function modelStudioOperationOutput(action: ModelStudioOperationAction) {
  const value = action === "models" ? object({items: array(model, 100), page})
    : action === "model" ? object({model})
    : action === "versions" ? object({model, items: array(version, 100), page})
    : action === "version" ? object({model, version})
    : action === "trainingJobs" ? object({items: array(job, 100), page, coverage}) : object({job});
  return object({authorityFingerprint: sha, selectionSha256: sha, value});
}
