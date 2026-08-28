import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, it } from "node:test";
import type {
  PlatformVectorStoreStorageKernelMetadata,
  PlatformVectorStoreStorageReadSurfaceSource
} from "#shared/vector-store";
import { PLATFORM_STORAGE_KERNEL_READ_SURFACE_CONTRACT_VERSION } from "#shared/platform-storage-kernel";
import { PlatformConfiguredPersistenceError } from "../../core/persistence/platform_persistence_helpers.js";
import type { PlatformModelResourceRegistryService } from "../../core/runtime/platform_runtime_services.js";
import {
  createPlatformVectorStoreService,
  type PlatformMilvusClientLike
} from "./platform_vector_store.js";

let server: Server | undefined;

describe("platform vector store service", () => {
  afterEach(async () => {
    if (server) {
      await new Promise<void>((resolve, reject) => {
        server?.close((error) => error ? reject(error) : resolve());
      });
      server = undefined;
    }
  });

  it("reports Milvus readiness and projected vector indexes", async () => {
    const healthUrl = await startHealthServer();
    const observedTenants: Array<Parameters<PlatformModelResourceRegistryService["registry"]>[0]> = [];
    const service = createPlatformVectorStoreService({
      address: "milvus-standalone:19530",
      healthUrl,
      modelResources: modelResources((tenant) => observedTenants.push(tenant))
    });

    const status = await service.status({ organizationId: "org-vector", spaceId: "space-vector" });

    assert.equal(status.store.kind, "milvus");
    assert.equal(status.store.mode, "standalone");
    assert.equal(status.store.address, "milvus-standalone:19530");
    assert.equal(status.store.ready, true);
    assert.equal(status.defaultIndexes[0]?.vectorStore, "milvus");
    assert.equal(status.defaultIndexes[0]?.collectionName, "platform_embeddings_test");
    assert.deepEqual(observedTenants, [{ organizationId: "org-vector", spaceId: "space-vector" }]);
  });

  it("keeps Milvus readiness visible when model resource registry is unavailable", async () => {
    const healthUrl = await startHealthServer();
    const service = createPlatformVectorStoreService({
      address: "milvus-standalone:19530",
      healthUrl,
      modelResources: {
        registry: async () => {
          throw new PlatformConfiguredPersistenceError(
            "Read model resource registry failed while postgres persistence is configured (error): Schema baseline checksum mismatch.",
            "Read model resource registry failed because configured postgres persistence has schema baseline checksum drift. Run npm run db:schema:status and follow the reviewed repair plan."
          );
        },
        objectRecords: async () => []
      }
    });

    const status = await service.status();

    assert.equal(status.store.ready, true);
    assert.deepEqual(status.defaultIndexes, []);
    assert.equal(
      status.defaultIndexesError,
      "Read model resource registry failed because configured postgres persistence has schema baseline checksum drift. Run npm run db:schema:status and follow the reviewed repair plan."
    );
  });

  it("stays unconfigured instead of silently connecting to a local Milvus instance", async () => {
    const previousAddress = process.env.MILVUS_ADDRESS;
    const previousHealthUrl = process.env.MILVUS_HEALTH_URL;
    delete process.env.MILVUS_ADDRESS;
    delete process.env.MILVUS_HEALTH_URL;
    try {
      const service = createPlatformVectorStoreService();
      const status = await service.status();

      assert.equal(status.store.address, "");
      assert.equal(status.store.healthUrl, undefined);
      assert.equal(status.store.configured, false);
      assert.equal(status.store.ready, false);
      assert.equal(status.store.error, "Milvus vector store is not configured");
      await assert.rejects(
        () => service.search({
          vector: [0.1, 0.2, 0.3],
          organizationId: "org-a",
          spaceId: "space-a",
          projectId: "project-a"
        }),
        /MILVUS_ADDRESS and MILVUS_HEALTH_URL are required/
      );
    } finally {
      restoreEnvironment("MILVUS_ADDRESS", previousAddress);
      restoreEnvironment("MILVUS_HEALTH_URL", previousHealthUrl);
    }
  });

  it("upserts and searches vectors through the Milvus client boundary", async () => {
    const calls: string[] = [];
    const client: PlatformMilvusClientLike = {
      hasCollection: async () => {
        calls.push("hasCollection");
        return { value: false };
      },
      createCollection: async () => {
        calls.push("createCollection");
        return {};
      },
      createIndex: async () => {
        calls.push("createIndex");
        return {};
      },
      loadCollection: async () => {
        calls.push("loadCollection");
        return {};
      },
      delete: async (request) => {
        calls.push(`delete:${request.filter}`);
        return {};
      },
      upsert: async (request) => {
        calls.push(`upsert:${request.data.length}`);
        return {};
      },
      search: async (request) => {
        calls.push(`search:${request.filter}`);
        return {
          results: [{
            id: "dataset-a:doc-1:1",
            score: 0.92,
            dataset_id: "dataset-a",
            document_id: "doc-1",
            chunk_id: "dataset-a:doc-1:1",
            text: "Vector-backed memory chunk.",
            metadata: { title: "Doc 1 #1" }
          }]
        };
      }
    };
    const service = createPlatformVectorStoreService({
      client,
      defaultCollectionName: "platform_long_turn_memory_test",
      defaultDatabase: "default"
    });

    const upsert = await service.upsert({
      records: [{
        id: "dataset-a:doc-1:1",
        vector: [0.1, 0.2, 0.3],
        organizationId: "org-a",
        spaceId: "space-a",
        projectId: "project-a",
        resourceId: "resource-a",
        resourceType: "long-turn-memory",
        datasetId: "dataset-a",
        documentId: "doc-1",
        chunkId: "dataset-a:doc-1:1",
        text: "Vector-backed memory chunk.",
        metadata: { title: "Doc 1 #1" }
      }]
    });
    const search = await service.search({
      vector: [0.1, 0.2, 0.3],
      organizationId: "org-a",
      spaceId: "space-a",
      projectId: "project-a",
      resourceIds: ["resource-a", "resource-b", "resource-a"],
      resourceType: "long-turn-memory",
      datasetId: "dataset-a",
      limit: 3
    });

    assert.equal(upsert.collectionName, "platform_long_turn_memory_test");
    assert.equal(upsert.upserted, 1);
    assert.deepEqual(calls, [
      "hasCollection",
      "createCollection",
      "createIndex",
      "loadCollection",
      "delete:organization_id == \"org-a\" && space_id == \"space-a\" && project_id == \"project-a\" && resource_id == \"resource-a\" && resource_type == \"long-turn-memory\" && dataset_id == \"dataset-a\" && document_id == \"doc-1\" && chunk_id in [\"dataset-a:doc-1:1\"]",
      "upsert:1",
      "loadCollection",
      "search:organization_id == \"org-a\" && space_id == \"space-a\" && project_id == \"project-a\" && resource_id in [\"resource-a\", \"resource-b\"] && resource_type == \"long-turn-memory\" && dataset_id == \"dataset-a\""
    ]);
    assert.equal(search.results[0]?.chunkId, "dataset-a:doc-1:1");
    assert.equal(search.results[0]?.datasetId, "dataset-a");
    assertVectorStoreReadSurface(search.storage, {
      source: "vector_store_search",
      surfaceId: "vector-store.search",
      readerId: "platform-vector-store.search"
    });
  });

  it("rechecks a cached Milvus collection after an upsert failure", async () => {
    let collectionExists = true;
    let hasCollectionCalls = 0;
    let createCollectionCalls = 0;
    let upsertCalls = 0;
    const client: PlatformMilvusClientLike = {
      hasCollection: async () => {
        hasCollectionCalls += 1;
        return { value: collectionExists };
      },
      createCollection: async () => {
        createCollectionCalls += 1;
        collectionExists = true;
        return {};
      },
      createIndex: async () => ({}),
      loadCollection: async () => ({}),
      delete: async () => ({}),
      upsert: async () => {
        upsertCalls += 1;
        if (!collectionExists) throw new Error("collection not found");
        return {};
      },
      search: async () => ({ results: [] })
    };
    const service = createPlatformVectorStoreService({
      client,
      defaultCollectionName: "recoverable_collection",
      defaultDatabase: "default"
    });
    const request = {
      records: [{
        id: "chunk-one",
        vector: [0.1, 0.2, 0.3],
        organizationId: "org-a",
        spaceId: "space-a",
        projectId: "project-a",
        chunkId: "chunk-one"
      }]
    };

    await service.upsert(request);
    collectionExists = false;
    await assert.rejects(() => service.upsert(request), /collection not found/);
    await service.upsert(request);

    assert.equal(hasCollectionCalls, 2);
    assert.equal(createCollectionCalls, 1);
    assert.equal(upsertCalls, 3);
  });

  it("bounds the ensured-collection cache and rechecks evicted collections", async () => {
    const checkedCollections: string[] = [];
    const client: PlatformMilvusClientLike = {
      hasCollection: async (request) => {
        checkedCollections.push(request.collection_name);
        return { value: true };
      },
      delete: async () => ({}),
      upsert: async () => ({}),
      search: async () => ({ results: [] })
    };
    const service = createPlatformVectorStoreService({
      client,
      defaultDatabase: "default",
      ensuredCollectionCacheMaxEntries: 2
    });
    const upsert = (collectionName: string) => service.upsert({
      collectionName,
      records: [{
        id: `${collectionName}-chunk`,
        vector: [0.1, 0.2, 0.3],
        organizationId: "org-cache",
        spaceId: "space-cache",
        projectId: "project-cache",
        chunkId: `${collectionName}-chunk`
      }]
    });

    await upsert("collection-a");
    await upsert("collection-b");
    await upsert("collection-c");
    await upsert("collection-a");

    assert.deepEqual(checkedCollections, [
      "collection-a",
      "collection-b",
      "collection-c",
      "collection-a"
    ]);
  });

  it("does not follow Milvus health-check redirects", async () => {
    let redirectedRequests = 0;
    server = createServer((request, response) => {
      if (request.url === "/redirected") {
        redirectedRequests += 1;
        response.end("ok");
        return;
      }
      response.writeHead(307, { Location: "/redirected" });
      response.end();
    });
    await new Promise<void>((resolve) => server?.listen(0, "127.0.0.1", resolve));
    const address = server.address() as AddressInfo;
    const service = createPlatformVectorStoreService({
      address: "milvus-standalone:19530",
      healthUrl: `http://127.0.0.1:${address.port}/healthz`
    });

    const status = await service.status();

    assert.equal(status.store.ready, false);
    assert.equal(redirectedRequests, 0);
  });

  it("fails vector operations before opening a Milvus client when readiness is unavailable", async () => {
    const service = createPlatformVectorStoreService({
      address: "127.0.0.1:19530",
      healthUrl: "http://127.0.0.1:9/healthz"
    });

    await assert.rejects(
      () => service.upsert({
        records: [{
          id: "dataset-a:doc-1:1",
          vector: [0.1, 0.2, 0.3],
          organizationId: "org-a",
          spaceId: "space-a",
          projectId: "project-a",
          resourceType: "logic-semantic-search",
          text: "Vector-backed semantic record."
        }]
      }),
      /Milvus vector store is not ready/
    );
  });

  it("does not report successful upserts when Milvus returns a failed mutation status", async () => {
    const service = createPlatformVectorStoreService({
      client: {
        hasCollection: async () => ({ value: true }),
        upsert: async () => ({
          status: {
            error_code: "IllegalArgument",
            reason: "varchar field 'dataset_id' is required"
          }
        }),
        search: async () => ({ results: [] })
      },
      defaultCollectionName: "platform_long_turn_memory_test"
    });

    await assert.rejects(
      () => service.upsert({
        records: [{
          id: "dataset-a:doc-1:1",
          vector: [0.1, 0.2, 0.3],
          organizationId: "org-a",
          spaceId: "space-a",
          projectId: "project-a",
          resourceType: "logic-semantic-search",
          text: "Vector-backed semantic record."
        }]
      }),
      /Milvus vector upsert failed: varchar field 'dataset_id' is required/
    );
  });

  it("deletes vectors by scoped dataset filter through the Milvus client boundary", async () => {
    const calls: string[] = [];
    const service = createPlatformVectorStoreService({
      client: {
        delete: async (request) => {
          calls.push(`delete:${request.filter}`);
          return { delete_cnt: 12 };
        },
        upsert: async () => ({}),
        search: async () => ({ results: [] })
      },
      defaultCollectionName: "platform_long_turn_memory_test",
      defaultDatabase: "default"
    });

    const deleteVectors = service.delete;
    assert.ok(deleteVectors);
    const deleted = await deleteVectors({
      organizationId: "org-a",
      spaceId: "space-a",
      projectId: "project-a",
      resourceId: "agent-a",
      resourceType: "runtime-agent",
      indexId: "platform_long_turn_memory",
      datasetId: "dataset-a"
    });

    assert.equal(deleted.collectionName, "platform_long_turn_memory_test");
    assert.equal(deleted.deleted, 12);
    assert.deepEqual(calls, [
      "delete:organization_id == \"org-a\" && space_id == \"space-a\" && project_id == \"project-a\" && resource_id == \"agent-a\" && resource_type == \"runtime-agent\" && index_id == \"platform_long_turn_memory\" && dataset_id == \"dataset-a\""
    ]);
  });

  it("lists scoped vector record metadata for content-fingerprint reuse", async () => {
    const filters: string[] = [];
    const service = createPlatformVectorStoreService({
      client: {
        hasCollection: async () => ({ value: true }),
        query: async (request) => {
          filters.push(String(request.filter));
          return { data: [{
            id: "content-hash-a",
            resource_id: "resource-a",
            document_id: "document-a",
            chunk_id: "chunk-1"
          }] };
        },
        upsert: async () => ({}),
        search: async () => ({ results: [] })
      },
      defaultCollectionName: "platform_notepad_references"
    });

    const listMetadata = service.listRecordMetadata;
    assert.ok(listMetadata);
    const records = await listMetadata({
      organizationId: "org-a",
      spaceId: "space-a",
      projectId: "project-a",
      resourceType: "runtime-notepad",
      indexId: "notepad-reference:embedding-a",
      datasetId: "notepad-references:project-a"
    });

    assert.deepEqual(records, [{
      id: "content-hash-a",
      resourceId: "resource-a",
      documentId: "document-a",
      chunkId: "chunk-1"
    }]);
    assert.deepEqual(filters, [
      "organization_id == \"org-a\" && space_id == \"space-a\" && project_id == \"project-a\" && resource_type == \"runtime-notepad\" && index_id == \"notepad-reference:embedding-a\" && dataset_id == \"notepad-references:project-a\""
    ]);
  });

  it("retries rate-limited Milvus flushes after scoped vector deletes", async () => {
    const calls: string[] = [];
    const service = createPlatformVectorStoreService({
      client: {
        delete: async () => ({ delete_cnt: 1 }),
        flush: async () => {
          calls.push("flush");
          if (calls.length === 1) {
            return {
              status: {
                error_code: "RateLimit",
                reason: "request is rejected by grpc RateLimiter middleware, please retry later: rate limit exceeded[rate=0.1]"
              }
            };
          }
          return { status: { error_code: "Success" } };
        },
        upsert: async () => ({}),
        search: async () => ({ results: [] })
      },
      flushRetryDelaysMs: [0, 1]
    });
    const deleteVectors = service.delete;
    assert.ok(deleteVectors);

    const deleted = await deleteVectors({
      organizationId: "org-a",
      spaceId: "space-a",
      projectId: "project-a",
      datasetId: "dataset-a"
    });

    assert.equal(deleted.deleted, 1);
    assert.deepEqual(calls, ["flush", "flush"]);
  });
});

function assertVectorStoreReadSurface(
  storage: PlatformVectorStoreStorageKernelMetadata | undefined,
  expected: {
    source: PlatformVectorStoreStorageReadSurfaceSource;
    surfaceId: string;
    readerId: string;
  }
): void {
  assert.equal(storage?.readSurface.kind, "platform_storage_kernel_read_surface_contract");
  assert.equal(storage?.readSurface.source, expected.source);
  assert.equal(storage?.readSurface.surfaceId, expected.surfaceId);
  assert.equal(storage?.readSurface.readerId, expected.readerId);
  assert.equal(storage?.readSurface.contractVersion, PLATFORM_STORAGE_KERNEL_READ_SURFACE_CONTRACT_VERSION);
  assert.equal(storage?.readSurface.proofChainInternalsExposed, false);
}

async function startHealthServer(): Promise<string> {
  server = createServer((_request, response) => {
    response.writeHead(200, { "Content-Type": "text/plain" });
    response.end("OK");
  });
  await new Promise<void>((resolve) => {
    server?.listen(0, "127.0.0.1", resolve);
  });
  const address = server.address() as AddressInfo;
  return `http://127.0.0.1:${address.port}/healthz`;
}

function modelResources(
  onRegistry?: (tenant: Parameters<PlatformModelResourceRegistryService["registry"]>[0]) => void
): PlatformModelResourceRegistryService {
  return {
    registry: async (tenant) => {
      onRegistry?.(tenant);
      return ({
      ok: true,
      kind: "model_resource_registry",
      generatedAt: "2026-06-08T00:00:00.000Z",
      assets: [],
      endpoints: [],
      bindings: [],
      vectorIndexes: [{
        indexId: "vector-index:test",
        displayName: "Test Vector Index",
        embeddingAssetId: "test",
        embeddingEndpointId: "test:primary",
        vectorStore: "milvus",
        collectionName: "platform_embeddings_test",
        dimension: 768,
        distanceMetric: "COSINE",
        scope: { type: "platform" },
        source: { kind: "aip_control", id: "test" },
        updatedAt: "2026-06-08T00:00:00.000Z"
      }],
      objectProjection: {
        generatedAt: "2026-06-08T00:00:00.000Z",
        records: []
      }
      });
    },
    objectRecords: async () => []
  };
}

function restoreEnvironment(name: string, value: string | undefined): void {
  if (value === undefined) {
    delete process.env[name];
  } else {
    process.env[name] = value;
  }
}
