import type {
  PlatformObjectRecord,
  PlatformObjectSetAccessRequest,
  PlatformObjectSetPolicyDescriptor,
  PlatformSavedObjectSetRecord
} from "../../core/runtime/platform_runtime_services.js";
import type { PlatformObjectQueryRequest } from "#shared/objects";
import type { PlatformTenantScope } from "../tenancy/platform_tenant_scope.js";
import type {
  PlatformObjectIndexPersistence,
  PlatformObjectIndexSecurityPlan
} from "./platform_object_index_persistence.js";
import {
  decodePlatformObjectSetMemberCursor,
  encodePlatformObjectSetMemberCursor
} from "./platform_object_index_persistence.js";
import {
  platformObjectSetDerivedMembershipVersion
} from "./platform_object_set_membership_version.js";
import {
  savedObjectSetDataScope,
  unique,
  type PlatformSavedObjectSetPage
} from "./platform_object_saved_sets.js";
import { objectSetAccessDecision } from "./platform_object_set_access.js";
import { objectRecordVisibleForRequest } from "./platform_object_query.js";
import {
  objectRecordKey,
  savedObjectSetRecordPreviewLimit
} from "./platform_object_index_helpers.js";

export interface DerivedSavedObjectSetReadInput {
  saved: PlatformSavedObjectSetRecord;
  access?: PlatformObjectSetAccessRequest;
  options: Pick<PlatformObjectQueryRequest, "objectIdsLimit" | "objectIdsCursor">;
  snapshotId: string;
  namespace: string;
  tenant: PlatformTenantScope;
  security: PlatformObjectIndexSecurityPlan;
  store: PlatformObjectIndexPersistence;
  listPolicyRecords(): Promise<PlatformObjectSetPolicyDescriptor[]>;
  readSavedObjectSet(source: PlatformSavedObjectSetRecord): Promise<PlatformSavedObjectSetPage | null | undefined>;
}

export async function readDerivedSavedObjectSetPage(
  input: DerivedSavedObjectSetReadInput
): Promise<PlatformSavedObjectSetPage | undefined> {
  const { saved, access, options, snapshotId, namespace, tenant, security, store } = input;
  const derivation = saved.derivation;
  if (!derivation || !saved.objectTypeId) return undefined;
  if (derivation.sourceObjectSetId === saved.objectSetId) {
    throw new Error(`Saved ObjectSet ${saved.objectSetId} cannot derive from itself.`);
  }
  if (derivation.targetObjectTypeId !== saved.objectTypeId) {
    throw new Error(`Saved ObjectSet ${saved.objectSetId} target type does not match its derivation.`);
  }
  const source = await store.getSavedObjectSet(namespace, derivation.sourceObjectSetId, tenant);
  if (!source || !source.objectTypeId) {
    throw new Error(`Derived ObjectSet source ${derivation.sourceObjectSetId} is unavailable.`);
  }
  if (source.derivation) {
    throw new Error("Nested ObjectSet derivations are not supported by link-targets-v1.");
  }
  const sourceDecision = objectSetAccessDecision(
    source,
    access,
    "read",
    await input.listPolicyRecords()
  );
  if (!sourceDecision.ok) {
    throw new Error(`Derived ObjectSet source ${source.objectSetId} is not readable by the current principal.`);
  }
  const sourceScope = savedObjectSetDataScope(source);
  const targetScope = savedObjectSetDataScope(saved);
  if (sourceScope.projectId && targetScope.projectId && sourceScope.projectId !== targetScope.projectId) {
    throw new Error("Derived ObjectSets cannot cross project boundaries.");
  }
  const sourcePage = await input.readSavedObjectSet(source);
  if (!sourcePage || sourcePage.hasMore) {
    throw new Error("Derived ObjectSet source membership exceeds the governed 1000-object v1 bound.");
  }
  const links = sourcePage.objectIds.length
    ? await store.listLinks(namespace, {
      ...tenant,
      sourceObjectTypeId: source.objectTypeId,
      sourceObjectIds: sourcePage.objectIds,
      linkTypeIds: derivation.linkTypeIds,
      sourceSecurity: security,
      linkedSecurity: security,
      limit: 1001
    })
    : [];
  if (links.length > 1000) {
    throw new Error("Derived ObjectSet link projection exceeds the governed 1000-link v1 bound.");
  }
  const allTargetIds = unique(links.map((link) => link.targetObjectId)).sort();
  const limit = savedObjectSetRecordPreviewLimit(options);
  const cursor = decodePlatformObjectSetMemberCursor(options.objectIdsCursor);
  const start = Math.min(cursor?.ordinal ?? 0, allTargetIds.length);
  const pageIds = allTargetIds.slice(start, start + limit);
  const hasMore = start + pageIds.length < allTargetIds.length;
  const refs = pageIds.map((objectId) => ({
    objectTypeId: derivation.targetObjectTypeId,
    objectId
  }));
  const records = await store.getObjects(namespace, refs, { ...tenant, security });
  const visibility = {
    objectTypeId: derivation.targetObjectTypeId,
    ...(targetScope.projectId ? { projectId: targetScope.projectId } : {}),
    ...(saved.query.scope ? { scope: saved.query.scope } : {})
  };
  const byKey = new Map(records
    .filter((record) => objectRecordVisibleForRequest(record, visibility))
    .map((record) => [objectRecordKey(record.objectTypeId, record.objectId), record]));
  const visibleRecords = refs
    .map((ref) => byKey.get(objectRecordKey(ref.objectTypeId, ref.objectId)))
    .filter((record): record is PlatformObjectRecord => Boolean(record));
  return {
    objectIds: pageIds,
    total: allTargetIds.length,
    membershipVersion: platformObjectSetDerivedMembershipVersion({
      snapshotId,
      sourceMembershipVersion: sourcePage.membershipVersion ?? source.membershipVersion,
      derivation,
      projectId: targetScope.projectId
    }),
    totalMode: "exact",
    hasMore,
    limit,
    ...(options.objectIdsCursor ? { cursor: options.objectIdsCursor } : {}),
    ...(hasMore ? { nextCursor: encodePlatformObjectSetMemberCursor({ ordinal: start + pageIds.length }) } : {}),
    records: visibleRecords
  };
}
