import { createHash } from "node:crypto";
import type { PlatformObjectIndexObjectListOptions, PlatformObjectIndexSecurityPlan } from "../index/platform_object_index_persistence.js";
import type { PlatformObjectSetDerivation } from "#shared/objects";

export const PLATFORM_OBJECT_SET_QUERY_MEMBERSHIP_PROJECTION_VERSION = "object-index-query-v3" as const;
export const PLATFORM_OBJECT_SET_DERIVED_MEMBERSHIP_PROJECTION_VERSION = "object-index-link-targets-v2" as const;

/**
 * Binds a materialized Saved ObjectSet membership to the immutable Object
 * Index snapshot and the complete query used to project it. A UI result page
 * is deliberately not part of this digest: cursors and preview limits must
 * never define governed membership.
 */
export function platformObjectSetQueryMembershipVersion(input: {
  snapshotId: string;
  query: PlatformObjectIndexObjectListOptions;
}): string {
  const {
    limit: _pageLimit,
    cursor: _pageCursor,
    ...membershipQuery
  } = input.query;
  const security = membershipQuery.security;
  const digest = platformObjectSetMembershipDigest({
    projectionVersion: PLATFORM_OBJECT_SET_QUERY_MEMBERSHIP_PROJECTION_VERSION,
    snapshotId: input.snapshotId,
    query: { ...membershipQuery, ...(security ? { security: platformObjectSetMembershipSecurity(security) } : {}) }
  });
  return `membership-v3:${digest}`;
}

export function platformObjectSetDerivedMembershipVersion(input: {
  snapshotId: string;
  sourceMembershipVersion: string;
  derivation: PlatformObjectSetDerivation;
  projectId?: string;
  targetSecurity?: PlatformObjectIndexSecurityPlan;
}): string {
  const digest = platformObjectSetMembershipDigest({
    projectionVersion: PLATFORM_OBJECT_SET_DERIVED_MEMBERSHIP_PROJECTION_VERSION,
    snapshotId: input.snapshotId,
    sourceMembershipVersion: input.sourceMembershipVersion,
    derivation: input.derivation,
    projectId: input.projectId,
    targetSecurity: input.targetSecurity && platformObjectSetMembershipSecurity(input.targetSecurity)
  });
  return `membership-v4:${digest}`;
}

export function platformObjectSetMembershipSecurity(security: PlatformObjectIndexSecurityPlan) {
  if (security.kind !== "object_security" || !security.datasourceAccess) return security;
  const { verifiedAt: _observationTime, ...datasourceAccess } = security.datasourceAccess;
  return { ...security, datasourceAccess };
}

export function platformObjectSetMembershipDigest(value: unknown): string {
  return createHash("sha256").update(stableJson(value)).digest("hex");
}

function stableJson(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(stableJson).join(",")}]`;
  return `{${Object.entries(value as Record<string, unknown>)
    .filter(([, entry]) => entry !== undefined)
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([key, entry]) => `${JSON.stringify(key)}:${stableJson(entry)}`)
    .join(",")}}`;
}
