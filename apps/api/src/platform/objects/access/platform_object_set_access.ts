import type {
  PlatformObjectSetAccessDecision,
  PlatformObjectSetAccessMode,
  PlatformObjectSetAccessRequest,
  PlatformObjectSetPolicyDescriptor,
  PlatformObjectSetPrincipal,
  PlatformSavedObjectSetRecord
} from "../../../core/runtime/platform_runtime_services.js";
import {
  objectSetPolicyAcceptedPermissions,
  objectSetPolicyAllowsMode,
  objectSetPolicyKey,
  objectSetPolicyMap,
  objectSetPolicyStatus,
  publicObjectSetPolicy,
  requiredObjectSetPermissions
} from "../sets/platform_object_set_policies.js";
import {
  ANONYMOUS_PLATFORM_PRINCIPAL,
  normalizePlatformPrincipal,
  principalHasAnyRoleOrPermission
} from "../../identity/access/platform_principal.js";
import { PLATFORM_PERMISSION_PLATFORM_ADMIN } from "../../identity/model/platform_auth_model.js";
import { accessCanUseFullObjectScope } from "./platform_object_scope_access.js";

const DEFAULT_OBJECT_SET_PRINCIPAL: PlatformObjectSetPrincipal = ANONYMOUS_PLATFORM_PRINCIPAL;

export class PlatformObjectSetAccessDeniedError extends Error {
  readonly status = 403;

  constructor(readonly decision: PlatformObjectSetAccessDecision) {
    super(decision.reason ?? "Saved ObjectSet access denied");
  }
}

export function objectSetListAccessDecision(
  access: PlatformObjectSetAccessRequest | undefined
): PlatformObjectSetAccessDecision {
  const normalized = normalizedObjectSetAccess(access, "read");
  return {
    ok: true,
    mode: normalized.mode,
    checkedAt: new Date().toISOString(),
    principal: normalized.principal,
    reason: "Saved ObjectSet list is filtered by the supplied principal."
  };
}

export function objectSetAccessDecision(
  record: PlatformSavedObjectSetRecord,
  access: PlatformObjectSetAccessRequest | undefined,
  fallbackMode: PlatformObjectSetAccessMode,
  policies: PlatformObjectSetPolicyDescriptor[] = []
): PlatformObjectSetAccessDecision {
  const normalized = normalizedObjectSetAccess(access, fallbackMode);
  const policyId = textValue(record.securityPolicyId);
  const policy = policyId ? objectSetPolicyMap(policies).get(objectSetPolicyKey(policyId)) : undefined;
  const checkedAt = new Date().toISOString();
  const scopeMismatch = objectSetScopeMismatch(record, access, {
    allowSameProjectCrossResource: normalized.mode !== "write" && Boolean(policyId && publicObjectSetPolicy(policyId, policy))
  });
  if (scopeMismatch) {
    return {
      ok: false,
      mode: normalized.mode,
      checkedAt,
      principal: normalized.principal,
      ...(policyId ? { policyId } : {}),
      reason: scopeMismatch
    };
  }
  if (policy && policyId && objectSetPolicyStatus(policy) !== "active") {
    return {
      ok: false,
      mode: normalized.mode,
      checkedAt,
      principal: normalized.principal,
      policyId,
      reason: `Saved ObjectSet policy ${policyId} is ${objectSetPolicyStatus(policy)} and cannot grant access.`,
      requiredPermissions: objectSetPolicyAcceptedPermissions(normalized.mode, policyId, policy)
    };
  }

  const principalId = normalized.principal.id?.toLowerCase();
  const owner = textValue(record.owner)?.toLowerCase();
  if (owner && principalId && owner === principalId) {
    return {
      ok: true,
      mode: normalized.mode,
      checkedAt,
      principal: normalized.principal,
      ...(policyId ? { policyId } : {}),
      reason: "Saved ObjectSet principal matches the owner."
    };
  }

  if (principalHasAnyRoleOrPermission(normalized.principal, {
    permissions: [PLATFORM_PERMISSION_PLATFORM_ADMIN]
  })) {
    return {
      ok: true,
      mode: normalized.mode,
      checkedAt,
      principal: normalized.principal,
      ...(policyId ? { policyId } : {}),
      reason: "Saved ObjectSet principal is a platform administrator."
    };
  }

  if (policyId && publicObjectSetPolicy(policyId, policy)) {
    return {
      ok: true,
      mode: normalized.mode,
      checkedAt,
      principal: normalized.principal,
      policyId,
      reason: "Saved ObjectSet policy is public."
    };
  }

  if (!policyId) {
    return {
      ok: false,
      mode: normalized.mode,
      checkedAt,
      principal: normalized.principal,
      reason: "Saved ObjectSet has no security policy and is private by default."
    };
  }

  if (!objectSetPolicyAllowsMode(normalized.mode, policy)) {
    return {
      ok: false,
      mode: normalized.mode,
      checkedAt,
      principal: normalized.principal,
      policyId,
      reason: `Saved ObjectSet policy ${policyId} does not allow ${normalized.mode} access.`,
      requiredPermissions: objectSetPolicyAcceptedPermissions(normalized.mode, policyId, policy)
    };
  }

  if (principalHasObjectSetAccess(normalized.principal, normalized.mode, policyId, policy)) {
    return {
      ok: true,
      mode: normalized.mode,
      checkedAt,
      principal: normalized.principal,
      policyId,
      reason: "Saved ObjectSet principal belongs to an accepted group or has an explicit ObjectSet permission."
    };
  }

  return {
    ok: false,
    mode: normalized.mode,
    checkedAt,
    principal: normalized.principal,
    policyId,
    reason: `Saved ObjectSet ${record.objectSetId} is protected by policy ${policyId}.`,
    requiredPermissions: objectSetPolicyAcceptedPermissions(normalized.mode, policyId, policy)
  };
}

function objectSetScopeMismatch(
  record: PlatformSavedObjectSetRecord,
  access: PlatformObjectSetAccessRequest | undefined,
  options: { allowSameProjectCrossResource: boolean }
): string | undefined {
  if (accessCanUseFullObjectScope(access)) {
    return undefined;
  }
  const expectedProjectId = textValue(access?.projectId);
  const expectedResourceId = textValue(access?.resourceId);
  const expectedResourceType = textValue(access?.resourceType);
  const projectId = textValue(record.projectId) ?? textValue(record.query.projectId);
  const resourceId = textValue(record.resourceId) ?? textValue(record.query.resourceId);
  const resourceType = textValue(record.resourceType) ?? textValue(record.query.resourceType);
  if (!expectedProjectId && !expectedResourceId && !expectedResourceType) {
    if (projectId || resourceId || resourceType) {
      return `Saved ObjectSet ${record.objectSetId} is project scoped and requires an explicit project scope.`;
    }
    return undefined;
  }
  if (expectedProjectId && projectId !== expectedProjectId) {
    return `Saved ObjectSet ${record.objectSetId} is outside project scope ${expectedProjectId}.`;
  }
  if (expectedResourceId && resourceId !== expectedResourceId && !options.allowSameProjectCrossResource) {
    return `Saved ObjectSet ${record.objectSetId} is outside resource scope ${expectedResourceId}.`;
  }
  if (expectedResourceType && resourceType !== expectedResourceType && !options.allowSameProjectCrossResource) {
    return `Saved ObjectSet ${record.objectSetId} is outside resource type scope ${expectedResourceType}.`;
  }
  return undefined;
}

function normalizedObjectSetAccess(
  access: PlatformObjectSetAccessRequest | undefined,
  fallbackMode: PlatformObjectSetAccessMode
): { mode: PlatformObjectSetAccessMode; principal: PlatformObjectSetPrincipal } {
  return {
    mode: access?.mode ?? fallbackMode,
    principal: normalizeObjectSetPrincipal(access?.principal)
  };
}

export function normalizeObjectSetPrincipal(
  principal: PlatformObjectSetPrincipal | undefined
): PlatformObjectSetPrincipal {
  return normalizePlatformPrincipal(principal, DEFAULT_OBJECT_SET_PRINCIPAL) as PlatformObjectSetPrincipal;
}

function principalHasObjectSetAccess(
  principal: PlatformObjectSetPrincipal,
  mode: PlatformObjectSetAccessMode,
  policyId: string,
  policy?: PlatformObjectSetPolicyDescriptor
): boolean {
  if (policy?.roles?.length) return false;
  const principalGroups = new Set((principal.groups ?? []).map(normalizedAuthority));
  if ((policy?.groupIds ?? []).some((groupId) => principalGroups.has(normalizedAuthority(groupId)))) return true;
  return principalHasAnyRoleOrPermission(principal, {
    permissions: [
      ...objectSetPolicyAcceptedPermissions(mode, policyId, policy),
      ...requiredObjectSetPermissions(mode, policyId)
    ]
  });
}

function normalizedAuthority(value: string): string {
  return value.trim().toLowerCase();
}

function textValue(value: string | undefined): string | undefined {
  const text = value?.trim();
  return text || undefined;
}
