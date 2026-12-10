import { PlatformPersistenceConflictError } from "../../../core/persistence/platform_persistence_helpers.js";
import { platformTenantScope } from "../../tenancy/platform_tenant_scope.js";
import { platformObjectSetMembershipDigest, platformObjectSetMembershipSecurity } from "../sets/platform_object_set_membership_version.js";
import {
  decodePlatformObjectSetMemberCursor,
  type PlatformObjectSetHistoryWindowOptions,
  type PlatformObjectSetMemberCollectionKind,
  type PlatformObjectSetMemberListOptions
} from "./platform_object_index_persistence.js";

export function objectSetMemberPageRequest(
  namespace: string,
  collectionKind: PlatformObjectSetMemberCollectionKind | "derived_saved_object_set",
  objectSetId: string,
  options: PlatformObjectSetMemberListOptions | PlatformObjectSetHistoryWindowOptions
) {
  const cursor = decodePlatformObjectSetMemberCursor(options.cursor);
  if (collectionKind === "object_set") {
    return { cursor, scopeKey: undefined, expectedMembershipVersion: undefined };
  }

  const { organizationId, spaceId } = platformTenantScope(options);
  const window = "spatialWindow" in options
    ? [options.at, options.spatialWindow, platformObjectSetMembershipSecurity(options.security)]
    : null;
  const scopeKey = platformObjectSetMembershipDigest([
    collectionKind, organizationId, spaceId, namespace, objectSetId, options.objectTypeId ?? null, window
  ]);
  const requiresSnapshot = window !== null || collectionKind === "derived_saved_object_set";
  if (options.cursor && (!cursor?.membershipVersion || cursor.scopeKey !== scopeKey || (requiresSnapshot && !cursor.snapshotId))) {
    throw new PlatformPersistenceConflictError("Saved ObjectSet cursor has expired. Run the query again from the first page.");
  }
  if (cursor) assertSavedObjectSetMembershipVersion(options.expectedMembershipVersion, cursor.membershipVersion);
  return { cursor, scopeKey, expectedMembershipVersion: cursor?.membershipVersion ?? options.expectedMembershipVersion };
}

export function assertSavedObjectSetMembershipVersion(expected: string | undefined, actual: string | undefined): void {
  if (expected !== undefined && expected !== actual) {
    throw new PlatformPersistenceConflictError("Saved ObjectSet membership changed. Run the query again from the first page.");
  }
}
