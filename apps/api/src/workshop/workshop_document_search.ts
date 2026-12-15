import type {AipModelAccessContext} from "../aip_control/aip_control.js";
import type {PlatformObjectSetAccessRequest} from "#shared/objects";
import { createHash } from "node:crypto";
import {
  DEFAULT_WORKSHOP_DOCUMENT_DATASET_ID,
  DEFAULT_WORKSHOP_DOCUMENT_INDEX_ID,
  DEFAULT_WORKSHOP_DOCUMENT_QUERY,
  WORKSHOP_RESOURCE_TYPE
} from "#shared/workshop";
import type {
  WorkshopDocumentSearchRequest,
  WorkshopDocumentSearchResponse,
  WorkshopDocumentSearchResult,
  WorkshopDocumentSearchSource
} from "#shared/workshop";
import type {
  PlatformVectorStoreRecord,
  PlatformVectorStoreSearchResult,
  PlatformVectorStoreUpsertResponse
} from "#shared/vector-store";
import {
  createAipEmbeddingProviderConfig,
  requestAipEmbedding,
  type AipCredentialActor
} from "../aip_control/aip_control.js";
import type { PlatformPersistenceService } from "../core/persistence/platform_persistence_service.js";
import type { PlatformStorageOptions } from "../core/persistence/platform_storage.js";
import type { PlatformModelResourceRegistryService } from "../platform/model-resources/platform_model_resource_registry.js";
import type { PlatformVectorStoreService } from "../platform/vector-store/platform_vector_store.js";
import { currentVectorMatches } from "../platform/vector-store/current_vector_matches.js";
import {
  projectContextFilters,
  type PlatformProjectContextFilters
} from "../platform/projects/access/project_context_filtering.js";
import type { PlatformProjectAccessOptions } from "../platform/projects/platform_project_contract.js";
import {
  platformTenantScope,
  type PlatformTenantScope
} from "../platform/tenancy/platform_tenant_scope.js";
import { platformBuiltInContent } from "../core/runtime/platform_builtin_content.js";

const WORKSHOP_DOCUMENT_SEARCH_TIMEOUT_MS = 3500;

export interface WorkshopDocumentEmbeddingInput {
  text: string;
  modelId: string;
  actor?: AipCredentialActor;
}

export interface WorkshopDocumentEmbeddingResult {
  vector: number[];
  model?: string;
  provider?: string;
  modelId?: string;
}

export interface WorkshopDocumentSearchDependencies {
  resolveModelPrincipal?: AipModelAccessContext["resolvePrincipal"];
  vectorStore?: PlatformVectorStoreService;
  modelResources?: PlatformModelResourceRegistryService;
  embedText?: (input: WorkshopDocumentEmbeddingInput) => Promise<WorkshopDocumentEmbeddingResult>;
}

export type WorkshopDocumentSearchScope = PlatformProjectContextFilters & PlatformTenantScope & PlatformProjectAccessOptions & {objectAccess?:PlatformObjectSetAccessRequest;modelAccess?:AipModelAccessContext};
type AipEmbeddingResolution = Awaited<ReturnType<typeof createAipEmbeddingProviderConfig>>;

export async function searchWorkshopDocuments(
  appRoot: string,
  request: Partial<WorkshopDocumentSearchRequest> = {},
  storage: PlatformStorageOptions = {},
  persistence?: PlatformPersistenceService,
  dependencies: WorkshopDocumentSearchDependencies = {},
  filters: WorkshopDocumentSearchScope = {}
): Promise<WorkshopDocumentSearchResponse> {
  const generatedAt = new Date().toISOString();
  const scope = projectContextFilters(filters);
  const tenant = platformTenantScope(filters);
  const query = stringValue(request.query) || DEFAULT_WORKSHOP_DOCUMENT_QUERY;
  const limit = positiveInteger(request.limit, 4, 20);
  const datasetId = stringValue(request.datasetId) || DEFAULT_WORKSHOP_DOCUMENT_DATASET_ID;
  const indexId = stringValue(request.indexId) || DEFAULT_WORKSHOP_DOCUMENT_INDEX_ID;
  const collectionName = stringValue(request.collectionName);
  const baseResponse: Omit<WorkshopDocumentSearchResponse, "retrieval" | "embedding" | "vectorStore" | "reason"> = {
    ok: true as const,
    kind: "workshop_document_search" as const,
    generatedAt,
    query,
    limit,
    results: [],
    ...(scope.projectId ? { projectId: scope.projectId } : {}),
    ...(scope.resourceId ? { resourceId: scope.resourceId } : {}),
    ...(scope.resourceType === WORKSHOP_RESOURCE_TYPE ? { resourceType: WORKSHOP_RESOURCE_TYPE } : {}),
    datasetId,
    indexId,
    ...(collectionName ? { collectionName } : {})
  };

  if (request.ensureIndex !== true) {
    throw new WorkshopDocumentSearchRequestError("workshop document search requires ensureIndex true");
  }

  if (!scope.projectId || !scope.resourceId || scope.resourceType !== WORKSHOP_RESOURCE_TYPE) {
    return {
      ...baseResponse,
      retrieval: "unavailable",
      reason: "Workshop document search requires projectId, resourceId, and resourceType runtime-workshop.",
      embedding: { status: "skipped" },
      vectorStore: { attempted: false }
    };
  }
  if (!dependencies.vectorStore) {
    return {
      ...baseResponse,
      retrieval: "unavailable",
      reason: "Workshop document search vector store is unavailable for this runtime.",
      embedding: { status: "skipped" },
      vectorStore: { attempted: false }
    };
  }
  try {
    const status = await withTimeout(
      dependencies.vectorStore.status(),
      WORKSHOP_DOCUMENT_SEARCH_TIMEOUT_MS,
      "Workshop document search vector store health check timed out."
    );
    if (!status.store.ready) {
      return {
        ...baseResponse,
        retrieval: "unavailable",
        reason: status.store.error || "Workshop document search vector store is not ready.",
        embedding: { status: "skipped" },
        vectorStore: {
          attempted: false,
          ...(status.store.error ? { error: status.store.error } : {})
        }
      };
    }
  } catch (error) {
    return {
      ...baseResponse,
      retrieval: "unavailable",
      reason: controlledErrorMessage(error),
      embedding: { status: "skipped" },
      vectorStore: {
        attempted: false,
        error: controlledErrorMessage(error)
      }
    };
  }

  const providedVector = numericVector(request.vector);
  const embeddingModelId = stringValue(request.embeddingModelId) || "runtime-default";
  const actor = credentialActor(stringValue(filters.actor));
  const principal = filters.objectAccess?.principal;
  const modelAccess = filters.modelAccess ?? (
    principal && principal.id === filters.actor && filters.actor
      && filters.objectAccess?.organizationId === tenant.organizationId
      && filters.objectAccess?.spaceId === tenant.spaceId && dependencies.resolveModelPrincipal
      ? { actorId: filters.actor, ...tenant, principal, resolvePrincipal: dependencies.resolveModelPrincipal }
      : undefined
  );
  let embeddingResolution: AipEmbeddingResolution | null = null;
  const embedText = async (text: string): Promise<WorkshopDocumentEmbeddingResult> => {
    if (dependencies.embedText) {
      return normalizeEmbeddingResult(await dependencies.embedText({ text, modelId: embeddingModelId, actor }));
    }
    if (!embeddingResolution) {
      embeddingResolution = await createAipEmbeddingProviderConfig({
        appRoot,
        storage,
        persistence,
        modelResources: dependencies.modelResources,
        modelId: embeddingModelId,
        actor,
        tenant,
        modelAccess,
        enforceAccess: true
      });
    }
    const vector = await requestEmbeddingWithTimeout(embeddingResolution.config, text);
    return normalizeEmbeddingResult({
      vector,
      model: embeddingResolution.config.model,
      provider: embeddingResolution.config.provider,
      modelId: embeddingResolution.selectedModel?.id ?? embeddingResolution.requestedModelId
    });
  };

  let vector = providedVector;
  let embedding: WorkshopDocumentSearchResponse["embedding"] = providedVector.length
    ? { status: "provided", dim: providedVector.length }
    : { status: "skipped" };
  if (!vector.length) {
    try {
      const embedded = await embedText(query);
      vector = embedded.vector;
      embedding = {
        status: "embedded",
        model: embedded.model,
        provider: embedded.provider,
        modelId: embedded.modelId ?? embeddingModelId,
        dim: vector.length
      };
    } catch (error) {
      return {
        ...baseResponse,
        retrieval: "unavailable",
        reason: controlledErrorMessage(error),
        embedding: {
          status: "failed",
          error: controlledErrorMessage(error)
        },
        vectorStore: { attempted: false }
      };
    }
  }

  let indexed: Awaited<ReturnType<typeof ensureWorkshopDocumentSearchIndex>>;
  try {
    indexed = await ensureWorkshopDocumentSearchIndex({
      vectorStore: dependencies.vectorStore,
      embedText,
      tenant,
      scope,
      datasetId,
      indexId,
      collectionName
    });
  } catch (error) {
    return {
      ...baseResponse,
      retrieval: "unavailable",
      reason: controlledErrorMessage(error),
      embedding,
      vectorStore: {
        attempted: true,
        indexed: false,
        error: controlledErrorMessage(error)
      }
    };
  }

  try {
    const response = await withTimeout(dependencies.vectorStore.search({
      vector,
      organizationId: tenant.organizationId,
      spaceId: tenant.spaceId,
      projectId: scope.projectId,
      resourceId: scope.resourceId,
      resourceType: WORKSHOP_RESOURCE_TYPE,
      indexId,
      datasetId,
      limit,
      ...(collectionName ? { collectionName } : {})
    }), WORKSHOP_DOCUMENT_SEARCH_TIMEOUT_MS, "Workshop document search vector backend timed out.");
    const matches = currentVectorMatches(indexed.records, response.results).slice(0, limit);
    return {
      ...baseResponse,
      retrieval: "vector",
      collectionName: response.collectionName,
      results: matches.map(vectorResultToWorkshopResult),
      ...(matches.length ? {} : { reason: "Vector backend returned no matching document chunks." }),
      embedding,
      vectorStore: {
        attempted: true,
        indexed: true,
        upserted: indexed.upserted,
        dimension: indexed.dimension
      }
    };
  } catch (error) {
    return {
      ...baseResponse,
      retrieval: "unavailable",
      reason: controlledErrorMessage(error),
      embedding,
      vectorStore: {
        attempted: true,
        indexed: true,
        upserted: indexed.upserted,
        dimension: indexed.dimension,
        error: controlledErrorMessage(error)
      }
    };
  }
}

async function ensureWorkshopDocumentSearchIndex({
  vectorStore,
  embedText,
  tenant,
  scope,
  datasetId,
  indexId,
  collectionName
}: {
  vectorStore: PlatformVectorStoreService;
  embedText: (text: string) => Promise<WorkshopDocumentEmbeddingResult>;
  tenant: Required<PlatformTenantScope>;
  scope: PlatformProjectContextFilters;
  datasetId: string;
  indexId: string;
  collectionName: string;
}): Promise<PlatformVectorStoreUpsertResponse & { records: PlatformVectorStoreRecord[] }> {
  const workshop = platformBuiltInContent().workshop;
  if (!workshop) throw new Error("No built-in Workshop document collection is configured.");
  const sourceById = new Map(workshop.documentSources.map((source) => [source.id, source]));
  const embeddedChunks = await Promise.all(workshop.documentChunks.map(async (chunk) => ({
    chunk,
    embedding: await embedText(`${chunk.heading}\n\n${chunk.text}`)
  })));
  const dimension = embeddedChunks[0]?.embedding.vector.length ?? 0;
  if (!dimension) {
    throw new Error("Workshop document search project chunks produced no embedding vectors.");
  }
  if (embeddedChunks.some(({ embedding }) => embedding.vector.length !== dimension)) {
    throw new Error("Workshop document search project chunk embeddings have inconsistent dimensions.");
  }
  const records: PlatformVectorStoreRecord[] = embeddedChunks.map(({ chunk, embedding }) => {
    const source = sourceById.get(chunk.sourceId);
    if (!source) {
      throw new Error(`Workshop document search source ${chunk.sourceId} was not found in the demo project.`);
    }
    return {
      id: scopedVectorRecordId(tenant, scope, datasetId, indexId, chunk.id),
      vector: embedding.vector,
      organizationId: tenant.organizationId,
      spaceId: tenant.spaceId,
      projectId: scope.projectId!,
      resourceId: scope.resourceId,
      resourceType: WORKSHOP_RESOURCE_TYPE,
      indexId,
      datasetId,
      documentId: source.id,
      chunkId: chunk.id,
      text: chunk.text,
      metadata: {
        sourceId: source.id,
        sourceTitle: source.title,
        fileName: source.fileName,
        pdfUrl: source.pdfUrl,
        sourceUrl: source.sourceUrl,
        pageCount: source.pageCount,
        pageNumber: chunk.pageNumber,
        chunkNumber: chunk.chunkNumber,
        heading: chunk.heading,
        highlights: chunk.highlights,
        embeddingPreview: embedding.vector.slice(0, 6),
        source
      }
    };
  });
  const indexed = await withTimeout(vectorStore.upsert({
    records,
    dimension,
    ...(collectionName ? { collectionName } : {})
  }), WORKSHOP_DOCUMENT_SEARCH_TIMEOUT_MS, "Workshop document search vector indexing timed out.");
  return { ...indexed, records };
}

async function requestEmbeddingWithTimeout(
  config: Parameters<typeof requestAipEmbedding>[0],
  query: string
): Promise<number[]> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new Error("Workshop document search embedding timed out.")), WORKSHOP_DOCUMENT_SEARCH_TIMEOUT_MS);
  try {
    return await requestAipEmbedding(config, query, { signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

function normalizeEmbeddingResult(result: WorkshopDocumentEmbeddingResult): WorkshopDocumentEmbeddingResult {
  const vector = numericVector(result.vector);
  if (!vector.length) {
    throw new Error("Workshop document search embedding returned an empty or invalid vector.");
  }
  return {
    ...result,
    vector
  };
}

function scopedVectorRecordId(
  tenant: Required<PlatformTenantScope>,
  scope: PlatformProjectContextFilters,
  datasetId: string,
  indexId: string,
  chunkId: string
): string {
  const hash = createHash("sha256")
    .update([
      tenant.organizationId,
      tenant.spaceId,
      scope.projectId,
      scope.resourceId,
      WORKSHOP_RESOURCE_TYPE,
      datasetId,
      indexId,
      chunkId
    ].join(":"))
    .digest("hex")
    .slice(0, 40);
  return `workshop_doc_${hash}`;
}

class WorkshopDocumentSearchRequestError extends Error {
  readonly status = 400;
}

function withTimeout<T>(promise: Promise<T>, timeoutMs: number, message: string): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(message)), timeoutMs);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        clearTimeout(timer);
        reject(error);
      }
    );
  });
}

function vectorResultToWorkshopResult(result: PlatformVectorStoreSearchResult): WorkshopDocumentSearchResult {
  const metadata = result.metadata ?? {};
  const heading = firstString(metadata.heading, metadata.title, metadata.name, result.chunkId, result.documentId, result.id) || "Document chunk";
  const source = sourceFromVectorResult(result, metadata);
  return {
    id: result.chunkId || result.id,
    sourceId: source.id,
    ...(numberValue(metadata.chunkNumber) !== undefined ? { chunkNumber: numberValue(metadata.chunkNumber) } : {}),
    pageNumber: Math.max(1, numberValue(metadata.pageNumber) ?? numberValue(metadata.page) ?? 1),
    heading,
    text: result.text || firstString(metadata.text, metadata.textPreview, metadata.extractedText) || "",
    highlights: stringArray(metadata.highlights),
    score: Number.isFinite(result.score) ? Number(result.score.toFixed(3)) : 0,
    source,
    metadata
  };
}

function sourceFromVectorResult(
  result: PlatformVectorStoreSearchResult,
  metadata: Record<string, unknown>
): WorkshopDocumentSearchSource {
  const sourceRecord = isRecord(metadata.source) ? metadata.source : {};
  const sourceId = firstString(sourceRecord.id, metadata.sourceId, result.documentId, result.datasetId, "workshop-document-source")!;
  return {
    id: sourceId,
    title: firstString(sourceRecord.title, metadata.sourceTitle, metadata.documentTitle, result.documentId, sourceId) ?? sourceId,
    fileName: firstString(sourceRecord.fileName, metadata.fileName, metadata.primaryContentFile, result.documentId, sourceId) ?? sourceId,
    ...(firstString(sourceRecord.pdfUrl, metadata.pdfUrl, metadata.mediaReference) ? { pdfUrl: firstString(sourceRecord.pdfUrl, metadata.pdfUrl, metadata.mediaReference) } : {}),
    ...(firstString(sourceRecord.sourceUrl, metadata.sourceUrl, metadata.contentUrl) ? { sourceUrl: firstString(sourceRecord.sourceUrl, metadata.sourceUrl, metadata.contentUrl) } : {}),
    ...(numberValue(sourceRecord.pageCount) !== undefined || numberValue(metadata.pageCount) !== undefined
      ? { pageCount: Math.max(1, numberValue(sourceRecord.pageCount) ?? numberValue(metadata.pageCount) ?? 1) }
      : {})
  };
}

function stringValue(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function positiveInteger(value: unknown, fallback: number, max: number): number {
  const parsed = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(parsed) || parsed <= 0) return fallback;
  return Math.max(1, Math.min(max, Math.round(parsed)));
}

function numberValue(value: unknown): number | undefined {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value !== "string" || !value.trim()) return undefined;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : undefined;
}

function numericVector(value: unknown): number[] {
  return Array.isArray(value) && value.every((item) => typeof item === "number" && Number.isFinite(item))
    ? value
    : [];
}

function stringArray(value: unknown): string[] {
  return Array.isArray(value)
    ? value.map((item) => stringValue(item)).filter(Boolean)
    : [];
}

function firstString(...values: unknown[]): string | undefined {
  for (const value of values) {
    const text = stringValue(value);
    if (text) return text;
  }
  return undefined;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function credentialActor(actor: string): AipCredentialActor | undefined {
  return actor ? { userId: actor, username: actor } : undefined;
}

function controlledErrorMessage(error: unknown): string {
  const publicMessage = error && typeof error === "object" && "publicMessage" in error
    ? (error as { publicMessage?: unknown }).publicMessage
    : undefined;
  if (typeof publicMessage === "string" && publicMessage.trim()) return publicMessage;
  return error instanceof Error ? error.message : String(error);
}
