import {createHash} from "node:crypto";
import type {PlatformOperationIdentity} from "#shared/platform-operations";
import type {PlatformOperationTaskBinding} from "../../operations/platform_operation_completion_contract.js";
import type {NativeOperationCredentialAdmission} from "../../operations/platform_operation_native_credential.js";
import {mcpTasksInvalidParams} from "./platform_mcp_tasks_protocol.js";

export const MCP_TASK_MAPPING_KIND = "platform.mcp-task-mapping";
export type McpTaskTerminal = {status: "completed" | "cancelled"; fingerprint: string; at: string};
/** Private mapping ledger. Native workers and their business payloads stay in the owning domain. */
export interface PlatformMcpTaskMapping {
  version: "platform-mcp-task-v1";
  taskId: string;
  organizationId: string;
  spaceId: string;
  actor: string;
  projectId: string;
  resourceId?: string;
  resourceType?: string;
  operation: PlatformOperationIdentity;
  requestSha256: string;
  binding: PlatformOperationTaskBinding;
  outputSchema: Record<string, unknown>;
  retention: "native" | "ephemeral";
  admission: NativeOperationCredentialAdmission;
  createdAt: string;
  expiresAt: string;
  terminal?: McpTaskTerminal;
}
export const taskRecord = (value: unknown): value is Record<string, unknown> => Boolean(value && typeof value === "object" && !Array.isArray(value));
export const taskSha = (value: unknown): value is string => typeof value === "string" && /^[a-f0-9]{64}$/u.test(value);
export const validTaskId = (value: unknown): value is string => typeof value === "string" && /^mcp-task-[a-f0-9]{64}$/u.test(value);
export function taskJson<T>(value: T, maxBytes = 512 * 1024): T {
  const pending = [{value: value as unknown, depth: 0}]; let nodes = 0, bytes = 0;
  while (pending.length) {
    const next = pending.pop()!;
    if (++nodes > 20_000 || next.depth > 40) return mcpTasksInvalidParams();
    const item = next.value;
    if (item && typeof item === "object") {
      if (!Array.isArray(item) && ![Object.prototype, null].includes(Object.getPrototypeOf(item))) return mcpTasksInvalidParams();
      for (const [key, child] of Object.entries(item)) {
        bytes += Buffer.byteLength(key);
        if (pending.length + nodes >= 20_000 || bytes > maxBytes) return mcpTasksInvalidParams();
        pending.push({value: child, depth: next.depth + 1});
      }
    } else if (typeof item === "string") bytes += Buffer.byteLength(item);
    else if (item !== null && typeof item !== "boolean" && (typeof item !== "number" || !Number.isFinite(item))) return mcpTasksInvalidParams();
    if (bytes > maxBytes) return mcpTasksInvalidParams();
  }
  const json = JSON.stringify(value);
  if (Buffer.byteLength(json) > maxBytes) return mcpTasksInvalidParams();
  return JSON.parse(json) as T;
}
export function taskHash(value: unknown): string {
  const input = taskJson(value);
  const canonical = (item: unknown): unknown => Array.isArray(item) ? item.map(canonical) : taskRecord(item)
    ? Object.fromEntries(Object.keys(item).sort().map(key => [key, canonical(item[key])])) : item;
  return createHash("sha256").update(JSON.stringify(canonical(input))).digest("hex");
}
export function taskMapping(value: unknown): PlatformMcpTaskMapping {
  const v = taskJson(value);
  if (!taskRecord(v) || Object.keys(v).some(key => !["version","taskId","organizationId","spaceId","actor","projectId","resourceId","resourceType","operation","requestSha256","binding","outputSchema","retention","admission","createdAt","expiresAt","terminal"].includes(key))
    || v.version !== "platform-mcp-task-v1" || !validTaskId(v.taskId) || !taskSha(v.requestSha256)
    || ![v.organizationId,v.spaceId,v.actor,v.projectId].every(id => typeof id === "string" && id.length > 0 && id.length <= 512)
    || (v.resourceId === undefined) !== (v.resourceType === undefined)
    || v.resourceId !== undefined && (typeof v.resourceId !== "string" || !v.resourceId || typeof v.resourceType !== "string" || !v.resourceType)
    || !taskRecord(v.operation) || !taskRecord(v.operation.owner) || !taskSha(v.operation.contractDigest) || typeof v.operation.generation !== "string"
    || ![v.operation.operationId,v.operation.apiName,v.operation.version,v.operation.owner.id,v.operation.owner.version].every(id => typeof id === "string" && id.length > 0)
    || !taskRecord(v.binding) || !taskRecord(v.binding.job) || !taskRecord(v.binding.target) || !taskRecord(v.binding.value)
    || ![v.binding.job.provider,v.binding.job.jobId].every(id => typeof id === "string" && id.length > 0)
    || !Number.isSafeInteger(v.binding.job.attempt) || Number(v.binding.job.attempt) < 1
    || !taskRecord(v.outputSchema) || !["native","ephemeral"].includes(v.retention as string) || !taskRecord(v.admission)
    || typeof v.createdAt !== "string" || typeof v.expiresAt !== "string" || !Number.isFinite(Date.parse(v.createdAt))
    || !Number.isFinite(Date.parse(v.expiresAt)) || Date.parse(v.expiresAt) <= Date.parse(v.createdAt)
    || Date.parse(v.expiresAt) - Date.parse(v.createdAt) > 86_400_000) return mcpTasksInvalidParams();
  if (v.terminal !== undefined && (!taskRecord(v.terminal) || Object.keys(v.terminal).some(key => !["status","fingerprint","at"].includes(key))
    || !["completed","cancelled"].includes(v.terminal.status as string) || !taskSha(v.terminal.fingerprint)
    || typeof v.terminal.at !== "string" || !Number.isFinite(Date.parse(v.terminal.at)))) return mcpTasksInvalidParams();
  return v as unknown as PlatformMcpTaskMapping;
}
