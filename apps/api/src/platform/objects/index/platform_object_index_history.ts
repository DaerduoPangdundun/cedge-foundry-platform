import { createHash } from "node:crypto";
import type {
  PlatformObjectQueryRequest,
  PlatformObjectSetAccessRequest,
  PlatformObjectSetPolicyDescriptor
} from "../../../core/runtime/platform_runtime_services.js";
import type {
  PlatformObjectHistoryReadOptions,
  PlatformObjectHistoryResponse,
  PlatformObjectSetHistoryFrameReadOptions,
  PlatformObjectSetHistoryFrameResponse
} from "#shared/objects";
import type { PlatformPersistenceService } from "../../../core/persistence/platform_persistence_service.js";
import { rethrowConfiguredPersistenceError } from "../../../core/persistence/platform_persistence_helpers.js";
import type { PlatformStorageOptions } from "../../../core/persistence/platform_storage.js";
import type { PlatformCacheService } from "../../../core/cache/platform_cache.js";
import type { PlatformTenantScope } from "../../tenancy/platform_tenant_scope.js";
import type {
  PlatformObjectIndexObjectListOptions,
  PlatformObjectIndexPersistence,
  PlatformObjectIndexSecurityPlan,
  PlatformObjectIndexSnapshot
} from "./platform_object_index_persistence.js";
import { objectSetMemberPageRequest } from "./platform_object_set_member_pagination.js";
import { objectSetAccessDecision } from "../access/platform_object_set_access.js";
import { objectQueryRequestWithAccessScope } from "../sets/platform_object_saved_sets.js";
import { objectRecordVisibleForRequest } from "../query/platform_object_query.js";
import { objectIndexSpatialCacheTtlSeconds, objectPersistenceNamespace } from "./platform_object_index_helpers.js";

export class PlatformObjectIndexHistoryReader {
  constructor(
    private readonly storage: PlatformStorageOptions,
    private readonly persistence: PlatformPersistenceService,
    private readonly persistenceStore: () => PlatformObjectIndexPersistence,
    private readonly latestUsableSnapshot: (
      namespace: string,
      tenant: PlatformTenantScope
    ) => Promise<PlatformObjectIndexSnapshot | null>,
    private readonly listObjectSetPolicyRecords: (
      access?: PlatformObjectSetAccessRequest
    ) => Promise<PlatformObjectSetPolicyDescriptor[]>,
    private readonly tenantScope: (scope?: unknown) => PlatformTenantScope,
    private readonly cache?: PlatformCacheService
  ) {}

  async objectHistory(
    objectTypeId: string,
    objectId: string,
    options: PlatformObjectHistoryReadOptions,
    security: PlatformObjectIndexSecurityPlan,
    access?: PlatformObjectSetAccessRequest,
    scope?: Pick<PlatformObjectQueryRequest, "projectId" | "resourceId" | "resourceType" | "scope">
  ): Promise<PlatformObjectHistoryResponse | null> {
    try {
      const namespace = objectPersistenceNamespace(this.storage);
      const tenant = this.tenantScope(access);
      const store = this.persistenceStore();
      const latestSnapshot = await this.latestUsableSnapshot(namespace, tenant);
      if (!latestSnapshot) return null;
      const { objectSetId, ...historyWindow } = options;
      if (objectSetId) {
        const saved = await store.getSavedObjectSet(namespace, objectSetId, tenant);
        if (!saved) return null;
        const decision = objectSetAccessDecision(saved, access, "read", await this.listObjectSetPolicyRecords(access));
        if (!decision.ok) return null;
        const isMember = await store.hasObjectSetMember(
          namespace,
          "saved_object_set",
          objectSetId,
          objectTypeId,
          objectId,
          tenant
        );
        if (!isMember && !(saved.objectTypeId === objectTypeId && saved.objectIds.includes(objectId))) return null;
      } else {
        const current = await store.getObject(namespace, objectTypeId, objectId, { ...tenant, security });
        const visibility = objectQueryRequestWithAccessScope({ objectTypeId, ...scope }, access);
        if (!current || !objectRecordVisibleForRequest(current, visibility)) return null;
      }
      const page = await store.listObjectHistory(namespace, objectTypeId, objectId, {
        ...historyWindow,
        ...tenant,
        security
      });
      const limit = Math.max(1, Math.min(Number.isFinite(options.limit ?? NaN) ? Math.floor(options.limit as number) : 20, 100));
      return {
        ok: true,
        kind: "object_history",
        generatedAt: new Date().toISOString(),
        objectTypeId,
        objectId,
        source: "object_index_snapshots",
        coverage: page.entries.length > 0 ? "partial" : "unavailable",
        query: {
          ...(options.from ? { from: options.from } : {}),
          ...(options.to ? { to: options.to } : {}),
          ...(options.cursor ? { cursor: options.cursor } : {}),
          ...(objectSetId ? { objectSetId } : {})
        },
        page: {
          limit,
          nextCursor: page.nextCursor ?? null
        },
        items: page.entries.map((entry) => ({
          snapshotId: entry.snapshot.snapshotId,
          indexedAt: entry.snapshot.indexedAt,
          state: entry.record ? "present" : "absent",
          ...(entry.record ? { record: entry.record } : {})
        })),
        diagnostics: [
          "History is reconstructed from retained Object Index snapshots; versions outside the retention window are not available."
        ]
      };
    } catch (error) {
      rethrowConfiguredPersistenceError(this.persistence, error, "Read indexed object history");
      return null;
    }
  }

  async objectSetHistoryFrame(
    objectSetId: string,
    options: PlatformObjectSetHistoryFrameReadOptions,
    security: PlatformObjectIndexObjectListOptions["security"],
    access?: PlatformObjectSetAccessRequest
  ): Promise<PlatformObjectSetHistoryFrameResponse | null> {
    const startedAt = Date.now();
    try {
      const namespace = objectPersistenceNamespace(this.storage);
      const tenant = this.tenantScope(access);
      const store = this.persistenceStore();
      const saved = await store.getSavedObjectSet(namespace, objectSetId, tenant);
      if (!saved) return null;
      const decision = objectSetAccessDecision(saved, access, "read", await this.listObjectSetPolicyRecords(access));
      if (!decision.ok) return null;
      if (options.objectTypeId && saved.objectTypeId && options.objectTypeId !== saved.objectTypeId) return null;
      const objectTypeId = options.objectTypeId ?? saved.objectTypeId;
      const limit = Math.max(1, Math.min(Number.isFinite(options.limit ?? NaN) ? Math.floor(options.limit as number) : 100, 100));
      const memberOptions = {
        ...tenant,
        limit,
        expectedMembershipVersion: saved.membershipVersion,
        ...(options.cursor ? { cursor: options.cursor } : {}),
        ...(objectTypeId ? { objectTypeId } : {})
      };
      const historyOptions = options.spatialWindow ? {
        ...memberOptions, at: options.at, spatialWindow: options.spatialWindow, security
      } : undefined;
      const spatialPage = historyOptions && objectSetMemberPageRequest(namespace, "saved_object_set", objectSetId, historyOptions);
      const cacheTtlSeconds = objectIndexSpatialCacheTtlSeconds();
      const spatialCacheKey = spatialPage && this.cache && cacheTtlSeconds > 0
        ? `object-index:history-spatial:v2:${createHash("sha256").update(JSON.stringify([
            spatialPage.scopeKey, saved.membershipVersion, limit, options.cursor, access
          ])).digest("base64url")}`
        : undefined;
      if (spatialCacheKey && this.cache) {
        try {
          const cached = await this.cache.get<PlatformObjectSetHistoryFrameResponse>(spatialCacheKey);
          if (cached) {
            return {
              ...cached,
              generatedAt: new Date().toISOString(),
              ...(cached.spatialExecution ? {
                spatialExecution: {
                  ...cached.spatialExecution,
                  cache: "hit",
                  elapsedMs: Date.now() - startedAt
                }
              } : {})
            };
          }
        } catch {
          // Cache is an optimization; governed Object Index reads remain authoritative.
        }
      }
      if (historyOptions && !store.queryObjectSetHistoryWindow) {
        throw new Error("Configured Object Index persistence does not support spatial history windows.");
      }
      const historyWindow = historyOptions && store.queryObjectSetHistoryWindow
        ? await store.queryObjectSetHistoryWindow(namespace, "saved_object_set", objectSetId, historyOptions)
        : undefined;
      const memberPage = historyWindow?.page ?? await store.queryObjectSetMembers(
        namespace,
        "saved_object_set",
        objectSetId,
        memberOptions
      );
      const refs = memberPage.members.flatMap((member) => {
        const memberObjectTypeId = member.objectTypeId ?? saved.objectTypeId;
        return memberObjectTypeId ? [{ objectTypeId: memberObjectTypeId, objectId: member.objectId }] : [];
      });
      const frame = historyWindow
        ? { snapshot: historyWindow.snapshot, records: historyWindow.records }
        : await store.readObjectFrame(namespace, refs, options.at, { ...tenant, security });
      const recordsByKey = new Map(frame.records.map((record) => [`${record.objectTypeId}:${record.objectId}`, record]));
      const spatialClustersByKey = new Map((historyWindow?.spatialClusters ?? []).map((cluster) => [
        `${cluster.objectTypeId ?? ""}:${cluster.objectId}`,
        cluster
      ]));
      const hasUnknownObjectTypes = memberPage.members.some((member) => !(member.objectTypeId ?? saved.objectTypeId));
      const membershipTotal = saved.objectIdsTotal ?? saved.total;
      const membershipTotalMode = saved.objectIdsTotalMode ?? (saved.objectIdsHasMore ? "lower_bound" : "exact");
      const response: PlatformObjectSetHistoryFrameResponse = {
        ok: true,
        kind: "object_set_history_frame",
        generatedAt: new Date().toISOString(),
        objectSetId,
        ...(objectTypeId ? { objectTypeId } : {}),
        source: "object_index_snapshots",
        coverage: historyWindow?.historyCoverage?.state ?? (frame.snapshot ? (hasUnknownObjectTypes ? "partial" : "available") : "unavailable"),
        query: {
          at: options.at,
          ...(objectTypeId ? { objectTypeId } : {}),
          ...(options.cursor ? { cursor: options.cursor } : {}),
          ...(options.spatialWindow ? { spatialWindow: options.spatialWindow } : {})
        },
        membership: {
          version: saved.membershipVersion,
          savedAt: saved.savedAt,
          total: membershipTotal,
          totalMode: membershipTotalMode
        },
        ...(frame.snapshot ? {
          snapshot: {
            snapshotId: frame.snapshot.snapshotId,
            indexedAt: frame.snapshot.indexedAt
          }
        } : {}),
        ...(historyWindow?.spatialDensity ? { spatialDensity: historyWindow.spatialDensity } : {}),
        ...(historyWindow?.historyCoverage ? { historyCoverage: historyWindow.historyCoverage } : {}),
        ...(historyWindow?.spatialExecution ? {
          spatialExecution: {
            ...historyWindow.spatialExecution,
            cache: spatialCacheKey ? "miss" : "disabled"
          }
        } : {}),
        page: {
          limit: memberPage.limit,
          total: memberPage.total,
          ...(memberPage.totalMode ? { totalMode: memberPage.totalMode } : {}),
          ...(options.cursor ? { cursor: options.cursor } : {}),
          nextCursor: memberPage.nextCursor ?? null
        },
        items: memberPage.members.map((member) => {
          const memberObjectTypeId = member.objectTypeId ?? saved.objectTypeId;
          const record = memberObjectTypeId
            ? recordsByKey.get(`${memberObjectTypeId}:${member.objectId}`)
            : undefined;
          const state = !frame.snapshot || !memberObjectTypeId
            ? "unknown" as const
            : record
              ? "present" as const
              : "absent" as const;
          return {
            ...(memberObjectTypeId ? { objectTypeId: memberObjectTypeId } : {}),
            objectId: member.objectId,
            ordinal: member.ordinal,
            state,
            ...(record ? { record } : {}),
            ...(() => {
              const cluster = spatialClustersByKey.get(`${memberObjectTypeId ?? ""}:${member.objectId}`);
              return cluster ? { spatialCluster: { count: cluster.count, cell: cluster.cell } } : {};
            })()
          };
        }),
        diagnostics: [
          frame.snapshot
            ? "Frame is resolved from one retained Object Index snapshot at or before the requested time."
            : "Requested time predates the retained Object Index snapshot window; member state is unknown.",
          "Saved ObjectSet membership is evaluated at the returned membership version; membership changes outside that version are not inferred.",
          ...(options.spatialWindow ? [
            "Members are filtered in the Object Index read boundary by the declared coordinate properties and spatial window."
          ] : []),
          ...(historyWindow?.historyCoverage?.state === "unavailable" ? [
            "Retained snapshot coverage is unavailable for this ObjectSet: membership exists but no member has spatially eligible snapshot data. Inspect Object Index retention and use the governed rebuild preview before rebuilding."
          ] : historyWindow?.historyCoverage?.state === "partial" ? [
            "Retained snapshot coverage is partial for this ObjectSet. Inspect missing members and coordinate eligibility before relying on the replay frame."
          ] : []),
          ...(historyWindow?.spatialDensity?.mode === "grid_representatives" ? [
            "Viewport candidates exceed the governed detail feature target; Object Index returned deterministic grid representatives with per-cell counts."
          ] : historyWindow?.spatialDensity?.aggregationRequired ? [
            "Viewport candidates exceed the governed detail feature target; server-side aggregation is required before this scene can be considered scale-complete."
          ] : [])
        ]
      };
      if (spatialCacheKey && this.cache) {
        try {
          await this.cache.set(spatialCacheKey, response, { ttlSeconds: cacheTtlSeconds });
        } catch {
          // A cache write failure must not fail the governed read.
        }
      }
      return response;
    } catch (error) {
      rethrowConfiguredPersistenceError(this.persistence, error, "Read indexed ObjectSet history frame");
      return null;
    }
  }
}
