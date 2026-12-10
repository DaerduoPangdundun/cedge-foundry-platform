import type {AipModelAccessContext} from "../../aip_control/aip_model_access.js";
import type {PlatformMemoryService} from "../platform_memory_service_contract.js";
import {MemoryError} from "../memory_errors.js";

export const LONG_TURN_MEMORY_TOOL = "agent.search_long_turn_memory";
const object = (value: unknown): Record<string, unknown> => value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
const id = (value: unknown): value is string => typeof value === "string" && value.length > 0 && value.length <= 512 && value.trim() === value;
const denied = (): never => {throw new MemoryError("Stored Memory result or current source authorization is unavailable.", 403);};
type Receipt = {datasetId: string; chunkId: string; documentId: string; text: string; sourceUri?: string};

/** Legacy tool results retain native source checks after storage and on every later read. */
export async function authorizeStoredMemoryToolResult(memory: PlatformMemoryService | undefined, toolName: string, value: unknown,
  input: unknown, modelAccess: AipModelAccessContext | undefined, signal?: AbortSignal): Promise<void> {
  if (toolName !== LONG_TURN_MEMORY_TOOL) return;
  const result = object(value);
  if (result.ok === false) {
    if (Array.isArray(result.rows) && result.rows.length || Array.isArray(result.results) && result.results.length) return denied();
    return;
  }
  if (!Array.isArray(result.rows) || !Array.isArray(result.results)
    || result.rows.length > 12 || result.results.length > 12 || result.rows.length !== result.results.length
    || result.indexId !== undefined && !id(result.indexId)) return denied();
  if (!result.rows.length) return;
  if (!modelAccess || !memory?.authorizeLongTurnChunks) return denied();
  const groups = new Map<string, Receipt[]>();
  const normalized = (values: unknown[]) => values.map(value => {
    const row = object(value);
    if (!id(row.projectId) || !id(row.datasetId) || !id(row.chunkId) || !id(row.documentId) || typeof row.text !== "string"
      || row.text.length > 24000 || row.sourceUri !== undefined && typeof row.sourceUri !== "string") return denied();
    return {projectId: row.projectId, datasetId: row.datasetId, chunkId: row.chunkId, documentId: row.documentId,
      text: row.text, ...(row.sourceUri !== undefined ? {sourceUri: row.sourceUri} : {})};
  });
  const rows = normalized(result.rows), originals = normalized(result.results);
  if (JSON.stringify(rows) !== JSON.stringify(originals)) return denied();
  for (const {projectId, ...receipt} of rows) {
    if (result.scope !== "account" && result.projectId !== projectId) return denied();
    const selected = groups.get(projectId) ?? [];
    selected.push(receipt); groups.set(projectId, selected);
  }
  const original = object(input), config = object(original.toolConfig);
  const resourceId = original.memoryResourceId ?? config.memoryResourceId;
  const resourceType = original.memoryResourceType ?? config.memoryResourceType;
  for (const [projectId, receipts] of groups) {
    signal?.throwIfAborted();
    await memory.authorizeLongTurnChunks({organizationId: modelAccess.organizationId, spaceId: modelAccess.spaceId, projectId,
      ...(id(result.indexId) ? {indexId: result.indexId} : {}), ...(result.scope !== "account" && id(resourceId) ? {resourceId} : {}),
      ...(result.scope !== "account" && id(resourceType) ? {resourceType} : {})}, receipts, {modelAccess, signal});
  }
  signal?.throwIfAborted();
}
