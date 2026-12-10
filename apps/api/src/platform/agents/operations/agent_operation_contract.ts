export const AGENT_OPERATION_PROVIDER = "platform.agent.v1";
export const AGENT_OPERATIONS = {publication: "platform.agent.publication.inspect.v1", submit: "platform.agent.jobs.submit.v1",
  list: "platform.agent.jobs.list.v1", status: "platform.agent.jobs.status.v1", cancel: "platform.agent.jobs.cancel.v1",
  retry: "platform.agent.jobs.retry.v1", result: "platform.agent.jobs.result.v1"} as const;
export type AgentOperationAction = keyof typeof AGENT_OPERATIONS;
const id = {type: "string", minLength: 1, maxLength: 200, pattern: "^[A-Za-z0-9][A-Za-z0-9_.:-]*$"};
const sha = {type: "string", pattern: "^[a-f0-9]{64}$"}, time = {type: "string", format: "date-time"};
const integer = {type: "integer", minimum: 1, maximum: Number.MAX_SAFE_INTEGER - 1};
const pin = {type: "object", additionalProperties: false, required: ["version", "digest"], properties: {version: integer, digest: sha}};
export const agentPublicationSchema = {type: "object", additionalProperties: false, required: ["agentId", "version", "digest"],
  properties: {agentId: id, version: integer, digest: sha, name: {type: "string", maxLength: 512}, description: {type: "string", maxLength: 10000}, publishedAt: time}};
const states = ["queued", "running", "completed", "failed", "canceled", "cancel_requested"];
const summary = {type: "object", additionalProperties: false,
  required: ["jobId", "agentId", "publication", "status", "attempt", "createdAt", "updatedAt", "canCancel", "canRetry"], properties: {
    jobId: id, agentId: id, publication: pin, status: {enum: states}, attempt: {type: "integer", minimum: 0}, createdAt: time, updatedAt: time,
    canCancel: {type: "boolean"}, canRetry: {type: "boolean"}, runId: id, cancellationRequestedAt: time, cancellationCompletedAt: time,
    executionSafety: {enum: ["not_started", "running", "known_not_committed", "committed", "unknown"]}}};
const job = {type: "object", additionalProperties: false, required: ["provider", "jobId", "status", "attempt", "createdAt", "updatedAt"],
  properties: {provider: {const: AGENT_OPERATION_PROVIDER}, jobId: id, status: {enum: states}, attempt: {type: "integer", minimum: 0},
    createdAt: time, updatedAt: time, cancellationRequestedAt: time, cancellationCompletedAt: time}};
const result = {type: "object", additionalProperties: false, required: ["runId", "status", "answer"], properties: {
  runId: id, status: {type: "string", maxLength: 64}, answer: {type: "string", maxLength: 200000}, structuredOutput: {type: "object"}}};
const envelope = {type: "object", additionalProperties: false, required: ["summary", "job"], properties: {summary, job}};
export function agentOperationInput(action: AgentOperationAction) {
  const common = {agentId: id};
  const properties = action === "publication" ? common : action === "list" ? {...common, limit: {type: "integer", minimum: 1, maximum: 100}, cursor: {type: "string", maxLength: 8192}}
    : action === "submit" ? {...common, publication: pin, idempotencyKey: {type: "string", minLength: 1, maxLength: 128}, input: {type: "string", minLength: 1, maxLength: 64000},
      parameterInputs: {type: "object"}, dryRun: {type: "boolean"}}
    : {...common, jobId: id, ...(action === "retry" ? {expectedUpdatedAt: time} : {})};
  const required = action === "publication" || action === "list" ? ["agentId"] : action === "submit" ? ["agentId", "publication", "idempotencyKey", "input"]
    : action === "retry" ? ["agentId", "jobId", "expectedUpdatedAt"] : ["agentId", "jobId"];
  return {type: "object", additionalProperties: false, required, properties};
}
export function agentOperationOutput(action: AgentOperationAction) {
  const properties = action === "publication" ? {publication: agentPublicationSchema} : action === "list" ? {items: {type: "array", maxItems: 100, items: envelope},
    page: {type: "object", additionalProperties: false, required: ["limit", "nextCursor"], properties: {limit: {type: "integer", minimum: 1, maximum: 100}, nextCursor: {type: ["string", "null"], maxLength: 8192}}}}
    : {...envelope.properties, ...(action === "result" ? {result} : {})};
  return {type: "object", additionalProperties: false, required: [...new Set(["authorityFingerprint", "requestFingerprint", ...(action === "list" ? [] : ["publication"]), ...Object.keys(properties)])],
    properties: {authorityFingerprint: sha, requestFingerprint: sha, ...(action === "list" ? {} : {publication: agentPublicationSchema}), ...properties}};
}
