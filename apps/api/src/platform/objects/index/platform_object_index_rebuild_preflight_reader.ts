import type {
  PlatformObjectRecord,
  PlatformObjectSetAccessRequest,
  PlatformObjectSetPolicyDescriptor
} from "../../../core/runtime/platform_runtime_services.js";
import type {
  PlatformObjectSetIndexRebuildPreflightReadOptions,
  PlatformObjectSetIndexRebuildPreflightResponse
} from "#shared/objects";
import type { PlatformTenantScope } from "../../tenancy/platform_tenant_scope.js";
import type {
  PlatformObjectIndexPersistence,
  PlatformObjectIndexSecurityPlan
} from "./platform_object_index_persistence.js";
import { platformObjectSetHistoryCoverageSummary } from "./platform_object_index_persistence.js";
import { objectIndexRebuildPreflightMemberLimit } from "./platform_object_index_limits.js";
import { objectSetAccessDecision } from "../access/platform_object_set_access.js";
import { hashObjectSetRequest } from "../sets/platform_object_saved_sets.js";
import {
  canonicalObjectIndexRecords,
  objectIndexRebuildPreflightStep,
  projectProjectionSourceAccess,
  rebuildPreflightRecommendation
} from "./platform_object_index_helpers.js";
import { spatialPosition } from "#shared/spatial";

export interface ObjectIndexRebuildPreflightReadInput {
  objectSetId: string;
  options: PlatformObjectSetIndexRebuildPreflightReadOptions;
  access?: PlatformObjectSetAccessRequest;
  namespace: string;
  tenant: PlatformTenantScope;
  security: PlatformObjectIndexSecurityPlan;
  store: PlatformObjectIndexPersistence;
  listPolicyRecords(): Promise<PlatformObjectSetPolicyDescriptor[]>;
  getSourceRecords(access?: PlatformObjectSetAccessRequest): Promise<PlatformObjectRecord[]>;
}

export async function readObjectIndexRebuildPreflight(
  input: ObjectIndexRebuildPreflightReadInput
): Promise<PlatformObjectSetIndexRebuildPreflightResponse | null> {
  const { objectSetId, options, access, namespace, tenant, security, store } = input;
  const generatedAt = new Date().toISOString();
  const saved = await store.getSavedObjectSet(namespace, objectSetId, tenant);
  if (!saved) return null;
  const decision = objectSetAccessDecision(saved, access, "read", await input.listPolicyRecords());
  if (!decision.ok) return null;
  if (options.objectTypeId && saved.objectTypeId && options.objectTypeId !== saved.objectTypeId) return null;
  if (!store.queryObjectSetHistoryWindow) {
    throw new Error("Configured Object Index persistence does not support rebuild preflight coverage reads.");
  }
  const objectTypeId = options.objectTypeId ?? saved.objectTypeId;
  const scanLimit = objectIndexRebuildPreflightMemberLimit();
  const members: Array<{ objectTypeId?: string; objectId: string; ordinal: number }> = [];
  const seenCursors = new Set<string>();
  let cursor: string | undefined;
  do {
    const page = await store.queryObjectSetMembers(namespace, "saved_object_set", objectSetId, {
      ...tenant,
      expectedMembershipVersion: saved.membershipVersion,
      limit: Math.min(100, scanLimit - members.length),
      ...(cursor ? { cursor } : {}),
      ...(objectTypeId ? { objectTypeId } : {})
    });
    members.push(...page.members);
    if (!page.hasMore || members.length >= scanLimit || !page.nextCursor || seenCursors.has(page.nextCursor)) break;
    seenCursors.add(page.nextCursor);
    cursor = page.nextCursor;
  } while (members.length < scanLimit);
  const triggerHistoryWindow = await objectIndexRebuildPreflightStep("trigger history coverage", () =>
    store.queryObjectSetHistoryWindow!(namespace, "saved_object_set", objectSetId, {
      ...tenant,
      expectedMembershipVersion: saved.membershipVersion,
      at: options.at,
      limit: 1,
      ...(objectTypeId ? { objectTypeId } : {}),
      security,
      spatialWindow: {
        bounds: { west: -180, south: -90, east: 180, north: 90 },
        longitudePropertyId: options.longitudePropertyId,
        latitudePropertyId: options.latitudePropertyId,
        targetFeatures: scanLimit
      }
    })
  );
  const currentHistoryWindow = await objectIndexRebuildPreflightStep("current history coverage", () =>
    store.queryObjectSetHistoryWindow!(namespace, "saved_object_set", objectSetId, {
      ...tenant,
      expectedMembershipVersion: saved.membershipVersion,
      at: generatedAt,
      limit: 1,
      ...(objectTypeId ? { objectTypeId } : {}),
      security,
      spatialWindow: {
        bounds: { west: -180, south: -90, east: 180, north: 90 },
        longitudePropertyId: options.longitudePropertyId,
        latitudePropertyId: options.latitudePropertyId,
        targetFeatures: scanLimit
      }
    })
  );
  const triggerCoverage = triggerHistoryWindow.historyCoverage ?? platformObjectSetHistoryCoverageSummary({
    membershipMembers: saved.objectIdsTotal ?? saved.total,
    snapshotObjects: 0,
    spatiallyEligibleObjects: 0
  });
  const currentCoverage = currentHistoryWindow.historyCoverage ?? platformObjectSetHistoryCoverageSummary({
    membershipMembers: saved.objectIdsTotal ?? saved.total,
    snapshotObjects: 0,
    spatiallyEligibleObjects: 0
  });
  const membershipTotal = currentCoverage.membershipMembers;
  const truncated = members.length < membershipTotal;
  const sourceRecords = canonicalObjectIndexRecords(await objectIndexRebuildPreflightStep(
    "authoritative source read",
    () => input.getSourceRecords(projectProjectionSourceAccess(access))
  ));
  const sourceByKey = new Map(sourceRecords.map((record) => [`${record.objectTypeId}:${record.objectId}`, record]));
  let matchedObjects = 0;
  let spatiallyEligibleObjects = 0;
  for (const member of members) {
    const memberObjectTypeId = member.objectTypeId ?? objectTypeId;
    if (!memberObjectTypeId) continue;
    const record = sourceByKey.get(`${memberObjectTypeId}:${member.objectId}`);
    if (!record) continue;
    matchedObjects += 1;
    if (spatialPosition(
      record.properties[options.longitudePropertyId],
      record.properties[options.latitudePropertyId]
    )) spatiallyEligibleObjects += 1;
  }
  const forecastCoverage = platformObjectSetHistoryCoverageSummary({
    membershipMembers: membershipTotal,
    snapshotObjects: matchedObjects,
    spatiallyEligibleObjects
  });
  const recommendation = rebuildPreflightRecommendation({
    truncated,
    currentCoverage,
    forecastCoverage,
    matchedObjects,
    spatiallyEligibleObjects
  });
  const projectionPlan = {
    targetKind: access?.projectId ? "project_object_index" as const : "tenant_object_index" as const,
    ...(access?.projectId ? { projectId: access.projectId } : {}),
    expectedSnapshotId: currentHistoryWindow.snapshot?.snapshotId ?? null,
    membershipVersion: saved.membershipVersion,
    idempotencyKey: hashObjectSetRequest({
      kind: "object_index_rebuild",
      projectId: access?.projectId ?? "tenant",
      objectSetId,
      membershipVersion: saved.membershipVersion,
      expectedSnapshotId: currentHistoryWindow.snapshot?.snapshotId ?? null,
      longitudePropertyId: options.longitudePropertyId,
      latitudePropertyId: options.latitudePropertyId
    }),
    approvalRequired: true as const,
    executable: false as const
  };
  return {
    ok: true,
    kind: "object_set_index_rebuild_preflight",
    generatedAt,
    objectSetId,
    ...(objectTypeId ? { objectTypeId } : {}),
    readOnly: true,
    scope: {
      ...(access?.projectId ? { projectId: access.projectId } : {}),
      ...(access?.resourceId ? { resourceId: access.resourceId } : {}),
      ...(access?.resourceType ? { resourceType: access.resourceType } : {}),
      projectionTarget: access?.projectId ? "project" : "tenant"
    },
    membership: {
      version: saved.membershipVersion,
      total: membershipTotal,
      scanned: members.length,
      scanLimit,
      truncated
    },
    trigger: {
      requestedAt: options.at,
      ...(triggerHistoryWindow.snapshot ? { snapshot: {
        snapshotId: triggerHistoryWindow.snapshot.snapshotId,
        indexedAt: triggerHistoryWindow.snapshot.indexedAt
      } } : {}),
      coverage: triggerCoverage
    },
    current: {
      ...(currentHistoryWindow.snapshot ? { snapshot: {
        snapshotId: currentHistoryWindow.snapshot.snapshotId,
        indexedAt: currentHistoryWindow.snapshot.indexedAt
      } } : {}),
      coverage: currentCoverage
    },
    historicalRecovery: {
      requestedAtState: triggerCoverage.state,
      rebuildBoundary: "current_projection_only",
      currentIndexRebuildCanBackfillRequestedAt: false,
      requiredMechanism: triggerCoverage.state === "available" ? "none" : "governed_event_replay",
      authoritativeEventSourceValidated: false,
      executable: false
    },
    authoritativeSource: {
      matchedObjects,
      spatiallyEligibleObjects,
      missingObjects: Math.max(0, membershipTotal - matchedObjects)
    },
    forecast: {
      coverageAfterRebuild: forecastCoverage,
      recoveredObjects: Math.max(0, matchedObjects - currentCoverage.snapshotObjects)
    },
    recommendation,
    governance: {
      executionExposed: false,
      materializationKind: "object_index_rebuild",
      requiresDedicatedProjectProjection: false,
      requiredGates: [
        "project write authorization",
        "materialization approval",
        "projection target isolation",
        "post-rebuild snapshot and membership verification"
      ]
    },
    projectionPlan,
    diagnostics: [
      "This preflight is read-only and does not enqueue or execute an Object Index rebuild.",
      "The replay timestamp is trigger evidence only; rebuild necessity and compare-and-swap use the latest retained Object Index snapshot.",
      "Current Object Index rebuilds publish only a current projection. Historical recovery requires a separately governed replay from validated event-time sources and is not executable from this preflight.",
      "Authoritative-source recovery is evaluated across the project projection boundary against the exact Saved ObjectSet membership version; the invoking application resource does not narrow project sources.",
      ...(triggerCoverage.state !== "available" && currentCoverage.state === "available" ? [
        "The current Object Index already has full coverage. Rebuilding now cannot backfill a replay timestamp outside the retained snapshot window."
      ] : []),
      ...(access?.projectId ? [
        "The project-isolated replacement target is available behind the materialization worker; execution remains unavailable until this immutable plan is attached to a governance approval."
      ] : []),
      ...(truncated ? [
        `Membership exceeds the governed preflight scan limit of ${scanLimit}; execution remains blocked.`
      ] : [])
    ]
  };
}
