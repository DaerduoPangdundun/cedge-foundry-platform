export const NOTEPAD_OPERATIONS = {documents: "documents.list", inspect: "document.inspect", content: "document.content", references: "document.references",
  submit: "ai.jobs.submit", list: "ai.jobs.list", status: "ai.jobs.status", cancel: "ai.jobs.cancel", retry: "ai.jobs.retry", result: "ai.jobs.result"} as const;
export type NotepadOperationAction = keyof typeof NOTEPAD_OPERATIONS;
export const notepadMutation = (action: NotepadOperationAction) => ["submit", "retry", "cancel"].includes(action);
const id = {type: "string", minLength: 1, maxLength: 200}, sha = {type: "string", pattern: "^[a-f0-9]{64}$"}, date = {type: "string", format: "date-time"};
const ids = {type: "array", maxItems: 100, uniqueItems: true, items: id};
export function notepadOperationInput(action: NotepadOperationAction) {
  const document = {documentId: id, version: date, sha256: sha};
  const properties = action === "documents" ? {limit: {type: "integer", minimum: 1, maximum: 100}, cursor: {type: "string", maxLength: 8192}}
    : action === "inspect" ? document : action === "content" ? {...document, nodeIds: ids}
    : action === "references" ? {...document, referenceResourceIds: ids}
    : action === "submit" ? {...document, instruction: {type: "string", minLength: 1, maxLength: 20000}, intent: {enum: ["rewrite", "translate", "expand", "summarize", "changeTone", "draft", "research", "review"]},
      idempotencyKey: id, nodeIds: ids, referenceResourceIds: ids, locale: {type: "string", minLength: 1, maxLength: 40}, modelId: id}
    : action === "list" ? {documentId: id, limit: {type: "integer", minimum: 1, maximum: 100}} : action === "retry" ? {documentId: id, jobId: id, idempotencyKey: id} : {documentId: id, jobId: id};
  const required = action === "documents" ? [] : action === "submit" ? ["documentId", "version", "sha256", "instruction", "intent", "idempotencyKey"]
    : ["inspect", "content", "references", "list"].includes(action) ? ["documentId"] : action === "retry" ? ["documentId", "jobId", "idempotencyKey"] : ["documentId", "jobId"];
  return {type: "object", additionalProperties: false, properties, required};
}
export function notepadOperationOutput(action: NotepadOperationAction) {
  const object = (properties: Record<string, unknown>, required = Object.keys(properties)) => ({type: "object", additionalProperties: false, properties, required});
  const array = (items: unknown, maxItems = 100) => ({type: "array", maxItems, items});
  const pin = object({documentId: id, version: date, sha256: sha});
  const document = object({documentId: id, version: date, sha256: sha, title: {type: "string", maxLength: 1000}, status: {enum: ["active", "draft"]}});
  const job = object({provider: id, jobId: id, status: {enum: ["queued", "running", "completed", "failed", "interrupted", "cancel_requested", "canceled"]}, attempt: {type: "integer", minimum: 0},
    createdAt: date, updatedAt: date, finishedAt: date, cancellationRequestedAt: date, cancellationCompletedAt: date}, ["provider", "jobId", "status", "attempt", "createdAt", "updatedAt"]);
  const value = action === "documents" ? object({items: array(document), page: object({limit: {type: "integer", minimum: 1, maximum: 100}, nextCursor: {type: ["string", "null"], maxLength: 8192}})})
    : action === "inspect" ? document : action === "content" ? object({document: pin, outline: array(object({nodeId: id, level: {enum: [1,2,3]}, title: {type: "string", maxLength: 2000}}),500),
      nodes: array(object({nodeId: id, text: {type: "string", maxLength: 100000}, truncated: {type: "boolean"}})), nearbyText: {type: "string", maxLength: 40000}})
    : action === "references" ? object({items: array(object({resourceId: id, resourceType: id, version: date, sha256: sha, title: {type: "string", maxLength: 1000}}))})
    : action === "list" ? object({items: array(job), coverage: object({nativeLimit: {const: 100}, complete: {type: "boolean"}})})
    : action === "result" ? object({proposalId: id, summary: {type: "string", maxLength: 20000}, operations: array({type: "object"}, 8), evidence: array({type: "object"}), requiresReview: {const: true}, document: pin}) : job;
  return object({authorityFingerprint: sha, ...(notepadMutation(action) || action === "status" ? {job} : {value})});
}
