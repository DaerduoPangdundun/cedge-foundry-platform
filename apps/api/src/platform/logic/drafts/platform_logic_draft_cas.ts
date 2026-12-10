import {createHash} from "node:crypto";
import type {LogicDraftRecord} from "#shared/logic";
import {LogicServiceError} from "../models/platform_logic_errors.js";
export interface LogicDraftWriteConditions {
  expectedAbsent?: boolean;
  expectedUpdatedAt?: string;
  expectedDraftSha256?: string;
}
function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).filter(([,v]) => v !== undefined).sort(([a],[b]) => a < b ? -1 : a > b ? 1 : 0).map(([k,v]) => [k,canonical(v)]));
  return value;
}
/** Full draft revision, including graph, config, inputs and publication metadata. */
export function logicDraftContentSha256(draft: LogicDraftRecord): string {
  return createHash("sha256").update(JSON.stringify(canonical(draft))).digest("hex");
}
export function assertLogicDraftWriteConditions(request: LogicDraftWriteConditions & {draftId?: string}, current: LogicDraftRecord | null): void {
  if (request.expectedAbsent !== undefined && typeof request.expectedAbsent !== "boolean") throw new LogicServiceError("expectedAbsent must be boolean", 400);
  if (request.expectedAbsent && (request.expectedUpdatedAt !== undefined || request.expectedDraftSha256 !== undefined)) throw new LogicServiceError("Absent and existing draft expectations cannot be combined", 400);
  if ((request.expectedAbsent || request.expectedUpdatedAt !== undefined || request.expectedDraftSha256 !== undefined) && !request.draftId) throw new LogicServiceError("Draft expectations require an explicit draftId", 400);
  if (request.expectedUpdatedAt !== undefined && (typeof request.expectedUpdatedAt !== "string" || !Number.isFinite(Date.parse(request.expectedUpdatedAt)))) throw new LogicServiceError("expectedUpdatedAt must be a timestamp", 400);
  if (request.expectedDraftSha256 !== undefined && (typeof request.expectedDraftSha256 !== "string" || !/^[a-f0-9]{64}$/.test(request.expectedDraftSha256))) throw new LogicServiceError("expectedDraftSha256 must be a SHA256", 400);
  if (request.expectedAbsent && current || request.expectedUpdatedAt !== undefined && current?.updatedAt !== request.expectedUpdatedAt
    || request.expectedDraftSha256 !== undefined && (!current || logicDraftContentSha256(current) !== request.expectedDraftSha256)) throw new LogicServiceError("Logic draft changed before authoring; reload the exact draft revision", 409);
}
