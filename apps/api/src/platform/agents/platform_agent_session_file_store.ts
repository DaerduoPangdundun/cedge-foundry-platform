import { createHash, randomUUID } from "node:crypto";
import type {
  PlatformAgentSessionFileRecord,
  PlatformAgentSessionFileUploadInput,
  PlatformAgentSessionFilesListRequest,
  PlatformAgentSessionFilesResponse,
  PlatformAgentSessionFileUploadRequest,
  PlatformAgentSessionIngestJobSummary,
  PlatformAgentSessionRecord
} from "#shared/agents";
import type {
  PlatformLongTurnMemoryAccessScope,
  PlatformLongTurnMemoryDocumentInput,
  PlatformLongTurnMemoryIngestJobRecord
} from "#shared/memory";
import type { PlatformMemoryService } from "../../core/runtime/platform_runtime_services.js";
import type { PlatformBlobStore } from "../../core/persistence/platform_blob_store.js";
import type { PlatformPersistenceService } from "../../core/persistence/platform_persistence_service.js";
import type { PlatformTenantScope } from "../tenancy/platform_tenant_scope.js";
import { requireAgentTenantScope as platformTenantScope } from "./platform_agent_tenant_scope.js";
import { projectContextMatches } from "../projects/project_context_filtering.js";
import type {
  PlatformAgentProjectResourceFilters,
  PlatformAgentSessionFileTextExtraction,
  PlatformAgentSessionFileTextExtractor
} from "./platform_agent_contract.js";
import {
  PlatformAgentError,
  stringValue
} from "./platform_agent_model.js";
import type { PlatformAgentRuntimeSessionFileRecord } from "./platform_agent_persistence.js";
import { platformAgentSessionMemoryDatasetId } from "./platform_agent_session_store.js";

const AGENT_SESSION_MAX_FILES_PER_UPLOAD = 10;
const AGENT_SESSION_MAX_FILES = 100;
const AGENT_SESSION_DEFAULT_MAX_FILE_BYTES = 5 * 1024 * 1024;
const AGENT_SESSION_DEFAULT_MAX_EXTRACTION_BYTES = 512_000;

interface NormalizedSessionFile {
  fileId: string;
  fileName: string;
  mimeType?: string;
  sizeBytes: number;
  sha256: string;
  content: Buffer;
  metadata?: Record<string, unknown>;
}

interface SessionFileDocument {
  file: NormalizedSessionFile;
  document: PlatformLongTurnMemoryDocumentInput;
  textChars: number;
  textPreview: string;
  extraction?: PlatformAgentSessionFileTextExtraction;
}

export interface PlatformAgentSessionFileReadRequest extends PlatformAgentSessionFilesListRequest {
  fileId?: string;
  fileName?: string;
}

interface StoredSessionFileRecord extends PlatformAgentRuntimeSessionFileRecord {
  contentBase64?: string;
  storage?: {
    kind: "session-record-base64" | "blob";
  };
}

export interface PlatformAgentSessionFileContentRecord extends PlatformAgentSessionFileRecord {
  content: Buffer;
  textPreview?: string;
  extraction?: PlatformAgentSessionFileTextExtraction;
}

export interface PlatformAgentSessionFileBufferUploadInput
  extends Omit<PlatformAgentSessionFileUploadInput, "contentBase64" | "text"> {
  content: Buffer;
}

export interface PlatformAgentSessionFileStoreUploadRequest
  extends Omit<PlatformAgentSessionFileUploadRequest, "files"> {
  files: Array<PlatformAgentSessionFileUploadInput | PlatformAgentSessionFileBufferUploadInput>;
}

export interface PlatformAgentSessionFileStore {
  uploadSessionFiles(
    session: PlatformAgentSessionRecord,
    request: PlatformAgentSessionFileStoreUploadRequest,
    memory?: PlatformMemoryService
  ): Promise<PlatformAgentSessionFilesResponse>;
  listSessionFiles(
    session: PlatformAgentSessionRecord,
    request: PlatformAgentSessionFilesListRequest
  ): Promise<PlatformAgentSessionFilesResponse>;
  readSessionFile(
    session: PlatformAgentSessionRecord,
    request: PlatformAgentSessionFileReadRequest
  ): Promise<PlatformAgentSessionFileContentRecord>;
  deleteSessionFiles(
    session: PlatformAgentSessionRecord,
    request: PlatformAgentSessionFilesListRequest
  ): Promise<PlatformAgentSessionFilesResponse>;
}

export interface PlatformAgentSessionFileStoreOptions {
  area: string;
  namespace: string;
  persistence?: PlatformPersistenceService;
  blobStore?: PlatformBlobStore;
  textExtractor?: PlatformAgentSessionFileTextExtractor;
  now?: () => Date;
}

export function platformAgentSessionIngestJobSummary(
  job: PlatformLongTurnMemoryIngestJobRecord
): PlatformAgentSessionIngestJobSummary {
  return {
    jobId: job.jobId,
    datasetId: job.datasetId,
    status: job.status,
    requestedDocuments: job.requestedDocuments,
    completedDocuments: job.completedDocuments,
    chunks: job.chunks,
    embedded: job.embedded,
    failedEmbeddings: job.failedEmbeddings,
    ...(job.error ? { error: job.error } : {}),
    ...(job.vectorStore ? { vectorStore: job.vectorStore } : {}),
    createdAt: job.createdAt,
    updatedAt: job.updatedAt
  };
}

export function createPlatformAgentSessionFileStore(
  options: PlatformAgentSessionFileStoreOptions
): PlatformAgentSessionFileStore {
  const fallback = new Map<string, StoredSessionFileRecord>();

  function nowDate(): Date {
    return options.now?.() ?? new Date();
  }

  function nowIso(date = nowDate()): string {
    return date.toISOString();
  }

  function fallbackKey(tenant: PlatformTenantScope, agentId: string, sessionId: string, fileId: string): string {
    const scoped = platformTenantScope(tenant);
    return `${scoped.organizationId}\0${scoped.spaceId}\0${agentId}\0${sessionId}\0${fileId}`;
  }

  function requireDurableFilePersistence(): void {
    if (!options.persistence) return;
    if (!options.persistence.agents?.upsertAgentRuntimeSessionFiles ||
        !options.persistence.agents.listAgentRuntimeSessionFiles) {
      throw new PlatformAgentError("dedicated Agent session file persistence is required", 503);
    }
  }

  function requireDurableFileStorage(): void {
    requireDurableFilePersistence();
    if (options.persistence && !options.blobStore) {
      throw new PlatformAgentError("Agent session blob storage is required", 503);
    }
  }

  async function saveFiles(
    session: PlatformAgentSessionRecord,
    files: StoredSessionFileRecord[],
    actor: string,
    eventType = "agents.agent.session.files_uploaded"
  ): Promise<void> {
    if (options.persistence) {
      requireDurableFilePersistence();
      const tenant = platformTenantScope(session);
      await options.persistence.writeBatch([{
        ...tenant,
        kind: "agent-runtime-session-files.upsert",
        namespace: options.namespace,
        files
      }, {
        kind: "event.append",
        event: {
          namespace: options.namespace,
          area: options.area,
          ...tenant,
          eventType,
          recordId: session.sessionId,
          payload: {
          agentId: session.agentId,
          sessionId: session.sessionId,
          projectId: session.projectId,
          resourceId: session.resourceId,
          resourceType: session.resourceType,
          actor,
          fileIds: files.map((file) => file.fileId),
          fileCount: files.length
          }
        }
      }]);
    } else {
      for (const file of files) {
        fallback.set(fallbackKey(file, file.agentId, file.sessionId, file.fileId), file);
      }
    }
  }

  async function listFiles(
    session: PlatformAgentSessionRecord,
    filters: PlatformAgentProjectResourceFilters = {}
  ): Promise<StoredSessionFileRecord[]> {
    const tenant = platformTenantScope(session);
    if (options.persistence) requireDurableFilePersistence();
    const persisted = options.persistence
      ? await options.persistence.agents!.listAgentRuntimeSessionFiles!(
          options.namespace,
          session.agentId,
          session.sessionId,
          { ...filters, ...tenant }
        )
      : Array.from(fallback.values()).filter((file) =>
          file.agentId === session.agentId &&
          file.sessionId === session.sessionId &&
          platformTenantScope(file).organizationId === tenant.organizationId &&
          platformTenantScope(file).spaceId === tenant.spaceId
        );
    return persisted
      .filter((file) => projectContextMatches(file, filters))
      .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt) || right.fileId.localeCompare(left.fileId));
  }

  function response(
    session: PlatformAgentSessionRecord,
    files: StoredSessionFileRecord[],
    job?: PlatformAgentSessionIngestJobSummary
  ): PlatformAgentSessionFilesResponse {
    const publicFiles = files.map(publicSessionFileRecord);
    return {
      ok: true,
      kind: "agent_session_files",
      generatedAt: nowIso(),
      agentId: session.agentId,
      sessionId: session.sessionId,
      projectId: session.projectId,
      resourceId: session.resourceId,
      resourceType: session.resourceType,
      projectBinding: session.projectBinding,
      session,
      files: publicFiles,
      total: publicFiles.length,
      queued: publicFiles.filter((file) => file.status === "queued").length,
      skipped: publicFiles.filter((file) => file.status === "skipped").length,
      ...(job ? { job } : {})
    };
  }

  return {
    uploadSessionFiles: async (session, request, memory) => {
      if (session.status !== "active") {
        throw new PlatformAgentError(`agent session is ${session.status}`, 410);
      }
      const actor = stringValue(request.actor, session.updatedBy);
      const uploadedAt = nowIso();
      const files = normalizeUploadedSessionFiles(request.files, actor, uploadedAt);
      const existingFiles = await listFiles(session, request);
      const activeFileCount = existingFiles.filter((file) => file.status !== "deleted").length;
      if (activeFileCount + files.length > AGENT_SESSION_MAX_FILES) {
        throw new PlatformAgentError(
          `agent session accepts at most ${AGENT_SESSION_MAX_FILES} files`,
          413
        );
      }
      const documents: SessionFileDocument[] = [];
      const skipped: Array<{ file: NormalizedSessionFile; reason: string }> = [];
      for (const file of files) {
        const prepared = await sessionFileDocument(session, file, options.textExtractor);
        if (prepared.document) {
          documents.push({
            file,
            document: prepared.document,
            textPreview: prepared.textPreview ?? prepared.document.text,
            textChars: prepared.textChars ?? prepared.document.text.length
          });
        } else {
          skipped.push({ file, reason: prepared.skippedReason ?? "unsupported_or_empty" });
        }
      }
      if (documents.length && !memory?.startLongTurnIngestJob) {
        throw new PlatformAgentError("agent session file ingest requires memory service", 503);
      }
      const memoryDatasetId = platformAgentSessionMemoryDatasetId(session);
      const jobResponse = documents.length
        ? await memory!.startLongTurnIngestJob({
            idempotencyKey: sessionFileIngestIdempotencyKey(session, files),
            datasetId: memoryDatasetId,
            title: `Agent session knowledge ${session.sessionId}`,
            ...(session.vectorCollectionName ? {
              collectionName: session.vectorCollectionName,
              vectorNamespace: session.vectorCollectionName
            } : {}),
            ...platformTenantScope(session),
            projectId: session.projectId,
            resourceId: session.knowledgeResourceId,
            resourceType: session.knowledgeResourceType,
            indexId: session.indexId,
            scope: "project",
            documents: documents.map((item) => item.document),
            ...(optionalBoundedInteger(request.chunkChars, 256, 24_000) !== undefined
              ? { chunkChars: optionalBoundedInteger(request.chunkChars, 256, 24_000) }
              : {}),
            ...(optionalBoundedInteger(request.overlapChars, 0, 4_000) !== undefined
              ? { overlapChars: optionalBoundedInteger(request.overlapChars, 0, 4_000) }
              : {}),
            ...(optionalBoundedInteger(request.maxChunksPerRun, 1, 10_000) !== undefined
              ? { maxChunksPerRun: optionalBoundedInteger(request.maxChunksPerRun, 1, 10_000) }
              : {}),
            embed: request.embed !== false
          })
        : undefined;
      let job = jobResponse
        ? platformAgentSessionIngestJobSummary(jobResponse.job)
        : undefined;
      const documentByFileId = new Map(documents.map((item) => [item.file.fileId, item]));
      const skippedByFileId = new Map(skipped.map((item) => [item.file.fileId, item.reason]));
      const tenant = platformTenantScope(session);
      requireDurableFileStorage();
      const blobByFileId = new Map<string, string>();
      if (options.persistence) {
        const blobs = await Promise.all(files.map(async (file) => ({
          fileId: file.fileId,
          blob: await options.blobStore!.write({
            collection: "agent-session-files",
            content: file.content,
            fileName: file.fileName,
            ...(file.mimeType ? { mediaType: file.mimeType } : {}),
            metadata: {
              organizationId: tenant.organizationId,
              spaceId: tenant.spaceId,
              projectId: session.projectId,
              resourceId: session.resourceId,
              resourceType: session.resourceType,
              agentId: session.agentId,
              sessionId: session.sessionId,
              fileId: file.fileId
            }
          })
        })));
        for (const item of blobs) blobByFileId.set(item.fileId, item.blob.blobRef);
      }
      const records = files.map((file): StoredSessionFileRecord => {
        const document = documentByFileId.get(file.fileId);
        const skippedReason = skippedByFileId.get(file.fileId);
        const contentBlobRef = blobByFileId.get(file.fileId);
        return {
          sessionId: session.sessionId,
          agentId: session.agentId,
          fileId: file.fileId,
          fileName: file.fileName,
          ...(file.mimeType ? { mimeType: file.mimeType } : {}),
          sizeBytes: file.sizeBytes,
          sha256: file.sha256,
          status: document ? "queued" : "skipped",
          createdAt: uploadedAt,
          updatedAt: uploadedAt,
          createdBy: actor,
          updatedBy: actor,
          projectId: session.projectId,
          resourceId: session.resourceId,
          resourceType: session.resourceType,
          projectBinding: session.projectBinding,
          organizationId: tenant.organizationId,
          spaceId: tenant.spaceId,
          datasetId: memoryDatasetId,
          ...(contentBlobRef
            ? { contentBlobRef, storage: { kind: "blob" as const } }
            : { contentBase64: file.content.toString("base64"), storage: { kind: "session-record-base64" as const } }),
          ...(document ? {
            documentId: document.document.documentId ?? `agent-session-file:${session.sessionId}:${file.fileId}`,
            textChars: document.textChars,
            textPreview: document.textPreview,
            ...(document.extraction ? { extraction: document.extraction } : {}),
            ...(job ? { ingestJobId: job.jobId } : {})
          } : {}),
          ...(skippedReason ? { skippedReason } : {}),
          ...(file.metadata ? { metadata: file.metadata } : {})
        };
      });
      // Blob references are content-addressed and may already be shared by other
      // persisted records. Deleting them after a later metadata/event failure can
      // corrupt those records (and, when only the event append failed, this one).
      // Unreferenced blobs must be reclaimed by a reachability-aware GC instead.
      await saveFiles(session, records, actor);
      if (job) {
        const drain = await memory!.runLongTurnIngestJobs?.(sessionLongTurnAccessScope(session), 1);
        const drainedJob = drain?.jobs.find((candidate) => candidate.jobId === job?.jobId);
        if (drainedJob) job = platformAgentSessionIngestJobSummary(drainedJob);
      }
      return response(
        session,
        (await listFiles(session, request)).filter((file) => file.status !== "deleted"),
        job
      );
    },
    listSessionFiles: async (session, request) => {
      return response(session, await listFiles(session, request));
    },
    readSessionFile: async (session, request) => {
      if (session.status !== "active") {
        throw new PlatformAgentError(`agent session is ${session.status}`, 410);
      }
      const fileId = textValue(request.fileId);
      const fileName = textValue(request.fileName);
      if (!fileId && !fileName) {
        throw new PlatformAgentError("agent session file read requires fileId or fileName", 400);
      }
      const files = await listFiles(session, request);
      const file = files.find((candidate) =>
        candidate.status !== "deleted" &&
        (fileId ? candidate.fileId === fileId : candidate.fileName.toLowerCase() === fileName?.toLowerCase())
      );
      if (!file) {
        throw new PlatformAgentError("agent session file not found", 404);
      }
      const maxFileBytes = maxUploadedFileBytes();
      if (file.sizeBytes > maxFileBytes) {
        throw new PlatformAgentError("agent session file exceeds the configured size limit", 500);
      }
      const content = file.contentBlobRef && options.blobStore
        ? await collectSessionFileBlob(
            options.blobStore.stream(file.contentBlobRef),
            file.sizeBytes,
            maxFileBytes
          )
        : textValue(file.contentBase64)
          ? decodeContentBase64(file.contentBase64)
          : undefined;
      if (!content) {
        throw new PlatformAgentError("agent session file content is unavailable", 410);
      }
      if (content.byteLength !== file.sizeBytes) {
        throw new PlatformAgentError("agent session file content size does not match its persisted metadata", 500);
      }
      const publicFile = publicSessionFileRecord(file);
      return {
        ...publicFile,
        content,
        ...(file.textPreview ? { textPreview: file.textPreview } : {}),
        ...(file.extraction ? { extraction: file.extraction } : {})
      };
    },
    deleteSessionFiles: async (session, request) => {
      const actor = stringValue(request.actor, session.updatedBy);
      const deletedAt = nowIso();
      const existingFiles = await listFiles(session, request);
      const files = existingFiles.map((file): StoredSessionFileRecord => {
        const { contentBase64: _contentBase64, ...durableFile } = file;
        return {
          ...durableFile,
          status: "deleted",
          updatedAt: deletedAt,
          updatedBy: actor
        };
      });
      await saveFiles(session, files, actor, "agents.agent.session.files_deleted");
      // Session file blobs are content-addressed and may be referenced by files
      // in other sessions. The metadata tombstone is the online delete; physical
      // blob reclamation belongs to a reachability-aware garbage collector.
      return response(session, files);
    }
  };
}

function publicSessionFileRecord(file: StoredSessionFileRecord): PlatformAgentSessionFileRecord {
  const {
    contentBase64: _contentBase64,
    contentBlobRef: _contentBlobRef,
    textPreview: _textPreview,
    extraction: _extraction,
    storage: _storage,
    ...publicFile
  } = file;
  return publicFile;
}

function sessionLongTurnAccessScope(session: PlatformAgentSessionRecord): PlatformLongTurnMemoryAccessScope {
  const tenant = platformTenantScope(session);
  return {
    organizationId: tenant.organizationId,
    spaceId: tenant.spaceId,
    projectId: session.projectId,
    resourceId: session.knowledgeResourceId,
    resourceType: session.knowledgeResourceType,
    indexId: session.indexId
  };
}

async function collectSessionFileBlob(
  stream: AsyncIterable<Buffer>,
  expectedBytes: number,
  maxBytes: number
): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let totalBytes = 0;
  for await (const chunk of stream) {
    totalBytes += chunk.byteLength;
    if (totalBytes > expectedBytes || totalBytes > maxBytes) {
      throw new PlatformAgentError("agent session file content size does not match its persisted metadata", 500);
    }
    chunks.push(chunk);
  }
  if (totalBytes !== expectedBytes) {
    throw new PlatformAgentError("agent session file content size does not match its persisted metadata", 500);
  }
  return Buffer.concat(chunks, totalBytes);
}

function normalizeUploadedSessionFiles(
  value: unknown,
  actor: string,
  at: string
): NormalizedSessionFile[] {
  if (!Array.isArray(value)) {
    throw new PlatformAgentError("agent session upload requires files", 400);
  }
  if (!value.length) {
    throw new PlatformAgentError("agent session upload requires at least one file", 400);
  }
  if (value.length > AGENT_SESSION_MAX_FILES_PER_UPLOAD) {
    throw new PlatformAgentError("too many agent session files", 413);
  }
  return value.map((item) => normalizeUploadedSessionFile(item, actor, at));
}

function normalizeUploadedSessionFile(value: unknown, actor: string, _at: string): NormalizedSessionFile {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new PlatformAgentError("agent session uploaded file must be an object", 400);
  }
  const input = value as PlatformAgentSessionFileUploadInput & { content?: unknown };
  const fileName = textValue(input.fileName);
  if (!fileName) {
    throw new PlatformAgentError("agent session uploaded fileName is required", 400);
  }
  const text = typeof input.text === "string" ? input.text : undefined;
  const buffer = Buffer.isBuffer(input.content) ? input.content : undefined;
  if (buffer && (text !== undefined || input.contentBase64 !== undefined)) {
    throw new PlatformAgentError("agent session uploaded file content is ambiguous", 400);
  }
  const content = buffer ?? (text !== undefined
    ? Buffer.from(text, "utf8")
    : decodeContentBase64(input.contentBase64));
  if (!content.length) {
    throw new PlatformAgentError("agent session uploaded file content is required", 400);
  }
  if (content.byteLength > maxUploadedFileBytes()) {
    throw new PlatformAgentError("agent session uploaded file is too large", 413);
  }
  const mimeType = normalizeMimeType(input.mimeType);
  void actor;
  return {
    fileId: `session-file-${slugValue(fileName)}-${randomUUID().slice(0, 8)}`,
    fileName,
    ...(mimeType ? { mimeType } : {}),
    sizeBytes: content.byteLength,
    sha256: createHash("sha256").update(content).digest("hex"),
    content,
    ...(metadataValue(input.metadata) ? { metadata: metadataValue(input.metadata) } : {})
  };
}

function decodeContentBase64(value: unknown): Buffer {
  const raw = textValue(value);
  if (!raw) throw new PlatformAgentError("agent session uploaded file contentBase64 is required", 400);
  const base64 = raw.startsWith("data:") ? raw.slice(raw.indexOf(",") + 1) : raw;
  if (!/^[A-Za-z0-9+/=\s_-]+$/.test(base64)) {
    throw new PlatformAgentError("agent session uploaded file contentBase64 must be base64", 400);
  }
  const normalized = base64.replace(/\s/g, "").replace(/-/g, "+").replace(/_/g, "/");
  const content = Buffer.from(normalized, "base64");
  if (!content.length) throw new PlatformAgentError("agent session uploaded file contentBase64 is required", 400);
  return content;
}

async function sessionFileDocument(
  session: PlatformAgentSessionRecord,
  file: NormalizedSessionFile,
  textExtractor: PlatformAgentSessionFileTextExtractor | undefined
): Promise<{
  document?: PlatformLongTurnMemoryDocumentInput;
  skippedReason?: string;
  textChars?: number;
  textPreview?: string;
  extraction?: PlatformAgentSessionFileTextExtraction;
}> {
  const extraction = textExtractor
    ? await textExtractor({
        fileName: file.fileName,
        ...(file.mimeType ? { mimeType: file.mimeType } : {}),
        content: file.content,
        maxBytes: maxExtractionBytes()
      })
    : undefined;
  let text = extractionText(extraction);
  if (!text && supportsTextPreview(file)) {
    text = sanitizeIngestText(file.content.subarray(0, maxExtractionBytes()).toString("utf8"));
  }
  if (!text || text.length < 8) {
    return { skippedReason: sessionFileSkipReason(file, extraction) };
  }
  const documentId = `agent-session-file:${session.sessionId}:${file.fileId}`;
  const documentText = sessionFileIngestText(file, extraction, text);
  return {
    textChars: text.length,
    textPreview: documentText,
    ...(extraction ? { extraction } : {}),
    document: {
      documentId,
      title: file.fileName,
      text: documentText,
      sourceUri: `agent-session-file:/${encodeURIComponent(session.sessionId)}/${encodeURIComponent(file.fileId)}`,
      tags: [
        "agent-session-file",
        session.sessionId,
        file.fileName
      ],
      metadata: {
        agentId: session.agentId,
        sessionId: session.sessionId,
        fileId: file.fileId,
        fileName: file.fileName,
        ...(file.mimeType ? { mimeType: file.mimeType } : {}),
        sizeBytes: file.sizeBytes,
        sha256: file.sha256,
        ...(extraction ? { extraction } : {}),
        ...(file.metadata ? { uploadMetadata: file.metadata } : {})
      }
    }
  };
}

function extractionText(extraction: PlatformAgentSessionFileTextExtraction | undefined): string | undefined {
  if (!extraction || extraction.quality === "unreadable") return undefined;
  const text = sanitizeIngestText(extraction.textPreview);
  return text.length >= 8 ? text : undefined;
}

function sessionFileSkipReason(
  file: Pick<NormalizedSessionFile, "fileName" | "mimeType">,
  extraction: PlatformAgentSessionFileTextExtraction | undefined
): string {
  const mimeType = file.mimeType?.trim() ?? "";
  const fileName = file.fileName.trim();
  if (extraction?.quality === "unreadable") {
    if (extraction.notes?.some((note) => /ocr|scanned|image/i.test(note))) return "requires_ocr";
    return "unreadable";
  }
  if (/\.(doc|xls|ppt)$/i.test(fileName) || /application\/msword|application\/vnd\.ms-|application\/vnd\.ms-excel|application\/vnd\.ms-powerpoint/i.test(mimeType)) {
    return "legacy_office_binary_requires_conversion";
  }
  if (/^image\//i.test(mimeType) || /\.(png|jpe?g|webp|tiff?|bmp)$/i.test(fileName)) {
    return "image_requires_ocr";
  }
  if (/^audio\/|^video\//i.test(mimeType)) return "media_requires_transcription";
  if (/openxmlformats|pdf|octet-stream|zip|compressed/i.test(mimeType) || /\.(pdf|docx|pptx|xlsx|odt|rtf)$/i.test(fileName)) {
    return "binary_extraction_not_available";
  }
  return "unsupported_or_empty";
}

function sessionFileExtractionHeader(
  file: NormalizedSessionFile,
  extraction: PlatformAgentSessionFileTextExtraction | undefined
): string {
  const lines = [
    "[Agent session file]",
    `File: ${file.fileName}`
  ];
  if (file.mimeType) lines.push(`MIME type: ${file.mimeType}`);
  if (!extraction) {
    lines.push("Extraction: raw text fallback; no structured parser was needed or available.");
  } else {
    const details = [
      `format=${extraction.format}`,
      ...(extraction.quality ? [`quality=${extraction.quality}`] : []),
      ...(extraction.parser ? [`parser=${extraction.parser}`] : []),
      ...(extraction.pages !== undefined ? [`pages=${extraction.pages}`] : [])
    ];
    lines.push(`Extraction: ${details.join("; ")}`);
    if (
      extraction.tableCount !== undefined ||
      extraction.tableRowCount !== undefined ||
      extraction.derivedTableCount !== undefined ||
      extraction.derivedColumnCount !== undefined
    ) {
      lines.push([
        "Tables:",
        ...(extraction.tableCount !== undefined ? [`inferred=${extraction.tableCount}`] : []),
        ...(extraction.tableRowCount !== undefined ? [`rows=${extraction.tableRowCount}`] : []),
        ...(extraction.derivedTableCount !== undefined ? [`derived=${extraction.derivedTableCount}`] : []),
        ...(extraction.derivedColumnCount !== undefined ? [`derivedColumns=${extraction.derivedColumnCount}`] : [])
      ].join(" "));
    }
    if (extraction.format === "pdf" && extraction.derivedTableCount) {
      lines.push("PDF structured preview: inferred table fields are included before raw PDF text.");
    }
    if (extraction.format === "pdf" && extraction.quality === "limited") {
      lines.push("PDF quality note: only limited machine-readable tokens were extracted; OCR may still be required for field-level comparison.");
    }
    if (extraction.notes?.length) lines.push(`Extraction notes: ${extraction.notes.join("; ")}`);
  }
  lines.push("[Content]");
  return lines.join("\n");
}

function sessionFileIngestText(
  file: NormalizedSessionFile,
  extraction: PlatformAgentSessionFileTextExtraction | undefined,
  text: string
): string {
  return `${sessionFileExtractionHeader(file, extraction)}\n${text}`.trim();
}

function sessionFileIngestIdempotencyKey(
  session: PlatformAgentSessionRecord,
  files: NormalizedSessionFile[]
): string {
  const digest = createHash("sha256")
    .update(files.map((file) => `${file.fileId}:${file.sha256}`).join("\n"))
    .digest("hex")
    .slice(0, 24);
  return `agent-session:${session.agentId}:${session.sessionId}:${digest}`;
}

function supportsTextPreview(file: Pick<NormalizedSessionFile, "fileName" | "mimeType">): boolean {
  const mimeType = file.mimeType?.trim();
  const fileName = file.fileName.trim();
  if (/\.(txt|md|markdown|csv|tsv|json|jsonl|xml|yaml|yml|sql|html|htm|log)$/i.test(fileName)) {
    return true;
  }
  if (!mimeType) return false;
  if (/openxmlformats|pdf|octet-stream|image\/|audio\/|video\/|zip|compressed/i.test(mimeType)) {
    return false;
  }
  return /^text\//i.test(mimeType) ||
    /json|csv|xml|yaml|markdown|javascript|typescript|sql|html|plain/i.test(mimeType);
}

function sanitizeIngestText(value: string): string {
  return value
    .replace(/\u0000/gu, "")
    .replace(/[\u0001-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F]/gu, " ")
    .replace(/[ \t]{2,}/g, " ")
    .trim();
}

function optionalBoundedInteger(value: unknown, min: number, max: number): number | undefined {
  const numeric = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(numeric)) return undefined;
  return Math.max(min, Math.min(max, Math.floor(numeric)));
}

function maxUploadedFileBytes(): number {
  const configured = Number(process.env.PLATFORM_AGENT_SESSION_MAX_UPLOADED_FILE_BYTES);
  return Number.isFinite(configured) && configured > 0
    ? Math.floor(configured)
    : AGENT_SESSION_DEFAULT_MAX_FILE_BYTES;
}

function maxExtractionBytes(): number {
  const configured = Number(process.env.PLATFORM_AGENT_SESSION_MAX_EXTRACTION_BYTES);
  return Number.isFinite(configured) && configured > 0
    ? Math.max(256, Math.floor(configured))
    : AGENT_SESSION_DEFAULT_MAX_EXTRACTION_BYTES;
}

function normalizeMimeType(value: unknown): string | undefined {
  const mimeType = textValue(value);
  return mimeType && /^[a-z0-9.+-]+\/[a-z0-9.+-]+$/i.test(mimeType) ? mimeType : undefined;
}

function metadataValue(value: unknown): Record<string, unknown> | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  return value as Record<string, unknown>;
}

function textValue(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function slugValue(value: string): string {
  const slug = value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
  return slug || "file";
}
