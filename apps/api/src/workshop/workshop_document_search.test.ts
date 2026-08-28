import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  DEFAULT_WORKSHOP_DOCUMENT_DATASET_ID,
  WORKSHOP_RESOURCE_TYPE
} from "#shared/workshop";
import type {
  PlatformVectorStoreSearchRequest,
  PlatformVectorStoreSearchResponse,
  PlatformVectorStoreStatusResponse,
  PlatformVectorStoreUpsertRequest,
  PlatformVectorStoreUpsertResponse
} from "#shared/vector-store";
import type { PlatformVectorStoreService } from "../platform/vector-store/platform_vector_store.js";
import { searchWorkshopDocuments } from "./workshop_document_search.js";

describe("workshop document search", () => {
  it("searches the vector store with scoped Workshop document search requests", async () => {
    const captured: { search?: PlatformVectorStoreSearchRequest; upsert?: PlatformVectorStoreUpsertRequest } = {};
    const vectorStore: PlatformVectorStoreService = {
      status: async () => vectorStoreStatus(),
      upsert: async (request: PlatformVectorStoreUpsertRequest): Promise<PlatformVectorStoreUpsertResponse> => {
        captured.upsert = request;
        return {
          ok: true,
          kind: "vector_store_upsert",
          collectionName: request.collectionName ?? "workshop_document_chunks",
          dimension: request.dimension ?? 0,
          upserted: request.records.length
        };
      },
      search: async (request): Promise<PlatformVectorStoreSearchResponse> => {
        captured.search = request;
        return {
          ok: true,
          kind: "vector_store_search",
          collectionName: request.collectionName ?? "workshop_document_chunks",
          results: [{
            id: "chunk-row-1",
            score: 0.91,
            documentId: "faa-phak-ch7",
            chunkId: "phak-carb-heat-1",
            text: "Carburetor heat preheats air before it reaches the carburetor.",
            metadata: {
              heading: "Carburetor Heat",
              pageNumber: 10,
              chunkNumber: 602,
              highlights: ["Carburetor heat"],
              sourceTitle: "Pilot Handbook",
              fileName: "faa-phak-ch7-aircraft-systems.pdf",
              pdfUrl: "/api/projects/official-demo-project/resources/official-demo-workshop-documents/files/faa-phak-ch7-aircraft-systems",
              pageCount: 64
            }
          }]
        };
      }
    };

    const response = await searchWorkshopDocuments(
      "D:/foundry_platform",
      {
        ensureIndex: true,
        query: "carburetor deicing",
        vector: [0.1, 0.2, 0.3],
        collectionName: "workshop_document_chunks",
        limit: 2
      },
      {},
      undefined,
      {
        vectorStore,
        embedText: async ({ text }) => ({
          vector: text.includes("Thunderstorm") ? [0.2, 0.3, 0.4] : [0.4, 0.3, 0.2],
          modelId: "test-embedding",
          model: "test-embedding",
          provider: "test"
        })
      },
      {
        organizationId: "platform",
        spaceId: "platform-default",
        projectId: "project-one",
        resourceId: "resource-one",
        resourceType: WORKSHOP_RESOURCE_TYPE
      }
    );

    assert.equal(response.retrieval, "vector");
    assert.equal(response.embedding.status, "provided");
    assert.equal(response.embedding.dim, 3);
    assert.equal(response.vectorStore?.indexed, true);
    assert.equal(response.vectorStore?.upserted, 6);
    assert.equal(response.vectorStore?.dimension, 3);
    assert.equal(response.results[0]?.id, "phak-carb-heat-1");
    assert.equal(response.results[0]?.heading, "Carburetor Heat");
    assert.equal(response.results[0]?.source.fileName, "faa-phak-ch7-aircraft-systems.pdf");
    assert.ok(captured.upsert);
    assert.equal(captured.upsert.collectionName, "workshop_document_chunks");
    assert.equal(captured.upsert.dimension, 3);
    assert.equal(captured.upsert.records.length, 6);
    assert.equal(captured.upsert.records[0]?.organizationId, "platform");
    assert.equal(captured.upsert.records[0]?.spaceId, "platform-default");
    assert.equal(captured.upsert.records[0]?.projectId, "project-one");
    assert.equal(captured.upsert.records[0]?.resourceId, "resource-one");
    assert.equal(captured.upsert.records[0]?.resourceType, WORKSHOP_RESOURCE_TYPE);
    assert.equal(captured.upsert.records[0]?.datasetId, DEFAULT_WORKSHOP_DOCUMENT_DATASET_ID);
    assert.equal(captured.upsert.records[0]?.indexId, "workshop-document-search");
    assert.equal(captured.upsert.records[0]?.chunkId, "phak-carb-heat-1");
    assert.equal(captured.upsert.records[0]?.metadata?.sourceTitle, "Pilot's Handbook of Aeronautical Knowledge - Chapter 7");
    assert.deepEqual(captured.upsert.records[0]?.metadata?.embeddingPreview, [0.4, 0.3, 0.2]);
    assert.ok(captured.search);
    assert.deepEqual({
      collectionName: captured.search.collectionName,
      organizationId: captured.search.organizationId,
      spaceId: captured.search.spaceId,
      projectId: captured.search.projectId,
      resourceId: captured.search.resourceId,
      resourceType: captured.search.resourceType,
      datasetId: captured.search.datasetId,
      indexId: captured.search.indexId,
      limit: captured.search.limit,
      vector: captured.search.vector
    }, {
      collectionName: "workshop_document_chunks",
      organizationId: "platform",
      spaceId: "platform-default",
      projectId: "project-one",
      resourceId: "resource-one",
      resourceType: WORKSHOP_RESOURCE_TYPE,
      datasetId: DEFAULT_WORKSHOP_DOCUMENT_DATASET_ID,
      indexId: "workshop-document-search",
      limit: 2,
      vector: [0.1, 0.2, 0.3]
    });
  });

  it("embeds the query, indexes demo chunks, and searches the vector backend for new requests", async () => {
    const embedTexts: string[] = [];
    const captured: { search?: PlatformVectorStoreSearchRequest; upsert?: PlatformVectorStoreUpsertRequest } = {};
    const vectorStore: PlatformVectorStoreService = {
      status: async () => vectorStoreStatus(),
      upsert: async (request): Promise<PlatformVectorStoreUpsertResponse> => {
        captured.upsert = request;
        return {
          ok: true,
          kind: "vector_store_upsert",
          collectionName: request.collectionName ?? "workshop_document_chunks",
          dimension: request.dimension ?? 0,
          upserted: request.records.length
        };
      },
      search: async (request): Promise<PlatformVectorStoreSearchResponse> => {
        captured.search = request;
        return {
          ok: true,
          kind: "vector_store_search",
          collectionName: request.collectionName ?? "workshop_document_chunks",
          results: [{
            id: "chunk-row-2",
            score: 0.88,
            documentId: "faa-thunderstorms",
            chunkId: "storm-hazards-1",
            text: "Knowledge of thunderstorms and the associated hazards with thunderstorms is critical to the safety of flight.",
            metadata: {
              heading: "Thunderstorm Hazards",
              pageNumber: 2,
              chunkNumber: 308,
              highlights: ["associated hazards"],
              sourceTitle: "AC 00-24C - Thunderstorms",
              fileName: "faa-ac-00-24c-thunderstorms.pdf"
            }
          }]
        };
      }
    };

    const response = await searchWorkshopDocuments(
      "D:/foundry_platform",
      {
        ensureIndex: true,
        query: "What hazards are associated with thunderstorms?",
        collectionName: "workshop_document_chunks",
        limit: 1
      },
      {},
      undefined,
      {
        vectorStore,
        embedText: async ({ text }) => {
          embedTexts.push(text);
          return {
            vector: text.startsWith("What hazards") ? [0.9, 0.1, 0.2] : [0.1, 0.2, 0.3],
            modelId: "test-embedding",
            model: "test-embedding",
            provider: "test"
          };
        }
      },
      {
        organizationId: "platform",
        spaceId: "platform-default",
        projectId: "project-one",
        resourceId: "resource-one",
        resourceType: WORKSHOP_RESOURCE_TYPE
      }
    );

    assert.equal(response.retrieval, "vector");
    assert.equal(response.embedding.status, "embedded");
    assert.equal(response.embedding.modelId, "test-embedding");
    assert.equal(response.embedding.dim, 3);
    assert.equal(response.vectorStore?.indexed, true);
    assert.equal(response.results[0]?.id, "storm-hazards-1");
    assert.equal(embedTexts.length, 7);
    assert.equal(embedTexts[0], "What hazards are associated with thunderstorms?");
    assert.ok(captured.upsert);
    assert.equal(captured.upsert.records.length, 6);
    assert.ok(captured.search);
    assert.deepEqual(captured.search.vector, [0.9, 0.1, 0.2]);
  });

  it("rejects legacy document search calls that do not request index materialization", async () => {
    await assert.rejects(
      () => searchWorkshopDocuments(
        "D:/foundry_platform",
        { query: "carburetor" },
        {},
        undefined,
        {},
        {
          projectId: "project-one",
          resourceId: "resource-one",
          resourceType: WORKSHOP_RESOURCE_TYPE
        }
      ),
      /requires ensureIndex true/
    );
  });

  it("returns an observable unavailable state when vector search is not attached", async () => {
    const response = await searchWorkshopDocuments(
      "D:/foundry_platform",
      { ensureIndex: true, query: "carburetor" },
      {},
      undefined,
      {},
      {
        projectId: "project-one",
        resourceId: "resource-one",
        resourceType: WORKSHOP_RESOURCE_TYPE
      }
    );

    assert.equal(response.retrieval, "unavailable");
    assert.equal(response.embedding.status, "skipped");
    assert.match(response.reason ?? "", /vector store is unavailable/);
  });

  it("returns unavailable before touching grpc search when the vector store is not ready", async () => {
    let searchCalled = false;
    const vectorStore: PlatformVectorStoreService = {
      status: async () => ({
        ...vectorStoreStatus(),
        store: {
          ...vectorStoreStatus().store,
          ready: false,
          error: "Milvus health returned 503"
        }
      }),
      upsert: async () => ({
        ok: true,
        kind: "vector_store_upsert",
        collectionName: "unused",
        dimension: 0,
        upserted: 0
      }),
      search: async () => {
        searchCalled = true;
        return {
          ok: true,
          kind: "vector_store_search",
          collectionName: "unused",
          results: []
        };
      }
    };

    const response = await searchWorkshopDocuments(
      "D:/foundry_platform",
      { ensureIndex: true, query: "carburetor", vector: [0.1, 0.2, 0.3] },
      {},
      undefined,
      { vectorStore },
      {
        projectId: "project-one",
        resourceId: "resource-one",
        resourceType: WORKSHOP_RESOURCE_TYPE
      }
    );

    assert.equal(response.retrieval, "unavailable");
    assert.equal(response.embedding.status, "skipped");
    assert.equal(response.vectorStore?.attempted, false);
    assert.equal(searchCalled, false);
  });
});

function vectorStoreStatus(): PlatformVectorStoreStatusResponse {
  return {
    ok: true,
    kind: "vector_store_status",
    generatedAt: "2026-06-19T00:00:00.000Z",
    store: {
      kind: "milvus",
      mode: "standalone",
      address: "127.0.0.1:19530",
      configured: true,
      ready: true
    },
    defaultIndexes: []
  };
}
