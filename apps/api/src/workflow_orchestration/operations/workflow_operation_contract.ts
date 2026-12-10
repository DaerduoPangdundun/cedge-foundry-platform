export const WORKFLOW_OPERATION_PROVIDER = "platform.workflow.v1";
export const WORKFLOW_OPERATIONS = Object.fromEntries(["catalog", "publication", "runs", "status", "result", "start", "cancel", "retry"].map(action => [action, `platform.workflow.${action}.v1`])) as Record<"catalog" | "publication" | "runs" | "status" | "result" | "start" | "cancel" | "retry", string>;
export type WorkflowOperationAction = keyof typeof WORKFLOW_OPERATIONS;
const id = {type: "string", pattern: "^[a-zA-Z0-9][a-zA-Z0-9_.:-]{0,127}$"}, text = {type: "string", minLength: 1, maxLength: 512};
const sha = {type: "string", pattern: "^[a-f0-9]{64}$"}, time = {type: "string", format: "date-time"};
const positive = {type: "integer", minimum: 1, maximum: Number.MAX_SAFE_INTEGER - 1};
const cursor = {type: "string", minLength: 1, maxLength: 8192};
const pageInput = {limit: {type: "integer", minimum: 1, maximum: 100}, cursor};
export const workflowPublicationSchema = {type: "object", additionalProperties: false,
  required: ["workflowId", "version", "digest", "title", "publishedAt", "nodeCount", "kinds"], properties: {
    workflowId: id, version: positive, digest: sha, title: {type: "string", minLength: 1, maxLength: 200}, publishedAt: time,
    nodeCount: {type: "integer", minimum: 1, maximum: 1000}, kinds: {type: "array", maxItems: 5, uniqueItems: true, items: {enum: ["agent", "logic", "condition", "approval", "end"]}}}};
const runProperties = {runId: id, workflowId: id, workflowVersion: positive, requesterId: text, revision: positive,
  status: {enum: ["ready", "invoking", "waiting_approval", "retry_wait", "completed", "rejected", "failed", "interrupted", "cancel_requested", "canceled"]},
  nodeId: id, createdAt: time, updatedAt: time, attempt: positive, canCancel: {type: "boolean"}, canRetry: {type: "boolean"},
  workflowTitle: {type: "string", maxLength: 200}, nodeLabel: {type: "string", maxLength: 200}, finishedAt: time, retryAt: time,
  cancellationRequestedAt: time, cancellationCompletedAt: time};
export const workflowRunSchema = {type: "object", additionalProperties: false,
  required: ["runId", "workflowId", "workflowVersion", "requesterId", "revision", "status", "nodeId", "createdAt", "updatedAt", "attempt", "canCancel", "canRetry"], properties: runProperties};
const job = {type: "object", additionalProperties: false, required: ["provider", "jobId", "status", "attempt", "createdAt", "updatedAt"], properties: {
  provider: {const: WORKFLOW_OPERATION_PROVIDER}, jobId: id,
  status: {enum: ["queued", "running", "waiting", "retry_wait", "completed", "rejected", "failed", "interrupted", "cancel_requested", "canceled"]},
  attempt: positive, createdAt: time, updatedAt: time, cancellationRequestedAt: time, cancellationCompletedAt: time}};
const runEnvelope = {type: "object", additionalProperties: false, required: ["publication", "run", "job"], properties: {publication: workflowPublicationSchema, run: workflowRunSchema, job}};
export function workflowOperationInput(action: WorkflowOperationAction) {
  const properties = action === "catalog" ? pageInput : action === "runs" ? {...pageInput, view: {enum: ["mine", "reviews"]}}
    : action === "publication" ? {workflowId: id, version: positive}
    : action === "start" ? {workflowId: id, version: positive, idempotencyKey: {type: "string", minLength: 1, maxLength: 128}, input: {}}
    : action === "result" ? {runId: id, nodeId: id} : action === "status" ? {runId: id} : {runId: id, expectedRevision: positive};
  const required = action === "catalog" || action === "runs" ? [] : action === "publication" ? ["workflowId", "version"]
    : action === "start" ? ["workflowId", "version", "idempotencyKey", "input"] : action === "status" || action === "result" ? ["runId"] : ["runId", "expectedRevision"];
  return {type: "object", additionalProperties: false, required, properties: {
    ...properties, ...(["catalog", "publication", "runs", "status", "result"].includes(action) ? {expectedPublicationSetSha256: sha} : {})
  }};
}
const businessResult = {type: "object", additionalProperties: false, required: ["runId", "workflowId", "workflowVersion", "definitionDigest", "attempt", "outputs", "outputsSha256", "completeOutputsSha256", "resultMode", "nodes"],
  properties: {runId: id, workflowId: id, workflowVersion: positive, definitionDigest: sha, attempt: positive, outputs: {type: "object"}, outputsSha256: sha, completeOutputsSha256: sha,
    resultMode: {enum: ["all", "directory", "node"]}, nodes: {type: "array", maxItems: 1000, items: {type: "object", additionalProperties: false,
      required: ["nodeId", "outputsSha256", "bytes"], properties: {nodeId: id, outputsSha256: sha, bytes: {type: "integer", minimum: 0, maximum: 256000}}}}}};
export function workflowOperationOutput(action: WorkflowOperationAction) {
  return {type: "object", additionalProperties: false, required: ["authorityFingerprint", "requestFingerprint",
    ...(action === "catalog" || action === "runs" ? ["items", "page"] : action === "publication" ? ["publication"] : ["publication", "run", "job"]), ...(action === "result" ? ["result"] : [])],
    properties: {authorityFingerprint: sha, requestFingerprint: sha,
      ...(action === "catalog" || action === "runs" ? {items: {type: "array", maxItems: 100, items: action === "catalog" ? workflowPublicationSchema : runEnvelope},
        page: {type: "object", additionalProperties: false, required: ["limit", "nextCursor"], properties: {limit: pageInput.limit, nextCursor: {type: ["string", "null"], maxLength: 8192}}}}
        : action === "publication" ? {publication: workflowPublicationSchema} : {...runEnvelope.properties, ...(action === "result" ? {result: businessResult} : {})})}};
}
