import {createHash} from "node:crypto";
import {prepareMemoryIngestSourceContext, restoreMemoryIngestSourceContext} from "./retrieval/memory_source_authority.js";
import {memorySourceDigest} from "./retrieval/memory_source_seal.js";
import {filterReadableMemoryChunks} from "./retrieval/memory_read_filter.js";
import type {MemoryIngestOptions, MemoryIngestSourceContext, MemoryRetrievalOptions, MemoryInvocationOptions, MemoryRuntimeAuthorityOptions, GovernedMemoryChunk} from "./retrieval/memory_runtime_authority.js";
import type {AipModelAccessContext} from "../aip_control/aip_control.js";

import { randomUUID, timingSafeEqual } from "node:crypto";
import { request as httpRequest } from "node:http";
import { request as httpsRequest } from "node:https";
import type {
  AgentAuditResult
} from "#shared";
import type {
  PlatformMemoryApprovalRequest,
  PlatformMemoryEntry,
  PlatformLongTurnMemoryAccessScope,
  PlatformLongTurnMemoryChunk,
  PlatformLongTurnMemoryDatasetResponse,
  PlatformLongTurnMemoryDeleteResponse,
  PlatformLongTurnMemoryDocumentInput,
  PlatformLongTurnMemoryIndexResponse,
  PlatformLongTurnMemoryIngestJobDrainResponse,
  PlatformLongTurnMemoryIngestJobMetricsResponse,
  PlatformLongTurnMemoryIngestJobRecord,
  PlatformLongTurnMemoryIngestJobReplayRequest,
  PlatformLongTurnMemoryIngestJobResponse,
  PlatformLongTurnMemoryIngestJobsResponse,
  PlatformLongTurnMemoryIngestJobStatus,
  PlatformLongTurnMemoryIngestRequest,
  PlatformLongTurnMemoryIngestResponse,
  PlatformLongTurnMemorySearchResponse,
  PlatformMemoryProposalApprovalResponse,
  PlatformMemoryProposalCreateResponse,
  PlatformMemoryProposalRecord,
  PlatformMemoryProposalRequest,
  PlatformMemoryProposalRejectResponse,
  PlatformMemoryRejectRequest,
  PlatformMemoryScope,
  PlatformMemorySearchResponse,
  PlatformMemorySearchResult,
  PlatformMemorySkillDescriptor,
  PlatformMemorySkillRecord,
  PlatformMemorySnapshot,
  PlatformMemorySource,
  PlatformMemoryStore
} from "#shared/memory";
import { MemoryError } from "./memory_errors.js";
import { logPlatformHttpError } from "../http/platform_http_observability.js";
import {
  ensureSkillSeeds,
  getMemorySkill as readMemorySkill,
  listMemorySkills as readMemorySkills,
  writeSkillSeeds,
  type PlatformMemorySkillSeed
} from "./memory_skills.js";
import {
  listMemoryProposalRecords,
  persistMemoryProposal,
  readMemoryProposal
} from "./memory_proposals.js";
import type { PlatformPersistenceService } from "../core/persistence/platform_persistence_service.js";
import {
  PlatformPersistenceConflictError,
  persistenceNamespace,
  rethrowConfiguredPersistenceError
} from "../core/persistence/platform_persistence_helpers.js";
import type { PlatformProjectionWorker } from "../core/persistence/platform_projection_workers.js";
import type { PlatformStorageOptions } from "../core/persistence/platform_storage.js";
import { approvalSecret, REAL_WRITE_ENV_FLAG } from "../core/runtime/runtime_env.js";
import type { PlatformMemorySettingsRecord } from "./memory_persistence.js";
import type { PlatformVectorStoreService } from "../platform/vector-store/platform_vector_store.js";
import type { PlatformVectorStoreRecord } from "#shared/vector-store";
import {
  createAipEmbeddingProviderConfig,
  requestAipEmbedding,
  type AipEmbeddingProviderConfig
} from "../aip_control/aip_control.js";
import type { PlatformModelResourceRegistryService } from "../platform/model-resources/platform_model_resource_registry.js";

export { MemoryError } from "./memory_errors.js";
export type { PlatformMemorySkillSeed } from "./memory_skills.js";

import {
  FROZEN_CHAR_LIMIT,
  LONG_TURN_ENTRY_CHARS,
  LONG_TURN_MAX_ENTRIES,
  LONG_TURN_SOURCE_TYPE,
  LONG_TURN_TAG,
  MEMORY_AREA,
  MAX_ENTRIES,
  approvalSecretMatches,
  boundedLongTurnBatchChunks,
  chunkText,
  cleanLongText,
  cleanTags,
  cleanText,
  embedLongTurnChunk,
  ensureStore,
  findLongTurnIngestJobByIdempotencyKey,
  frozenSnapshot,
  listAllLongTurnIngestJobQueuePointers,
  listAllLongTurnIngestJobs,
  longTurnChunkFromEntry,
  longTurnChunkMatchesScope,
  longTurnEmbeddingDescriptor,
  longTurnJobMatchesOptionalScope,
  longTurnJobMatchesScope,
  longTurnJobQueuePointer,
  longTurnVectorCollectionName,
  memoryPersistenceNamespace,
  normalizeIdempotencyKey,
  normalizeLongTurnDocumentSourceUri,
  normalizeLongTurnIngestCursor,
  now,
  persistLongTurnIngestJob,
  publicLongTurnIngestJob,
  readLongTurnIngestJob,
  requireLongTurnAccessScope,
  requireMemoryPersistence,
  resolveLongTurnEmbeddingEndpointConfig,
  safeId,
  scoreText,
  throwIfAborted,
  validateSafeMemory,
  validateScope,
  writeStore
} from "./memory_core.js";

import type {
  LongTurnEmbeddingEndpointConfig,
  LongTurnEmbeddingResult,
  LongTurnMemoryAccessScope,
  LongTurnMemoryIngestBatchResponse,
  LongTurnMemoryIngestCursor,
  LongTurnMemoryIngestJobQueuePointer,
  LongTurnMemoryIngestJobState,
  PlatformMemorySeedEntry
} from "./memory_core.js";

type LongTurnSearchEmbeddingDiagnostics = NonNullable<PlatformLongTurnMemorySearchResponse["embedding"]>;
type RunningLongTurnMemoryIngestJob = LongTurnMemoryIngestJobState & { status: "running" };

// Milvus primary keys span the collection. A chunkId alone is only unique
// within its owning resource, and multiple persistence namespaces may coexist.
function memoryVectorRecordId(storage: PlatformStorageOptions, chunk: Pick<PlatformLongTurnMemoryChunk,
  "organizationId" | "spaceId" | "projectId" | "resourceId" | "resourceType" | "indexId" | "datasetId" | "documentId" | "chunkId"
>): string {
  return `memory_${memorySourceDigest([memoryPersistenceNamespace(storage), chunk.organizationId,
    chunk.spaceId, chunk.projectId, chunk.resourceId ?? null, chunk.resourceType ?? null,
    chunk.indexId ?? null, chunk.datasetId, chunk.documentId, chunk.chunkId])}`;
}

function longTurnSearchEmbeddingDiagnostics(
  value: LongTurnEmbeddingEndpointConfig | LongTurnEmbeddingResult | undefined
): LongTurnSearchEmbeddingDiagnostics {
  if (!value) return { status: "not_configured" };
  if ("embedding" in value) {
    const embedding = value.embedding;
    return {
      status: embedding.status === "embedded" ? "embedded" : "failed",
      ...(embedding.endpointSource ? { endpointSource: embedding.endpointSource } : {}),
      ...(embedding.model ? { model: embedding.model } : {}),
      ...(embedding.modelId ? { modelId: embedding.modelId } : {}),
      ...(embedding.provider ? { provider: embedding.provider } : {}),
      ...(embedding.dim ? { dim: embedding.dim } : {}),
      ...(embedding.error ? { error: embedding.error } : {})
    };
  }
  return {
    status: "configured",
    endpointSource: value.endpointSource,
    ...(value.model ? { model: value.model } : {}),
    ...(value.modelId ? { modelId: value.modelId } : {}),
    ...(value.provider ? { provider: value.provider } : {})
  };
}

export async function ingestLongTurnMemory(
  appRoot: string,
  request: PlatformLongTurnMemoryIngestRequest,
  storage: PlatformStorageOptions = {},
  persistence?: PlatformPersistenceService,
  vectorStore?: PlatformVectorStoreService,
  modelResources?: PlatformModelResourceRegistryService,
  options: MemoryIngestOptions = {}
): Promise<PlatformLongTurnMemoryIngestResponse> {
  return ingestLongTurnMemoryBatch(appRoot, request, storage, persistence, vectorStore, modelResources, options);
}

async function ingestLongTurnMemoryBatch(
  appRoot: string,
  request: PlatformLongTurnMemoryIngestRequest,
  storage: PlatformStorageOptions = {},
  persistence?: PlatformPersistenceService,
  vectorStore?: PlatformVectorStoreService,
  modelResources?: PlatformModelResourceRegistryService,
  options: MemoryIngestOptions & { cursor?: LongTurnMemoryIngestCursor; maxChunks?: number } = {}
): Promise<LongTurnMemoryIngestBatchResponse> {
  if (!Array.isArray(request.documents) || request.documents.length === 0) {
    throw new MemoryError("long-turn memory ingest requires at least one document", 400);
  }
  const accessScope = requireLongTurnAccessScope(request, "ingest");
  const sourceContext = options.sourceContext ?? (options.runtimeAuthority ? await prepareMemoryIngestSourceContext(appRoot, memoryPersistenceNamespace(storage), options.runtimeAuthority, request, options) : undefined);
  await sourceContext?.authorize();
  const store = await ensureStore(appRoot, storage, persistence, accessScope);
  const datasetId = safeId(request.datasetId, `longturn-${Date.now()}`);
  const collectionName = longTurnVectorCollectionName(request);
  const scope = request.scope ? validateScope(request.scope) : "project";
  const chunkChars = request.chunkChars ?? 1400;
  const overlapChars = request.overlapChars ?? 180;
  const embeddingConfig = request.embed ? await resolveLongTurnEmbeddingEndpointConfig(
    appRoot, storage, persistence, modelResources, request, accessScope, sourceContext?.modelAccess ?? options.modelAccess
  ) : undefined;
  if (sourceContext && request.embed && !embeddingConfig) throw new MemoryError("A configured authorized embedding provider is required.", 409);
  if (sourceContext?.embeddingRevision && sourceContext.embeddingRevision !== memorySourceDigest(embeddingConfig)) throw new MemoryError("The admitted Memory embedding configuration changed.", 409);
  const shouldEmbed = Boolean(request.embed && embeddingConfig);
  const timestamp = now();
  const entries: PlatformMemoryEntry[] = [];
  const chunks: PlatformLongTurnMemoryChunk[] = [];
  const vectorRecords: PlatformVectorStoreRecord[] = [];
  const cursor = normalizeLongTurnIngestCursor(options.cursor);
  const maxChunks = boundedLongTurnBatchChunks(options.maxChunks);
  let completedDocuments = 0;
  let nextCursor: LongTurnMemoryIngestCursor | undefined;

  for (let documentIndex = 0; documentIndex < request.documents.length; documentIndex += 1) {
    const document = request.documents[documentIndex];
    const documentTitle = cleanText(document.title, 140) || `Document ${documentIndex + 1}`;
    const rawDocumentId = document.documentId;
    const documentId = rawDocumentId && rawDocumentId.length > 64 ? `${safeId(rawDocumentId, "doc").slice(0, 43)}-${createHash("sha256").update(rawDocumentId).digest("hex").slice(0, 20)}` : safeId(rawDocumentId, `doc-${documentIndex + 1}`);
    const text = cleanLongText(document.text);
    validateSafeMemory(`${documentTitle} ${text.slice(0, 1000)}`);
    const documentChunks = chunkText(text, chunkChars, overlapChars);
    const tags = cleanTags([LONG_TURN_TAG, datasetId, ...(document.tags ?? [])]);
    const firstChunkIndex = documentIndex === cursor.documentIndex ? cursor.chunkIndex : 0;
    if (documentIndex < cursor.documentIndex) continue;
    if (firstChunkIndex >= documentChunks.length) {
      completedDocuments += 1;
      continue;
    }

    for (let chunkIndex = firstChunkIndex; chunkIndex < documentChunks.length; chunkIndex += 1) {
      if (maxChunks !== undefined && chunks.length >= maxChunks) {
        nextCursor = { documentIndex, chunkIndex };
        break;
      }
      await sourceContext?.authorize();
      const chunkTextValue = documentChunks[chunkIndex];
      const chunkId = `${datasetId}:${documentId}:${chunkIndex + 1}`;
      const sourceUri = normalizeLongTurnDocumentSourceUri(document, text);
      const embeddingResult = shouldEmbed && embeddingConfig
        ? await embedLongTurnChunk(chunkTextValue, embeddingConfig)
        : { embedding: { status: "not_requested" as const, ...(embeddingConfig ? longTurnEmbeddingDescriptor(embeddingConfig) : {}) } };
      const metadata = {
        chunkId,
        datasetId,
        ...accessScope,
        documentId,
        documentTitle,
        chunkIndex,
        ...(sourceUri ? { sourceUri } : {}),
        embedding: embeddingResult.embedding,
        ...(sourceContext ? {originSeal: sourceContext.sealChunk({...accessScope, datasetId, documentId, chunkId, chunkIndex, entryScope: scope, textSha256: memorySourceDigest(chunkTextValue.slice(0, LONG_TURN_ENTRY_CHARS))}, documentIndex),
          documentMetadata: {sourceDocumentId: document.documentId, origin: sourceContext.origins[documentIndex]}} : {})
      };
      const entry: PlatformMemoryEntry = {
        memoryId: randomUUID(),
        createdAt: timestamp,
        updatedAt: timestamp,
        status: "active",
        scope,
        title: `${documentTitle} #${chunkIndex + 1}`,
        content: chunkTextValue.slice(0, LONG_TURN_ENTRY_CHARS),
        tags,
        confidence: "observed",
        source: {
          type: LONG_TURN_SOURCE_TYPE,
          ref: chunkId,
          note: JSON.stringify(metadata)
        }
      };
      entries.push(entry);
      const chunk = longTurnChunkFromEntry(entry);
      if (chunk) chunks.push(chunk);
      if (embeddingResult.vector?.length) {
        vectorRecords.push({
          id: memoryVectorRecordId(storage, metadata),
          vector: embeddingResult.vector,
          ...accessScope,
          datasetId,
          documentId,
          chunkId,
          text: chunkTextValue,
          metadata: {
            datasetId,
            documentId,
            documentTitle,
            chunkIndex,
            title: entry.title,
            memoryId: entry.memoryId,
            ...(sourceUri ? { sourceUri } : {})
          }
        });
      }
    }
    if (nextCursor) break;
    completedDocuments += 1;
  }

  if (!entries.length) {
    throw new MemoryError("long-turn memory ingest produced no chunks", 400);
  }
  const replacementIds = new Set(entries.map(entry => entry.source.ref).filter((id): id is string => Boolean(id)));
  if (sourceContext?.authorizeReplacement) for (const entry of store.entries) {
    if (!shouldReplaceLongTurnEntry(entry, replacementIds, datasetId, accessScope)) continue;
    const old = longTurnChunkFromEntry(entry);
    if (!old || !await sourceContext.authorizeReplacement(old)) throw new MemoryError("An existing private or unverified Memory chunk cannot be overwritten.", 403);
  }
  const replacedEntries = store.entries
    .filter((entry) => shouldReplaceLongTurnEntry(entry, replacementIds, datasetId, accessScope))
    .map((entry) => ({
      ...entry,
      status: "archived" as const,
      updatedAt: timestamp
    }));
  const updatedStore: PlatformMemoryStore = {
    ...store,
    maxEntries: Math.max(store.maxEntries ?? MAX_ENTRIES, LONG_TURN_MAX_ENTRIES),
    entries: [
      ...entries,
      ...replacedEntries,
      ...store.entries.filter((entry) => !shouldReplaceLongTurnEntry(entry, replacementIds, datasetId, accessScope))
    ].slice(0, Math.max(store.maxEntries ?? MAX_ENTRIES, LONG_TURN_MAX_ENTRIES))
  };
  await sourceContext?.authorize();
  await embeddingConfig?.aipConfig?.authorizeRequest?.();
  // A vector is a derived index. A failed authoritative commit must not leave a searchable row.
  const commit = await writeStore(appRoot, updatedStore, storage, persistence, "memory.long_turn.ingested", accessScope);
  if (!commit.written) throw new MemoryError("Memory ingestion could not be committed.", 503);
  let vectorStoreStatus: PlatformLongTurnMemoryIngestResponse["vectorStore"] = vectorStore
    ? { status: "not_configured" }
    : undefined;
  if (vectorStore && vectorRecords.length) {
    await sourceContext?.authorize();
    await embeddingConfig?.aipConfig?.authorizeRequest?.();
    try {
      const upsert = await vectorStore.upsert({
        ...(collectionName ? { collectionName } : {}),
        records: vectorRecords,
        dimension: vectorRecords[0].vector.length,
        metricType: "COSINE"
      });
      vectorStoreStatus = {
        status: "indexed",
        collectionName: upsert.collectionName,
        upserted: upsert.upserted
      };
    } catch (error) {
      vectorStoreStatus = {
        status: "failed",
        error: error instanceof Error ? error.message : String(error)
      };
    }
  }
  await sourceContext?.authorize();
  return {
    ok: true,
    datasetId,
    documents: request.documents.length,
    chunks: chunks.length,
    embedded: chunks.filter((chunk) => chunk.embedding?.status === "embedded").length,
    failedEmbeddings: chunks.filter((chunk) => chunk.embedding?.status === "failed").length,
    ...(vectorStoreStatus ? { vectorStore: vectorStoreStatus } : {}),
    chunksPreview: chunks.slice(0, 10),
    completedDocuments,
    ...(nextCursor ? { nextCursor } : {})
  };
}

function memoryJobRequestWithoutExtraction(
  request: PlatformLongTurnMemoryIngestRequest,
  origins: MemoryIngestSourceContext["origins"] | undefined
): PlatformLongTurnMemoryIngestRequest {
  if (!origins) return request;
  return {...request, documents: request.documents.map((document, index) => {
    const kind = origins[index]?.kind;
    if ((kind !== "project_file" && kind !== "agent_session_file") || !document.metadata || !Object.hasOwn(document.metadata, "extraction")) {
      return document;
    }
    // The worker uses the document text and source seal. The parser response is redundant.
    const {extraction: _extraction, ...metadata} = document.metadata;
    return {...document, metadata};
  })};
}

export async function startLongTurnMemoryIngestJob(
  appRoot: string,
  request: PlatformLongTurnMemoryIngestRequest,
  storage: PlatformStorageOptions = {},
  persistence?: PlatformPersistenceService,
  options: MemoryIngestOptions = {},
  modelResources?: PlatformModelResourceRegistryService
): Promise<PlatformLongTurnMemoryIngestJobResponse> {
  if (!Array.isArray(request.documents) || request.documents.length === 0) {
    throw new MemoryError("long-turn memory ingest job requires at least one document", 400);
  }
  const persistenceService = requireMemoryPersistence(persistence);
  const accessScope = requireLongTurnAccessScope(request, "ingest job");
  const sourceContext = options.sourceContext ?? (options.runtimeAuthority ? await prepareMemoryIngestSourceContext(appRoot, memoryPersistenceNamespace(storage), options.runtimeAuthority, request, options) : undefined);
  const admission = sourceContext?.admission;
  if (sourceContext && !admission) throw new MemoryError("Canonical original credential proof is required for queued Memory ingestion.", 403);
  const embeddingConfig = sourceContext && request.embed ? await resolveLongTurnEmbeddingEndpointConfig(appRoot, storage, persistence, modelResources, request, accessScope, sourceContext.modelAccess) : undefined;
  if (sourceContext && request.embed && !embeddingConfig) throw new MemoryError("A configured authorized embedding provider is required.", 409);
  const idempotencyKey = normalizeIdempotencyKey(request.idempotencyKey);
  const collectionName = longTurnVectorCollectionName(request);
  const retainedRequest = memoryJobRequestWithoutExtraction(request, admission?.origins);
  const jobRequest = (datasetId: string): PlatformLongTurnMemoryIngestRequest => ({
    ...retainedRequest,
    ...(idempotencyKey ? {idempotencyKey} : {}),
    datasetId,
    ...(collectionName ? {collectionName, vectorNamespace: request.vectorNamespace ?? collectionName} : {}),
    ...accessScope
  });
  const createOrReuse = async (): Promise<PlatformLongTurnMemoryIngestJobResponse> => {
    if (idempotencyKey) {
      const existing = await findLongTurnIngestJobByIdempotencyKey(storage, persistenceService, accessScope, idempotencyKey);
      if (existing) {
        if (admission) {
          const previous = existing.request;
          const previousAdmission = existing.authority;
          if (!previous || !previousAdmission || previousAdmission.actor !== admission.actor
            || previousAdmission.requestSha256 !== memorySourceDigest(previous)
            || memorySourceDigest(previousAdmission.origins) !== memorySourceDigest(admission.origins)
            || memorySourceDigest(memoryJobRequestWithoutExtraction(previous, previousAdmission.origins))
              !== memorySourceDigest(jobRequest(safeId(request.datasetId, existing.datasetId)))) {
            throw new MemoryError("Memory ingestion key already binds another requester or source input.", 409);
          }
        }
        await sourceContext?.authorize();
        void appRoot;
        return { ok: true, job: publicLongTurnIngestJob(existing) };
      }
    }
    const createdAt = now();
    const datasetId = safeId(request.datasetId, `longturn-${Date.now()}`);
    const job: LongTurnMemoryIngestJobState = {
      jobId: randomUUID(),
      ...(idempotencyKey ? { idempotencyKey } : {}),
      datasetId,
      ...(collectionName ? {
        collectionName,
        vectorNamespace: request.vectorNamespace ?? collectionName
      } : {}),
      ...accessScope,
      status: "queued",
      createdAt,
      updatedAt: createdAt,
      requestedDocuments: request.documents.length,
      completedDocuments: 0,
      chunks: 0,
      embedded: 0,
      failedEmbeddings: 0,
      nextDocumentIndex: 0,
      nextChunkIndex: 0,
      attempts: 0,
      failedAttempts: 0,
      maxAttempts: sourceContext ? 1 : 3,
      request: jobRequest(datasetId)
    };
    if (admission) job.authority = {...admission, requestSha256: memorySourceDigest(job.request), ...(embeddingConfig ? {embeddingRevision: memorySourceDigest(embeddingConfig)} : {})};
    await sourceContext?.authorize();
    await persistLongTurnIngestJob(job, storage, persistence, "memory.long_turn.ingest_job.queued");
    void appRoot;
    return { ok: true, job: publicLongTurnIngestJob(job) };
  };
  if (!idempotencyKey) return createOrReuse();
  if (!persistenceService.withAdvisoryLock) {
    throw new MemoryError("cross-instance idempotency lock is required for long-turn memory ingest jobs", 503);
  }
  const lockKey = JSON.stringify([
    "memory-long-turn-ingest-idempotency",
    memoryPersistenceNamespace(storage),
    accessScope.organizationId,
    accessScope.spaceId,
    accessScope.projectId,
    accessScope.resourceType ?? "",
    accessScope.resourceId ?? "",
    accessScope.indexId ?? "",
    idempotencyKey
  ]);
  return persistenceService.withAdvisoryLock(lockKey, createOrReuse, { timeoutMs: 5_000 });
}

export async function listLongTurnMemoryIngestJobs(
  storage: PlatformStorageOptions = {},
  persistence: PlatformPersistenceService | undefined,
  accessScope: LongTurnMemoryAccessScope,
  limit = 20,
  options: MemoryInvocationOptions = {}
): Promise<PlatformLongTurnMemoryIngestJobsResponse> {
  const persistenceService = requireMemoryPersistence(persistence);
  const boundedLimit = Math.max(1, Math.min(Number.isFinite(limit) ? Math.floor(limit) : 20, 100));
  const jobs = await filterMemoryJobs(await listAllLongTurnIngestJobs(storage, persistenceService, accessScope), options);
  return {
    ok: true,
    generatedAt: now(),
    jobs: jobs
      .filter((job) => longTurnJobMatchesScope(job, accessScope))
      .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt) || right.jobId.localeCompare(left.jobId))
      .map(publicLongTurnIngestJob)
      .slice(0, boundedLimit)
  };
}

export async function getLongTurnMemoryIngestJobMetrics(
  storage: PlatformStorageOptions = {},
  persistence: PlatformPersistenceService | undefined,
  accessScope: LongTurnMemoryAccessScope,
  options: MemoryInvocationOptions = {}
): Promise<PlatformLongTurnMemoryIngestJobMetricsResponse> {
  const persistenceService = requireMemoryPersistence(persistence);
  const jobs = await filterMemoryJobs(await listAllLongTurnIngestJobs(storage, persistenceService, accessScope), options);
  const byStatus: Record<PlatformLongTurnMemoryIngestJobStatus, number> = {
    queued: 0,
    running: 0,
    completed: 0,
    failed: 0
  };
  let staleRunning = 0;
  let requestedDocuments = 0;
  let completedDocuments = 0;
  let chunks = 0;
  let embedded = 0;
  let failedEmbeddings = 0;
  let vectorStoreFailures = 0;
  let oldestQueuedAt: string | undefined;
  let latestUpdatedAt: string | undefined;
  for (const job of jobs) {
    byStatus[job.status] += 1;
    if (job.status === "running" && longTurnJobLeaseExpired(job)) staleRunning += 1;
    if (job.status === "queued" && (!oldestQueuedAt || job.createdAt < oldestQueuedAt)) oldestQueuedAt = job.createdAt;
    if (!latestUpdatedAt || job.updatedAt > latestUpdatedAt) latestUpdatedAt = job.updatedAt;
    requestedDocuments += job.requestedDocuments;
    completedDocuments += job.completedDocuments;
    chunks += job.chunks;
    embedded += job.embedded;
    failedEmbeddings += job.failedEmbeddings;
    if (job.vectorStore?.status === "failed") vectorStoreFailures += 1;
  }
  return {
    ok: true,
    generatedAt: now(),
    total: jobs.length,
    byStatus,
    queued: byStatus.queued,
    running: byStatus.running,
    staleRunning,
    failed: byStatus.failed,
    completed: byStatus.completed,
    requestedDocuments,
    completedDocuments,
    chunks,
    embedded,
    failedEmbeddings,
    vectorStoreFailures,
    ...(oldestQueuedAt ? { oldestQueuedAt } : {}),
    ...(latestUpdatedAt ? { latestUpdatedAt } : {})
  };
}

export async function deleteLongTurnMemoryDataset(
  appRoot: string,
  datasetId: string,
  storage: PlatformStorageOptions = {},
  persistence?: PlatformPersistenceService,
  vectorStore?: PlatformVectorStoreService,
  accessScope?: LongTurnMemoryAccessScope,
  options: MemoryRetrievalOptions = {}
): Promise<PlatformLongTurnMemoryDeleteResponse> {
  const normalizedDatasetId = safeId(datasetId, "");
  if (!normalizedDatasetId) {
    throw new MemoryError("long-turn memory datasetId is required", 400);
  }
  const scope = requireLongTurnAccessScope(accessScope ?? {}, "dataset delete");
  const collectionName = longTurnVectorCollectionName(options);
  const store = await ensureStore(appRoot, storage, persistence, scope);
  const entriesToDelete = store.entries.filter((entry) => {
    const chunk = longTurnChunkFromEntry(entry);
    return Boolean(chunk && chunk.datasetId === normalizedDatasetId && longTurnChunkMatchesScope(chunk, scope));
  });
  const checked = await filterReadableMemoryChunks(entriesToDelete.map(entry => longTurnChunkFromEntry(entry)!).filter(Boolean), options);
  if (checked.length !== entriesToDelete.length) throw new MemoryError("Memory dataset contains a source not authorized for this caller.", 403);
  const chunkIds = checked.map(chunk => chunk.chunkId);
  let vectorStoreStatus: PlatformLongTurnMemoryDeleteResponse["vectorStore"] = vectorStore
    ? undefined
    : { status: "not_configured" };

  if (vectorStore && checked.length) {
    if (!vectorStore.delete) {
      throw new MemoryError("long-turn memory vector cleanup failed: vector store delete is unavailable", 502);
    }
    await options.authorize?.();
    try {
      const vectorDelete = await vectorStore.delete({
        ...(collectionName ? { collectionName } : {}),
        organizationId: scope.organizationId,
        spaceId: scope.spaceId,
        projectId: scope.projectId,
        ...(scope.resourceId ? { resourceId: scope.resourceId } : {}),
        ...(scope.resourceType ? { resourceType: scope.resourceType } : {}),
        ...(scope.indexId ? { indexId: scope.indexId } : {}),
        datasetId: normalizedDatasetId,
        chunkIds,
        recordIds: checked.map(chunk => memoryVectorRecordId(storage, chunk)),
        // A newer write may have reused the same key after this dataset was read.
        memoryIds: checked.map(chunk => chunk.memoryId)
      });
      vectorStoreStatus = {
        status: "deleted",
        collectionName: vectorDelete.collectionName,
        deleted: vectorDelete.deleted
      };
    } catch (error) {
      throw new MemoryError(
        `long-turn memory vector cleanup failed: ${error instanceof Error ? error.message : String(error)}`,
        502
      );
    }
  }

  await options.authorize?.();
  if (entriesToDelete.length) {
    const persistenceService = requireMemoryPersistence(persistence);
    const namespace = memoryPersistenceNamespace(storage);
    const updatedAt = now();
    await persistenceService.writeBatch([
      ...entriesToDelete.map((entry) => ({
        kind: "memory-entry.upsert" as const,
        namespace,
        organizationId: scope.organizationId,
        spaceId: scope.spaceId,
        entry: {
          ...entry,
          status: "archived" as const,
          updatedAt
        }
      })),
      {
        kind: "event.append" as const,
        event: {
          namespace,
          area: MEMORY_AREA,
          organizationId: scope.organizationId,
          spaceId: scope.spaceId,
          eventType: "memory.long_turn.dataset.deleted",
          payload: {
            datasetId: normalizedDatasetId,
            entries: entriesToDelete.length,
            chunks: chunkIds.length,
            updatedAt
          }
        }
      }
    ]);
  }

  return {
    ok: true,
    kind: "long_turn_memory_delete",
    datasetId: normalizedDatasetId,
    entriesDeleted: entriesToDelete.length,
    chunksDeleted: chunkIds.length,
    ...(vectorStoreStatus ? { vectorStore: vectorStoreStatus } : {})
  };
}

export async function getLongTurnMemoryIngestJob(
  jobId: string,
  storage: PlatformStorageOptions = {},
  persistence: PlatformPersistenceService | undefined,
  accessScope: LongTurnMemoryAccessScope,
  options: MemoryInvocationOptions = {}
): Promise<PlatformLongTurnMemoryIngestJobResponse> {
  const job = await readLongTurnIngestJob(jobId, storage, persistence, accessScope);
  if (!(await filterMemoryJobs([job], options)).length) throw new MemoryError("Memory ingestion job is unavailable.", 404);
  return {ok: true, job: publicLongTurnIngestJob(job)};
}

export async function replayLongTurnMemoryIngestJob(
  jobId: string,
  request: PlatformLongTurnMemoryIngestJobReplayRequest = {},
  storage: PlatformStorageOptions = {},
  persistence: PlatformPersistenceService | undefined,
  accessScope: LongTurnMemoryAccessScope,
  options: MemoryInvocationOptions = {}
): Promise<PlatformLongTurnMemoryIngestJobResponse> {
  const job = await readLongTurnIngestJob(jobId, storage, persistence, accessScope);
  if (!(await filterMemoryJobs([job], options)).length) throw new MemoryError("Memory ingestion job is unavailable.", 404);
  if (job.authority) throw new MemoryError("Managed Memory ingestion with an uncertain dispatch cannot be replayed; submit a new verified source intent.", 409);
  if (job.status !== "failed") {
    throw new MemoryError("only failed long-turn memory ingest jobs can be replayed", 409);
  }
  const updatedAt = now();
  const resetProgress = request.resetProgress === true;
  const replayed: LongTurnMemoryIngestJobState = {
    ...job,
    status: "queued",
    updatedAt,
    attempts: 0,
    failedAttempts: 0,
    ...(resetProgress
      ? {
          completedDocuments: 0,
          chunks: 0,
          embedded: 0,
          failedEmbeddings: 0,
          nextDocumentIndex: 0,
          nextChunkIndex: 0
        }
      : {}),
    error: undefined
  };
  delete replayed.claimedBy;
  delete replayed.leaseToken;
  delete replayed.leaseUntil;
  delete replayed.startedAt;
  delete replayed.finishedAt;
  await persistLongTurnIngestJob(replayed, storage, persistence, "memory.long_turn.ingest_job.replayed", {
    updatedAt: job.updatedAt,
    payloadStatus: "failed"
  });
  return { ok: true, job: publicLongTurnIngestJob(replayed) };
}

export async function runQueuedLongTurnMemoryIngestJobs(
  appRoot: string,
  storage: PlatformStorageOptions = {},
  persistence: PlatformPersistenceService | undefined,
  vectorStore: PlatformVectorStoreService | undefined,
  modelResources: PlatformModelResourceRegistryService | undefined,
  accessScope?: LongTurnMemoryAccessScope,
  limit = 1,
  options: MemoryInvocationOptions & { maxJobsPerTenant?: number; workerId?: string; leaseMs?: number } = {}
): Promise<PlatformLongTurnMemoryIngestJobDrainResponse> {
  const persistenceService = requireMemoryPersistence(persistence);
  const boundedLimit = Math.max(1, Math.min(Number.isFinite(limit) ? Math.floor(limit) : 1, 10));
  await recoverExpiredLongTurnIngestJobLeases(storage, persistenceService, accessScope);
  const queued = accessScope
    ? await listQueuedLongTurnIngestJobsForScope(storage, persistenceService, accessScope, boundedLimit)
    : await listQueuedLongTurnIngestJobsForWorker(storage, persistenceService, boundedLimit, options.maxJobsPerTenant);
  const jobs: PlatformLongTurnMemoryIngestJobRecord[] = [];
  for (const job of (await filterMemoryJobs(queued, options)).slice(0, boundedLimit)) {
    const claimed = await claimLongTurnIngestJob(job, storage, persistenceService, {
      workerId: options.workerId ?? "memory.long-turn.manual-drain",
      leaseMs: options.leaseMs
    });
    if (claimed) {
      jobs.push(await runLongTurnIngestJobState(
        appRoot,
        claimed,
        storage,
        persistenceService,
        vectorStore,
        modelResources,
        options.leaseMs,
        options.runtimeAuthority
      ));
    }
  }
  return {
    ok: true,
    generatedAt: now(),
    processed: jobs.length,
    completed: jobs.filter((job) => job.status === "completed").length,
    failed: jobs.filter((job) => job.status === "failed").length,
    jobs
  };
}

async function claimLongTurnIngestJob(
  job: LongTurnMemoryIngestJobState,
  storage: PlatformStorageOptions,
  persistence: PlatformPersistenceService,
  options: { workerId: string; leaseMs?: number }
): Promise<RunningLongTurnMemoryIngestJob | undefined> {
  if (job.status !== "queued") return undefined;
  const claimedAt = now();
  const claimed: RunningLongTurnMemoryIngestJob = {
    ...job,
    status: "running",
    attempts: job.attempts + 1,
    claimedBy: options.workerId,
    leaseToken: randomUUID(),
    leaseUntil: new Date(Date.parse(claimedAt) + boundedLongTurnIngestLeaseMs(options.leaseMs)).toISOString(),
    startedAt: claimedAt,
    updatedAt: claimedAt
  };
  try {
    await persistLongTurnIngestJob(claimed, storage, persistence, "memory.long_turn.ingest_job.claimed", {
      updatedAt: job.updatedAt,
      payloadStatus: "queued"
    });
    return claimed;
  } catch (error) {
    if (isPersistenceConflict(error)) return undefined;
    throw error;
  }
}

function boundedLongTurnIngestLeaseMs(value: number | undefined): number {
  return Math.max(1000, Math.min(Number.isFinite(value) ? Math.floor(value ?? 30000) : 30000, 30 * 60 * 1000));
}

function isPersistenceConflict(error: unknown): boolean {
  return error instanceof PlatformPersistenceConflictError;
}

async function recoverExpiredLongTurnIngestJobLeases(
  storage: PlatformStorageOptions,
  persistence: PlatformPersistenceService,
  accessScope: LongTurnMemoryAccessScope | undefined
): Promise<number> {
  const pointers = accessScope
    ? (await listAllLongTurnIngestJobs(storage, persistence, accessScope)).map((job) => longTurnJobQueuePointer(job))
    : await listAllLongTurnIngestJobQueuePointers(storage, persistence);
  const expired = pointers
    .filter((pointer) => pointer.status === "running" &&
      longTurnJobLeaseExpired(pointer) &&
      pointer.failedAttempts < pointer.maxAttempts &&
      longTurnJobMatchesOptionalScope(pointer, accessScope))
    .sort((left, right) => left.updatedAt.localeCompare(right.updatedAt) || left.jobId.localeCompare(right.jobId));
  let recovered = 0;
  for (const pointer of expired) {
    const job = await readLongTurnIngestJob(pointer.jobId, storage, persistence, pointer);
    if (job.status !== "running" || !longTurnJobLeaseExpired(job) || job.failedAttempts >= job.maxAttempts) continue;
    const reset: LongTurnMemoryIngestJobState = {
      ...job,
      status: job.authority ? "failed" : "queued",
      updatedAt: now(),
      ...(job.authority ? {finishedAt: now(), error: "Original worker lease expired with uncertain effects; verified ingestion must be submitted as a new intent."} : {})
    };
    delete reset.claimedBy;
    delete reset.leaseToken;
    delete reset.leaseUntil;
    try {
      await persistLongTurnIngestJob(reset, storage, persistence, "memory.long_turn.ingest_job.lease_expired", {
        updatedAt: job.updatedAt,
        payloadStatus: "running"
      });
      recovered += 1;
    } catch (error) {
      if (!isPersistenceConflict(error)) throw error;
    }
  }
  return recovered;
}

function longTurnJobLeaseExpired(job: Pick<PlatformLongTurnMemoryIngestJobRecord, "leaseUntil">): boolean {
  return !!job.leaseUntil && Date.parse(job.leaseUntil) <= Date.now();
}

async function listQueuedLongTurnIngestJobsForScope(
  storage: PlatformStorageOptions,
  persistence: PlatformPersistenceService,
  accessScope: LongTurnMemoryAccessScope,
  limit: number
): Promise<LongTurnMemoryIngestJobState[]> {
  return (await listAllLongTurnIngestJobs(storage, persistence, accessScope))
    .filter((job) => job.status === "queued" && longTurnJobMatchesOptionalScope(job, accessScope))
    .sort((left, right) => left.createdAt.localeCompare(right.createdAt) || left.jobId.localeCompare(right.jobId));
}

async function listQueuedLongTurnIngestJobsForWorker(
  storage: PlatformStorageOptions,
  persistence: PlatformPersistenceService,
  limit: number,
  maxJobsPerTenant: number | undefined
): Promise<LongTurnMemoryIngestJobState[]> {
  const queuedPointers = (await listAllLongTurnIngestJobQueuePointers(storage, persistence))
    .filter((pointer) => pointer.status === "queued")
    .sort((left, right) => left.createdAt.localeCompare(right.createdAt) || left.jobId.localeCompare(right.jobId))
    .filter(perTenantQueueLimit(maxJobsPerTenant))
    .slice(0, limit);
  const jobs: LongTurnMemoryIngestJobState[] = [];
  for (const pointer of queuedPointers) {
    jobs.push(await readLongTurnIngestJob(pointer.jobId, storage, persistence, pointer));
  }
  return jobs;
}

function perTenantQueueLimit(maxJobsPerTenant: number | undefined) {
  const bounded = Math.max(1, Math.min(Number.isFinite(maxJobsPerTenant) ? Math.floor(maxJobsPerTenant ?? 1) : 1, 100));
  const counts = new Map<string, number>();
  return (pointer: LongTurnMemoryIngestJobQueuePointer): boolean => {
    const key = `${pointer.organizationId}\0${pointer.spaceId}`;
    const count = counts.get(key) ?? 0;
    if (count >= bounded) return false;
    counts.set(key, count + 1);
    return true;
  };
}

export interface LongTurnMemoryIngestProjectionWorkerOptions {
  runtimeAuthority?: MemoryRuntimeAuthorityOptions;
  appRoot: string;
  storage?: PlatformStorageOptions;
  persistence: PlatformPersistenceService;
  vectorStore?: PlatformVectorStoreService;
  modelResources?: PlatformModelResourceRegistryService;
  workerId: string;
  limit?: number;
  maxJobsPerTenant?: number;
  leaseMs?: number;
}

export function createLongTurnMemoryIngestProjectionWorker(
  options: LongTurnMemoryIngestProjectionWorkerOptions
): PlatformProjectionWorker {
  const namespace = memoryPersistenceNamespace(options.storage);
  return {
    workerId: options.workerId,
    label: "Long-turn memory ingestion jobs",
    namespace,
    area: MEMORY_AREA,
    stream: "long-turn-ingest-jobs",
    projectionId: "memory.long-turn-ingest-jobs",
    runBatch: async () => {
      const claimedAt = now();
      const drain = await runQueuedLongTurnMemoryIngestJobs(
        options.appRoot,
        options.storage ?? {},
        options.persistence,
        options.vectorStore,
        options.modelResources,
        undefined,
        options.limit ?? 10,
        {
          maxJobsPerTenant: options.maxJobsPerTenant ?? 1,
          workerId: options.workerId,
          leaseMs: options.leaseMs,
          runtimeAuthority: options.runtimeAuthority
        }
      );
      const finishedAt = now();
      return {
        status: drain.processed > 0 ? "completed" : "empty",
        claimedAt,
        leaseUntil: finishedAt,
        leaseToken: `memory-drain:${claimedAt}`,
        transactionCount: drain.processed,
        transactions: []
      };
    }
  };
}

async function runLongTurnIngestJobState(
  appRoot: string,
  job: RunningLongTurnMemoryIngestJob,
  storage: PlatformStorageOptions,
  persistence: PlatformPersistenceService,
  vectorStore: PlatformVectorStoreService | undefined,
  modelResources: PlatformModelResourceRegistryService | undefined,
  requestedLeaseMs: number | undefined,
  runtimeAuthority?: MemoryRuntimeAuthorityOptions
): Promise<PlatformLongTurnMemoryIngestJobRecord> {
  const heartbeat = startLongTurnIngestJobLeaseHeartbeat(job, storage, persistence, requestedLeaseMs);
  try {
    if (job.authority && !runtimeAuthority) throw new MemoryError("Managed Memory ingestion requires current original-credential authority.", 503);
    const sourceContext = runtimeAuthority ? await restoreMemoryIngestSourceContext(appRoot, memoryPersistenceNamespace(storage), runtimeAuthority, job.request, job.authority) : undefined;
    if (sourceContext) {
      const authorizeSources = sourceContext.authorize;
      sourceContext.authorize = async () => {
        await authorizeSources();
        const live = await readLongTurnIngestJob(job.jobId, storage, persistence, job), claim = heartbeat.current();
        if (heartbeat.lostLease() || live.status !== "running" || live.leaseToken !== claim.leaseToken || live.claimedBy !== claim.claimedBy || longTurnJobLeaseExpired(live))
          throw new MemoryError("Memory ingestion worker no longer holds its native claim.", 409);
      };
    }
    if (sourceContext && job.request.embed && !job.authority?.embeddingRevision) throw new MemoryError("The queued Memory model admission proof is unavailable.", 403);
    if (sourceContext) sourceContext.embeddingRevision = job.authority?.embeddingRevision;
    const response = await ingestLongTurnMemoryBatch(appRoot, job.request, storage, persistence, vectorStore, modelResources, {
      cursor: {
        documentIndex: job.nextDocumentIndex ?? 0,
        chunkIndex: job.nextChunkIndex ?? 0
      },
      maxChunks: job.request.maxChunksPerRun,
      ...(sourceContext ? {sourceContext, modelAccess: sourceContext.modelAccess} : {})
    });
    await heartbeat.stop();
    if (heartbeat.lostLease()) {
      return publicLongTurnIngestJob(await readLongTurnIngestJob(job.jobId, storage, persistence, job));
    }
    const claimed = heartbeat.current();
    const finishedAt = now();
    if (response.nextCursor) {
      const partial: LongTurnMemoryIngestJobState = {
        ...claimed,
        status: "queued",
        updatedAt: finishedAt,
        failedAttempts: 0,
        completedDocuments: claimed.completedDocuments + response.completedDocuments,
        chunks: claimed.chunks + response.chunks,
        embedded: claimed.embedded + response.embedded,
        failedEmbeddings: claimed.failedEmbeddings + response.failedEmbeddings,
        vectorStore: response.vectorStore ?? claimed.vectorStore,
        nextDocumentIndex: response.nextCursor.documentIndex,
        nextChunkIndex: response.nextCursor.chunkIndex
      };
      delete partial.claimedBy;
      delete partial.leaseToken;
      delete partial.leaseUntil;
      return persistClaimedLongTurnIngestJobTransition(
        claimed,
        partial,
        storage,
        persistence,
        "memory.long_turn.ingest_job.batch_completed"
      );
    }
    const totalFailedEmbeddings = claimed.failedEmbeddings + response.failedEmbeddings;
    if (totalFailedEmbeddings > 0) {
      const failed: LongTurnMemoryIngestJobState = {
        ...claimed,
        status: "failed",
        finishedAt,
        updatedAt: finishedAt,
        failedAttempts: claimed.failedAttempts,
        completedDocuments: claimed.completedDocuments + response.completedDocuments,
        chunks: claimed.chunks + response.chunks,
        embedded: claimed.embedded + response.embedded,
        failedEmbeddings: totalFailedEmbeddings,
        vectorStore: response.vectorStore,
        error: `${totalFailedEmbeddings} long-turn memory chunk embedding request(s) failed`
      };
      delete failed.claimedBy;
      delete failed.leaseToken;
      delete failed.leaseUntil;
      return persistClaimedLongTurnIngestJobTransition(
        claimed,
        failed,
        storage,
        persistence,
        "memory.long_turn.ingest_job.failed_embeddings"
      );
    }
    const completed: LongTurnMemoryIngestJobState = {
      ...claimed,
      status: "completed",
      finishedAt,
      updatedAt: finishedAt,
      failedAttempts: 0,
      completedDocuments: claimed.completedDocuments + response.completedDocuments,
      chunks: claimed.chunks + response.chunks,
      embedded: claimed.embedded + response.embedded,
      failedEmbeddings: totalFailedEmbeddings,
      vectorStore: response.vectorStore
    };
    return persistClaimedLongTurnIngestJobTransition(
      claimed,
      completed,
      storage,
      persistence,
      "memory.long_turn.ingest_job.completed"
    );
  } catch (error) {
    await heartbeat.stop();
    if (heartbeat.lostLease() || isPersistenceConflict(error)) {
      return publicLongTurnIngestJob(await readLongTurnIngestJob(job.jobId, storage, persistence, job));
    }
    const claimed = heartbeat.current();
    const finishedAt = now();
    const failedAttempts = claimed.failedAttempts + 1;
    if (failedAttempts < claimed.maxAttempts) {
      const retry: LongTurnMemoryIngestJobState = {
        ...claimed,
        status: "queued",
        updatedAt: finishedAt,
        failedAttempts,
        error: error instanceof Error ? error.message : String(error)
      };
      delete retry.claimedBy;
      delete retry.leaseToken;
      delete retry.leaseUntil;
      return persistClaimedLongTurnIngestJobTransition(
        claimed,
        retry,
        storage,
        persistence,
        "memory.long_turn.ingest_job.batch_retry_queued"
      );
    }
    const failed: LongTurnMemoryIngestJobState = {
      ...claimed,
      status: "failed",
      finishedAt,
      updatedAt: finishedAt,
      failedAttempts,
      error: error instanceof Error ? error.message : String(error)
    };
    delete failed.claimedBy;
    delete failed.leaseToken;
    delete failed.leaseUntil;
    return persistClaimedLongTurnIngestJobTransition(
      claimed,
      failed,
      storage,
      persistence,
      "memory.long_turn.ingest_job.failed"
    );
  }
}

interface LongTurnIngestJobLeaseHeartbeat {
  current(): RunningLongTurnMemoryIngestJob;
  lostLease(): boolean;
  stop(): Promise<void>;
}

function startLongTurnIngestJobLeaseHeartbeat(
  claimed: RunningLongTurnMemoryIngestJob,
  storage: PlatformStorageOptions,
  persistence: PlatformPersistenceService,
  requestedLeaseMs: number | undefined
): LongTurnIngestJobLeaseHeartbeat {
  const leaseMs = boundedLongTurnIngestLeaseMs(requestedLeaseMs);
  const heartbeatMs = Math.max(250, Math.min(10_000, Math.floor(leaseMs / 3)));
  let active = claimed;
  let stopped = false;
  let lost = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let inFlight: Promise<void> = Promise.resolve();

  const schedule = (): void => {
    if (stopped || lost) return;
    timer = setTimeout(() => {
      timer = undefined;
      inFlight = (async () => {
        const renewedAt = now();
        const renewed: RunningLongTurnMemoryIngestJob = {
          ...active,
          updatedAt: renewedAt,
          leaseUntil: new Date(Date.parse(renewedAt) + leaseMs).toISOString()
        };
        try {
          await persistLongTurnIngestJob(
            renewed,
            storage,
            persistence,
            "memory.long_turn.ingest_job.lease_renewed",
            { updatedAt: active.updatedAt, payloadStatus: "running" }
          );
          active = renewed;
        } catch (error) {
          lost = true;
          // Renewal failures usually mean persistence trouble; losing the lease
          // silently would make the job look stuck with no server-side trace.
          logPlatformHttpError(error, { event: "long_turn_ingest_job_lease_renew_failed" });
        }
      })().finally(schedule);
    }, heartbeatMs);
    timer.unref?.();
  };

  schedule();
  return {
    current: () => active,
    lostLease: () => lost,
    stop: async () => {
      stopped = true;
      if (timer) {
        clearTimeout(timer);
        timer = undefined;
      }
      await inFlight;
    }
  };
}

async function persistClaimedLongTurnIngestJobTransition(
  claimed: LongTurnMemoryIngestJobState,
  next: LongTurnMemoryIngestJobState,
  storage: PlatformStorageOptions,
  persistence: PlatformPersistenceService | undefined,
  eventType: string
): Promise<PlatformLongTurnMemoryIngestJobRecord> {
  try {
    await persistLongTurnIngestJob(next, storage, persistence, eventType, {
      updatedAt: claimed.updatedAt,
      payloadStatus: "running"
    });
    return publicLongTurnIngestJob(next);
  } catch (error) {
    if (!isPersistenceConflict(error)) throw error;
    return publicLongTurnIngestJob(await readLongTurnIngestJob(claimed.jobId, storage, persistence, claimed));
  }
}

export async function listLongTurnMemory(
  appRoot: string,
  storage: PlatformStorageOptions = {},
  persistence?: PlatformPersistenceService,
  accessScope?: LongTurnMemoryAccessScope,
  options: MemoryRetrievalOptions = {}
): Promise<PlatformLongTurnMemoryIndexResponse> {
  const requiredScope = requireLongTurnAccessScope(accessScope ?? {}, "list");
  const store = await ensureStore(appRoot, storage, persistence, requiredScope);
  const datasets = new Map<string, {
    datasetId: string;
    title: string;
    organizationId?: string;
    spaceId?: string;
    projectId?: string;
    resourceId?: string;
    resourceType?: string;
    indexId?: string;
    documents: Set<string>;
    chunks: number;
    embedded: number;
    updatedAt: string;
  }>();
  const readable = await filterReadableMemoryChunks(store.entries.map(longTurnChunkFromEntry).filter((chunk): chunk is GovernedMemoryChunk => !!chunk && longTurnChunkMatchesScope(chunk, requiredScope)), options);
  for (const chunk of readable) {
    const existing = datasets.get(chunk.datasetId) ?? {
      datasetId: chunk.datasetId,
      title: chunk.datasetId,
      organizationId: chunk.organizationId,
      spaceId: chunk.spaceId,
      projectId: chunk.projectId,
      resourceId: chunk.resourceId,
      resourceType: chunk.resourceType,
      indexId: chunk.indexId,
      documents: new Set<string>(),
      chunks: 0,
      embedded: 0,
      updatedAt: chunk.updatedAt
    };
    existing.documents.add(chunk.documentId);
    existing.chunks += 1;
    if (chunk.embedding?.status === "embedded") existing.embedded += 1;
    if (chunk.updatedAt > existing.updatedAt) existing.updatedAt = chunk.updatedAt;
    datasets.set(chunk.datasetId, existing);
  }
  return {
    ok: true,
    generatedAt: now(),
    datasets: Array.from(datasets.values()).map((dataset) => ({
      datasetId: dataset.datasetId,
      title: dataset.title,
      ...(dataset.organizationId ? { organizationId: dataset.organizationId } : {}),
      ...(dataset.spaceId ? { spaceId: dataset.spaceId } : {}),
      ...(dataset.projectId ? { projectId: dataset.projectId } : {}),
      ...(dataset.resourceId ? { resourceId: dataset.resourceId } : {}),
      ...(dataset.resourceType ? { resourceType: dataset.resourceType } : {}),
      ...(dataset.indexId ? { indexId: dataset.indexId } : {}),
      documents: dataset.documents.size,
      chunks: dataset.chunks,
      embedded: dataset.embedded,
      updatedAt: dataset.updatedAt
    })).sort((left, right) => right.updatedAt.localeCompare(left.updatedAt))
  };
}

export async function readLongTurnMemoryDataset(
  appRoot: string,
  datasetId: string,
  storage: PlatformStorageOptions = {},
  persistence?: PlatformPersistenceService,
  accessScope?: LongTurnMemoryAccessScope,
  options: MemoryRetrievalOptions & {maxChunks?: number} = {}
): Promise<PlatformLongTurnMemoryDatasetResponse> {
  throwIfAborted(options.signal);
  const requiredScope = requireLongTurnAccessScope(accessScope ?? {}, "read dataset");
  const normalizedDatasetId = datasetId.trim();
  if (!normalizedDatasetId) {
    throw new MemoryError("datasetId is required.");
  }
  const store = await ensureStore(appRoot, storage, persistence, requiredScope);
  throwIfAborted(options.signal);
  const maxChunks = Math.max(1, Math.min(500, options.maxChunks ?? 500));
  const chunks = await filterReadableMemoryChunks(store.entries
    .map(longTurnChunkFromEntry)
    .filter((chunk): chunk is GovernedMemoryChunk => Boolean(chunk))
    .filter((chunk) => longTurnChunkMatchesScope(chunk, requiredScope))
    .filter((chunk) => chunk.datasetId === normalizedDatasetId)
    .sort((left, right) =>
      left.documentTitle.localeCompare(right.documentTitle)
      || left.documentId.localeCompare(right.documentId)
      || left.chunkIndex - right.chunkIndex
      || left.chunkId.localeCompare(right.chunkId)
    )
    .slice(0, maxChunks), options);
  return {
    ok: true,
    datasetId: normalizedDatasetId,
    ...requiredScope,
    chunks
  };
}

export async function hasLongTurnMemorySourceUri(
  appRoot: string,
  sourceUri: string,
  storage: PlatformStorageOptions = {},
  persistence?: PlatformPersistenceService,
  accessScope?: LongTurnMemoryAccessScope
): Promise<boolean> {
  const requiredScope = requireLongTurnAccessScope(accessScope ?? {}, "source media");
  const normalizedSourceUri = sourceUri.trim();
  if (!normalizedSourceUri || normalizedSourceUri.length > 260) return false;
  const store = await ensureStore(appRoot, storage, persistence, requiredScope);
  return store.entries.some((entry) => {
    const chunk = longTurnChunkFromEntry(entry);
    return Boolean(
      chunk
      && chunk.sourceUri === normalizedSourceUri
      && longTurnChunkMatchesScope(chunk, requiredScope)
    );
  });
}

export async function searchLongTurnMemory(
  appRoot: string,
  query: string,
  datasetId: string | undefined,
  limit = 10,
  storage: PlatformStorageOptions = {},
  persistence?: PlatformPersistenceService,
  vectorStore?: PlatformVectorStoreService,
  modelResources?: PlatformModelResourceRegistryService,
  accessScope?: LongTurnMemoryAccessScope,
  options: MemoryRetrievalOptions = {}
): Promise<PlatformLongTurnMemorySearchResponse> {
  throwIfAborted(options.signal);
  const requiredScope = accessScope ?? requireLongTurnAccessScope({}, "search");
  const store = await ensureStore(appRoot, storage, persistence, requiredScope);
  throwIfAborted(options.signal);
  const normalizedQuery = cleanText(query, 300);
  const collectionName = longTurnVectorCollectionName(options);
  const chunks = await filterReadableMemoryChunks(store.entries
    .map(longTurnChunkFromEntry)
    .filter((chunk): chunk is GovernedMemoryChunk => Boolean(chunk))
    .filter((chunk) => longTurnChunkMatchesScope(chunk, requiredScope))
    .filter((chunk) => !datasetId || chunk.datasetId === datasetId), options);
  const embeddingConfig = options.retrievalMode !== "keyword" && (chunks.length || !options.authorizeChunk) ? await resolveLongTurnEmbeddingEndpointConfig(
    appRoot,
    storage,
    persistence,
    modelResources,
    {},
    requiredScope,
    options.modelAccess
  ) : undefined;
  let embeddingDiagnostics = longTurnSearchEmbeddingDiagnostics(embeddingConfig);
  throwIfAborted(options.signal);
  if (vectorStore && normalizedQuery && embeddingConfig) {
    for (let attempt = 0; attempt < 2; attempt += 1) {
      throwIfAborted(options.signal);
      const embeddingResult = await embedLongTurnChunk(normalizedQuery, embeddingConfig);
      await embeddingConfig.aipConfig?.authorizeRequest?.();
      embeddingDiagnostics = longTurnSearchEmbeddingDiagnostics(embeddingResult);
      if (!embeddingResult.vector?.length) continue;
      try {
        throwIfAborted(options.signal);
        const requestedLimit = Math.max(1, Math.min(50, limit));
        const candidateLimit = Math.max(requestedLimit, Math.min(50, requestedLimit * 4));
        const vectorResults = await vectorStore.search({
          ...(collectionName ? { collectionName } : {}),
          vector: embeddingResult.vector,
          ...requiredScope,
          datasetId,
          limit: candidateLimit
        });
        // Re-ingestion can replace a chunk without changing its chunkId. Only
        // the current authorized entry may receive the vector's relevance score.
        const byMemoryId = new Map(chunks.map(chunk => [chunk.memoryId, chunk]));
        const scored = new Map<string, PlatformLongTurnMemoryChunk & { score: number }>();
        for (const result of vectorResults.results) {
          const memoryId = result.metadata?.memoryId;
          if (typeof memoryId !== "string" || !Number.isFinite(result.score)) continue;
          const chunk = byMemoryId.get(memoryId);
          if (!chunk || result.chunkId !== chunk.chunkId || result.organizationId !== chunk.organizationId
            || result.spaceId !== chunk.spaceId || result.projectId !== chunk.projectId
            || result.datasetId !== chunk.datasetId || result.documentId !== chunk.documentId
            || result.resourceId !== chunk.resourceId || result.resourceType !== chunk.resourceType
            || result.indexId !== chunk.indexId || result.text?.slice(0, LONG_TURN_ENTRY_CHARS) !== chunk.text
            || result.id !== memoryVectorRecordId(storage, chunk)) continue;
          const keywordScore = scoreLongTurnChunk(normalizedQuery, chunk);
          scored.set(memoryId, {
            ...chunk,
            score: result.score + keywordScore
          });
        }
        for (const chunk of chunks) {
          const keywordScore = scoreLongTurnChunk(normalizedQuery, chunk);
          if (keywordScore <= 0) continue;
          const existing = scored.get(chunk.memoryId);
          if (!existing || keywordScore > existing.score) {
            scored.set(chunk.memoryId, { ...chunk, score: keywordScore });
          }
        }
        const results = Array.from(scored.values())
          .sort((left, right) => right.score - left.score || left.chunkId.localeCompare(right.chunkId))
          .slice(0, requestedLimit);
        throwIfAborted(options.signal);
        return {
          ok: true,
          query: normalizedQuery,
          ...(datasetId ? { datasetId } : {}),
          ...requiredScope,
          retrieval: "vector",
          embedding: embeddingDiagnostics,
          results: await filterReadableMemoryChunks(results, options)
        };
      } catch (error) {
        if (error instanceof MemoryError || [401,403,409].includes((error as {status?: number})?.status ?? 0)) throw error;
        // Retry once, then fall back to keyword search when vector retrieval is unavailable.
      }
    }
  }
  throwIfAborted(options.signal);
  const results = chunks
    .map((chunk) => ({
      ...chunk,
      score: scoreLongTurnChunk(normalizedQuery, chunk)
    }))
    .filter((chunk) => !normalizedQuery || chunk.score > 0)
    .sort((left, right) => right.score - left.score || left.chunkId.localeCompare(right.chunkId))
    .slice(0, Math.max(1, Math.min(50, limit)));
  return {
    ok: true,
    query: normalizedQuery,
    ...(datasetId ? { datasetId } : {}),
    ...requiredScope,
    retrieval: "keyword",
    embedding: embeddingDiagnostics,
    results: await filterReadableMemoryChunks(results, options)
  };
}

function scoreLongTurnChunk(query: string, chunk: PlatformLongTurnMemoryChunk): number {
  return scoreText(query, `${chunk.title} ${chunk.text} ${chunk.tags.join(" ")} ${chunk.sourceUri ?? ""}`);
}

function shouldReplaceLongTurnEntry(
  entry: PlatformMemoryEntry,
  ingestedChunkIds: Set<string>,
  datasetId: string,
  accessScope: LongTurnMemoryAccessScope
): boolean {
  if (!entry.tags.includes(LONG_TURN_TAG) || entry.source.type !== LONG_TURN_SOURCE_TYPE) return false;
  const chunk = longTurnChunkFromEntry(entry);
  return Boolean(
    chunk &&
    ingestedChunkIds.has(chunk.chunkId) &&
    chunk.datasetId === datasetId &&
    longTurnChunkMatchesScope(chunk, accessScope) &&
    chunk.resourceId === accessScope.resourceId &&
    chunk.resourceType === accessScope.resourceType &&
    chunk.indexId === accessScope.indexId
  );
}

async function filterMemoryJobs(jobs: LongTurnMemoryIngestJobState[], options: MemoryInvocationOptions): Promise<LongTurnMemoryIngestJobState[]> {
  if (!options.authorizeJob) return jobs;
  const visible: LongTurnMemoryIngestJobState[] = [];
  for (const job of jobs) if (await options.authorizeJob(job)) visible.push(job);
  for (const job of visible) if (!await options.authorizeJob(job)) throw new MemoryError("Memory ingestion job authority changed during delivery.", 403);
  return visible;
}

/** Reauthorize persisted tool results against real current chunks; never infer authority from an old result URI. */
export async function authorizeLongTurnMemoryChunks(appRoot: string, receipts: readonly {datasetId: string; chunkId: string; documentId: string; text: string; sourceUri?: string}[],
  storage: PlatformStorageOptions, persistence: PlatformPersistenceService | undefined, scope: LongTurnMemoryAccessScope, options: MemoryRetrievalOptions): Promise<void> {
  if (!options.authorizeChunk || !options.authorize || receipts.length > 500) throw new MemoryError("Verified Memory source authority is required.", 403);
  const actualScope = requireLongTurnAccessScope(scope, "authorize retained results");
  await options.authorize();
  const store = await ensureStore(appRoot, storage, persistence, actualScope);
  const current = store.entries.map(longTurnChunkFromEntry).filter((chunk): chunk is GovernedMemoryChunk => Boolean(chunk) && longTurnChunkMatchesScope(chunk!, actualScope));
  const authorized: GovernedMemoryChunk[] = [];
  for (const receipt of receipts) {
    const actual = current.find(chunk => chunk.datasetId === receipt.datasetId && chunk.chunkId === receipt.chunkId && chunk.documentId === receipt.documentId);
    if (!actual || actual.text !== receipt.text || receipt.sourceUri !== undefined && actual.sourceUri !== receipt.sourceUri || !await options.authorizeChunk(actual))
      throw new MemoryError("The Memory result source is no longer authorized or current.", 403);
    authorized.push(actual);
  }
  await options.authorize();
  for (const chunk of authorized) if (!await options.authorizeChunk(chunk)) throw new MemoryError("The Memory result source changed during delivery.", 403);
}
