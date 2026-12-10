import type {
  PlatformObjectRecord,
  PlatformObjectService,
  PlatformObjectSetAccessDecision,
  PlatformObjectSetAccessRequest,
  PlatformObjectSetPrincipal,
  PlatformSavedObjectSetRecord
} from "../../../core/runtime/platform_runtime_services.js";
import { savedObjectTargetPreview, type SavedObjectTargetPreview } from "../sets/saved_object_target_preview.js";

export type SavedObjectSetLoadResult =
  | { state: "loaded"; objectSet: PlatformSavedObjectSetRecord; records: PlatformObjectRecord[] }
  | { state: "missing" }
  | { state: "unavailable" }
  | { state: "denied"; access: PlatformObjectSetAccessDecision };

export interface FreeTextExecutionTarget {
  kind: "free_text";
  target: string;
}

export interface SavedObjectSetExecutionTarget {
  kind: "saved_object_set";
  savedObjectSetId: string;
  objectTypeId?: string;
  name?: string;
  total: number;
  objectIdPreview: string[];
  objectPreview?: SavedObjectTargetPreview[];
  membershipVersion?: string;
  savedAt?: string;
  securityPolicyId?: string;
}

export function textValue(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

export async function loadSavedObjectSetTarget(
  objects: PlatformObjectService | undefined,
  savedObjectSetId: string,
  access?: PlatformObjectSetAccessRequest | PlatformObjectSetPrincipal
): Promise<SavedObjectSetLoadResult> {
  if (!objects?.getSavedObjectSet) return { state: "unavailable" };
  const response = await objects.getSavedObjectSet(savedObjectSetId, objectSetUseAccess(access));
  if (!response) return { state: "missing" };
  if (response.access && !response.access.ok) return { state: "denied", access: response.access };
  return { state: "loaded", objectSet: response.objectSet, records: response.records };
}

function objectSetUseAccess(
  access: PlatformObjectSetAccessRequest | PlatformObjectSetPrincipal | undefined
): PlatformObjectSetAccessRequest {
  if (!access) return { mode: "use" };
  if (isObjectSetAccessRequest(access)) {
    return { ...access, mode: "use" };
  }
  return { mode: "use", principal: access };
}

function isObjectSetAccessRequest(
  access: PlatformObjectSetAccessRequest | PlatformObjectSetPrincipal
): access is PlatformObjectSetAccessRequest {
  return "mode" in access
    || "principal" in access
    || "projectId" in access
    || "resourceId" in access
    || "resourceType" in access
    || "scope" in access;
}

export function savedObjectSetExecutionTarget(
  saved: PlatformSavedObjectSetRecord,
  records: PlatformObjectRecord[] = []
): SavedObjectSetExecutionTarget {
  return {
    kind: "saved_object_set",
    savedObjectSetId: saved.objectSetId,
    ...(saved.objectTypeId ? { objectTypeId: saved.objectTypeId } : {}),
    name: saved.name,
    total: saved.total,
    objectIdPreview: saved.objectIds.slice(0, 25),
    objectPreview: savedObjectTargetPreview(records),
    membershipVersion: saved.membershipVersion,
    savedAt: saved.savedAt,
    ...(saved.securityPolicyId ? { securityPolicyId: saved.securityPolicyId } : {})
  };
}

export function unavailableSavedObjectSetExecutionTarget(savedObjectSetId: string): SavedObjectSetExecutionTarget {
  return {
    kind: "saved_object_set",
    savedObjectSetId,
    total: 0,
    objectIdPreview: []
  };
}

export function freeTextExecutionTarget(target: string): FreeTextExecutionTarget {
  return {
    kind: "free_text",
    target
  };
}

export function savedObjectSetTargetLabel(saved: PlatformSavedObjectSetRecord): string {
  return saved.name || saved.queryText || saved.objectSetId;
}
