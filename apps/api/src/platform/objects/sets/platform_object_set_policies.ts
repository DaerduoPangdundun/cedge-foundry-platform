import type {
  PlatformObjectSetAccessMode,
  PlatformObjectSetPolicyDescriptor,
  PlatformObjectSetPolicyResponse,
  PlatformObjectSetPolicyRegistryResponse,
  PlatformObjectSetPolicySaveRequest,
  PlatformObjectSetPolicyStatus,
  PlatformObjectSetPrincipal
} from "../../../core/runtime/platform_runtime_services.js";
import { principalHasAnyRoleOrPermission } from "../../identity/access/platform_principal.js";
import {
  PLATFORM_PERMISSION_OBJECT_SET_POLICY_MANAGE,
  PLATFORM_PERMISSION_PLATFORM_ADMIN
} from "../../identity/model/platform_auth_model.js";

export const OBJECT_SET_ACCESS_MODES: PlatformObjectSetAccessMode[] = ["read", "write", "use"];
export const OBJECT_SET_POLICY_STATUSES: PlatformObjectSetPolicyStatus[] = ["draft", "active", "retired"];

const BUILT_IN_OBJECT_SET_POLICY_IDS = [
  "public",
  "platform-public",
  "object-sets-public",
  "workshop-default",
  "agent-studio-default",
  "analysis-default"
];

export function objectSetPolicyRegistryResponse(
  observedPolicyIds: string[] = [],
  customPolicies: PlatformObjectSetPolicyDescriptor[] = []
): PlatformObjectSetPolicyRegistryResponse {
  const policiesById = new Map<string, PlatformObjectSetPolicyDescriptor>();
  for (const policyId of BUILT_IN_OBJECT_SET_POLICY_IDS) {
    policiesById.set(policyKey(policyId), builtInObjectSetPolicyDescriptor(policyId));
  }
  for (const policy of customPolicies.map(normalizeObjectSetPolicyDescriptor)) {
    if (!builtInObjectSetPolicy(policy.policyId)) {
      policiesById.set(policyKey(policy.policyId), policy);
    }
  }
  for (const policyId of unique(observedPolicyIds)) {
    const key = policyKey(policyId);
    if (!policiesById.has(key)) {
      policiesById.set(key, observedObjectSetPolicyDescriptor(policyId));
    }
  }
  const policies = Array.from(policiesById.values())
    .sort((left, right) => left.policyId.localeCompare(right.policyId));
  return {
    ok: true,
    kind: "object_set_policy_registry",
    generatedAt: new Date().toISOString(),
    total: policies.length,
    policies
  };
}

export function objectSetPolicyResponse(policy: PlatformObjectSetPolicyDescriptor): PlatformObjectSetPolicyResponse {
  return {
    ok: true,
    kind: "object_set_policy",
    generatedAt: new Date().toISOString(),
    policy: normalizeObjectSetPolicyDescriptor(policy)
  };
}

export function normalizeObjectSetPolicySaveRequest(
  request: PlatformObjectSetPolicySaveRequest,
  existing?: PlatformObjectSetPolicyDescriptor
): PlatformObjectSetPolicyDescriptor {
  const policyId = textValue(request.policyId);
  if (!policyId) {
    throw new Error("policyId is required");
  }
  if (builtInObjectSetPolicy(policyId)) {
    throw new Error(`Built-in ObjectSet policy cannot be overwritten: ${policyId}`);
  }
  if (request.roles?.length) {
    throw new Error("Saved ObjectSet policy roles are retired; use groupIds or explicit ObjectSet permissions");
  }
  const now = nextObjectSetPolicyUpdatedAt(existing?.updatedAt);
  return normalizeObjectSetPolicyDescriptor({
    policyId,
    label: textValue(request.label) ?? textToLabel(policyId),
    ...(textValue(request.description) ? { description: textValue(request.description) } : {}),
    status: normalizeObjectSetPolicyStatus(request.status ?? existing?.status ?? "draft"),
    public: request.public === true,
    modes: normalizeObjectSetPolicySaveModes(request.modes, existing?.modes),
    groupIds: normalizeList(request.groupIds),
    permissions: normalizeList(request.permissions),
    source: "custom",
    createdAt: existing?.createdAt ?? now,
    updatedAt: now,
    ...(textValue(request.actor) ? { updatedBy: textValue(request.actor) } : existing?.updatedBy ? { updatedBy: existing.updatedBy } : {})
  });
}

function nextObjectSetPolicyUpdatedAt(previous?: string): string {
  const candidate = new Date().toISOString();
  const previousMs = previous ? Date.parse(previous) : Number.NaN;
  const candidateMs = Date.parse(candidate);
  return Number.isFinite(previousMs) && candidateMs <= previousMs
    ? new Date(previousMs + 1).toISOString()
    : candidate;
}

export function normalizeObjectSetPolicyDescriptor(
  policy: PlatformObjectSetPolicyDescriptor
): PlatformObjectSetPolicyDescriptor {
  const policyId = textValue(policy.policyId) ?? "object-set-policy";
  const publicPolicy = policy.public === true || publicObjectSetPolicy(policyId);
  const modes = normalizeModes(policy.modes);
  return {
    policyId,
    label: textValue(policy.label) ?? textToLabel(policyId),
    ...(textValue(policy.description) ? { description: textValue(policy.description) } : {}),
    status: normalizeObjectSetPolicyStatus(policy.status),
    public: publicPolicy,
    modes,
    ...(publicPolicy || !policy.roles?.length ? {} : { roles: normalizeList(policy.roles) }),
    ...(publicPolicy ? {} : { groupIds: normalizeList(policy.groupIds) }),
    ...(publicPolicy ? {} : { permissions: normalizeList(policy.permissions) }),
    ...(policy.source ? { source: policy.source } : {}),
    ...(policy.createdAt ? { createdAt: policy.createdAt } : {}),
    ...(policy.updatedAt ? { updatedAt: policy.updatedAt } : {}),
    ...(policy.updatedBy ? { updatedBy: policy.updatedBy } : {})
  };
}

export function publicObjectSetPolicy(policyId: string, policy?: PlatformObjectSetPolicyDescriptor): boolean {
  return (policy ? objectSetPolicyStatus(policy) === "active" && policy.public === true : false) || builtInPublicObjectSetPolicy(policyId);
}

export function builtInObjectSetPolicy(policyId: string): boolean {
  return BUILT_IN_OBJECT_SET_POLICY_IDS.some((id) => policyKey(id) === policyKey(policyId));
}

export function requiredObjectSetPermissions(mode: PlatformObjectSetAccessMode, policyId: string): string[] {
  const policy = policyId.toLowerCase();
  return [
    "object-sets:*",
    `object-sets:${mode}`,
    `object-sets:${mode}:all`,
    `object-sets:${mode}:${policy}`,
    `object-sets:policy:${policy}`
  ];
}

export function objectSetPolicyAcceptedPermissions(
  mode: PlatformObjectSetAccessMode,
  policyId: string,
  policy?: PlatformObjectSetPolicyDescriptor
): string[] {
  if (policy?.permissions?.length) return normalizeList(policy.permissions);
  return requiredObjectSetPermissions(mode, policyId);
}

export function objectSetPolicyAllowsMode(
  mode: PlatformObjectSetAccessMode,
  policy?: PlatformObjectSetPolicyDescriptor
): boolean {
  return (!policy || objectSetPolicyStatus(policy) === "active") && (!policy || normalizeModes(policy.modes).includes(mode));
}

export function objectSetPolicyStatus(
  policy?: PlatformObjectSetPolicyDescriptor
): PlatformObjectSetPolicyStatus {
  return normalizeObjectSetPolicyStatus(policy?.status);
}

export function objectSetPolicyMap(
  policies: PlatformObjectSetPolicyDescriptor[] = []
): Map<string, PlatformObjectSetPolicyDescriptor> {
  const map = new Map<string, PlatformObjectSetPolicyDescriptor>();
  for (const policy of policies.map(normalizeObjectSetPolicyDescriptor)) {
    map.set(policyKey(policy.policyId), policy);
  }
  return map;
}

export function principalCanManageObjectSetPolicies(principal: PlatformObjectSetPrincipal | undefined): boolean {
  return principalHasAnyRoleOrPermission(principal, {
    permissions: [
      PLATFORM_PERMISSION_PLATFORM_ADMIN,
      "object-sets:*",
      "object-sets:policy:*",
      PLATFORM_PERMISSION_OBJECT_SET_POLICY_MANAGE
    ]
  });
}

export function objectSetPolicyKey(policyId: string): string {
  return policyKey(policyId);
}

function builtInObjectSetPolicyDescriptor(policyId: string): PlatformObjectSetPolicyDescriptor {
  return {
    ...observedObjectSetPolicyDescriptor(policyId),
    source: "builtin"
  };
}

function observedObjectSetPolicyDescriptor(policyId: string): PlatformObjectSetPolicyDescriptor {
  const publicPolicy = builtInPublicObjectSetPolicy(policyId);
  const normalizedPolicyId = policyId.toLowerCase();
  return {
    policyId,
    label: objectSetPolicyLabel(policyId),
    description: publicPolicy
      ? "Allows any principal to access the saved ObjectSet."
      : "Allows the owner, configured identity groups, or explicit ObjectSet permissions.",
    public: publicPolicy,
    modes: OBJECT_SET_ACCESS_MODES,
    ...(publicPolicy ? {} : { groupIds: [] }),
    ...(publicPolicy ? {} : { permissions: OBJECT_SET_ACCESS_MODES.flatMap((mode) => requiredObjectSetPermissions(mode, normalizedPolicyId)) }),
    source: "observed"
  };
}

function builtInPublicObjectSetPolicy(policyId: string): boolean {
  const normalized = policyKey(policyId);
  return normalized === "public" || normalized === "platform-public" || normalized === "object-sets-public";
}

function objectSetPolicyLabel(policyId: string): string {
  switch (policyId) {
    case "public":
      return "Public";
    case "platform-public":
      return "Platform public";
    case "object-sets-public":
      return "ObjectSets public";
    case "workshop-default":
      return "Workshop default";
    case "agent-studio-default":
      return "Agent Studio default";
    case "analysis-default":
      return "Analysis default";
    default:
      return textToLabel(policyId);
  }
}

function textToLabel(value: string): string {
  return value
    .split(/[-_\s]+/g)
    .filter(Boolean)
    .map((part) => `${part.slice(0, 1).toUpperCase()}${part.slice(1)}`)
    .join(" ") || "ObjectSet policy";
}

function normalizeModes(modes: PlatformObjectSetAccessMode[] | undefined): PlatformObjectSetAccessMode[] {
  const valid = new Set<PlatformObjectSetAccessMode>(OBJECT_SET_ACCESS_MODES);
  const normalized = uniqueModes((modes ?? OBJECT_SET_ACCESS_MODES).filter((mode): mode is PlatformObjectSetAccessMode => valid.has(mode)));
  return normalized.length ? normalized : OBJECT_SET_ACCESS_MODES;
}

function normalizeObjectSetPolicySaveModes(
  modes: PlatformObjectSetAccessMode[] | undefined,
  existingModes: PlatformObjectSetAccessMode[] | undefined
): PlatformObjectSetAccessMode[] {
  if (modes && modes.length === 0) {
    throw new Error("Saved ObjectSet policy must allow at least one access mode");
  }
  return normalizeModes(modes ?? existingModes ?? ["read"]);
}

function normalizeObjectSetPolicyStatus(status: PlatformObjectSetPolicyStatus | undefined): PlatformObjectSetPolicyStatus {
  return status && OBJECT_SET_POLICY_STATUSES.includes(status) ? status : "active";
}

function normalizeList(values: string[] | undefined): string[] {
  return unique((values ?? []).map((value) => value.trim()).filter(Boolean));
}

function policyKey(policyId: string): string {
  return policyId.trim().toLowerCase();
}

function textValue(value: string | undefined): string | undefined {
  const text = value?.trim();
  return text || undefined;
}

function unique(values: string[]): string[] {
  return Array.from(new Set(values.filter(Boolean)));
}

function uniqueModes(values: PlatformObjectSetAccessMode[]): PlatformObjectSetAccessMode[] {
  return Array.from(new Set(values.filter(Boolean)));
}
