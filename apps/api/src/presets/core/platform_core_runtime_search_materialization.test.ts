import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { PlatformMaterializationJobRecord } from "../../core/persistence/platform_materialization_persistence.js";
import {
  globalSearchCompactionMaterializationHandler,
  globalSearchRebuildMaterializationHandler
} from "./platform_core_runtime_search_materialization.js";
import { buildGlobalSearchProjectionDocuments } from "./platform_core_runtime_system.js";
import type {
  PlatformGlobalSearchPersistenceWriteOptions,
  PlatformGlobalSearchSnapshotCompactionOptions,
  PlatformGlobalSearchSnapshotWrite
} from "../../platform/search/platform_global_search_persistence.js";
import type { DataConnectionMirroredDatasetRowRecord } from "#shared/data-connection";

describe("global search materialization", () => {
  it("rebuilds a global search snapshot through the materialization worker handler", async () => {
    const writes: Array<{
      namespace: string;
      snapshot: PlatformGlobalSearchSnapshotWrite;
      options?: PlatformGlobalSearchPersistenceWriteOptions;
    }> = [];
    const handler = globalSearchRebuildMaterializationHandler({
      sources: {},
      persistence: {
        replaceSnapshot: async (
          namespace: string,
          snapshot: PlatformGlobalSearchSnapshotWrite,
          options?: PlatformGlobalSearchPersistenceWriteOptions
        ) => {
          writes.push({ namespace, snapshot, options });
        }
      } as never
    });

    const result = await handler(materializationJob({
      kind: "global_search_rebuild",
      target: {
        kind: "global_search",
        projectionId: "global-search",
        stream: "global-search"
      }
    }), {
      namespace: "foundry-platform",
      workerId: "worker-one",
      tenant: {
        organizationId: "org-a",
        spaceId: "space-a"
      }
    });

    assert.equal(writes.length, 1);
    assert.equal(writes[0]?.namespace, "foundry-platform");
    assert.match(writes[0]?.snapshot.snapshotId ?? "", /^global-search:/);
    assert.equal(writes[0]?.snapshot.documentCount, writes[0]?.snapshot.documents.length);
    assert.equal(writes[0]?.snapshot.documents.some((document) => document.kind === "application"), true);
    assert.deepEqual(writes[0]?.options, {
      actor: "worker-one",
      tenant: {
        organizationId: "org-a",
        spaceId: "space-a"
      }
    });
    assert.equal(result.output?.kind, "projection");
    assert.equal(result.output?.snapshotId, writes[0]?.snapshot.snapshotId);
    assert.equal(result.output?.transactionId, writes[0]?.snapshot.snapshotId);
    const writeProjection = result.writeProjection;
    assert.ok(writeProjection);
    assert.equal(writeProjection.projectionPlan.status, "ready");
    assert.equal(writeProjection.transactions[0]?.transactionId, writes[0]?.snapshot.snapshotId);
    assert.equal(writeProjection.transactions[0]?.operation, "snapshot");
    assert.equal(writeProjection.activeView.transactionId, writes[0]?.snapshot.snapshotId);
    assert.equal(writeProjection.activeView.rowCount, writes[0]?.snapshot.documentCount);
    assert.equal(writeProjection.schemaGovernance?.reviewState, "global_search_schema_tracked");
    assert.equal(writeProjection.transactions[0]?.schemaGovernance?.schemaDigest, writeProjection.schemaGovernance?.schemaDigest);
    assert.equal(writeProjection.rowEvents[0]?.schemaGovernance?.schemaDigest, writeProjection.schemaGovernance?.schemaDigest);
    assert.equal(writeProjection.activeView.schemaDigest, writeProjection.schemaGovernance?.schemaDigest);
    const documentKindCount = new Set(writes[0]?.snapshot.documents.map((document) => (
      `${document.kind}:${document.resourceType ?? "document"}`
    ))).size;
    assert.equal(writeProjection.rowEvents.length, documentKindCount);
    assert.deepEqual(writeProjection.lineage.downstream.map((ref) => ref.datasetId), ["global-search"]);
    assert.equal(result.progress?.phase, "succeeded");
    assert.equal(result.progress?.current, writes[0]?.snapshot.documentCount);
    assert.match(result.progress?.message ?? "", /rebuilt global search projection/);
  });

  it("deduplicates global search documents before snapshot persistence", async () => {
    const { diagnostics, documents } = await buildGlobalSearchProjectionDocuments({
      dataConnection: {
        registry: async () => ({
          sourceTypes: [],
          sources: []
        })
      } as never
    });

    const documentIds = documents.map((document) => document.documentId);
    assert.equal(new Set(documentIds).size, documentIds.length);
    const dataConnectionDocuments = documents.filter((document) => document.documentId === "application:data-connection");
    assert.equal(dataConnectionDocuments.length, 1);
    assert.equal(dataConnectionDocuments[0]?.scoreBase, 1.55);
    assert.match(dataConnectionDocuments[0]?.text ?? "", /Sources Syncs Agents/);
    assert.equal(diagnostics.some((diagnostic) => diagnostic === "deduplicated 1 global search projection documents"), true);
  });

  it("includes Data Connection mirrored dataset rows in global search rebuild snapshots", async () => {
    const writes: PlatformGlobalSearchSnapshotWrite[] = [];
    const listRowsPageCalls: Array<{
      namespace: string;
      limit: number | undefined;
      projectId: string | undefined;
      organizationId: string | undefined;
      spaceId: string | undefined;
      activeOnly: boolean | undefined;
      cursorRowId: string | undefined;
    }> = [];
    const handler = globalSearchRebuildMaterializationHandler({
      sources: {
        dataConnectionMirrorDataset: {
          listRows: async () => {
            throw new Error("global search mirror projection should use paged scans");
          },
          listRowsPage: async (namespace, options = {}) => {
            listRowsPageCalls.push({
              namespace,
              limit: options.limit,
              projectId: options.filters?.projectId,
              organizationId: options.filters?.organizationId,
              spaceId: options.filters?.spaceId,
              activeOnly: options.activeOnly,
              cursorRowId: options.cursor?.rowId
            });
            if (!options.cursor) {
              return {
                rows: [mirroredDatasetRow()],
                limit: options.limit ?? 500,
                nextCursor: {
                  updatedAt: "2026-06-21T00:00:01.000Z",
                  rowId: "row-sr-100"
                }
              };
            }
            return {
              rows: [mirroredDatasetRow({
                rowId: "row-sr-101",
                payload: { requestId: "SR-101", title: "Compressor leak" },
                sourcePrimaryKey: "support_requests/SR-101",
                searchText: "SR-101 Compressor leak maintenance request",
                updatedAt: "2026-06-21T00:00:00.000Z"
              })],
              limit: options.limit ?? 500
            };
          },
          listRowEvents: async () => []
        }
      },
      persistence: {
        replaceSnapshot: async (_namespace: string, snapshot: PlatformGlobalSearchSnapshotWrite) => {
          writes.push(snapshot);
        }
      } as never
    });

    await handler(materializationJob({
      kind: "global_search_rebuild",
      target: {
        kind: "global_search",
        projectionId: "global-search",
        stream: "global-search"
      }
    }), {
      namespace: "foundry-platform",
      workerId: "worker-one",
      tenant: {
        organizationId: "org-search",
        spaceId: "space-search"
      }
    });

    const mirroredDocument = writes[0]?.documents.find((document) => document.id === "row-sr-100");
    const mirroredDocuments = writes[0]?.documents.filter((document) => document.kind === "data_connection_mirrored_row") ?? [];
    assert.deepEqual(listRowsPageCalls, [
      {
        namespace: "foundry-platform",
        limit: 500,
        projectId: undefined,
        organizationId: "org-search",
        spaceId: "space-search",
        activeOnly: true,
        cursorRowId: undefined
      },
      {
        namespace: "foundry-platform",
        limit: 500,
        projectId: undefined,
        organizationId: "org-search",
        spaceId: "space-search",
        activeOnly: true,
        cursorRowId: "row-sr-100"
      }
    ]);
    assert.deepEqual(new Set(mirroredDocuments.map((document) => document.id)), new Set(["row-sr-100", "row-sr-101"]));
    assert.equal(mirroredDocument?.title, "Pump vibration");
    assert.equal(mirroredDocument?.projectId, "project-one");
    assert.equal(mirroredDocument?.resourceId, "source-resource");
    assert.match(mirroredDocument?.text ?? "", /SR-100/);
    const mirroredKernel = (mirroredDocument?.raw as {
      kernel?: {
        activeView?: {
          dataset?: {
            datasetId?: string;
            projectId?: string;
            resourceId?: string;
            objectTypeId?: string;
          };
          rowCount?: number;
          schemaDigest?: string;
        };
        schemaGovernance?: {
          schemaDigest?: string;
          reviewState?: string;
          changeStatus?: string;
        };
        lineage?: {
          downstream?: Array<{ datasetId?: string }>;
          upstream?: Array<{ sourceId?: string }>;
          evidence?: string[];
        };
      };
    } | undefined)?.kernel;
    assert.equal(mirroredKernel?.activeView?.dataset?.datasetId, "dataset:support-requests");
    assert.equal(mirroredKernel?.activeView?.dataset?.projectId, "project-one");
    assert.equal(mirroredKernel?.activeView?.dataset?.resourceId, "source-resource");
    assert.equal(mirroredKernel?.activeView?.dataset?.objectTypeId, "objectType:SupportRequest");
    assert.equal(mirroredKernel?.activeView?.rowCount, 1);
    assert.equal(mirroredKernel?.activeView?.schemaDigest, "sha256:schema");
    assert.equal(mirroredKernel?.schemaGovernance?.schemaDigest, "sha256:schema");
    assert.equal(mirroredKernel?.schemaGovernance?.reviewState, "schema_changed_review_recommended");
    assert.equal(mirroredKernel?.schemaGovernance?.changeStatus, "changed");
    assert.deepEqual(mirroredKernel?.lineage?.downstream?.map((ref) => ref.datasetId), ["dataset:support-requests"]);
    assert.deepEqual(mirroredKernel?.lineage?.upstream?.map((ref) => ref.sourceId), ["source-postgres-demo"]);
    assert.equal(mirroredKernel?.lineage?.evidence?.length, 1);
    assert.match(
      mirroredKernel?.lineage?.evidence?.[0] ?? "",
      /^data-connection-active-view:fnv1a128:[0-9a-f]{32}$/
    );
    assert.equal(writes[0]?.documentCount, writes[0]?.documents.length);
  });

  it("rebuilds project resource documents beyond the interactive search page budget", async () => {
    const writes: PlatformGlobalSearchSnapshotWrite[] = [];
    const searchCalls: unknown[] = [];
    const resources = Array.from({ length: 201 }, (_, index) => ({
      projectId: "project-bulk",
      resourceId: `resource-${String(index).padStart(3, "0")}`,
      name: `Bulk indexed resource ${index}`,
      kind: "workspace",
      resourceType: "runtime-workshop",
      section: "workshop",
      status: "active",
      tags: ["bulk"],
      updatedAt: `2026-06-21T00:${String(index % 60).padStart(2, "0")}:00.000Z`
    }));
    const handler = globalSearchRebuildMaterializationHandler({
      sources: {
        projects: {
          listProjects: async (options: unknown) => {
            assert.equal((options as { limit?: number }).limit, 500);
            return {
              items: [{
                projectId: "project-bulk",
                name: "Bulk project",
                status: "active"
              }],
              page: { limit: 500, nextCursor: null }
            };
          },
          getProject: async () => ({
            project: {
              projectId: "project-bulk",
              name: "Bulk project",
              status: "active"
            }
          }),
          searchResources: async (options: unknown) => {
            const request = options as {
              cursor?: string;
              limit?: number;
              limitPerProject?: number;
              projectId?: string;
              projectIds?: string[];
              query?: string;
              status?: string | null;
            };
            searchCalls.push(request);
            assert.equal(request.projectId, "project-bulk");
            assert.equal(request.projectIds, undefined);
            assert.equal(request.limitPerProject, undefined);
            assert.equal(request.limit, 500);
            assert.equal(request.query, "");
            assert.equal(request.status, null);
            return { items: resources, page: { limit: 500, nextCursor: null } };
          },
          listResources: async () => {
            throw new Error("global search rebuild must use paged project-resource projection search");
          }
        } as never
      },
      persistence: {
        replaceSnapshot: async (_namespace: string, snapshot: PlatformGlobalSearchSnapshotWrite) => {
          writes.push(snapshot);
        }
      } as never
    });

    await handler(materializationJob({
      kind: "global_search_rebuild",
      target: {
        kind: "global_search",
        projectionId: "global-search",
        stream: "global-search"
      }
    }), {
      namespace: "foundry-platform",
      workerId: "worker-one",
      tenant: {
        organizationId: "org-search",
        spaceId: "space-search"
      }
    });

    const projectResourceDocuments = writes[0]?.documents.filter((document) => document.kind === "project_resource") ?? [];
    assert.equal(searchCalls.length, 1);
    assert.equal(projectResourceDocuments.length, 201);
    assert.equal(projectResourceDocuments.some((document) => document.id === "resource-200"), true);
    assert.equal(writes[0]?.documentCount, writes[0]?.documents.length);
  });

  it("compacts global search snapshots through the materialization worker handler", async () => {
    const calls: Array<{ namespace: string; options?: PlatformGlobalSearchSnapshotCompactionOptions }> = [];
    const handler = globalSearchCompactionMaterializationHandler({
      compactSnapshots: async (
        namespace: string,
        options?: PlatformGlobalSearchSnapshotCompactionOptions
      ) => {
        calls.push({ namespace, options });
        return {
          latestSnapshotId: "global-search:latest",
          retainedSnapshots: 3,
          staleSnapshotIds: ["global-search:old-1"],
          snapshotRowsDeleted: 1,
          documentRowsDeleted: 12
        };
      }
    } as never);

    const result = await handler(materializationJob({
      kind: "global_search_compaction",
      target: {
        kind: "global_search",
        projectionId: "global-search",
        stream: "global-search"
      }
    }), {
      namespace: "foundry-platform",
      workerId: "worker-one",
      tenant: {
        organizationId: "org-a",
        spaceId: "space-a"
      }
    });

    assert.deepEqual(calls, [{
      namespace: "foundry-platform",
      options: {
        organizationId: "org-a",
        spaceId: "space-a"
      }
    }]);
    assert.deepEqual(result.output, {
      kind: "projection",
      snapshotId: "global-search:latest"
    });
    assert.equal(result.progress?.current, 13);
    assert.equal(result.progress?.total, 13);
    assert.match(result.progress?.message ?? "", /deleted 1 snapshots and 12 documents/);
    assert.deepEqual(result.diagnostics, [
      "retainedSnapshots=3",
      "staleSnapshots=1"
    ]);
  });
});

function materializationJob(
  options: Pick<PlatformMaterializationJobRecord, "kind" | "target">
): PlatformMaterializationJobRecord {
  return {
    jobId: `${options.kind}:job-one`,
    materializationId: `${options.kind}:materialization-one`,
    kind: options.kind,
    status: "running",
    target: options.target,
    trigger: "manual",
    requestedAt: "2026-06-20T00:00:00.000Z",
    queuedAt: "2026-06-20T00:00:00.000Z",
    updatedAt: "2026-06-20T00:00:00.000Z"
  };
}

function mirroredDatasetRow(
  overrides: Partial<DataConnectionMirroredDatasetRowRecord> = {}
): DataConnectionMirroredDatasetRowRecord {
  return {
    rowId: "row-sr-100",
    mirrorId: "source-mirror-demo",
    projectId: "project-one",
    resourceId: "source-resource",
    resourceType: "data-connection-source",
    sourceId: "source-postgres-demo",
    sourceInstanceId: "source-postgres-demo:instance",
    sourcePrimaryKey: "support_requests/SR-100",
    targetDatasetId: "dataset:support-requests",
    targetObjectTypeId: "objectType:SupportRequest",
    schemaVersion: "v1",
    schemaDigest: "sha256:schema",
    contentDigest: "sha256:row",
    payload: { requestId: "SR-100", title: "Pump vibration" },
    searchText: "SR-100 Pump vibration maintenance request",
    latestEventId: "event-upsert",
    lastRunId: "mirror-run-demo",
    active: true,
    firstSeenAt: "2026-06-21T00:00:00.000Z",
    updatedAt: "2026-06-21T00:00:01.000Z",
    diagnostics: [],
    provenance: {
      provider: "source_mirror",
      registryVersion: "test",
      sourceSystem: "postgres",
      schemaGovernance: {
        schemaDigest: "sha256:schema",
        fieldFingerprint: "fields-v1",
        artifacts: [],
        publication: {
          mode: "auto_published_projection",
          reviewState: "schema_changed_review_recommended",
          reason: "Schema changed."
        },
        change: {
          status: "changed",
          changedAt: "2026-06-21T00:00:01.000Z",
          addedFields: ["title"],
          removedFields: [],
          changedFields: []
        },
        evidence: ["schema review recommended"]
      }
    },
    ...overrides
  };
}
