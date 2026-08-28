import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { LogicBlockDefinition, LogicFunctionDefinition, LogicFunctionRunRequest } from "#shared/logic";
import type { PlatformObjectRecord } from "#shared/objects";
import type { PlatformVectorStoreUpsertRequest } from "#shared/vector-store";
import type { PlatformObjectService, PlatformVectorStoreService } from "../../core/runtime/platform_runtime_services.js";
import { createSemanticSearchOutput } from "./platform_logic_semantic_search_execution.js";

describe("Logic semantic search execution", () => {
  it("bounds per-record embedding fanout and preserves object order", async () => {
    let active = 0;
    let peak = 0;
    let upsert: PlatformVectorStoreUpsertRequest | undefined;
    const records = Array.from({ length: 100 }, (_, index): PlatformObjectRecord => ({
      objectTypeId: "Knowledge",
      objectId: `record-${index}`,
      displayName: `Record ${index}`,
      properties: { body: `evidence ${index}` }
    }));
    const objects = {
      query: async () => ({
        ok: true,
        kind: "object_set",
        generatedAt: "2026-08-13T00:00:00.000Z",
        objectSetId: "knowledge",
        total: records.length,
        objectIds: records.map(({ objectId }) => objectId),
        items: records,
        page: { limit: 100, nextCursor: null }
      })
    } as unknown as PlatformObjectService;
    const vectorStore = {
      upsert: async (request: PlatformVectorStoreUpsertRequest) => {
        upsert = request;
        return {
          ok: true as const,
          kind: "vector_store_upsert" as const,
          collectionName: request.collectionName,
          dimension: request.dimension,
          upserted: request.records.length
        };
      },
      search: async (request: { collectionName?: string }) => ({
        ok: true as const,
        kind: "vector_store_search" as const,
        collectionName: request.collectionName ?? "platform_logic_semantic_search",
        results: upsert?.records.slice(0, 1).map((record) => ({
          id: record.id,
          score: 1,
          documentId: record.documentId,
          text: record.text,
          metadata: record.metadata
        })) ?? []
      })
    } as unknown as PlatformVectorStoreService;

    const output = await createSemanticSearchOutput({
      id: "semantic-search",
      kind: "create_variable",
      label: { default: "Search" },
      outputKey: "results",
      semanticSearch: {
        objectSetId: "Knowledge",
        propertyId: "body",
        queryRef: "query",
        returnedObjectCount: 10
      }
    } as LogicBlockDefinition, {
      projectBinding: {
        projectId: "project-one",
        resourceId: "logic-one",
        resourceType: "runtime-logic"
      }
    } as LogicFunctionDefinition, {
      functionId: "logic-one",
      actor: "runner",
      input: { query: "find evidence" }
    } satisfies LogicFunctionRunRequest, {}, {
      objects,
      principal: { id: "runner" },
      embeddings: {
        embed: async ({ input }) => {
          if (input === "find evidence") {
            return { embedding: [1, 0], model: "test", modelId: "test", provider: "local" };
          }
          active += 1;
          peak = Math.max(peak, active);
          await new Promise<void>((resolve) => setTimeout(resolve, 3));
          active -= 1;
          return { embedding: [1, 0], model: "test", modelId: "test", provider: "local" };
        }
      },
      vectorStore
    });

    assert.equal(peak, 4);
    assert.deepEqual(upsert?.records.map(({ documentId }) => documentId), records.map(({ objectId }) => objectId));
    assert.equal((output as { matches: unknown[] }).matches.length, 1);
  });
});
