import { mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import assert from "node:assert/strict";
import test from "node:test";
import type { NotepadAiRequest } from "#shared/notepad-ai";
import { writeAipControlSettings, writeAipProviderCredential } from "../../aip_control/aip_control.js";
import { createMemoryPlatformPersistence } from "../../core/persistence/platform_persistence_memory.test_support.js";
import type { PlatformProjectService } from "../../platform/projects/platform_project_contract.js";
import type { PlatformVectorStoreService } from "../../platform/vector-store/platform_vector_store.js";
import {
  createPlatformNotepadAiReferenceRetrieval,
  PLATFORM_NOTEPAD_REFERENCE_FANOUT_CONCURRENCY
} from "./platform_notepad_ai_reference_retrieval.js";

test("Notepad reference retrieval indexes only authorized sibling documents and returns governed evidence", async () => {
  const authorized: string[] = [];
  const upserts: Array<{ records: Array<{ id: string; resourceId?: string; documentId?: string; chunkId?: string }> }> = [];
  const storedMetadata: Array<{ id: string; resourceId?: string; documentId?: string; chunkId?: string }> = [];
  let embeddingCalls = 0;
  const searchResourceIds: string[][] = [];
  const projects = {
    listResources: async () => ({
      ok: true, kind: "platform_project_resources", generatedAt: new Date().toISOString(), total: 3,
      items: [
        resource("document-current", "Current", "Current text must not be indexed."),
        { ...resource("document-policy", "客户服务政策", "退款需要在 30 天内申请。 Refund requests require an order number."), status: "draft" },
        { ...resource("dataset-1", "Dataset", "hidden"), resourceType: "dataset" }
      ],
                page: { limit: 100, nextCursor: null }}),
    authorizeResource: async (_projectId: string, resourceId: string) => {
      authorized.push(resourceId);
    }
  } as unknown as PlatformProjectService;
  const vectorStore = {
    upsert: async (value: { records: Array<{ id: string; resourceId?: string; documentId?: string; chunkId?: string }> }) => {
      upserts.push(value);
      storedMetadata.push(...value.records.map(({ id, resourceId, documentId, chunkId }) => ({
        id, resourceId, documentId, chunkId
      })));
      return { ok: true, kind: "vector_store_upsert", collectionName: "platform_notepad_references", dimension: 3, upserted: value.records.length };
    },
    listRecordMetadata: async () => storedMetadata,
    search: async (value: { resourceIds?: string[] }) => {
      searchResourceIds.push(value.resourceIds ?? []);
      return {
        ok: true, kind: "vector_store_search", collectionName: "platform_notepad_references",
        results: [{
          id: "result-1", score: 0.91, projectId: "project-a", resourceId: "document-policy",
          resourceType: "runtime-notepad", chunkId: "chunk-1",
          text: "退款需要在 30 天内申请。 Refund requests require an order number.",
          metadata: { sourceTitle: "客户服务政策" }
        }, {
          id: "result-2", score: 0.86, projectId: "project-a", resourceId: "document-policy",
          resourceType: "runtime-notepad", chunkId: "chunk-2",
          text: "Duplicate source chunk must not create a second citation.",
          metadata: { sourceTitle: "客户服务政策" }
        }]
      };
    },
    status: async () => { throw new Error("not used"); }
  } as unknown as PlatformVectorStoreService;
  const retrieval = createPlatformNotepadAiReferenceRetrieval({
    appRoot: process.cwd(),
    access: { actor: "user-a" },
    organizationId: "org-a",
    spaceId: "space-a",
    projects,
    vectorStore,
    embedText: async () => {
      embeddingCalls += 1;
      return { vector: [0.2, 0.4, 0.8], modelId: "embedding-a", provider: "local" };
    }
  });

  const result = await retrieval.retrieve(request());

  assert.deepEqual(authorized, ["document-policy"]);
  assert.equal(upserts.length, 1);
  assert.deepEqual(upserts[0]?.records.map((record) => record.resourceId), ["document-policy"]);
  assert.equal(result.modelId, "embedding-a");
  assert.equal(result.indexedChunks, 1);
  assert.equal(result.reusedChunks, 0);
  assert.deepEqual(searchResourceIds[0], ["document-policy"]);
  assert.deepEqual(result.evidence, [{
    evidenceId: "notepad-reference-1",
    sourceType: "platformResource",
    title: "客户服务政策",
    sourceRef: "project://project-a/resources/document-policy#chunk-1",
    excerpt: "退款需要在 30 天内申请。 Refund requests require an order number."
  }]);

  const repeated = await retrieval.retrieve(request());
  assert.equal(repeated.indexedChunks, 0);
  assert.equal(repeated.reusedChunks, 1);
  assert.equal(upserts.length, 1);
  assert.equal(embeddingCalls, 3, "the second retrieval embeds only the query and reuses the document chunk");
});

test("Notepad reference retrieval propagates resource authorization failures", async () => {
  const projects = {
    listResources: async () => ({
      ok: true, kind: "platform_project_resources", generatedAt: new Date().toISOString(), total: 1,
      items: [resource("document-private", "Private", "Confidential policy")],
                page: { limit: 100, nextCursor: null }}),
    authorizeResource: async () => { throw new Error("resource read denied"); }
  } as unknown as PlatformProjectService;
  const retrieval = createPlatformNotepadAiReferenceRetrieval({
    appRoot: process.cwd(), access: { actor: "user-a" },
    organizationId: "org-a", spaceId: "space-a", projects,
    vectorStore: {} as PlatformVectorStoreService,
    embedText: async () => ({ vector: [1] })
  });

  await assert.rejects(() => retrieval.retrieve(request()), /resource read denied/u);
});

test("Notepad reference retrieval bounds stale cleanup and embedding fanout", async () => {
  const resources = Array.from({ length: 8 }, (_, index) =>
    resource(`document-${index}`, `Document ${index}`, `Policy text ${index}`));
  let activeEmbeddings = 0;
  let peakEmbeddings = 0;
  let activeDeletes = 0;
  let peakDeletes = 0;
  let deleteCalls = 0;
  const projects = {
    listResources: async () => ({
      ok: true,
      kind: "platform_project_resources",
      generatedAt: new Date().toISOString(),
      total: resources.length,
      items: resources,
      page: { limit: 100, nextCursor: null }}),
    authorizeResource: async () => undefined
  } as unknown as PlatformProjectService;
  const vectorStore = {
    listRecordMetadata: async () => resources.map((item, index) => ({
      id: `stale-${index}`,
      documentId: item.resourceId,
      chunkId: `stale-chunk-${index}`
    })),
    delete: async () => {
      deleteCalls += 1;
      activeDeletes += 1;
      peakDeletes = Math.max(peakDeletes, activeDeletes);
      await new Promise((resolve) => setTimeout(resolve, 1));
      activeDeletes -= 1;
      return { ok: true };
    },
    upsert: async (value: { records: unknown[] }) => ({
      ok: true,
      kind: "vector_store_upsert",
      collectionName: "platform_notepad_references",
      dimension: 3,
      upserted: value.records.length
    }),
    search: async () => ({
      ok: true,
      kind: "vector_store_search",
      collectionName: "platform_notepad_references",
      results: []
    }),
    status: async () => { throw new Error("not used"); }
  } as unknown as PlatformVectorStoreService;
  const retrieval = createPlatformNotepadAiReferenceRetrieval({
    appRoot: process.cwd(),
    access: { actor: "user-a" },
    organizationId: "org-a",
    spaceId: "space-a",
    projects,
    vectorStore,
    embedText: async () => {
      activeEmbeddings += 1;
      peakEmbeddings = Math.max(peakEmbeddings, activeEmbeddings);
      await new Promise((resolve) => setTimeout(resolve, 1));
      activeEmbeddings -= 1;
      return { vector: [0.2, 0.4, 0.8], modelId: "embedding-a", provider: "local" };
    }
  });

  const result = await retrieval.retrieve(request());

  assert.equal(peakDeletes, PLATFORM_NOTEPAD_REFERENCE_FANOUT_CONCURRENCY);
  assert.equal(deleteCalls, resources.length);
  assert.equal(peakEmbeddings, PLATFORM_NOTEPAD_REFERENCE_FANOUT_CONCURRENCY);
  assert.equal(result.indexedChunks, resources.length);
  assert.equal(result.reusedChunks, 0);
});

test("Notepad reference retrieval uses the governed platform default embedding credential", async () => {
  const appRoot = await mkdtemp(join(tmpdir(), "notepad-platform-embedding-"));
  const persistence = createMemoryPlatformPersistence();
  const authorizationHeaders: Array<string | undefined> = [];
  const server = createServer((request, response) => {
    authorizationHeaders.push(request.headers.authorization);
    response.setHeader("Content-Type", "application/json");
    response.end(JSON.stringify({ data: [{ embedding: [0.2, 0.4, 0.8] }] }));
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    const address = server.address();
    assert.ok(address && typeof address === "object");
    await writeAipControlSettings(appRoot, {
      actor: "admin",
      defaultChatModelId: "chat-default",
      defaultEmbeddingModelId: "embedding-default",
      registeredModels: [{
        id: "chat-default",
        kind: "chat",
        displayName: "Chat Default",
        provider: "local",
        providerConnectionId: "chat-local",
        model: "chat-default",
        status: "enabled",
        apiBase: "http://127.0.0.1:1",
        capabilities: ["chat"],
        updatedAt: new Date(0).toISOString()
      }, {
        id: "embedding-default",
        kind: "embedding",
        displayName: "Embedding Default",
        provider: "openai",
        providerConnectionId: "embedding-provider",
        model: "embedding-default",
        status: "enabled",
        apiBase: `http://127.0.0.1:${String(address.port)}`,
        apiPath: "/embeddings",
        requestFormat: "openai",
        capabilities: ["embeddings"],
        updatedAt: new Date(0).toISOString()
      }],
      providerConnections: [{
        id: "chat-local",
        displayName: "Chat local",
        provider: "local",
        kind: "chat",
        status: "enabled",
        apiBase: "http://127.0.0.1:1",
        updatedAt: new Date(0).toISOString()
      }, {
        id: "embedding-provider",
        displayName: "Embedding provider",
        provider: "openai",
        kind: "embedding",
        status: "enabled",
        apiBase: `http://127.0.0.1:${String(address.port)}`,
        updatedAt: new Date(0).toISOString()
      }]
    }, {}, persistence, undefined, {
      tenant: { organizationId: "org-a", spaceId: "space-a" }
    });
    await writeAipProviderCredential(appRoot, "embedding-provider", {
      apiKey: "user-embedding-key",
      scope: "user",
      target: "provider"
    }, {
      userId: "user-a",
      username: "alice",
      organizationId: "org-a",
      spaceId: "space-a"
    }, {}, persistence);
    await writeAipProviderCredential(appRoot, "embedding-provider", {
      apiKey: "platform-embedding-key",
      scope: "platform",
      target: "provider"
    }, {
      userId: "user-admin",
      username: "admin",
      organizationId: "org-a",
      spaceId: "space-a"
    }, {}, persistence);
    const projects = {
      listResources: async () => ({
        ok: true, kind: "platform_project_resources", generatedAt: new Date().toISOString(), total: 1,
        items: [resource("document-policy", "Policy", "Use the governed project policy.")],
                  page: { limit: 100, nextCursor: null }}),
      authorizeResource: async () => undefined
    } as unknown as PlatformProjectService;
    const retrieval = createPlatformNotepadAiReferenceRetrieval({
      appRoot,
      access: { actor: "user-a" },
      organizationId: "org-a",
      spaceId: "space-a",
      projects,
      persistence,
      vectorStore: {
        listRecordMetadata: async () => [],
        upsert: async () => ({
          ok: true,
          kind: "vector_store_upsert",
          collectionName: "platform_notepad_references",
          dimension: 3,
          upserted: 1
        }),
        search: async () => ({
          ok: true,
          kind: "vector_store_search",
          collectionName: "platform_notepad_references",
          results: []
        }),
        status: async () => { throw new Error("not used"); }
      } as unknown as PlatformVectorStoreService
    });

    const result = await retrieval.retrieve(request());

    assert.equal(result.modelId, "embedding-default");
    assert.deepEqual(authorizationHeaders, [
      "Bearer platform-embedding-key",
      "Bearer platform-embedding-key"
    ]);
  } finally {
    await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    await rm(appRoot, { recursive: true, force: true });
  }
});

test("Notepad reference retrieval includes explicitly uploaded writing references", async () => {
  const authorized: string[] = [];
  const projects = {
    listResources: async () => ({
      ok: true, kind: "platform_project_resources", generatedAt: new Date().toISOString(), total: 2,
      items: [
        resource("document-current", "Current", "Current body"),
        {
          ...resource("upload-brief", "external-brief.txt", "External shipping brief"),
          resourceType: "upload-files",
          metadata: { notepadAiReference: true, plainText: "External shipping brief" }
        }
      ],
                page: { limit: 100, nextCursor: null }}),
    authorizeResource: async (_projectId: string, resourceId: string) => { authorized.push(resourceId); }
  } as unknown as PlatformProjectService;
  const indexedResourceIds: string[] = [];
  const retrieval = createPlatformNotepadAiReferenceRetrieval({
    appRoot: process.cwd(), access: { actor: "user-a" },
    organizationId: "org-a", spaceId: "space-a", projects,
    vectorStore: {
      listRecordMetadata: async () => [],
      upsert: async (value: { records: Array<{ resourceId?: string }> }) => {
        indexedResourceIds.push(...value.records.flatMap((record) => record.resourceId ? [record.resourceId] : []));
        return { ok: true, kind: "vector_store_upsert", collectionName: "platform_notepad_references", dimension: 1, upserted: value.records.length };
      },
      search: async () => ({ ok: true, kind: "vector_store_search", collectionName: "platform_notepad_references", results: [] }),
      status: async () => { throw new Error("not used"); }
    } as unknown as PlatformVectorStoreService,
    embedText: async () => ({ vector: [1] })
  });

  await retrieval.retrieve({
    ...request(),
    referencedResources: [{ projectId: "project-a", resourceId: "upload-brief", resourceType: "upload-files", title: "external-brief.txt" }]
  });

  assert.deepEqual(authorized, ["upload-brief"]);
  assert.deepEqual(indexedResourceIds, ["upload-brief"]);
});

function resource(resourceId: string, name: string, plainText: string) {
  return {
    resourceId, projectId: "project-a", name, kind: "file" as const,
    resourceType: "runtime-notepad", status: "active" as const, icon: "document",
    createdAt: "2026-07-13T00:00:00.000Z", createdBy: "user-a",
    updatedAt: "2026-07-13T00:00:00.000Z", updatedBy: "user-a", tags: [],
    metadata: { plainText }
  };
}

function request(): NotepadAiRequest {
  return {
    kind: "foundry.notepad.ai.request", protocolVersion: 1, requestId: "request-a",
    projectId: "project-a", documentId: "document-current", runMode: "quick", intent: "draft",
    instruction: "Use the project policy to draft a bilingual refund paragraph.", locale: "zh-CN",
    revision: { editorSchemaVersion: 1, collaborationProtocolVersion: 1, yjsStateVector: "state-a", capturedAt: "2026-07-13T00:00:00.000Z" },
    selection: { yjsField: "default", sectionId: "root", from: 0, to: 0, nodeIds: [], selectedText: "", truncated: false },
    allowedOperations: ["insertBlocks"], allowPlatformTools: true, maxProposalOperations: 4
  };
}
