import type {
  PlatformVectorStoreDescriptor,
  PlatformVectorStoreDeleteRequest,
  PlatformVectorStoreDeleteResponse,
  PlatformVectorStoreMode,
  PlatformVectorStoreSearchRequest,
  PlatformVectorStoreSearchResponse,
  PlatformVectorStoreStatusResponse,
  PlatformVectorStoreUpsertRequest,
  PlatformVectorStoreUpsertResponse
} from "#shared/vector-store";
import {
  platformDatasetKernelVectorStoreStorageMetadata as vectorStoreStorageMetadata
} from "#shared/platform-dataset-kernel";
import type { PlatformModelResourceRegistryService } from "../../core/runtime/platform_runtime_services.js";
import type { PlatformTenantScope } from "../tenancy/platform_tenant_scope.js";

export interface PlatformVectorStoreServiceOptions {
  modelResources?: PlatformModelResourceRegistryService;
  kind?: "milvus";
  mode?: PlatformVectorStoreMode;
  address?: string;
  healthUrl?: string;
  defaultDatabase?: string;
  defaultCollectionName?: string;
  ensuredCollectionCacheMaxEntries?: number;
  flushRetryDelaysMs?: number[];
  client?: PlatformMilvusClientLike;
}

export interface PlatformVectorStoreService {
  status(tenant?: PlatformTenantScope): Promise<PlatformVectorStoreStatusResponse>;
  upsert(request: PlatformVectorStoreUpsertRequest): Promise<PlatformVectorStoreUpsertResponse>;
  search(request: PlatformVectorStoreSearchRequest): Promise<PlatformVectorStoreSearchResponse>;
  delete?(request: PlatformVectorStoreDeleteRequest): Promise<PlatformVectorStoreDeleteResponse>;
  listRecordMetadata?(request: PlatformVectorStoreDeleteRequest): Promise<Array<{
    id: string;
    resourceId?: string;
    documentId?: string;
    chunkId?: string;
  }>>;
}

export interface PlatformMilvusClientLike {
  hasCollection?(request: { collection_name: string; db_name?: string }): Promise<{ value?: boolean }>;
  createCollection?(request: Record<string, unknown>): Promise<unknown>;
  createIndex?(request: Record<string, unknown>): Promise<unknown>;
  loadCollection?(request: { collection_name: string; db_name?: string }): Promise<unknown>;
  flush?(request: { collection_names: string[]; db_name?: string }): Promise<unknown>;
  delete?(request: { collection_name: string; db_name?: string; filter: string }): Promise<unknown>;
  upsert(request: { collection_name: string; db_name?: string; data: PlatformMilvusRow[] }): Promise<unknown>;
  search(request: Record<string, unknown>): Promise<unknown>;
  query?(request: Record<string, unknown>): Promise<unknown>;
}

interface PlatformMilvusRow {
  id: string;
  vector: number[];
  organization_id: string;
  space_id: string;
  project_id: string;
  resource_id?: string;
  resource_type?: string;
  index_id?: string;
  dataset_id?: string;
  document_id?: string;
  chunk_id?: string;
  text?: string;
  metadata?: Record<string, unknown>;
}

export function createPlatformVectorStoreService(
  options: PlatformVectorStoreServiceOptions = {}
): PlatformVectorStoreService {
  const descriptor = vectorStoreDescriptor(options);
  const collectionName = options.defaultCollectionName
    ?? process.env.MILVUS_DEFAULT_COLLECTION
    ?? "platform_long_turn_memory";
  const ensuredCollections = new Set<string>();
  const ensuredCollectionCacheMaxEntries = Math.max(
    1,
    Math.min(Math.floor(options.ensuredCollectionCacheMaxEntries ?? 256), 4096)
  );
  return {
    status: async (tenant) => {
      const configured = vectorStoreConfigured(options, descriptor);
      const ready = options.client
        ? { ok: true }
        : configured
          ? await probeVectorStore(descriptor.healthUrl)
          : { ok: false, error: "Milvus vector store is not configured" };
      const registry = options.modelResources ? await readVectorIndexRegistry(options.modelResources, tenant) : undefined;
      return {
        ok: true,
        kind: "vector_store_status",
        generatedAt: new Date().toISOString(),
        store: {
          ...descriptor,
          configured,
          ready: ready.ok,
          ...(ready.error ? { error: ready.error } : {})
        },
        defaultIndexes: registry?.vectorIndexes ?? [],
        ...(registry?.error ? { defaultIndexesError: registry.error } : {})
      };
    },
    upsert: async (request) => {
      const records = request.records.filter((record) => record.vector.length > 0);
      if (!records.length) {
        return {
          ok: true,
          kind: "vector_store_upsert",
          collectionName: request.collectionName ?? collectionName,
          dimension: request.dimension ?? 0,
          upserted: 0
        };
      }
      const targetCollection = request.collectionName ?? collectionName;
      const dimension = request.dimension ?? records[0].vector.length;
      for (const record of records) {
        assertVectorScope(record.organizationId, "organizationId");
        assertVectorScope(record.spaceId, "spaceId");
        assertVectorScope(record.projectId, "projectId");
      }
      await assertVectorStoreReady(options, descriptor);
      const client = await milvusClient(options, descriptor.address);
      const ensuredCollectionKey = vectorCollectionCacheKey(descriptor.defaultDatabase, targetCollection, dimension);
      try {
        await ensureVectorCollection(
          client,
          targetCollection,
          dimension,
          request.metricType ?? "COSINE",
          descriptor.defaultDatabase,
          ensuredCollections,
          ensuredCollectionCacheMaxEntries
        );
        await deleteExistingChunkVectors(client, targetCollection, descriptor.defaultDatabase, records);
        const upsertResult = await client.upsert({
          collection_name: targetCollection,
          db_name: descriptor.defaultDatabase,
          data: records.map((record) => ({
            id: record.id,
            vector: record.vector,
            organization_id: record.organizationId,
            space_id: record.spaceId,
            project_id: record.projectId,
            ...(record.resourceId ? { resource_id: record.resourceId } : {}),
            ...(record.resourceType ? { resource_type: record.resourceType } : {}),
            ...(record.indexId ? { index_id: record.indexId } : {}),
            ...(record.datasetId ? { dataset_id: record.datasetId } : {}),
            ...(record.documentId ? { document_id: record.documentId } : {}),
            ...(record.chunkId ? { chunk_id: record.chunkId } : {}),
            ...(record.text ? { text: record.text.slice(0, 4000) } : {}),
            metadata: record.metadata ?? {}
          }))
        });
        assertMilvusSuccess(upsertResult, "Milvus vector upsert failed");
        await flushMilvusCollection(client, targetCollection, descriptor.defaultDatabase, "Milvus vector flush failed", options);
        if (client.loadCollection) {
          await ignoreAlreadyExists(() => client.loadCollection?.({ collection_name: targetCollection, db_name: descriptor.defaultDatabase }));
        }
      } catch (error) {
        ensuredCollections.delete(ensuredCollectionKey);
        throw error;
      }
      return {
        ok: true,
        kind: "vector_store_upsert",
        collectionName: targetCollection,
        dimension,
        upserted: records.length
      };
    },
    search: async (request) => {
      const targetCollection = request.collectionName ?? collectionName;
      assertVectorScope(request.organizationId, "organizationId");
      assertVectorScope(request.spaceId, "spaceId");
      assertVectorScope(request.projectId, "projectId");
      await assertVectorStoreReady(options, descriptor);
      const client = await milvusClient(options, descriptor.address);
      const limit = Math.max(1, Math.min(50, request.limit ?? 10));
      const raw = await client.search({
        collection_name: targetCollection,
        db_name: descriptor.defaultDatabase,
        data: request.vector,
        anns_field: "vector",
        limit,
        metric_type: request.metricType ?? "COSINE",
        params: { nprobe: 10 },
        output_fields: [
          "id",
          "organization_id",
          "space_id",
          "project_id",
          "resource_id",
          "resource_type",
          "index_id",
          "dataset_id",
          "document_id",
          "chunk_id",
          "text",
          "metadata"
        ],
        filter: vectorSearchFilter(request)
      });
      assertMilvusSuccess(raw, "Milvus vector search failed");
      const generatedAt = new Date().toISOString();
      return {
        ok: true,
        kind: "vector_store_search",
        collectionName: targetCollection,
        results: normalizeSearchResults(raw),
        storage: vectorStoreStorageMetadata({
          source: "vector_store_search",
          generatedAt
        })
      };
    },
    delete: async (request) => {
      const targetCollection = request.collectionName ?? collectionName;
      assertVectorScope(request.organizationId, "organizationId");
      assertVectorScope(request.spaceId, "spaceId");
      assertVectorScope(request.projectId, "projectId");
      await assertVectorStoreReady(options, descriptor);
      const client = await milvusClient(options, descriptor.address);
      if (!client.delete) {
        throw new Error("Milvus vector delete is unavailable for this client");
      }
      const filter = vectorDeleteScopeFilter(request);
      const raw = await client.delete({
        collection_name: targetCollection,
        db_name: descriptor.defaultDatabase,
        filter
      });
      assertMilvusSuccess(raw, "Milvus vector delete failed");
      await flushMilvusCollection(client, targetCollection, descriptor.defaultDatabase, "Milvus vector flush failed", options);
      return {
        ok: true,
        kind: "vector_store_delete",
        collectionName: targetCollection,
        deleted: milvusMutationCount(raw)
      };
    },
    listRecordMetadata: async (request) => {
      const targetCollection = request.collectionName ?? collectionName;
      assertVectorScope(request.organizationId, "organizationId");
      assertVectorScope(request.spaceId, "spaceId");
      assertVectorScope(request.projectId, "projectId");
      await assertVectorStoreReady(options, descriptor);
      const client = await milvusClient(options, descriptor.address);
      if (!client.query) return [];
      if (client.hasCollection) {
        const exists = await client.hasCollection({ collection_name: targetCollection, db_name: descriptor.defaultDatabase });
        if (exists.value === false) return [];
      }
      const raw = await client.query({
        collection_name: targetCollection,
        db_name: descriptor.defaultDatabase,
        filter: vectorDeleteScopeFilter(request),
        output_fields: ["id", "resource_id", "document_id", "chunk_id"],
        limit: 16_384
      });
      assertMilvusSuccess(raw, "Milvus vector metadata query failed");
      const rows = raw && typeof raw === "object" && Array.isArray((raw as { data?: unknown }).data)
        ? (raw as { data: unknown[] }).data
        : [];
      return rows.flatMap((value) => {
        if (!value || typeof value !== "object") return [];
        const row = value as Record<string, unknown>;
        if (typeof row.id !== "string") return [];
        return [{
          id: row.id,
          ...(typeof row.resource_id === "string" ? { resourceId: row.resource_id } : {}),
          ...(typeof row.document_id === "string" ? { documentId: row.document_id } : {}),
          ...(typeof row.chunk_id === "string" ? { chunkId: row.chunk_id } : {})
        }];
      });
    }
  };
}

async function readVectorIndexRegistry(
  modelResources: PlatformModelResourceRegistryService,
  tenant?: PlatformTenantScope
): Promise<Pick<Awaited<ReturnType<PlatformModelResourceRegistryService["registry"]>>, "vectorIndexes"> & { error?: string }> {
  try {
    return await modelResources.registry(tenant);
  } catch (error) {
    return {
      vectorIndexes: [],
      error: controlledStatusErrorMessage(error)
    };
  }
}

function controlledStatusErrorMessage(error: unknown): string {
  const publicMessage = error && typeof error === "object" && "publicMessage" in error
    ? (error as { publicMessage?: unknown }).publicMessage
    : undefined;
  if (typeof publicMessage === "string" && publicMessage.trim()) return publicMessage;
  return error instanceof Error ? error.message : String(error);
}

function vectorStoreDescriptor(options: PlatformVectorStoreServiceOptions): PlatformVectorStoreDescriptor {
  const address = (options.address ?? process.env.MILVUS_ADDRESS)?.trim() ?? "";
  const healthUrl = (options.healthUrl ?? process.env.MILVUS_HEALTH_URL)?.trim();
  return {
    kind: options.kind ?? "milvus",
    mode: options.mode ?? vectorStoreMode(process.env.MILVUS_MODE),
    address,
    ...(healthUrl ? { healthUrl } : {}),
    defaultDatabase: options.defaultDatabase ?? process.env.MILVUS_DEFAULT_DATABASE ?? "default"
  };
}

function vectorStoreConfigured(
  options: PlatformVectorStoreServiceOptions,
  descriptor: PlatformVectorStoreDescriptor
): boolean {
  return Boolean(options.client || (descriptor.address && descriptor.healthUrl));
}

async function milvusClient(
  options: PlatformVectorStoreServiceOptions,
  address: string
): Promise<PlatformMilvusClientLike> {
  if (options.client) return options.client;
  if (!address) {
    throw new Error("Milvus vector store is not configured: MILVUS_ADDRESS is required");
  }
  const { MilvusClient } = await import("@zilliz/milvus2-sdk-node");
  return new MilvusClient(address) as unknown as PlatformMilvusClientLike;
}

function assertMilvusSuccess(response: unknown, message: string): void {
  const reason = milvusFailureReason(response);
  if (!reason) return;
  throw new Error(`${message}: ${reason}`);
}

function milvusFailureReason(response: unknown): string | undefined {
  if (!response || typeof response !== "object" || !("status" in response)) return undefined;
  const status = (response as { status?: { error_code?: unknown; reason?: unknown; detail?: unknown } }).status;
  const errorCode = typeof status?.error_code === "string" ? status.error_code : "";
  if (!errorCode || errorCode === "Success") return undefined;
  return typeof status?.reason === "string" && status.reason.trim()
    ? status.reason.trim()
    : typeof status?.detail === "string" && status.detail.trim()
    ? status.detail.trim()
    : errorCode;
}

interface PendingMilvusFlush {
  collectionName: string;
  client: PlatformMilvusClientLike;
  options: PlatformVectorStoreServiceOptions;
  resolve(): void;
  reject(error: Error): void;
  message: string;
}
const milvusFlushQueues = new Map<string, PendingMilvusFlush[]>();
const injectedMilvusClientIds = new WeakMap<PlatformMilvusClientLike, number>();
let nextMilvusClientId = 0;

async function flushMilvusCollection(
  client: PlatformMilvusClientLike,
  collectionName: string,
  database: string | undefined,
  message: string,
  options: PlatformVectorStoreServiceOptions
): Promise<void> {
  if (!client.flush) return;
  // Mutations have already been acknowledged before entering this queue. A batch
  // may cover those mutations only; arrivals during its RPC need a later flush.
  // Real clients are created per operation, so coordinate by endpoint/database.
  let endpoint = options.address ?? process.env.MILVUS_ADDRESS ?? "";
  if (options.client) {
    if (!injectedMilvusClientIds.has(client)) injectedMilvusClientIds.set(client, ++nextMilvusClientId);
    endpoint = `injected:${injectedMilvusClientIds.get(client)}`;
  }
  const key = JSON.stringify([endpoint, database]);
  return new Promise<void>((resolve, reject) => {
    const pending = { collectionName, client, options, message, resolve, reject };
    const queue = milvusFlushQueues.get(key);
    if (queue) { queue.push(pending); return; }
    const created = [pending];
    milvusFlushQueues.set(key, created);
    void Promise.resolve().then(async () => {
      try {
        while (created.length) {
          const batch = created.splice(0);
          const first = batch[0]!;
          try {
            await performMilvusFlush(first.client, [...new Set(batch.map(item => item.collectionName))], database, first.options);
            for (const item of batch) item.resolve();
          } catch (error) {
            for (const item of batch) item.reject(new Error(`${item.message}: ${error instanceof Error ? error.message : String(error)}`));
          }
        }
      } finally { milvusFlushQueues.delete(key); }
    });
  });
}

async function performMilvusFlush(
  client: PlatformMilvusClientLike,
  collectionNames: string[],
  database: string | undefined,
  options: PlatformVectorStoreServiceOptions
): Promise<void> {
  const delays = options.flushRetryDelaysMs ?? [0, 3000, 9000];
  let lastReason = "";
  for (let attempt = 0; attempt < delays.length; attempt += 1) {
    const delay = delays[attempt] ?? 0;
    if (delay > 0) await wait(delay);
    let reason: string | undefined;
    try {
      const response = await client.flush!({ collection_names: collectionNames, db_name: database });
      reason = milvusFailureReason(response);
    } catch (error) { reason = error instanceof Error ? error.message : String(error); }
    if (!reason) return;
    lastReason = reason;
    if (!retryableMilvusFlushFailure(reason)) break;
  }
  throw new Error(lastReason || "unknown failure");
}

function retryableMilvusFlushFailure(reason: string): boolean {
  return /rate limit|retry later|temporar|timeout|unavailable|busy/i.test(reason);
}

function wait(delayMs: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, delayMs));
}

async function assertVectorStoreReady(
  options: PlatformVectorStoreServiceOptions,
  descriptor: PlatformVectorStoreDescriptor
): Promise<void> {
  if (options.client) return;
  if (!descriptor.address || !descriptor.healthUrl) {
    throw new Error(
      "Milvus vector store is not configured: MILVUS_ADDRESS and MILVUS_HEALTH_URL are required"
    );
  }
  const ready = await probeVectorStore(descriptor.healthUrl);
  if (!ready.ok) {
    throw new Error(`Milvus vector store is not ready${ready.error ? `: ${ready.error}` : ""}`);
  }
}

async function ensureVectorCollection(
  client: PlatformMilvusClientLike,
  collectionName: string,
  dimension: number,
  metricType: "COSINE" | "IP" | "L2",
  database: string | undefined,
  ensuredCollections: Set<string>,
  maxCacheEntries: number
): Promise<void> {
  const key = vectorCollectionCacheKey(database, collectionName, dimension);
  if (ensuredCollections.delete(key)) {
    ensuredCollections.add(key);
    return;
  }
  const exists = client.hasCollection
    ? Boolean((await client.hasCollection({ collection_name: collectionName, db_name: database })).value)
    : true;
  if (!exists && client.createCollection) {
    const { DataType } = await import("@zilliz/milvus2-sdk-node");
    await client.createCollection({
      collection_name: collectionName,
      db_name: database,
      enable_dynamic_field: true,
      fields: [
        { name: "id", data_type: DataType.VarChar, is_primary_key: true, max_length: 256 },
        { name: "vector", data_type: DataType.FloatVector, dim: dimension },
        { name: "organization_id", data_type: DataType.VarChar, max_length: 128 },
        { name: "space_id", data_type: DataType.VarChar, max_length: 128 },
        { name: "project_id", data_type: DataType.VarChar, max_length: 256 },
        { name: "resource_id", data_type: DataType.VarChar, max_length: 256, nullable: true },
        { name: "resource_type", data_type: DataType.VarChar, max_length: 128, nullable: true },
        { name: "index_id", data_type: DataType.VarChar, max_length: 256, nullable: true },
        { name: "dataset_id", data_type: DataType.VarChar, max_length: 128 },
        { name: "document_id", data_type: DataType.VarChar, max_length: 256 },
        { name: "chunk_id", data_type: DataType.VarChar, max_length: 256 },
        { name: "text", data_type: DataType.VarChar, max_length: 4096 },
        { name: "metadata", data_type: DataType.JSON }
      ]
    });
  }
  if (!exists && client.createIndex) {
    await ignoreAlreadyExists(() => client.createIndex?.({
      collection_name: collectionName,
      db_name: database,
      field_name: "vector",
      index_name: "vector_cosine_idx",
      index_type: "AUTOINDEX",
      metric_type: metricType,
      params: {}
    }));
  }
  if (client.loadCollection) {
    await ignoreAlreadyExists(() => client.loadCollection?.({ collection_name: collectionName, db_name: database }));
  }
  ensuredCollections.add(key);
  while (ensuredCollections.size > maxCacheEntries) {
    const oldest = ensuredCollections.values().next().value as string | undefined;
    if (!oldest) break;
    ensuredCollections.delete(oldest);
  }
}

function vectorCollectionCacheKey(database: string | undefined, collectionName: string, dimension: number): string {
  return `${database ?? ""}:${collectionName}:${dimension}`;
}

async function ignoreAlreadyExists(operation: () => Promise<unknown> | undefined): Promise<void> {
  try {
    await operation();
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (!/already|exist|loaded/i.test(message)) throw error;
  }
}

function normalizeSearchResults(raw: unknown): PlatformVectorStoreSearchResponse["results"] {
  const record = raw as { results?: unknown };
  const rows = Array.isArray(record.results)
    ? record.results.flatMap((item) => Array.isArray(item) ? item : [item])
    : [];
  return rows.map((item) => {
    const row = item as Record<string, unknown>;
    return {
      id: String(row.id ?? row.chunk_id ?? ""),
      score: typeof row.score === "number" ? row.score : Number(row.distance ?? 0),
      ...(typeof row.organization_id === "string" ? { organizationId: row.organization_id } : {}),
      ...(typeof row.space_id === "string" ? { spaceId: row.space_id } : {}),
      ...(typeof row.project_id === "string" ? { projectId: row.project_id } : {}),
      ...(typeof row.resource_id === "string" ? { resourceId: row.resource_id } : {}),
      ...(typeof row.resource_type === "string" ? { resourceType: row.resource_type } : {}),
      ...(typeof row.index_id === "string" ? { indexId: row.index_id } : {}),
      ...(typeof row.dataset_id === "string" ? { datasetId: row.dataset_id } : {}),
      ...(typeof row.document_id === "string" ? { documentId: row.document_id } : {}),
      ...(typeof row.chunk_id === "string" ? { chunkId: row.chunk_id } : {}),
      ...(typeof row.text === "string" ? { text: row.text } : {}),
      ...(row.metadata && typeof row.metadata === "object" ? { metadata: row.metadata as Record<string, unknown> } : {})
    };
  }).filter((result) => result.id);
}

function escapeMilvusString(value: string): string {
  return value.replace(/\\/g, "\\\\").replace(/"/g, "\\\"");
}

async function deleteExistingChunkVectors(
  client: PlatformMilvusClientLike,
  collectionName: string,
  database: string | undefined,
  records: PlatformVectorStoreUpsertRequest["records"]
): Promise<void> {
  if (!client.delete) return;
  const filters = new Map<string, string[]>();
  for (const record of records) {
    if (!record.chunkId) continue;
    const prefix = vectorDeleteFilterPrefix(record);
    const chunkIds = filters.get(prefix) ?? [];
    chunkIds.push(record.chunkId);
    filters.set(prefix, chunkIds);
  }
  for (const [prefix, chunkIds] of filters) {
    const uniqueChunkIds = Array.from(new Set(chunkIds));
    const filter = `${prefix} && chunk_id in [${uniqueChunkIds.map((chunkId) => `"${escapeMilvusString(chunkId)}"`).join(", ")}]`;
    assertMilvusSuccess(await client.delete({
      collection_name: collectionName,
      db_name: database,
      filter
    }), "Milvus vector delete failed");
  }
}

function vectorDeleteFilterPrefix(record: PlatformVectorStoreUpsertRequest["records"][number]): string {
  const filters = [
    `organization_id == "${escapeMilvusString(record.organizationId)}"`,
    `space_id == "${escapeMilvusString(record.spaceId)}"`,
    `project_id == "${escapeMilvusString(record.projectId)}"`
  ];
  if (record.resourceId) filters.push(`resource_id == "${escapeMilvusString(record.resourceId)}"`);
  if (record.resourceType) filters.push(`resource_type == "${escapeMilvusString(record.resourceType)}"`);
  if (record.indexId) filters.push(`index_id == "${escapeMilvusString(record.indexId)}"`);
  if (record.datasetId) filters.push(`dataset_id == "${escapeMilvusString(record.datasetId)}"`);
  if (record.documentId) filters.push(`document_id == "${escapeMilvusString(record.documentId)}"`);
  return filters.join(" && ");
}

function vectorDeleteScopeFilter(request: PlatformVectorStoreDeleteRequest): string {
  const filters = [
    `organization_id == "${escapeMilvusString(request.organizationId)}"`,
    `space_id == "${escapeMilvusString(request.spaceId)}"`,
    `project_id == "${escapeMilvusString(request.projectId)}"`
  ];
  if (request.resourceId) filters.push(`resource_id == "${escapeMilvusString(request.resourceId)}"`);
  if (request.resourceType) filters.push(`resource_type == "${escapeMilvusString(request.resourceType)}"`);
  if (request.indexId) filters.push(`index_id == "${escapeMilvusString(request.indexId)}"`);
  if (request.datasetId) filters.push(`dataset_id == "${escapeMilvusString(request.datasetId)}"`);
  if (request.documentId) filters.push(`document_id == "${escapeMilvusString(request.documentId)}"`);
  if (request.chunkIds?.length) {
    const chunkIds = Array.from(new Set(request.chunkIds.filter((chunkId) => chunkId.trim())));
    if (chunkIds.length) {
      filters.push(`chunk_id in [${chunkIds.map((chunkId) => `"${escapeMilvusString(chunkId)}"`).join(", ")}]`);
    }
  }
  return filters.join(" && ");
}

function milvusMutationCount(response: unknown): number {
  if (!response || typeof response !== "object") return 0;
  const record = response as Record<string, unknown>;
  for (const key of ["delete_cnt", "deleteCount", "deleted", "affected_rows"]) {
    const value = record[key];
    if (typeof value === "number" && Number.isFinite(value)) return value;
    if (typeof value === "string" && Number.isFinite(Number(value))) return Number(value);
  }
  return 0;
}

function assertVectorScope(value: string | undefined, field: string): void {
  if (!value?.trim()) {
    throw new Error(`vector store ${field} is required`);
  }
}

function vectorSearchFilter(request: PlatformVectorStoreSearchRequest): string {
  const filters = [
    `organization_id == "${escapeMilvusString(request.organizationId)}"`,
    `space_id == "${escapeMilvusString(request.spaceId)}"`,
    `project_id == "${escapeMilvusString(request.projectId)}"`
  ];
  if (request.resourceId) filters.push(`resource_id == "${escapeMilvusString(request.resourceId)}"`);
  if (!request.resourceId && request.resourceIds?.length) {
    const resourceIds = Array.from(new Set(request.resourceIds.filter((resourceId) => resourceId.trim())));
    if (resourceIds.length) {
      filters.push(`resource_id in [${resourceIds.map((resourceId) => `"${escapeMilvusString(resourceId)}"`).join(", ")}]`);
    }
  }
  if (request.resourceType) filters.push(`resource_type == "${escapeMilvusString(request.resourceType)}"`);
  if (request.indexId) filters.push(`index_id == "${escapeMilvusString(request.indexId)}"`);
  if (request.datasetId) filters.push(`dataset_id == "${escapeMilvusString(request.datasetId)}"`);
  return filters.join(" && ");
}

async function probeVectorStore(healthUrl: string | undefined): Promise<{ ok: boolean; error?: string }> {
  if (!healthUrl) return { ok: false, error: "Milvus health URL is not configured" };
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 2500);
  try {
    const response = await fetch(healthUrl, {
      redirect: "error",
      signal: controller.signal
    });
    await response.body?.cancel().catch(() => undefined);
    if (response.ok) return { ok: true };
    return { ok: false, error: `Milvus health returned ${response.status}` };
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : String(error)
    };
  } finally {
    clearTimeout(timeout);
  }
}

function vectorStoreMode(value: string | undefined): PlatformVectorStoreMode {
  if (value === "cluster" || value === "managed") return value;
  return "standalone";
}
