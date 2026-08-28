import assert from "node:assert/strict";
import test from "node:test";
import type { PlatformPersistenceService } from "../../../core/persistence/platform_persistence_service.js";
import type { PlatformGlobalSearchDocument } from "../../../platform/search/platform_global_search_persistence.js";
import {
  platformDatasetKernelMetadata,
  platformDatasetKernelWriteProjectionFromGlobalSearchSnapshot
} from "#shared/platform-dataset-kernel";
import {
  appendPlatformDatasetKernelProjectionTestEntry,
  listPlatformDatasetKernelActiveViewTestRecords,
  listPlatformDatasetKernelProjectionTestEntries
} from "../../../core/persistence/platform_dataset_kernel_projection_test_support.js";
import { createMemoryPlatformPersistence } from "../../../core/persistence/platform_persistence_memory.test_support.js";
import { PLATFORM_STORAGE_KERNEL_READ_SURFACE_CONTRACT_VERSION } from "#shared/platform-storage-kernel";
import { createCoreRuntimeSystemForTest, mirroredDatasetRow } from "./test_support.js";

test("scoped project search uses the latest global search projection without scanning project resources", async () => {
  const calls: Array<{ namespace: string; query?: string; projectId?: string; limit?: number }> = [];
  const document: PlatformGlobalSearchDocument = {
    documentId: "project_resource:supply-risk-dashboard",
    id: "supply-risk-dashboard",
    kind: "project_resource",
    title: "Supply risk dashboard",
    context: "Supply Chain Control",
    text: "Supply risk dashboard runtime-workshop",
    raw: {
      projectId: "project-one",
      resourceId: "supply-risk-dashboard",
      kernel: platformDatasetKernelMetadata({
        lineage: {
          upstream: [{
            provider: "global_search",
            sourceId: "global-search:latest"
          }],
          downstream: [{
            datasetId: "project-resource:project-one:supply-risk-dashboard",
            projectId: "project-one",
            resourceId: "supply-risk-dashboard",
            resourceType: "runtime-workshop"
          }],
          evidence: ["global-search:document:project_resource:supply-risk-dashboard"]
        }
      })
    },
    scoreBase: 1.4,
    projectId: "project-one",
    resourceId: "supply-risk-dashboard",
    resourceType: "runtime-workshop"
  };
  const persistence = {
    globalSearch: {
      queryLatestDocuments: async (namespace: string, options: { query?: string; projectId?: string; limit?: number } = {}) => {
        calls.push({
          namespace,
          query: options.query,
          projectId: options.projectId,
          limit: options.limit
        });
        return {
          latestSnapshotId: "global-search:latest",
          generatedAt: "2026-06-20T00:00:00.000Z",
          documents: [document]
        };
      }
    }
  } as unknown as PlatformPersistenceService;
  const system = createCoreRuntimeSystemForTest(
    persistence,
    {
      projects: {
        listProjects: async () => {
          throw new Error("scoped projection search must not list projects");
        },
        listResources: async () => {
          throw new Error("scoped projection search must not list resources");
        }
      } as never
    }
  );

  const response = await system.searchDiagnostics("supply", 5, undefined, {
    actor: "viewer",
    organizationId: "org-one",
    projectId: "project-one",
    spaceId: "space-one"
  });

  assert.ok("results" in response && response.results);
  assert.deepEqual(response.results.map((result) => result.id), ["supply-risk-dashboard"]);
  assert.ok("kernel" in response && response.kernel);
  assert.deepEqual(response.kernel.lineage.downstream.map((ref) => ref.resourceId), ["supply-risk-dashboard"]);
  assert.deepEqual(response.kernel.lineage.upstream.map((ref) => ref.sourceId), ["global-search:latest"]);
  assert.equal(typeof response.storage?.readSurface?.contractDigest, "string");
  assert.deepEqual(response.storage?.readSurface, {
    kind: "platform_storage_kernel_read_surface_contract",
    status: "ready",
    source: "global_search_projection",
    surfaceId: "global-search.results",
    readerId: "platform-core-runtime.search",
    generatedAt: "2026-06-20T00:00:00.000Z",
    snapshotId: "global-search:latest",
    contractVersion: PLATFORM_STORAGE_KERNEL_READ_SURFACE_CONTRACT_VERSION,
    publicImport: "#shared/platform-storage-kernel",
    productSurfacePolicy: "read_surface_only",
    proofChainInternalsExposed: false,
    requiredInputFields: ["proofGate", "proofView", "surfaceId", "readerId", "generatedAt"],
    trustedOutputFields: [
      "headProofReceiptId",
      "proofReceiptIds",
      "acceptedProofReceiptIds",
      "blockedProofReceiptIds",
      "surfaceDigest",
      "contractDigest"
    ],
    refOutputFields: ["readSurfaceRefId", "readSurfaceRefDigest"],
    contractDigest: response.storage?.readSurface?.contractDigest
  });
  assert.deepEqual(calls, [{
    namespace: "foundry-platform",
    query: "supply",
    projectId: "project-one",
    limit: 200
  }]);
  assert.deepEqual(response.diagnostics, [
    "global search projection global-search:latest served 1 results"
  ]);
});

test("global search diagnostics confirms the served snapshot through DatasetKernel active views", async () => {
  const document: PlatformGlobalSearchDocument = {
    documentId: "project_resource:supply-risk-dashboard",
    id: "supply-risk-dashboard",
    kind: "project_resource",
    title: "Supply risk dashboard",
    context: "Supply Chain Control",
    text: "Supply risk dashboard runtime-workshop",
    raw: { projectId: "project-one", resourceId: "supply-risk-dashboard" },
    scoreBase: 1.4,
    projectId: "project-one",
    resourceId: "supply-risk-dashboard",
    resourceType: "runtime-workshop"
  };
  const persistence = createMemoryPlatformPersistence();
  Object.assign(persistence, {
    globalSearch: {
      queryLatestDocuments: async () => ({
        latestSnapshotId: "global-search:latest",
        generatedAt: "2026-06-20T00:00:00.000Z",
        documents: [document]
      })
    }
  });
  const writeProjection = platformDatasetKernelWriteProjectionFromGlobalSearchSnapshot({
    snapshotId: "global-search:latest",
    generatedAt: "2026-06-20T00:00:00.000Z",
    documentCount: 1
  }, [document], {
    generatedAt: "2026-06-20T00:00:01.000Z"
  });
  await appendPlatformDatasetKernelProjectionTestEntry(persistence, writeProjection, {
    namespace: "foundry-platform",
    organizationId: "org-one",
    spaceId: "space-one",
    actor: "global-search-test",
    createdAt: "2026-06-20T00:00:02.000Z"
  });
  const system = createCoreRuntimeSystemForTest(persistence);

  const response = await system.searchDiagnostics("supply", 5, undefined, {
    actor: "viewer",
    organizationId: "org-one",
    projectId: "project-one",
    spaceId: "space-one"
  });

  assert.deepEqual(response.diagnostics, [
    "global search projection global-search:latest served 1 results",
    "dataset kernel active view global-search:active-view matched snapshot global-search:latest with 1 rows"
  ]);
});

test("global search diagnostics keeps DatasetKernel active views isolated by tenant", async () => {
  const document: PlatformGlobalSearchDocument = {
    documentId: "project_resource:supply-risk-dashboard",
    id: "supply-risk-dashboard",
    kind: "project_resource",
    title: "Supply risk dashboard",
    context: "Supply Chain Control",
    text: "Supply risk dashboard runtime-workshop",
    raw: { projectId: "project-one", resourceId: "supply-risk-dashboard" },
    scoreBase: 1.4,
    projectId: "project-one",
    resourceId: "supply-risk-dashboard",
    resourceType: "runtime-workshop"
  };
  const extraDocument: PlatformGlobalSearchDocument = {
    ...document,
    documentId: "application:support-center",
    id: "support-center",
    kind: "application",
    title: "Support center",
    context: "Applications",
    text: "Support center application",
    raw: { id: "support-center" },
    resourceId: undefined,
    resourceType: undefined,
    projectId: undefined,
    scoreBase: 1.1
  };
  const tenantA = { organizationId: "org-search-a", spaceId: "space-search-a" };
  const tenantB = { organizationId: "org-search-b", spaceId: "space-search-b" };
  const persistence = createMemoryPlatformPersistence();
  Object.assign(persistence, {
    globalSearch: {
      queryLatestDocuments: async () => ({
        latestSnapshotId: "global-search:latest",
        generatedAt: "2026-06-20T00:00:00.000Z",
        documents: [document]
      })
    }
  });
  const projectionA = platformDatasetKernelWriteProjectionFromGlobalSearchSnapshot({
    snapshotId: "global-search:latest",
    generatedAt: "2026-06-20T00:00:00.000Z",
    documentCount: 1
  }, [document], {
    generatedAt: "2026-06-20T00:00:01.000Z"
  });
  const projectionB = platformDatasetKernelWriteProjectionFromGlobalSearchSnapshot({
    snapshotId: "global-search:latest",
    generatedAt: "2026-06-20T00:00:00.000Z",
    documentCount: 2
  }, [document, extraDocument], {
    generatedAt: "2026-06-20T00:00:01.000Z"
  });
  await appendPlatformDatasetKernelProjectionTestEntry(persistence, projectionA, {
    namespace: "foundry-platform",
    ...tenantA,
    actor: "global-search-test",
    createdAt: "2026-06-20T00:00:02.000Z"
  });
  await appendPlatformDatasetKernelProjectionTestEntry(persistence, projectionB, {
    namespace: "foundry-platform",
    ...tenantB,
    actor: "global-search-test",
    createdAt: "2026-06-20T00:00:03.000Z"
  });
  const system = createCoreRuntimeSystemForTest(persistence);

  const responseA = await system.searchDiagnostics("supply", 5, undefined, {
    actor: "viewer",
    projectId: "project-one",
    ...tenantA
  });
  const responseB = await system.searchDiagnostics("supply", 5, undefined, {
    actor: "viewer",
    projectId: "project-one",
    ...tenantB
  });
  const ledgerA = await listPlatformDatasetKernelProjectionTestEntries(persistence, {
    namespace: "foundry-platform",
    ...tenantA
  });
  const ledgerB = await listPlatformDatasetKernelProjectionTestEntries(persistence, {
    namespace: "foundry-platform",
    ...tenantB
  });
  const activeViewsA = await listPlatformDatasetKernelActiveViewTestRecords(persistence, {
    namespace: "foundry-platform",
    datasetId: "global-search",
    transactionId: "global-search:latest",
    limit: 10,
    ...tenantA
  });
  const activeViewsB = await listPlatformDatasetKernelActiveViewTestRecords(persistence, {
    namespace: "foundry-platform",
    datasetId: "global-search",
    transactionId: "global-search:latest",
    limit: 10,
    ...tenantB
  });

  assert.deepEqual(responseA.diagnostics, [
    "global search projection global-search:latest served 1 results",
    "dataset kernel active view global-search:active-view matched snapshot global-search:latest with 1 rows"
  ]);
  assert.deepEqual(responseB.diagnostics, [
    "global search projection global-search:latest served 1 results",
    "dataset kernel active view global-search:active-view matched snapshot global-search:latest with 2 rows"
  ]);
  assert.deepEqual(ledgerA.map((entry) => entry.transactionId), [
    "dataset-kernel:global_search:global-search:latest"
  ]);
  assert.deepEqual(ledgerB.map((entry) => entry.transactionId), [
    "dataset-kernel:global_search:global-search:latest"
  ]);
  assert.equal(activeViewsA[0]?.organizationId, tenantA.organizationId);
  assert.equal(activeViewsB[0]?.organizationId, tenantB.organizationId);
  assert.deepEqual(activeViewsA.map((record) => record.payload.rowCount), [1]);
  assert.deepEqual(activeViewsB.map((record) => record.payload.rowCount), [2]);
});

test("restricted account-wide search uses the latest global search projection filtered to visible projects", async () => {
  const calls: Array<{
    namespace: string;
    query?: string;
    projectId?: string;
    projectIds?: readonly string[];
    limit?: number;
  }> = [];
  const listedProjects: unknown[] = [];
  const documents: PlatformGlobalSearchDocument[] = [{
    documentId: "project_resource:support-requests",
    id: "support-requests",
    kind: "project_resource",
    title: "Support requests",
    context: "Manufacturing Demo",
    text: "Support requests queue analysis_path",
    raw: {
      projectId: "project-one",
      resourceId: "support-requests"
    },
    scoreBase: 1.4,
    projectId: "project-one",
    resourceId: "support-requests",
    resourceType: "analysis_path"
  }, {
    documentId: "application:support-center",
    id: "support-center",
    kind: "application",
    title: "Support center",
    context: "Applications",
    text: "Support center application",
    raw: {
      id: "support-center"
    },
    scoreBase: 1.1
  }];
  const persistence = {
    globalSearch: {
      queryLatestDocuments: async (
        namespace: string,
        options: {
          query?: string;
          projectId?: string;
          projectIds?: readonly string[];
          limit?: number;
        } = {}
      ) => {
        calls.push({
          namespace,
          query: options.query,
          projectId: options.projectId,
          projectIds: options.projectIds,
          limit: options.limit
        });
        return {
          latestSnapshotId: "global-search:latest",
          generatedAt: "2026-06-20T00:00:00.000Z",
          documents
        };
      }
    }
  } as unknown as PlatformPersistenceService;
  const system = createCoreRuntimeSystemForTest(
    persistence,
    {
      projects: {
        listProjects: async (options: unknown) => {
          listedProjects.push(options);
          return {
            items: [
              { projectId: "project-one" },
              { projectId: "project-two" },
              { projectId: "project-one" }
            ],
            page: { limit: 500, nextCursor: null }
          };
        },
        listResources: async () => {
          throw new Error("restricted projection search must not list project resources");
        }
      } as never
    }
  );

  const response = await system.searchDiagnostics("support", 5, undefined, {
    actor: "viewer",
    organizationId: "org-one",
    spaceId: "space-one"
  });

  assert.ok("results" in response && response.results);
  assert.deepEqual(response.results.map((result) => result.id), ["support-requests", "support-center"]);
  assert.deepEqual(listedProjects, [{
    actor: "viewer",
    limit: 500,
    organizationId: "org-one",
    spaceId: "space-one",
    status: "active"
  }]);
  assert.deepEqual(calls, [{
    namespace: "foundry-platform",
    query: "support",
    projectId: undefined,
    projectIds: ["project-one", "project-two"],
    limit: 200
  }]);
  assert.deepEqual(response.diagnostics, [
    "global search projection global-search:latest served 2 results"
  ]);
});

test("restricted account-wide search does not serve a projection from a stalled visibility scan", async () => {
  let projectionQueries = 0;
  let listProjectsCalls = 0;
  const persistence = {
    globalSearch: {
      queryLatestDocuments: async () => {
        projectionQueries += 1;
        return {
          latestSnapshotId: "global-search:latest",
          generatedAt: "2026-07-22T00:00:00.000Z",
          documents: []
        };
      }
    }
  } as unknown as PlatformPersistenceService;
  const system = createCoreRuntimeSystemForTest(
    persistence,
    {
      projects: {
        listProjects: async () => {
          listProjectsCalls += 1;
          return { items: [], page: { limit: 500, nextCursor: "project-page-stalled" } };
        },
        searchResources: async () => ({ items: [], page: { limit: 500, nextCursor: null } }),
        listResources: async () => []
      } as never
    }
  );

  const response = await system.searchDiagnostics("missing", 5, undefined, {
    actor: "viewer",
    organizationId: "org-one",
    spaceId: "space-one"
  });

  assert.equal(projectionQueries, 0);
  assert.equal(listProjectsCalls, 4);
  assert.ok("results" in response && response.results);
  assert.deepEqual(response.results, []);
  assert.deepEqual(response.diagnostics, [
    "project resources search unavailable: project search pagination cursor did not advance"
  ]);
});

test("account-wide search fallback batches project resource projection reads", async () => {
  const listedProjects: unknown[] = [];
  const resourceSearches: unknown[] = [];
  const system = createCoreRuntimeSystemForTest(
    undefined,
    {
      projects: {
        listProjects: async (options: unknown) => {
          listedProjects.push(options);
          const cursor = (options as { cursor?: string }).cursor;
          return {
            items: [
              cursor
                ? { projectId: "project-two", name: "Supply Chain Control" }
                : { projectId: "project-one", name: "Manufacturing Demo" }
            ],
            page: { limit: 500, nextCursor: cursor ? null : "project-page-two" }
          };
        },
        searchResources: async (options: unknown) => {
          resourceSearches.push(options);
          const projectIds = new Set((options as { projectIds?: string[] }).projectIds ?? []);
          return {
            items: projectIds.has("project-two")
              ? [{
                  projectId: "project-two",
                  resourceId: "batch-resource",
                  name: "Batch-only resource",
                  kind: "workspace",
                  resourceType: "analysis_path",
                  section: "analysis",
                  status: "active",
                  tags: ["batch-only"]
                }]
              : [],
            page: { limit: 500, nextCursor: null }
          };
        },
        listResources: async () => {
          throw new Error("account-wide fallback search must not list resources per project");
        }
      } as never
    }
  );

  const response = await system.searchDiagnostics("batch-only", 5, undefined, {
    actor: "viewer",
    organizationId: "org-one",
    spaceId: "space-one"
  });

  assert.ok("results" in response && response.results);
  assert.deepEqual(response.results.map((result) => result.id), ["batch-resource"]);
  assert.equal(response.storage?.readSurface.kind, "platform_storage_kernel_read_surface_contract");
  assert.equal(response.storage?.readSurface.source, "runtime_search_fallback");
  assert.equal(response.storage?.readSurface.surfaceId, "global-search.results");
  assert.equal(response.storage?.readSurface.readerId, "platform-core-runtime.search");
  assert.equal(response.storage?.readSurface.contractVersion, PLATFORM_STORAGE_KERNEL_READ_SURFACE_CONTRACT_VERSION);
  assert.equal(response.storage?.readSurface.proofChainInternalsExposed, false);
  assert.equal(response.storage?.readSurface.snapshotId, undefined);
  assert.deepEqual(listedProjects, [{
    actor: "viewer",
    limit: 500,
    organizationId: "org-one",
    spaceId: "space-one",
    status: "active"
  }, {
    actor: "viewer",
    cursor: "project-page-two",
    limit: 500,
    organizationId: "org-one",
    spaceId: "space-one",
    status: "active"
  }]);
  assert.deepEqual(resourceSearches, [{
    actor: "viewer",
    limit: 200,
    limitPerProject: 200,
    organizationId: "org-one",
    projectIds: ["project-one"],
    query: "batch-only",
    resourceType: undefined,
    spaceId: "space-one",
    status: null
  }, {
    actor: "viewer",
    limit: 200,
    limitPerProject: 200,
    organizationId: "org-one",
    projectIds: ["project-two"],
    query: "batch-only",
    resourceType: undefined,
    spaceId: "space-one",
    status: null
  }]);
});

test("account-wide search fallback bounds each batched project resource query", async () => {
  const resourceSearches: Array<{ limit?: number; projectIds?: string[] }> = [];
  const projects = Array.from({ length: 51 }, (_, index) => ({
    projectId: `project-${String(index).padStart(2, "0")}`,
    name: `Project ${index}`
  }));
  const system = createCoreRuntimeSystemForTest(
    undefined,
    {
      projects: {
        listProjects: async () => ({ items: projects, page: { limit: 500, nextCursor: null } }),
        searchResources: async (options: { limit?: number; projectIds?: string[] }) => {
          resourceSearches.push({
            limit: options.limit,
            projectIds: options.projectIds
          });
          return { items: [], page: { limit: options.limit ?? 500, nextCursor: null } };
        },
        listResources: async () => []
      } as never
    }
  );

  await system.searchDiagnostics("missing", 5, undefined, {
    actor: "viewer",
    organizationId: "org-one",
    spaceId: "space-one"
  });

  assert.equal(resourceSearches.length, 2);
  assert.deepEqual(resourceSearches.map((search) => ({
    limit: search.limit,
    projectCount: search.projectIds?.length
  })), [{
    limit: 10_000,
    projectCount: 50
  }, {
    limit: 200,
    projectCount: 1
  }]);
});

test("account-wide search fallback rejects oversized resource scans instead of returning partial results", async () => {
  const oversizedResources = Array<unknown>(50_001).fill({
    projectId: "project-one",
    resourceId: "resource-one",
    name: "Oversized resource",
    kind: "workspace",
    resourceType: "analysis_path",
    section: "analysis",
    status: "active",
    tags: []
  });
  const system = createCoreRuntimeSystemForTest(
    undefined,
    {
      projects: {
        listProjects: async () => ({
          items: [{ projectId: "project-one", name: "Project one" }],
          page: { limit: 500, nextCursor: null }
        }),
        searchResources: async () => ({
          items: oversizedResources,
          page: { limit: 50_001, nextCursor: null }
        }),
        listResources: async () => []
      } as never
    }
  );

  const response = await system.searchDiagnostics("oversized", 5, undefined, {
    actor: "viewer",
    organizationId: "org-one",
    spaceId: "space-one"
  });

  assert.ok("results" in response && response.results);
  assert.deepEqual(response.results, []);
  const diagnostics = Array.isArray(response.diagnostics) ? response.diagnostics : [];
  assert.ok(diagnostics.includes(
    "project resources search unavailable: project search exceeded the 50000 record budget"
  ));
});

test("account-wide search fallback reports stalled project pagination instead of returning partial results", async () => {
  let listProjectsCalls = 0;
  const system = createCoreRuntimeSystemForTest(
    undefined,
    {
      projects: {
        listProjects: async () => {
          listProjectsCalls += 1;
          return {
            items: [],
            page: { limit: 500, nextCursor: "project-page-stalled" }
          };
        },
        searchResources: async () => ({ items: [], page: { limit: 500, nextCursor: null } }),
        listResources: async () => []
      } as never
    }
  );

  const response = await system.searchDiagnostics("missing", 5, undefined, {
    actor: "viewer",
    organizationId: "org-one",
    spaceId: "space-one"
  });

  assert.ok("results" in response && response.results);
  assert.deepEqual(response.results, []);
  assert.equal(listProjectsCalls, 2);
  assert.deepEqual(response.diagnostics, [
    "project resources search unavailable: project search pagination cursor did not advance"
  ]);
});

test("account-wide search fallback does not fan out listResources after projection search errors", async () => {
  const listedProjects: unknown[] = [];
  let listResourcesCalls = 0;
  const system = createCoreRuntimeSystemForTest(
    undefined,
    {
      projects: {
        listProjects: async (options: unknown) => {
          listedProjects.push(options);
          return {
            items: [
              { projectId: "project-one", name: "Manufacturing Demo" },
              { projectId: "project-two", name: "Supply Chain Control" }
            ],
            page: { limit: 500, nextCursor: null }
          };
        },
        searchResources: async () => {
          throw new Error("project resource projection search failed");
        },
        listResources: async () => {
          listResourcesCalls += 1;
          throw new Error("projection search errors must not fan out to listResources");
        }
      } as never
    }
  );

  const response = await system.searchDiagnostics("batch-only", 5, undefined, {
    actor: "viewer",
    organizationId: "org-one",
    spaceId: "space-one"
  });

  assert.ok("results" in response && response.results);
  assert.equal(listResourcesCalls, 0);
  assert.deepEqual(listedProjects, [{
    actor: "viewer",
    limit: 500,
    organizationId: "org-one",
    spaceId: "space-one",
    status: "active"
  }]);
  assert.deepEqual(response.diagnostics, [
    "project resources search unavailable: project resource projection search failed"
  ]);
});

test("account-wide search fallback requires project-resource projection search capability", async () => {
  let listProjectsCalls = 0;
  let listResourcesCalls = 0;
  const system = createCoreRuntimeSystemForTest(
    undefined,
    {
      projects: {
        listProjects: async () => {
          listProjectsCalls += 1;
          throw new Error("project listing must not run without resource projection search");
        },
        listResources: async () => {
          listResourcesCalls += 1;
          throw new Error("resource listing must not run without resource projection search");
        }
      } as never
    }
  );

  const response = await system.searchDiagnostics("batch-only", 5, undefined, {
    actor: "viewer",
    organizationId: "org-one",
    spaceId: "space-one"
  });

  assert.ok("results" in response && response.results);
  assert.equal(listProjectsCalls, 0);
  assert.equal(listResourcesCalls, 0);
  assert.deepEqual(response.diagnostics, [
    "project resources search unavailable: project resource projection search is required for system search fallback"
  ]);
});

test("system search fallback includes Data Connection mirrored dataset rows", async () => {
  const listRowsPageCalls: Array<{
    namespace: string;
    limit: number | undefined;
    projectId: string | undefined;
    activeOnly: boolean | undefined;
    cursorRowId: string | undefined;
  }> = [];
  const system = createCoreRuntimeSystemForTest(
    undefined,
    {
      dataConnectionMirrorDataset: {
        listRows: async () => {
          throw new Error("system mirrored-row search should use paged scans");
        },
        listRowsPage: async (namespace, options = {}) => {
          listRowsPageCalls.push({
            namespace,
            limit: options.limit,
            projectId: options.filters?.projectId,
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
              payload: { requestId: "SR-101", title: "Pump vibration follow-up" },
              sourcePrimaryKey: "support_requests/SR-101",
              searchText: "SR-101 Pump vibration follow-up maintenance request",
              updatedAt: "2026-06-21T00:00:00.000Z"
            })],
            limit: options.limit ?? 500
          };
        },
        listRowEvents: async () => []
      }
    }
  );

  const response = await system.searchDiagnostics("pump vibration", 5, "data_connection_mirrored_row", {
    actor: "viewer",
    organizationId: "org-one",
    projectId: "project-one",
    spaceId: "space-one"
  });

  assert.ok("results" in response && response.results);
  assert.deepEqual(new Set(response.results.map((result) => result.id)), new Set(["row-sr-100", "row-sr-101"]));
  assert.ok("kernel" in response && response.kernel);
  assert.equal(response.kernel.contractVersion, "2026-06-22");
  assert.equal(response.kernel.adapters?.[0]?.provider, "global_search");
  assert.deepEqual(response.kernel.lineage.downstream.map((ref) => ref.datasetId), ["dataset:support-requests"]);
  assert.deepEqual(response.kernel.lineage.upstream.map((ref) => ref.sourceId), ["source-postgres-demo"]);
  const firstRaw = response.results[0]?.raw as { kernel?: { adapters?: Array<{ provider?: string }> } } | undefined;
  assert.equal(firstRaw?.kernel?.adapters?.[0]?.provider, "data_connection_mirror");
  assert.deepEqual(listRowsPageCalls, [
    {
      namespace: "foundry-platform",
      limit: 500,
      projectId: "project-one",
      activeOnly: true,
      cursorRowId: undefined
    },
    {
      namespace: "foundry-platform",
      limit: 500,
      projectId: "project-one",
      activeOnly: true,
      cursorRowId: "row-sr-100"
    }
  ]);
  assert.equal(response.results.length, 2);
});

test("system search rejects partial mirrored rows when pagination stops advancing", async () => {
  const stalledCursor = {
    updatedAt: "2026-06-21T00:00:01.000Z",
    rowId: "row-sr-100"
  };
  const system = createCoreRuntimeSystemForTest(undefined, {
    dataConnectionMirrorDataset: {
      listRows: async () => [],
      listRowsPage: async () => ({
        rows: [mirroredDatasetRow()],
        limit: 500,
        nextCursor: stalledCursor
      }),
      listRowEvents: async () => []
    }
  });

  const response = await system.searchDiagnostics("pump vibration", 5, "data_connection_mirrored_row", {
    actor: "viewer",
    organizationId: "org-one",
    projectId: "project-one",
    spaceId: "space-one"
  });

  assert.ok("results" in response && response.results);
  assert.equal(response.results.some((result) => result.kind === "data_connection_mirrored_row"), false);
  const diagnostics = Array.isArray(response.diagnostics) ? response.diagnostics : [];
  assert.ok(diagnostics.includes(
    "data connection mirrored rows search unavailable: data connection mirrored row pagination cursor did not advance"
  ));
});
