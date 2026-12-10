import type { PlatformProjectRecord, PlatformProjectResourceReadAccessPolicy } from "#shared/projects";
import { PlatformProjectError } from "../model/platform_project_errors.js";

/** Restrictions belong to the project, so rebuilding or replacing a Dataset
 * cannot accidentally remove its raw-resource access policy. */
export function normalizeProjectResourceReadAccess(value: unknown): PlatformProjectResourceReadAccessPolicy[] {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > 1_000)
    throw new PlatformProjectError("resourceReadAccess requires at most 1000 resource policies", 400);
  const ids = new Set<string>();
  const text = (input: unknown) => {
    if (typeof input !== "string" || !input.trim() || input !== input.trim() || input.length > 256)
      throw new PlatformProjectError("resourceReadAccess requires nonempty canonical identifiers", 400);
    return input;
  };
  const policies = value.map(item => {
    if (!item || typeof item !== "object" || Array.isArray(item)
      || Object.keys(item).some(key => !["resourceId", "principalIds"].includes(key))
      || !Array.isArray(item.principalIds) || item.principalIds.length > 200)
      throw new PlatformProjectError("invalid resourceReadAccess policy", 400);
    const resourceId = text(item.resourceId);
    if (ids.has(resourceId)) throw new PlatformProjectError("duplicate resourceReadAccess resource", 400);
    ids.add(resourceId);
    return { resourceId, principalIds: [...new Set<string>(item.principalIds.map(text))].sort() };
  });
  if (Buffer.byteLength(JSON.stringify(policies)) > 1024 * 1024)
    throw new PlatformProjectError("resourceReadAccess exceeds its policy budget", 413);
  return policies.sort((left, right) => left.resourceId.localeCompare(right.resourceId));
}

export function projectResourceReadExclusions(project: PlatformProjectRecord,
  principal: { actor?: string; actorGroups?: readonly string[] }): string[] {
  const ids = new Set([principal.actor, ...(principal.actorGroups ?? [])]
    .filter((id): id is string => Boolean(id)).map(id => id.toLowerCase()));
  return normalizeProjectResourceReadAccess(project.resourceReadAccess)
    .filter(policy => !policy.principalIds.some(id => ids.has(id.toLowerCase())))
    .map(policy => policy.resourceId);
}

export function assertProjectResourceReadAccess(project: PlatformProjectRecord, resourceId: string,
  principal: { actor?: string; actorGroups?: readonly string[] }): void {
  if (projectResourceReadExclusions(project, principal).includes(resourceId))
    throw new PlatformProjectError("project resource read is forbidden by resource policy", 403);
}
