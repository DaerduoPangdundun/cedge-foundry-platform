import {bodylessMutationRequestSchema} from "../../http/bodyless_mutation_request_schema.js";
import {readJsonBodyWithLimitAndSchema} from "../../http/route_helpers.js";
import {projectFileIngestText} from "../../memory/retrieval/memory_project_file_document.js";
import type {MemoryInvocationOptions} from "../../memory/retrieval/memory_runtime_authority.js";
import {createRouteAipModelAccess} from "../../http/route_aip_model_access.js";
import {requireRouteSessionUser} from "../../http/route_session_auth.js";
import type { IncomingMessage, ServerResponse } from "node:http";
import type {
  PlatformLongTurnMemoryDocumentInput,
  PlatformLongTurnMemoryProjectFilesIngestRequest,
  PlatformLongTurnMemoryProjectFilesIngestResponse,
  PlatformLongTurnMemoryProjectFilesSkippedFile,
  PlatformLongTurnMemoryIngestRequest,
  PlatformLongTurnMemoryIngestJobReplayRequest
} from "#shared/memory";
import { sendJson, sendText } from "../../http/http.js";
import { HttpRouteError, matchRoutePath, readJsonBodyWithSchema, readPositiveIntegerQueryParam } from "../../http/route_helpers.js";
import { requireRouteProjectAccess, type RouteProjectAccessMode, type RouteProjectAccessResult } from "../access/route_project_access.js";
import { type MemoryRouteContext } from "./memory_route_common.js";
import type { PlatformProjectResourceFileRecord, PlatformProjectResourceRecord } from "../../platform/projects/platform_project_contract.js";
import {
  createStructuredDocumentTextExtraction,
  type ProjectResourceFileTextExtraction
} from "../../platform/projects/files/platform_project_file_text_extraction.js";
import {
  longTurnMemoryIngestJobReplayRequestBodySchema,
  longTurnMemoryIngestRequestBodySchema,
  longTurnMemoryProjectFilesIngestRequestBodySchema
} from "./memory_long_turn_request_schemas.js";

const PROJECT_FILE_INGEST_DEFAULT_LIMIT = 50;
const PROJECT_FILE_INGEST_MAX_LIMIT = 200;
const PROJECT_FILE_INGEST_DEFAULT_MAX_BYTES = 256_000;
const PROJECT_FILE_INGEST_MAX_BYTES = 512_000;
const PROJECT_FILE_INGEST_RESOURCE_PAGE_LIMIT = 100;
const PROJECT_FILE_INGEST_FILE_PAGE_LIMIT = 100;
const LONG_TURN_OFFICE_MIME_TYPES = new Set([
  "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
]);

async function memoryInvocationOptions(request: IncomingMessage, context: MemoryRouteContext, capture = false): Promise<MemoryInvocationOptions> {
  const session = await requireRouteSessionUser(request, context.auth);
  const modelAccess = createRouteAipModelAccess(request, context.auth!, session);
  const credential = capture && context.auth?.captureModelAuthorityCredential ? await context.auth.captureModelAuthorityCredential(request) : undefined;
  return {modelAccess, ...(credential ? {credential} : {})};
}

async function requireLongTurnProjectAccess(
  request: IncomingMessage,
  url: URL,
  context: MemoryRouteContext,
  mode: RouteProjectAccessMode
): Promise<RouteProjectAccessResult> {
  return requireRouteProjectAccess(request, {
    auth: context.auth,
    projects: context.projects,
    scope: {
      projectId: url.searchParams.get("projectId") || undefined,
      resourceId: url.searchParams.get("resourceId") || undefined,
      resourceType: url.searchParams.get("resourceType") || undefined
    },
    mode,
    area: "long-turn memory"
  });
}

function accessScope(
  access: RouteProjectAccessResult,
  url: URL
) {
  return {
    organizationId: access.organizationId,
    spaceId: access.spaceId,
    projectId: access.project!.projectId,
    ...(access.resource?.resourceId ? { resourceId: access.resource.resourceId } : {}),
    ...(access.resource?.resourceType ? { resourceType: access.resource.resourceType } : {}),
    ...(url.searchParams.get("indexId") ? { indexId: url.searchParams.get("indexId")! } : {})
  };
}

function assertRequestScopeMatchesRoute(
  body: PlatformLongTurnMemoryIngestRequest,
  scope: ReturnType<typeof accessScope>
): void {
  const checks: Array<[keyof PlatformLongTurnMemoryIngestRequest, string | undefined]> = [
    ["organizationId", scope.organizationId],
    ["spaceId", scope.spaceId],
    ["projectId", scope.projectId],
    ["resourceId", scope.resourceId],
    ["resourceType", scope.resourceType],
    ["indexId", scope.indexId]
  ];
  for (const [field, expected] of checks) {
    const actual = body[field];
    if (typeof actual === "string" && expected && actual !== expected) {
      throw new HttpRouteError(`long-turn memory ${field} does not match route scope`, 403);
    }
  }
}

function vectorNamespaceOptionsFromUrl(url: URL): { collectionName?: string; vectorNamespace?: string } {
  const collectionName = optionalTrimmedText(url.searchParams.get("collectionName"));
  const vectorNamespace = optionalTrimmedText(url.searchParams.get("vectorNamespace"));
  return {
    ...(collectionName ? { collectionName } : {}),
    ...(vectorNamespace ? { vectorNamespace } : {})
  };
}

interface NormalizedProjectFilesIngestRequest {
  datasetId?: string;
  collectionName?: string;
  vectorNamespace?: string;
  title: string;
  resourceTypes: string[];
  resourceIds: string[];
  files: Array<{ resourceId: string; fileId: string }>;
  limit: number;
  maxBytesPerFile: number;
  chunkChars?: number;
  overlapChars?: number;
  maxChunksPerRun?: number;
  embed: boolean;
}

function optionalTrimmedText(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function boundedInteger(value: unknown, fallback: number, min: number, max: number): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
  return Math.max(min, Math.min(max, Math.floor(value)));
}

function optionalBoundedInteger(value: unknown, min: number, max: number): number | undefined {
  if (typeof value !== "number" || !Number.isFinite(value)) return undefined;
  return Math.max(min, Math.min(max, Math.floor(value)));
}

function optionalStringList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return Array.from(new Set(value
    .map((item) => optionalTrimmedText(item))
    .filter((item): item is string => Boolean(item))));
}

function optionalProjectFileSelection(value: unknown): Array<{ resourceId: string; fileId: string }> {
  if (!Array.isArray(value)) return [];
  const selections: Array<{ resourceId: string; fileId: string }> = [];
  const seen = new Set<string>();
  for (const item of value) {
    if (!item || typeof item !== "object") continue;
    const resourceId = optionalTrimmedText((item as { resourceId?: unknown }).resourceId);
    const fileId = optionalTrimmedText((item as { fileId?: unknown }).fileId);
    if (!resourceId || !fileId) continue;
    const key = `${resourceId}\0${fileId}`;
    if (seen.has(key)) continue;
    seen.add(key);
    selections.push({ resourceId, fileId });
  }
  return selections;
}

function slugSegment(value: string): string {
  const slug = value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return slug || "dataset";
}

function defaultProjectFilesDatasetId(scope: ReturnType<typeof accessScope>, title: string): string {
  const anchor = scope.resourceId || scope.projectId;
  return `${slugSegment(anchor)}-${slugSegment(title)}`.slice(0, 96);
}

function normalizeProjectFilesIngestRequest(
  body: PlatformLongTurnMemoryProjectFilesIngestRequest,
  scope: ReturnType<typeof accessScope>
): NormalizedProjectFilesIngestRequest {
  const title = optionalTrimmedText(body.title) ?? "Current agent project knowledge base";
  const chunkChars = optionalBoundedInteger(body.chunkChars, 256, 24_000);
  const overlapChars = optionalBoundedInteger(body.overlapChars, 0, 4_000);
  const maxChunksPerRun = optionalBoundedInteger(body.maxChunksPerRun, 1, 10_000);
  return {
    title,
    resourceTypes: optionalStringList(body.resourceTypes),
    resourceIds: optionalStringList(body.resourceIds),
    files: optionalProjectFileSelection(body.files),
    limit: boundedInteger(body.limit, PROJECT_FILE_INGEST_DEFAULT_LIMIT, 1, PROJECT_FILE_INGEST_MAX_LIMIT),
    maxBytesPerFile: boundedInteger(
      body.maxBytesPerFile,
      PROJECT_FILE_INGEST_DEFAULT_MAX_BYTES,
      1_024,
      PROJECT_FILE_INGEST_MAX_BYTES
    ),
    ...(chunkChars !== undefined ? { chunkChars } : {}),
    ...(overlapChars !== undefined ? { overlapChars } : {}),
    ...(maxChunksPerRun !== undefined ? { maxChunksPerRun } : {}),
    embed: body.embed !== false,
    ...(optionalTrimmedText(body.collectionName) ? { collectionName: optionalTrimmedText(body.collectionName) } : {}),
    ...(optionalTrimmedText(body.vectorNamespace) ? { vectorNamespace: optionalTrimmedText(body.vectorNamespace) } : {}),
    datasetId: optionalTrimmedText(body.datasetId) ?? defaultProjectFilesDatasetId(scope, title)
  };
}

function supportsTextPreview(file: PlatformProjectResourceFileRecord): boolean {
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

function supportsLongTurnOfficeIngest(file: PlatformProjectResourceFileRecord): boolean {
  const fileName = file.fileName.trim().toLowerCase();
  const mimeType = file.mimeType?.trim().toLowerCase() ?? "";
  return /\.(docx|pptx|xlsx)$/i.test(fileName) || LONG_TURN_OFFICE_MIME_TYPES.has(mimeType);
}

function sanitizeIngestText(value: string): string {
  return value
    .replace(/\u0000/gu, "")
    .replace(/[\u0001-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F]/gu, " ")
    .replace(/[ \t]{2,}/g, " ")
    .trim();
}

function projectFileSkipped(
  resource: PlatformProjectResourceRecord,
  file: PlatformProjectResourceFileRecord,
  reason: string
): PlatformLongTurnMemoryProjectFilesSkippedFile {
  return {
    projectId: resource.projectId,
    resourceId: resource.resourceId,
    fileId: file.fileId,
    fileName: file.fileName,
    ...(file.mimeType ? { mimeType: file.mimeType } : {}),
    reason
  };
}

function projectFileSkipReason(
  file: PlatformProjectResourceFileRecord,
  extraction: ProjectResourceFileTextExtraction | undefined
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
  return "unsupported_or_empty";
}

function extractionText(extraction: ProjectResourceFileTextExtraction | undefined): string | undefined {
  if (!extraction || extraction.quality === "unreadable") return undefined;
  const text = sanitizeIngestText(extraction.textPreview);
  return text.length >= 8 ? text : undefined;
}

async function projectFileDocument(
  context: MemoryRouteContext,
  access: RouteProjectAccessResult,
  resource: PlatformProjectResourceRecord,
  file: PlatformProjectResourceFileRecord,
  request: NormalizedProjectFilesIngestRequest,
  invocation: MemoryInvocationOptions
): Promise<{ document?: PlatformLongTurnMemoryDocumentInput; skipped?: PlatformLongTurnMemoryProjectFilesSkippedFile }> {
  if (!context.projects) {
    throw new HttpRouteError("long-turn memory project service is unavailable", 503);
  }
  if (context.memory.prepareLongTurnProjectFile) {
    const prepared = await context.memory.prepareLongTurnProjectFile({sourceResourceId: resource.resourceId, fileId: file.fileId, maxPreviewBytes: request.maxBytesPerFile},
      {organizationId: access.organizationId, spaceId: access.spaceId, projectId: resource.projectId}, invocation);
    return {document: prepared.document};
  }
  const read = await context.projects.readResourceFile(
    resource.projectId,
    resource.resourceId,
    file.fileId,
    access.accessOptions
  );
  const structuredExtraction = await createStructuredDocumentTextExtraction(read.content, read.file, request.maxBytesPerFile);
  let text = extractionText(structuredExtraction);
  if (!text && supportsTextPreview(read.file)) {
    text = sanitizeIngestText(read.content.subarray(0, request.maxBytesPerFile).toString("utf8"));
  }
  if (!text || text.length < 8) {
    return {
      skipped: projectFileSkipped(
        resource,
        read.file,
        projectFileSkipReason(read.file, structuredExtraction)
      )
    };
  }
  const sourceUri = `project-resource-file:/${encodeURIComponent(resource.resourceId)}/${encodeURIComponent(read.file.fileId)}`;
  return {
    document: {
      documentId: `project-resource-file:${resource.projectId}:${resource.resourceId}:${read.file.fileId}`,
      title: `${resource.name} / ${read.file.fileName}`,
      text: projectFileIngestText(read.file, structuredExtraction, text),
      sourceUri,
      tags: [
        "project-file",
        resource.resourceType,
        resource.resourceId,
        read.file.fileName
      ],
      metadata: {
        projectId: resource.projectId,
        resourceId: resource.resourceId,
        resourceName: resource.name,
        resourceType: resource.resourceType,
        fileId: read.file.fileId,
        fileName: read.file.fileName,
        ...(read.file.mimeType ? { mimeType: read.file.mimeType } : {}),
        sizeBytes: read.file.sizeBytes,
        sha256: read.file.sha256,
        ...(structuredExtraction ? { extraction: structuredExtraction } : {})
      }
    }
  };
}

async function buildProjectFilesIngestRequest(
  context: MemoryRouteContext,
  access: RouteProjectAccessResult,
  scope: ReturnType<typeof accessScope>,
  body: PlatformLongTurnMemoryProjectFilesIngestRequest,
  invocation: MemoryInvocationOptions
): Promise<{
  ingestRequest: PlatformLongTurnMemoryIngestRequest;
  skippedFiles: PlatformLongTurnMemoryProjectFilesSkippedFile[];
  resourcesScanned: number;
  filesScanned: number;
}> {
  if (!context.projects) {
    throw new HttpRouteError("long-turn memory project service is unavailable", 503);
  }
  const normalized = normalizeProjectFilesIngestRequest(body, scope);
  const resourceTypes = new Set(normalized.resourceTypes);
  const selectedResourceIds = new Set([
    ...normalized.resourceIds,
    ...normalized.files.map((file) => file.resourceId)
  ]);
  const selectedFilesByResource = new Map<string, Set<string>>();
  for (const file of normalized.files) {
    const fileIds = selectedFilesByResource.get(file.resourceId) ?? new Set<string>();
    fileIds.add(file.fileId);
    selectedFilesByResource.set(file.resourceId, fileIds);
  }
  const documents: PlatformLongTurnMemoryDocumentInput[] = [];
  const skippedFiles: PlatformLongTurnMemoryProjectFilesSkippedFile[] = [];
  let resourcesScanned = 0;
  let filesScanned = 0;
  const resourceCursors = new Set<string>();
  let resourceCursor: string | undefined;

  do {
    const resourcesPage = await context.projects.listResources(scope.projectId, {
      limit: PROJECT_FILE_INGEST_RESOURCE_PAGE_LIMIT,
      ...(resourceCursor ? { cursor: resourceCursor } : {}),
      ...access.accessOptions
    });
    for (const resource of resourcesPage.items) {
      if (resource.status === "archived" || resource.status === "deleted") continue;
      if (resourceTypes.size && !resourceTypes.has(resource.resourceType)) continue;
      if (selectedResourceIds.size && !selectedResourceIds.has(resource.resourceId)) continue;
      resourcesScanned += 1;
      const selectedFileIds = selectedFilesByResource.get(resource.resourceId);
      const remainingSelectedFileIds = selectedFileIds ? new Set(selectedFileIds) : null;
      const fileCursors = new Set<string>();
      let fileCursor: string | undefined;
      do {
        const filesPage = await context.projects.listResourceFiles(scope.projectId, resource.resourceId, {
          limit: PROJECT_FILE_INGEST_FILE_PAGE_LIMIT,
          ...(fileCursor ? { cursor: fileCursor } : {}),
          ...access.accessOptions
        });
        for (const file of filesPage.items) {
          if (selectedFileIds?.size && !selectedFileIds.has(file.fileId)) continue;
          remainingSelectedFileIds?.delete(file.fileId);
          if (filesScanned >= normalized.limit) break;
          filesScanned += 1;
          if (!supportsLongTurnOfficeIngest(file) && !supportsTextPreview(file)) {
            skippedFiles.push(projectFileSkipped(resource, file, "unsupported_file_type"));
            continue;
          }
          const result = await projectFileDocument(context, access, resource, file, normalized, invocation);
          if (result.document) {
            documents.push(result.document);
          } else if (result.skipped) {
            skippedFiles.push(result.skipped);
          }
        }
        const nextFileCursor = filesScanned >= normalized.limit || remainingSelectedFileIds?.size === 0
          ? undefined
          : filesPage.page.nextCursor ?? undefined;
        if (nextFileCursor && fileCursors.has(nextFileCursor)) {
          throw new Error("long-turn memory project file pagination cursor did not advance");
        }
        if (nextFileCursor) fileCursors.add(nextFileCursor);
        fileCursor = nextFileCursor;
      } while (fileCursor);
      if (filesScanned >= normalized.limit) break;
    }
    const nextResourceCursor = filesScanned >= normalized.limit
      ? undefined
      : resourcesPage.page.nextCursor ?? undefined;
    if (nextResourceCursor && resourceCursors.has(nextResourceCursor)) {
      throw new Error("long-turn memory project resource pagination cursor did not advance");
    }
    if (nextResourceCursor) resourceCursors.add(nextResourceCursor);
    resourceCursor = nextResourceCursor ?? undefined;
  } while (resourceCursor);

  if (!documents.length) {
    throw new HttpRouteError("no supported project files were found for long-turn memory ingestion", 400);
  }

  return {
    ingestRequest: {
      ...scope,
      datasetId: normalized.datasetId,
      title: normalized.title,
      ...(normalized.collectionName ? { collectionName: normalized.collectionName } : {}),
      ...(normalized.vectorNamespace ? { vectorNamespace: normalized.vectorNamespace } : {}),
      ...(normalized.chunkChars !== undefined ? { chunkChars: normalized.chunkChars } : {}),
      ...(normalized.overlapChars !== undefined ? { overlapChars: normalized.overlapChars } : {}),
      ...(normalized.maxChunksPerRun !== undefined ? { maxChunksPerRun: normalized.maxChunksPerRun } : {}),
      embed: normalized.embed,
      documents
    },
    skippedFiles,
    resourcesScanned,
    filesScanned
  };
}

export async function handleMemoryLongTurnRoutes(
  request: IncomingMessage,
  response: ServerResponse,
  url: URL,
  context: MemoryRouteContext
): Promise<boolean> {
  if (!url.pathname.startsWith("/api/memory/long-turn")) return false;
  const { memory } = context;
    if (request.method === "GET" && url.pathname === "/api/memory/long-turn") {
      const access = await requireLongTurnProjectAccess(request, url, context, "read");
      sendJson(response, await memory.listLongTurn(accessScope(access, url), await memoryInvocationOptions(request, context)));
      return true;
    }
    const longTurnDatasetRoute = matchRoutePath(url, "/api/memory/long-turn/datasets/:datasetId");
    if (request.method === "DELETE" && longTurnDatasetRoute) {
      const access = await requireLongTurnProjectAccess(request, url, context, "write");
      await readJsonBodyWithLimitAndSchema(request, 1024, bodylessMutationRequestSchema);
      sendJson(response, await memory.deleteLongTurnDataset(
        longTurnDatasetRoute.datasetId,
        accessScope(access, url),
        {...vectorNamespaceOptionsFromUrl(url), ...await memoryInvocationOptions(request, context)}
      ));
      return true;
    }
    if (request.method === "GET" && url.pathname === "/api/memory/long-turn/ingest-jobs") {
      const access = await requireLongTurnProjectAccess(request, url, context, "read");
      const limit = readPositiveIntegerQueryParam(url, "limit", 20);
      sendJson(response, await memory.listLongTurnIngestJobs(accessScope(access, url), limit, await memoryInvocationOptions(request, context)));
      return true;
    }
    if (request.method === "POST" && url.pathname === "/api/memory/long-turn/ingest-jobs/drain") {
      const access = await requireLongTurnProjectAccess(request, url, context, "write");
      const limit = readPositiveIntegerQueryParam(url, "limit", 1);
      await readJsonBodyWithLimitAndSchema(request, 1024, bodylessMutationRequestSchema);
      sendJson(response, await memory.runLongTurnIngestJobs(accessScope(access, url), limit, await memoryInvocationOptions(request, context)));
      return true;
    }
    if (request.method === "GET" && url.pathname === "/api/memory/long-turn/ingest-jobs/metrics") {
      const access = await requireLongTurnProjectAccess(request, url, context, "read");
      sendJson(response, await memory.getLongTurnIngestJobMetrics(accessScope(access, url), await memoryInvocationOptions(request, context)));
      return true;
    }
    if (request.method === "POST" && url.pathname === "/api/memory/long-turn/ingest-jobs/from-project-files") {
      const access = await requireLongTurnProjectAccess(request, url, context, "write");
      const scope = accessScope(access, url);
      const body = await readJsonBodyWithSchema(request, longTurnMemoryProjectFilesIngestRequestBodySchema) as PlatformLongTurnMemoryProjectFilesIngestRequest;
      const invocation = await memoryInvocationOptions(request, context, true);
      const projectFilesRequest = await buildProjectFilesIngestRequest(context, access, scope, body, invocation);
      const jobResponse = await memory.startLongTurnIngestJob(projectFilesRequest.ingestRequest, invocation);
      const routeResponse: PlatformLongTurnMemoryProjectFilesIngestResponse = {
        ok: true,
        kind: "long_turn_memory_project_files_ingest",
        datasetId: projectFilesRequest.ingestRequest.datasetId ?? jobResponse.job.datasetId,
        title: projectFilesRequest.ingestRequest.title ?? jobResponse.job.datasetId,
        documents: projectFilesRequest.ingestRequest.documents.length,
        skipped: projectFilesRequest.skippedFiles.length,
        resourcesScanned: projectFilesRequest.resourcesScanned,
        filesScanned: projectFilesRequest.filesScanned,
        skippedFiles: projectFilesRequest.skippedFiles,
        job: jobResponse.job
      };
      sendJson(response, routeResponse, 202);
      return true;
    }
    const longTurnIngestJobRoute = matchRoutePath(url, "/api/memory/long-turn/ingest-jobs/:jobId");
    if (request.method === "GET" && longTurnIngestJobRoute) {
      const access = await requireLongTurnProjectAccess(request, url, context, "read");
      sendJson(response, await memory.getLongTurnIngestJob(longTurnIngestJobRoute.jobId, accessScope(access, url), await memoryInvocationOptions(request, context)));
      return true;
    }
    const longTurnIngestJobReplayRoute = matchRoutePath(url, "/api/memory/long-turn/ingest-jobs/:jobId/replay");
    if (request.method === "POST" && longTurnIngestJobReplayRoute) {
      const access = await requireLongTurnProjectAccess(request, url, context, "write");
      const body = await readJsonBodyWithSchema(request, longTurnMemoryIngestJobReplayRequestBodySchema) as PlatformLongTurnMemoryIngestJobReplayRequest;
      sendJson(response, await memory.replayLongTurnIngestJob(longTurnIngestJobReplayRoute.jobId, body, accessScope(access, url), await memoryInvocationOptions(request, context)));
      return true;
    }
    if (request.method === "GET" && url.pathname === "/api/memory/long-turn/search") {
      const access = await requireLongTurnProjectAccess(request, url, context, "read");
      const query = url.searchParams.get("q") || "";
      const datasetId = url.searchParams.get("datasetId") || undefined;
      const limit = readPositiveIntegerQueryParam(url, "limit", 10);
      sendJson(response, await memory.searchLongTurn(
        query,
        datasetId,
        limit,
        accessScope(access, url),
        {...vectorNamespaceOptionsFromUrl(url), ...await memoryInvocationOptions(request, context)}
      ));
      return true;
    }
    if (request.method === "GET" && url.pathname === "/api/memory/long-turn/source-media") {
      const access = await requireLongTurnProjectAccess(request, url, context, "read");
      if (!memory.readLongTurnSourceMedia) {
        sendText(response, "Not found", 404);
        return true;
      }
      const media = await memory.readLongTurnSourceMedia(url.searchParams.get("sourceUri") || "", accessScope(access, url), await memoryInvocationOptions(request, context));
      if (!media.ok) {
        sendText(response, media.status === 403 ? "Forbidden" : "Not found", media.status);
        return true;
      }
      response.writeHead(200, {
        "Content-Type": media.contentType,
        "Content-Length": media.body.byteLength,
        "Cache-Control": "private, max-age=300",
        "X-Content-Type-Options": "nosniff"
      });
      response.end(media.body);
      return true;
    }
    if (request.method === "POST" && url.pathname === "/api/memory/long-turn/ingest") {
      const access = await requireLongTurnProjectAccess(request, url, context, "write");
      const scope = accessScope(access, url);
      const body = await readJsonBodyWithSchema(request, longTurnMemoryIngestRequestBodySchema) as PlatformLongTurnMemoryIngestRequest;
      assertRequestScopeMatchesRoute(body, scope);
      sendJson(response, await memory.ingestLongTurn({
        ...body,
        ...scope
      }, await memoryInvocationOptions(request, context, true)));
      return true;
    }
    if (request.method === "POST" && url.pathname === "/api/memory/long-turn/ingest-jobs") {
      const access = await requireLongTurnProjectAccess(request, url, context, "write");
      const scope = accessScope(access, url);
      const body = await readJsonBodyWithSchema(request, longTurnMemoryIngestRequestBodySchema) as PlatformLongTurnMemoryIngestRequest;
      assertRequestScopeMatchesRoute(body, scope);
      sendJson(response, await memory.startLongTurnIngestJob({
        ...body,
        ...scope
      }, await memoryInvocationOptions(request, context, true)), 202);
      return true;
    }
  return false;
}
