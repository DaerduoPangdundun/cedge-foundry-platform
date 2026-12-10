import type { RegisteredToolDescriptor, ToolCallRecord } from "#shared";
import type { PlatformObjectSetAccessRequest, PlatformSystemService } from "../../core/runtime/platform_runtime_services.js";
import type { PlatformProjectAccessOptions } from "../../platform/projects/platform_project_contract.js";
import {
  agentObjectReadAccess,
  verifiedAgentObjectAccess
} from "../../platform/agents/access/platform_agent_object_access.js";
import type { PlatformCoreAgentProviderActor, PlatformCoreAgentRuntimeFilters } from "./platform_core_runtime_tool_types.js";

export function throwIfAborted(signal: AbortSignal | undefined): void {
  if (!signal?.aborted) return;
  const reason = signal.reason;
  throw reason instanceof Error ? reason : new Error("platform tool run aborted");
}

export function recordValue(input: unknown): Record<string, unknown> {
  return input && typeof input === "object" && !Array.isArray(input)
    ? input as Record<string, unknown>
    : {};
}

export function stringValue(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

export function localizedTextValue(value: unknown): string | undefined {
  if (typeof value === "string" && value.trim()) return value.trim();
  const record = recordValue(value);
  return stringValue(record.default);
}

export function recordArray(value: unknown): Record<string, unknown>[] {
  return Array.isArray(value)
    ? value.map(recordValue).filter((record) => Object.keys(record).length > 0)
    : [];
}

export function stringArrayValue(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === "string" && Boolean(item.trim())).map((item) => item.trim())
    : [];
}

export function uniqueById<T>(items: T[], id: (item: T) => string | undefined): T[] {
  const seen = new Set<string>();
  return items.filter((item) => {
    const key = id(item);
    if (!key) return true;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export function firstStringValue(...values: unknown[]): string | undefined {
  for (const value of values) {
    const string = stringValue(value);
    if (string) return string;
  }
  return undefined;
}

export function numericValue(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim()) {
    const parsed = Number(value.replace(/[$,%\s,]/g, ""));
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

export function numberLimit(value: unknown, fallback: number, max: number): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
  return Math.max(1, Math.min(Math.floor(value), max));
}

export function toolCall(tool: RegisteredToolDescriptor, input: unknown, resultSummary: string): ToolCallRecord {
  return {
    name: tool.name,
    permission: tool.permission,
    input,
    resultSummary
  };
}

export function queryFromAgentInput(input: unknown): string {
  const record = recordValue(input);
  const textInput = typeof input === "string" ? input.trim() : "";
  const query = stringValue(record.query)
    ?? stringValue(record.message)
    ?? textInput;
  return query || "agent request";
}

export function objectTypeFromAgentInput(input: unknown): string | undefined {
  const record = recordValue(input);
  const explicit = stringValue(record.objectTypeId);
  if (explicit) return explicit;
  const variables = Array.isArray(record.applicationVariables) ? record.applicationVariables : [];
  for (const variable of variables) {
    const objectTypeId = stringValue(recordValue(variable).objectTypeId);
    if (objectTypeId) return objectTypeId;
  }
  return undefined;
}

export function projectIdFromAgentInput(input: unknown): string | undefined {
  const record = recordValue(input);
  const binding = recordValue(record.projectBinding);
  return stringValue(record.projectId) ?? stringValue(binding.projectId);
}

export function objectProjectIdFromAgentInput(input: unknown): string | undefined {
  const record = recordValue(input);
  const toolConfig = recordValue(record.toolConfig);
  return firstStringValue(
    record.objectProjectId,
    record.dataProjectId,
    toolConfig.objectProjectId,
    toolConfig.dataProjectId,
    projectIdFromAgentInput(input)
  );
}

export function objectResourceIdFromAgentInput(input: unknown): string | undefined {
  const record = recordValue(input);
  const toolConfig = recordValue(record.toolConfig);
  return firstStringValue(
    record.objectResourceId,
    record.dataResourceId,
    record.datasetResourceId,
    toolConfig.objectResourceId,
    toolConfig.dataResourceId,
    toolConfig.datasetResourceId
  );
}

export function objectResourceTypeFromAgentInput(input: unknown): string | undefined {
  const record = recordValue(input);
  const toolConfig = recordValue(record.toolConfig);
  return firstStringValue(
    record.objectResourceType,
    record.dataResourceType,
    record.datasetResourceType,
    toolConfig.objectResourceType,
    toolConfig.dataResourceType,
    toolConfig.datasetResourceType
  );
}

export function objectAccessFromAgentInput(
  input: unknown,
  projectId: string | undefined,
  resourceId: string | undefined,
  resourceType: string | undefined
): PlatformObjectSetAccessRequest | undefined {
  const verifiedAccess = verifiedAgentObjectAccess(input);
  if (verifiedAccess) {
    return agentObjectReadAccess(
      { actor: verifiedAccess.principal?.id },
      { projectId, resourceId, resourceType },
      verifiedAccess
    );
  }
  throw new Error("Agent object access requires server-owned authorization context");
}

export function platformSearchScopeFromAgentInput(input: unknown): NonNullable<Parameters<PlatformSystemService["search"]>[3]> {
  const record = recordValue(input);
  const binding = recordValue(record.projectBinding);
  const searchScope = stringValue(record.scope);
  const accountScope = searchScope === "account" || searchScope === "all" || searchScope === "cross_project";
  const access = projectAccessFromAgentInput(input);
  return {
    ...(!accountScope && projectIdFromAgentInput(input) ? { projectId: projectIdFromAgentInput(input) } : {}),
    ...(!accountScope && firstStringValue(record.resourceId, binding.resourceId) ? { resourceId: firstStringValue(record.resourceId, binding.resourceId) } : {}),
    ...(!accountScope && firstStringValue(record.resourceType, binding.resourceType) ? { resourceType: firstStringValue(record.resourceType, binding.resourceType) } : {}),
    ...access
  };
}

export function projectAccessFromAgentInput(input: unknown): PlatformProjectAccessOptions {
  const verified = verifiedAgentObjectAccess(input);
  const actor = verified?.principal?.id?.trim();
  const organizationId = verified?.organizationId?.trim();
  const spaceId = verified?.spaceId?.trim();
  if (!verified || !actor || !organizationId || !spaceId) {
    throw new Error("Agent project access requires server-owned authorization context");
  }
  const requestedProjectIds = Array.from(new Set([
    ...stringArrayValue(recordValue(input).projectIds),
    projectIdFromAgentInput(input)
  ].filter((value): value is string => Boolean(value))));
  if (verified.projectId && requestedProjectIds.some((projectId) => projectId !== verified.projectId)) {
    throw new Error("Agent project target is outside the server-verified project scope");
  }
  return {
    actor,
    organizationId,
    spaceId,
    ...(verified.principal?.groups?.length ? { actorGroups: verified.principal.groups } : {})
  };
}

export function agentIdFromAgentInput(input: unknown): string | undefined {
  const record = recordValue(input);
  return firstStringValue(record.agentId, record.runtimeAgentId, record.agentResourceId);
}

export function agentRuntimeFiltersFromAgentInput(input: unknown): PlatformCoreAgentRuntimeFilters {
  const record = recordValue(input);
  const binding = recordValue(record.projectBinding);
  const projectId = projectIdFromAgentInput(input);
  const resourceId = firstStringValue(record.resourceId, binding.resourceId);
  const resourceType = resourceTypeFromAgentInput(input);
  return {
    ...(projectId ? { projectId } : {}),
    ...(resourceId ? { resourceId } : {}),
    ...(resourceType ? { resourceType } : {})
  };
}

export function agentRuntimeProviderActorFromAgentInput(input: unknown): PlatformCoreAgentProviderActor {
  const verified = verifiedAgentObjectAccess(input);
  const userId = verified?.principal?.id?.trim();
  const organizationId = verified?.organizationId?.trim();
  if (!verified || !userId || !organizationId) {
    throw new Error("Agent provider access requires server-owned authorization context");
  }
  const teamId = verified.principal?.groups?.find((group) => Boolean(group.trim()))?.trim();
  return {
    userId,
    organizationId,
    ...(teamId ? { teamId } : {})
  };
}

export function tenantScopeFromAgentInput(input: unknown): { organizationId?: string; spaceId?: string } {
  const verified = verifiedAgentObjectAccess(input);
  const organizationId = verified?.organizationId?.trim();
  const spaceId = verified?.spaceId?.trim();
  if (!organizationId || !spaceId) {
    throw new Error("Agent tenant access requires server-owned authorization context");
  }
  return { organizationId, spaceId };
}

export function projectIdsFromAgentInput(input: unknown): string[] {
  const record = recordValue(input);
  return Array.from(new Set([
    ...stringArrayValue(record.projectIds),
    projectIdFromAgentInput(input)
  ].filter((value): value is string => Boolean(value))));
}

export function resourceTypeFromAgentInput(input: unknown): string | undefined {
  const record = recordValue(input);
  const binding = recordValue(record.projectBinding);
  return firstStringValue(record.resourceType, binding.resourceType);
}

export function booleanValue(value: unknown, fallback = false): boolean {
  if (typeof value === "boolean") return value;
  if (typeof value === "string") {
    const normalized = value.trim().toLowerCase();
    if (["true", "yes", "1"].includes(normalized)) return true;
    if (["false", "no", "0"].includes(normalized)) return false;
  }
  return fallback;
}

export function statusFilterValue(value: unknown, fallback: string | null): string | null {
  const status = stringValue(value);
  if (!status) return fallback;
  return ["all", "any", "*"].includes(status.toLowerCase()) ? null : status;
}
