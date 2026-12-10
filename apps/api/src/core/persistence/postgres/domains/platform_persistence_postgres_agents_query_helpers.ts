import type { PlatformAgentPersistenceFilters } from "../../../../platform/agents/support/platform_agent_persistence.js";

export function addProjectFilters(where: string[], params: unknown[], filters: PlatformAgentPersistenceFilters): void {
  if (filters.projectId) {
    params.push(filters.projectId);
    where.push(`project_id = $${params.length}`);
  }
  if (filters.resourceId) {
    params.push(filters.resourceId);
    where.push(`resource_id = $${params.length}`);
  }
  if (filters.resourceType) {
    params.push(filters.resourceType);
    where.push(`resource_type = $${params.length}`);
  }
}

export function normalizedExcludeProjectIds(values: string[] | undefined): string[] {
  return Array.from(new Set((values ?? []).map((value) => value.trim()).filter(Boolean)));
}

export function addQualifiedProjectFilters(
  where: string[],
  params: unknown[],
  filters: PlatformAgentPersistenceFilters,
  alias: string
): void {
  if (filters.projectId) {
    params.push(filters.projectId);
    where.push(`${alias}.project_id = $${params.length}`);
  }
  if (filters.resourceId) {
    params.push(filters.resourceId);
    where.push(`${alias}.resource_id = $${params.length}`);
  }
  if (filters.resourceType) {
    params.push(filters.resourceType);
    where.push(`${alias}.resource_type = $${params.length}`);
  }
}

export function validIsoDate(value: unknown): string | undefined {
  if (typeof value !== "string" || !value.trim()) return undefined;
  const timestamp = Date.parse(value);
  return Number.isFinite(timestamp) ? new Date(timestamp).toISOString() : undefined;
}

export function isoDateValue(value: unknown): string | undefined {
  if (value instanceof Date && Number.isFinite(value.getTime())) return value.toISOString();
  return validIsoDate(value);
}

export function numberValue(value: unknown): number | undefined {
  const number = typeof value === "number" ? value : typeof value === "string" ? Number(value) : NaN;
  return Number.isFinite(number) ? number : undefined;
}
