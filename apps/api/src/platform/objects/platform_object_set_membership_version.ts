import { createHash } from "node:crypto";
import type { PlatformObjectIndexObjectListOptions } from "./platform_object_index_persistence.js";
import type { PlatformObjectSetDerivation } from "#shared/objects";

export const PLATFORM_OBJECT_SET_QUERY_MEMBERSHIP_PROJECTION_VERSION = "object-index-query-v3" as const;
export const PLATFORM_OBJECT_SET_DERIVED_MEMBERSHIP_PROJECTION_VERSION = "object-index-link-targets-v1" as const;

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
  const digest = createHash("sha256")
    .update(stableJson({
      projectionVersion: PLATFORM_OBJECT_SET_QUERY_MEMBERSHIP_PROJECTION_VERSION,
      snapshotId: input.snapshotId,
      query: membershipQuery
    }))
    .digest("hex");
  return `membership-v3:${digest}`;
}

export function platformObjectSetDerivedMembershipVersion(input: {
  snapshotId: string;
  sourceMembershipVersion: string;
  derivation: PlatformObjectSetDerivation;
  projectId?: string;
}): string {
  const digest = createHash("sha256")
    .update(stableJson({
      projectionVersion: PLATFORM_OBJECT_SET_DERIVED_MEMBERSHIP_PROJECTION_VERSION,
      snapshotId: input.snapshotId,
      sourceMembershipVersion: input.sourceMembershipVersion,
      derivation: input.derivation,
      projectId: input.projectId
    }))
    .digest("hex");
  return `membership-v4:${digest}`;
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
