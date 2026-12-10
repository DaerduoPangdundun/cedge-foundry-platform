import { FoundryConfigError, type FoundryConfigValidationContext } from "../contracts/foundry_config_types.js";
import type { PlatformTenantScope } from "../../tenancy/platform_tenant_scope.js";
import type { FoundryConfigDraftKind } from "#shared/foundry-config";
import type {
  PlatformObjectSecurityReferenceValidationRequest,
  PlatformObjectSecurityReferenceValidationResponse
} from "#shared/identity";

export interface FoundryConfigObjectSecurityReferenceSource {
  kind?: FoundryConfigDraftKind;
  payload?: unknown;
  objectType?: unknown;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function objectTypeCandidates(source: FoundryConfigObjectSecurityReferenceSource): unknown[] {
  const payload = isRecord(source.payload) ? source.payload : undefined;
  const candidates: unknown[] = [source.objectType];
  if (source.kind === "ontology_object_type" && payload) candidates.push(payload);
  if (payload) {
    candidates.push(payload.objectType);
    if (Array.isArray(payload.objectTypes)) candidates.push(...payload.objectTypes);
  }
  return candidates;
}

function actionTypeCandidates(source: FoundryConfigObjectSecurityReferenceSource): unknown[] {
  const payload = isRecord(source.payload) ? source.payload : undefined;
  const candidates: unknown[] = [];
  if (source.kind === "action_type" && payload) candidates.push(payload);
  if (payload) {
    candidates.push(payload.actionType);
    if (Array.isArray(payload.actionTypes)) candidates.push(...payload.actionTypes);
  }
  return candidates;
}

export function foundryConfigDraftChangesObjectSecurity(
  source: FoundryConfigObjectSecurityReferenceSource
): boolean {
  return objectTypeCandidates(source).some((candidate) => isRecord(candidate)
    && Object.prototype.hasOwnProperty.call(candidate, "security"))
    || actionTypeCandidates(source).some((candidate) => {
      if (!isRecord(candidate)) return false;
      const authorization = candidate.authorization;
      if (!isRecord(authorization)) return false;
      return Object.prototype.hasOwnProperty.call(authorization, "accessConstraints")
        || ["requiredActorMarkings", "allowedObjectMarkings", "blockedObjectMarkings"]
          .some((field) => Array.isArray(authorization[field]) && authorization[field].length > 0);
    });
}

export function foundryConfigObjectSecurityReferences(
  source: FoundryConfigObjectSecurityReferenceSource
): PlatformObjectSecurityReferenceValidationRequest {
  const references: PlatformObjectSecurityReferenceValidationRequest = {
    userIds: [],
    groupIds: [],
    roleIds: [],
    permissionIds: []
  };
  for (const candidate of objectTypeCandidates(source)) {
    if (!isRecord(candidate) || !isRecord(candidate.security)) continue;
    const policies = [
      ...(Array.isArray(candidate.security.objectPolicies) ? candidate.security.objectPolicies : []),
      ...(Array.isArray(candidate.security.propertyPolicies) ? candidate.security.propertyPolicies : [])
    ];
    for (const policy of policies) {
      if (!isRecord(policy) || !isRecord(policy.principalRequirements)) continue;
      for (const key of ["userIds", "groupIds", "roleIds", "permissionIds"] as const) {
        const values = policy.principalRequirements[key];
        if (!Array.isArray(values)) continue;
        references[key].push(...values.filter((value): value is string => typeof value === "string"));
      }
    }
  }
  for (const key of ["userIds", "groupIds", "roleIds", "permissionIds"] as const) {
    references[key] = [...new Set(references[key].map((value) => value.trim()).filter(Boolean))];
  }
  return references;
}

export function hasFoundryConfigObjectSecurityReferences(
  references: PlatformObjectSecurityReferenceValidationRequest
): boolean {
  return Object.values(references).some((values) => values.length > 0);
}

export function foundryConfigObjectSecurityReferenceIssues(
  validation: PlatformObjectSecurityReferenceValidationResponse
): string[] {
  const invalid = [
    ["unknown users", validation.unknownUserIds],
    ["disabled users", validation.disabledUserIds],
    ["unknown groups", validation.unknownGroupIds],
    ["disabled groups", validation.disabledGroupIds],
    ["unknown roles", validation.unknownRoleIds],
    ["unknown permissions", validation.unknownPermissionIds]
  ] as const;
  return invalid
    .filter(([, values]) => values.length > 0)
    .map(([label, values]) => `${label}: ${values.slice(0, 10).join(", ")}${values.length > 10 ? "…" : ""}`);
}

export async function validateFoundryConfigObjectSecurityReferences(
  draft: FoundryConfigObjectSecurityReferenceSource,
  context: FoundryConfigValidationContext,
  tenant: PlatformTenantScope,
): Promise<string[]> {
  const references = foundryConfigObjectSecurityReferences(draft);
  if (!hasFoundryConfigObjectSecurityReferences(references)) return [];
  if (!context.validateObjectSecurityReferences) {
    throw new FoundryConfigError(
      "object security reference validation is unavailable",
      503,
    );
  }
  try {
    const validation = await context.validateObjectSecurityReferences(
      references,
      tenant,
    );
    const issues = foundryConfigObjectSecurityReferenceIssues(validation);
    return issues.length
      ? [`object security policy references are invalid (${issues.join("; ")})`]
      : [];
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const status =
      typeof (error as { status?: unknown })?.status === "number"
        ? (error as { status: number }).status
        : 503;
    if (status >= 500) {
      throw new FoundryConfigError(
        `object security reference validation is unavailable: ${message}`,
        503,
      );
    }
    return [`object security policy references are invalid (${message})`];
  }
}
