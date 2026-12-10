import type { PlatformAgentProjectResourceFilters } from "../../agents/platform_agent_contract.js";

const MAX_ADDITIONAL_PROJECTS = 16;

/** Host configuration only: additions never change ordinary queue admission. */
export function parseSupervisionAdditionalProjectIds(raw?: string): string[] {
  if (raw === undefined || raw.trim() === "") return [];
  return normalizeProjectIds(raw.split(","));
}

function normalizeProjectIds(ids: readonly string[]): string[] {
  if (ids.length > MAX_ADDITIONAL_PROJECTS) throw new Error("Supervision accepts at most 16 additional projects");
  const normalized = ids.map(id => id.trim());
  if (normalized.some(id => !id || id.length > 200 || /[\s,*?/\\\x00-\x1f\x7f]/u.test(id))) {
    throw new Error("Supervision additional projects must be explicit nonempty project IDs");
  }
  return [...new Set(normalized)];
}

export function supervisionProjectScopes(
  primary: PlatformAgentProjectResourceFilters,
  additionalProjectIds: readonly string[] = []
): PlatformAgentProjectResourceFilters[] {
  const additions = normalizeProjectIds(additionalProjectIds);
  // An already unfiltered legacy scope stays a single query, without duplicate scans.
  if (!primary.projectId || !additions.length) return [{ ...primary }];
  if (!primary.organizationId || !primary.spaceId) {
    throw new Error("Additional supervision projects require an explicit organization and space");
  }
  return [...new Set([primary.projectId, ...additions])].map(projectId => ({ ...primary, projectId }));
}
