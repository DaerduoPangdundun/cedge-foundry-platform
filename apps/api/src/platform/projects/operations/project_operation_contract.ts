import type { PlatformOperationOwner } from "#shared/platform-operations";
import type { PlatformOperationAuthorityServices } from "../../operations/platform_operation_project_authority.js";

export const PROJECT_OPERATION_OWNER: PlatformOperationOwner = { kind: "platform", id: "projects", version: "1.0.0" };
export const PROJECT_OPERATIONS = {
  catalog: "platform.projects.catalog.v1", inspect: "platform.projects.inspect.v1",
  resources: "platform.projects.resources.list.v1", search: "platform.projects.resources.search.v1",
  resource: "platform.projects.resource.inspect.v1", files: "platform.projects.resource.files.list.v1",
  branches: "platform.projects.resource.branches.list.v1", transactions: "platform.projects.resource.transactions.list.v1"
} as const;
export type ProjectOperation = keyof typeof PROJECT_OPERATIONS;
export type ProjectOperationServices = PlatformOperationAuthorityServices;
const text = { type: "string", minLength: 1, maxLength: 512 }, time = { type: "string", format: "date-time" };
const page = { type: "object", required: ["limit", "nextCursor"], additionalProperties: false,
  properties: { limit: { type: "integer", minimum: 1, maximum: 100 }, nextCursor: { type: ["string", "null"], maxLength: 8192 } } };
const sha = { type: "string", pattern: "^[a-f0-9]{64}$" };
const project = { type: "object", required: ["projectId", "name", "status", "createdAt", "updatedAt"], additionalProperties: false,
  properties: { projectId: text, name: text, description: { type: "string", maxLength: 10000 }, status: text, createdAt: time, updatedAt: time } };
const resource = { type: "object", required: ["projectId", "resourceId", "name", "resourceType", "kind", "status", "createdAt", "updatedAt"], additionalProperties: false,
  properties: { projectId: text, resourceId: text, name: text, resourceType: text, kind: text, status: text, createdAt: time, updatedAt: time } };
const file = { type: "object", required: ["fileId", "fileName", "sizeBytes", "sha256", "createdAt"], additionalProperties: false,
  properties: { fileId: text, fileName: text, sizeBytes: { type: "integer", minimum: 0 }, sha256: sha, mimeType: text, createdAt: time } };
const branch = { type: "object", required: ["branchName", "createdAt", "updatedAt"], additionalProperties: false,
  properties: { branchName: text, transactionId: text, transactionCommittedAt: time, parentBranchName: text, createdAt: time, updatedAt: time } };
const transaction = { type: "object", required: ["transactionId", "transactionType", "status", "committedAt", "createdAt", "fileCount"], additionalProperties: false,
  properties: { transactionId: text, transactionType: { enum: ["SNAPSHOT", "APPEND", "UPDATE", "DELETE"] }, status: { enum: ["open", "committed", "aborted"] },
    committedAt: time, createdAt: time, fileCount: { type: "integer", minimum: 0 } } };
export const projectOperationNeedsResource = (action: ProjectOperation) => ["resource", "files", "branches", "transactions"].includes(action);
export function projectOperationInput(action: ProjectOperation) {
  const paginated = !["inspect", "resource"].includes(action);
  return { type: "object", required: action === "search" ? ["query"] : [], additionalProperties: false, properties: {
    ...(paginated ? { limit: { type: "integer", minimum: 1, maximum: 100 }, cursor: { type: "string", maxLength: 8192 } } : {}),
    ...(action === "search" ? { query: { type: "string", minLength: 1, maxLength: 256 }, resourceTypeFilter: text } : {}),
    ...(action === "files" ? { branchName: text } : {})
  } };
}
export function projectOperationOutput(action: ProjectOperation) {
  const data = action === "inspect" ? { project } : action === "resource" ? { resource }
    : { items: { type: "array", maxItems: 100, items: action === "catalog" ? project : action === "files" ? file : action === "branches" ? branch : action === "transactions" ? transaction : resource }, page };
  return { type: "object", required: ["authorityFingerprint", "requestFingerprint", "sourceFingerprint", ...Object.keys(data)], additionalProperties: false,
    properties: { authorityFingerprint: sha, requestFingerprint: sha, sourceFingerprint: sha, ...data } };
}
