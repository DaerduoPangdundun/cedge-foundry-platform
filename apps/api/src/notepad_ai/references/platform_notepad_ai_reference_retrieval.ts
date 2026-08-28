import { createHash } from "node:crypto";
import { RUNTIME_NOTEPAD_RESOURCE_TYPE } from "#shared/notepad";
import type { NotepadAiEvidence, NotepadAiRequest } from "#shared/notepad-ai";
import type { PlatformVectorStoreRecord } from "#shared/vector-store";
import {
  createAipEmbeddingProviderConfig,
  requestAipEmbedding
} from "../../aip_control/aip_control.js";
import type { PlatformPersistenceService } from "../../core/persistence/platform_persistence_service.js";
import type { PlatformStorageOptions } from "../../core/persistence/platform_storage.js";
import type {
  PlatformProjectAccessOptions,
  PlatformProjectService
} from "../../platform/projects/platform_project_contract.js";
import type { PlatformVectorStoreService } from "../../platform/vector-store/platform_vector_store.js";
import { mapWithConcurrency } from "../../core/limits/platform_concurrency.js";

const NOTEPAD_REFERENCE_COLLECTION = "platform_notepad_references";
const NOTEPAD_REFERENCE_UPLOAD_RESOURCE_TYPE = "upload-files";
const MAX_REFERENCE_RESOURCES = 100;
const MAX_REFERENCE_CHUNKS = 80;
const REFERENCE_CHUNK_CHARACTERS = 1_200;
const REFERENCE_CHUNK_OVERLAP = 160;
export const PLATFORM_NOTEPAD_REFERENCE_FANOUT_CONCURRENCY = 4;

export interface PlatformNotepadAiReferenceRetrievalResult {
  evidence: NotepadAiEvidence[];
  modelId?: string;
  provider?: string;
  indexedChunks: number;
  reusedChunks: number;
}

export interface PlatformNotepadAiReferenceRetrievalPort {
  retrieve(request: NotepadAiRequest): Promise<PlatformNotepadAiReferenceRetrievalResult>;
}

export interface PlatformNotepadAiReferenceRetrievalOptions {
  appRoot: string;
  access: PlatformProjectAccessOptions;
  organizationId: string;
  spaceId: string;
  projects: PlatformProjectService;
  vectorStore: PlatformVectorStoreService;
  persistence?: PlatformPersistenceService;
  storage?: PlatformStorageOptions;
  embedText?: (text: string) => Promise<{
    vector: number[];
    modelId?: string;
    provider?: string;
  }>;
}

interface ReferenceChunk {
  resourceId: string;
  title: string;
  chunkId: string;
  text: string;
}

export function createPlatformNotepadAiReferenceRetrieval(
  options: PlatformNotepadAiReferenceRetrievalOptions
): PlatformNotepadAiReferenceRetrievalPort {
  return {
    async retrieve(request) {
      const page = await options.projects.listResources(request.projectId, {
        ...options.access,
        limit: MAX_REFERENCE_RESOURCES
      });
      const referencedIds = new Set((request.referencedResources ?? []).map((resource) => resource.resourceId));
      const resources = page.items.filter((resource) => resource.resourceId !== request.documentId
        && (resource.resourceType === RUNTIME_NOTEPAD_RESOURCE_TYPE
          || (resource.resourceType === NOTEPAD_REFERENCE_UPLOAD_RESOURCE_TYPE
            && resource.metadata?.notepadAiReference === true))
        && (resource.status === "draft" || resource.status === "active")
        && (!referencedIds.size || referencedIds.has(resource.resourceId))
        && typeof resource.metadata?.plainText === "string"
        && resource.metadata.plainText.trim());
      const chunks: ReferenceChunk[] = [];
      for (const resource of resources) {
        if (chunks.length >= MAX_REFERENCE_CHUNKS) break;
        await options.projects.authorizeResource?.(
          request.projectId,
          resource.resourceId,
          "read",
          options.access
        );
        const text = String(resource.metadata?.plainText ?? "");
        chunks.push(...chunkReferenceText(resource.resourceId, resource.name, text)
          .slice(0, MAX_REFERENCE_CHUNKS - chunks.length));
      }
      if (!chunks.length) return { evidence: [], indexedChunks: 0, reusedChunks: 0 };

      let resolvedModelId: string | undefined;
      let resolvedProvider: string | undefined;
      let embeddingConfigPromise: ReturnType<typeof createAipEmbeddingProviderConfig> | undefined;
      const embed = async (text: string): Promise<number[]> => {
        if (options.embedText) {
          const result = await options.embedText(text);
          resolvedModelId = result.modelId ?? resolvedModelId;
          resolvedProvider = result.provider ?? resolvedProvider;
          return validVector(result.vector);
        }
        const embeddingConfig = await (embeddingConfigPromise ??= createAipEmbeddingProviderConfig({
          appRoot: options.appRoot,
          // Knowledge indexing is a platform-managed Notepad capability. The
          // request actor still governs project-resource authorization through
          // `access`, while the embedding model and credential resolve only
          // from the governed platform default.
          persistence: options.persistence,
          storage: options.storage,
          tenant: {
            organizationId: options.organizationId,
            spaceId: options.spaceId
          }
        }));
        resolvedModelId = embeddingConfig.selectedModel?.id ?? embeddingConfig.requestedModelId;
        resolvedProvider = embeddingConfig.config.provider;
        return validVector(await requestAipEmbedding(embeddingConfig.config, text));
      };

      const query = [request.instruction, request.selection.selectedText, request.nearbyText]
        .filter((value): value is string => typeof value === "string" && Boolean(value.trim()))
        .join("\n\n")
        .slice(0, 12_000);
      const queryVector = await embed(query);
      const dimension = queryVector.length;
      const indexId = `notepad-reference:${resolvedModelId ?? "runtime-default"}`;
      const datasetId = `notepad-references:${request.projectId}`;
      const recordScope = {
        collectionName: NOTEPAD_REFERENCE_COLLECTION,
        organizationId: options.organizationId,
        spaceId: options.spaceId,
        projectId: request.projectId,
        resourceType: RUNTIME_NOTEPAD_RESOURCE_TYPE,
        indexId,
        datasetId
      };
      const currentChunks = chunks.map((chunk) => ({
        chunk,
        id: referenceVectorId(options, request.projectId, indexId, chunk)
      }));
      const storedRecords = options.vectorStore.listRecordMetadata
        ? await options.vectorStore.listRecordMetadata(recordScope)
        : [];
      const currentIds = new Set(currentChunks.map(({ id }) => id));
      const selectedResourceIds = new Set(chunks.map((chunk) => chunk.resourceId));
      const staleRecords = storedRecords.filter((record) => record.documentId
        && selectedResourceIds.has(record.documentId)
        && !currentIds.has(record.id));
      if (staleRecords.length) {
        if (!options.vectorStore.delete) throw new Error("Notepad reference index cannot remove stale document chunks");
        const staleChunksByDocument = new Map<string, Set<string>>();
        for (const record of staleRecords) {
          if (!record.documentId || !record.chunkId) continue;
          const chunkIds = staleChunksByDocument.get(record.documentId) ?? new Set<string>();
          chunkIds.add(record.chunkId);
          staleChunksByDocument.set(record.documentId, chunkIds);
        }
        await mapWithConcurrency(
          Array.from(staleChunksByDocument),
          PLATFORM_NOTEPAD_REFERENCE_FANOUT_CONCURRENCY,
          ([documentId, chunkIds]) => options.vectorStore.delete!({
            ...recordScope,
            documentId,
            chunkIds: Array.from(chunkIds)
          })
        );
      }
      const reusableIds = new Set(storedRecords
        .filter((record) => !staleRecords.includes(record))
        .map((record) => record.id));
      const missingChunks = currentChunks.filter(({ id }) => !reusableIds.has(id));
      const embeddedChunks = await mapWithConcurrency(
        missingChunks,
        PLATFORM_NOTEPAD_REFERENCE_FANOUT_CONCURRENCY,
        async ({ chunk, id }) => ({
          chunk,
          id,
          vector: await embed(`${chunk.title}\n\n${chunk.text}`)
        })
      );
      if (embeddedChunks.some(({ vector }) => vector.length !== dimension)) {
        throw new Error("Notepad reference embeddings have inconsistent dimensions");
      }
      const records: PlatformVectorStoreRecord[] = embeddedChunks.map(({ chunk, id, vector }) => ({
        id,
        vector,
        organizationId: options.organizationId,
        spaceId: options.spaceId,
        projectId: request.projectId,
        resourceId: chunk.resourceId,
        resourceType: RUNTIME_NOTEPAD_RESOURCE_TYPE,
        indexId,
        datasetId,
        documentId: chunk.resourceId,
        chunkId: chunk.chunkId,
        text: chunk.text,
        metadata: { sourceTitle: chunk.title }
      }));
      if (records.length) {
        await options.vectorStore.upsert({
          collectionName: NOTEPAD_REFERENCE_COLLECTION,
          dimension,
          records
        });
      }
      const search = await options.vectorStore.search({
        ...recordScope,
        vector: queryVector,
        resourceIds: Array.from(selectedResourceIds),
        limit: 6
      });
      const evidence: NotepadAiEvidence[] = [];
      const representedResources = new Set<string>();
      for (const result of search.results) {
        if (result.resourceId === request.documentId || typeof result.text !== "string") continue;
        const resourceId = result.resourceId ?? "unknown";
        if (!selectedResourceIds.has(resourceId)) continue;
        if (representedResources.has(resourceId)) continue;
        representedResources.add(resourceId);
        evidence.push({
          evidenceId: `notepad-reference-${evidence.length + 1}`,
          sourceType: "platformResource",
          title: typeof result.metadata?.sourceTitle === "string"
            ? result.metadata.sourceTitle
            : resourceId === "unknown" ? "Project document" : resourceId,
          sourceRef: `project://${request.projectId}/resources/${resourceId}#${result.chunkId ?? result.id}`,
          excerpt: result.text.slice(0, REFERENCE_CHUNK_CHARACTERS)
        });
        if (evidence.length >= 4) break;
      }
      return {
        evidence,
        ...(resolvedModelId ? { modelId: resolvedModelId } : {}),
        ...(resolvedProvider ? { provider: resolvedProvider } : {}),
        indexedChunks: records.length,
        reusedChunks: currentChunks.length - missingChunks.length
      };
    }
  };
}

function chunkReferenceText(resourceId: string, title: string, source: string): ReferenceChunk[] {
  const text = source.replace(/\r\n?/gu, "\n").trim();
  const chunks: ReferenceChunk[] = [];
  let offset = 0;
  let index = 0;
  while (offset < text.length && chunks.length < MAX_REFERENCE_CHUNKS) {
    let end = Math.min(text.length, offset + REFERENCE_CHUNK_CHARACTERS);
    if (end < text.length) {
      const paragraphEnd = text.lastIndexOf("\n", end);
      if (paragraphEnd > offset + Math.floor(REFERENCE_CHUNK_CHARACTERS / 2)) end = paragraphEnd;
    }
    const chunkText = text.slice(offset, end).trim();
    if (chunkText) chunks.push({ resourceId, title, chunkId: `chunk-${index + 1}`, text: chunkText });
    if (end >= text.length) break;
    offset = Math.max(offset + 1, end - REFERENCE_CHUNK_OVERLAP);
    index += 1;
  }
  return chunks;
}

function validVector(value: number[]): number[] {
  if (!Array.isArray(value) || !value.length || value.some((item) => !Number.isFinite(item))) {
    throw new Error("Notepad reference embedding returned an invalid vector");
  }
  return value;
}

function referenceVectorId(
  options: Pick<PlatformNotepadAiReferenceRetrievalOptions, "organizationId" | "spaceId">,
  projectId: string,
  indexId: string,
  chunk: ReferenceChunk
): string {
  return createHash("sha256")
    .update([options.organizationId, options.spaceId, projectId, indexId, chunk.resourceId, chunk.chunkId, chunk.text].join("\u0000"))
    .digest("hex");
}
