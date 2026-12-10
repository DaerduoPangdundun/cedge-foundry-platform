import type {
  PlatformObjectSetAccessRequest,
  PlatformObjectSetPolicyDescriptor,
  PlatformSavedObjectSetRecord
} from "../../../core/runtime/platform_runtime_services.js";
import type { PlatformObjectQueryRequest } from "#shared/objects";
import { PlatformPersistenceConflictError } from "../../../core/persistence/platform_persistence_helpers.js";
import type { PlatformTenantScope } from "../../tenancy/platform_tenant_scope.js";
import type {
  PlatformObjectIndexPersistence,
  PlatformObjectIndexSecurityPlan
} from "./platform_object_index_persistence.js";
import { encodePlatformObjectSetMemberCursor } from "./platform_object_index_persistence.js";
import { assertObjectIndexPageSnapshot } from "./platform_object_index_pagination.js";
import { assertSavedObjectSetMembershipVersion, objectSetMemberPageRequest } from "./platform_object_set_member_pagination.js";
import { assertSavedObjectSetDerivationChain } from "../sets/platform_object_set_derivation_chain.js";
import {
  platformObjectSetDerivedMembershipVersion
} from "../sets/platform_object_set_membership_version.js";
import {
  savedObjectSetDataScope,
  unique,
  type PlatformSavedObjectSetPage
} from "../sets/platform_object_saved_sets.js";
import { objectSetAccessDecision, PlatformObjectSetAccessDeniedError } from "../access/platform_object_set_access.js";
import { objectRecordVisibleForRequest } from "../query/platform_object_query.js";
import {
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
  securityForSourceType?(objectTypeId: string): PlatformObjectIndexSecurityPlan;
  store: PlatformObjectIndexPersistence;
  listPolicyRecords(): Promise<PlatformObjectSetPolicyDescriptor[]>;
  readSavedObjectSet(source: PlatformSavedObjectSetRecord, security: PlatformObjectIndexSecurityPlan): Promise<PlatformSavedObjectSetPage | null | undefined>;
}

export async function readDerivedSavedObjectSetPage(
  input: DerivedSavedObjectSetReadInput
): Promise<PlatformSavedObjectSetPage | undefined> {
  const { saved, access, options, snapshotId, namespace, tenant, security, store } = input;
  const derivation = saved.derivation;
  if (!derivation || !saved.objectTypeId) return undefined;
  const { cursor, scopeKey, expectedMembershipVersion } = objectSetMemberPageRequest(namespace, "derived_saved_object_set", saved.objectSetId, {
    ...tenant, objectTypeId: saved.objectTypeId, cursor: options.objectIdsCursor
  });
  assertObjectIndexPageSnapshot(cursor?.snapshotId, snapshotId);
  const sources = await store.getSavedObjectSetSourceChain(namespace, derivation.sourceObjectSetId, tenant);
  assertSavedObjectSetDerivationChain(saved, sources);
  const policies = await input.listPolicyRecords();
  for (const source of sources) {
    const decision = objectSetAccessDecision(source, access, "read", policies);
    if (!decision.ok) throw new PlatformObjectSetAccessDeniedError(decision);
  }
  const chain = [saved, ...sources].reverse();
  let source = chain[0]!;
  let sourceSecurity = input.securityForSourceType?.(source.objectTypeId!) ?? security;
  const initial = await input.readSavedObjectSet(source, sourceSecurity);
  if (!initial || initial.hasMore) {
    throw new PlatformPersistenceConflictError("Derived ObjectSet source membership exceeds the 1000-object limit.");
  }
  let records = initial.records;
  let membershipVersion = initial.membershipVersion ?? source.membershipVersion;
  for (const target of chain.slice(1)) {
    const derivation = target.derivation!;
    const targetScope = savedObjectSetDataScope(target);
    const targetSecurity = target === saved ? security : input.securityForSourceType?.(target.objectTypeId!) ?? security;
    membershipVersion = platformObjectSetDerivedMembershipVersion({
      snapshotId, sourceMembershipVersion: membershipVersion, derivation, projectId: targetScope.projectId,
      targetSecurity
    });
    if (target === saved) assertSavedObjectSetMembershipVersion(expectedMembershipVersion, membershipVersion);
    const links = records.length ? await store.listLinks(namespace, {
      ...tenant, expectedSnapshotId: snapshotId,
      sourceObjectTypeId: source.objectTypeId,
      sourceObjectIds: records.map(record => record.objectId),
      targetObjectTypeId: derivation.targetObjectTypeId,
      linkTypeIds: derivation.linkTypeIds,
      sourceSecurity, linkedSecurity: targetSecurity,
      limit: 1001
    }) : [];
    if (links.length > 1000) {
      throw new PlatformPersistenceConflictError("Derived ObjectSet link projection exceeds the 1000-link limit.");
    }
    const targetIds = unique(links.map(link => link.targetObjectId)).sort();
    const targetRecords = await store.getObjects(namespace, targetIds.map(objectId => ({ objectTypeId: derivation.targetObjectTypeId, objectId })), {
      ...tenant, security: targetSecurity, expectedSnapshotId: snapshotId
    });
    const visible = new Map(targetRecords.filter(record =>
      record.objectTypeId === derivation.targetObjectTypeId && objectRecordVisibleForRequest(record, {
        projectId: targetScope.projectId, scope: target.query.scope
      })
    ).map(record => [record.objectId, record]));
    records = targetIds.flatMap(id => {
      const record = visible.get(id);
      return record ? [record] : [];
    });
    source = target;
    sourceSecurity = targetSecurity;
  }
  const limit = savedObjectSetRecordPreviewLimit(options);
  const start = Math.min(cursor?.ordinal ?? 0, records.length);
  const pageRecords = records.slice(start, start + limit);
  const hasMore = start + pageRecords.length < records.length;
  return {
    objectIds: pageRecords.map(record => record.objectId),
    total: records.length,
    membershipVersion,
    sourceObjectSets: sources,
    totalMode: "exact",
    hasMore,
    limit,
    ...(options.objectIdsCursor ? { cursor: options.objectIdsCursor } : {}),
    ...(hasMore ? {
      nextCursor: encodePlatformObjectSetMemberCursor({ ordinal: start + pageRecords.length, scopeKey, membershipVersion, snapshotId })
    } : {}),
    records: pageRecords
  };
}
