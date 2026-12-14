import { createHash, randomUUID } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { z } from "zod";
import type {
  PlatformProjectResourceCreateRequest,
  PlatformProjectResourceFileAppendRequest,
  PlatformProjectResourceFileBranchCreateRequest,
  PlatformProjectResourceFileCompactionRequest,
  PlatformProjectService
} from "../../platform/projects/platform_project_contract.js";
import type { PlatformAuthService } from "../../platform/identity/platform_auth.js";
import { MAX_REQUEST_BODY_BYTES, sendJson } from "../../http/http.js";
import { logPlatformHttpError } from "../../http/platform_http_observability.js";
import { requireMultipartFile } from "../../http/multipart.js";
import { MAX_PROJECT_RESOURCE_BINARY_FILE_BYTES } from "../../platform/projects/files/platform_project_resource_file_model.js";
import { HttpRouteError, matchRoutePath, parseRequestSchema, readJsonBodyWithLimitAndSchema, readJsonBodyWithSchema, readPositiveIntegerQueryParam } from "../../http/route_helpers.js";
import { requestIdSchema, requestRequiredTextSchema, requestStrictObject } from "../../http/request_schema.js";
import { readPlatformProjectParquetPreview } from "../../platform/projects/files/platform_project_parquet_preview.js";
import {
  contentDispositionFileName,
  projectAccessOptions,
  projectReadOptions,
  projectRouteActorContext,
  projectRouteFallbackBranchNames,
  textValue
} from "./project_route_common.js";

export interface ProjectResourceFileRouteContext {
  projects: PlatformProjectService;
  auth?: PlatformAuthService;
}

const projectFileMetadataSchema = requestStrictObject({
  fileName: requestRequiredTextSchema.max(512), mimeType: requestRequiredTextSchema.max(255)
});

/** A binary create always allocates a fresh resource. Neither actor nor destination
 * may be supplied in the form. Validate the bytes before publishing anything. */
export async function readProjectFileCreate(request: IncomingMessage): Promise<PlatformProjectResourceCreateRequest> {
  const file = requireMultipartFile(request, MAX_PROJECT_RESOURCE_BINARY_FILE_BYTES, "project file");
  const { sha256 } = parseRequestSchema(file.fields, requestStrictObject({
    sha256: z.string().regex(/^[a-f0-9]{64}$/u)
  }), "project file integrity");
  const metadata = parseRequestSchema({ fileName: file.fileName, mimeType: file.mimeType }, projectFileMetadataSchema, "multipart file metadata");
  const content = await file.readBuffer(MAX_PROJECT_RESOURCE_BINARY_FILE_BYTES);
  if (content.length !== file.sizeBytes || createHash("sha256").update(content).digest("hex") !== sha256) {
    throw new HttpRouteError("Project file SHA-256 or length mismatch", 422);
  }
  return {
    resourceId: "upload-" + randomUUID(), name: metadata.fileName, kind: "file", resourceType: "upload-files",
    status: "active", section: "datasetPreview", files: [{ ...metadata, content }]
  };
}

const projectResourceFileBranchCreateRequestSchema = requestStrictObject({
  actor: requestIdSchema.optional(),
  branchName: requestIdSchema.optional(),
  transactionId: requestIdSchema.nullable().optional(),
  parentBranchName: requestIdSchema.nullable().optional()
}) satisfies z.ZodType<PlatformProjectResourceFileBranchCreateRequest>;
const uploadedProjectResourceFileSchema = requestStrictObject({
  fileName: requestRequiredTextSchema.max(512).optional(),
  name: requestRequiredTextSchema.max(512).optional(),
  mimeType: requestRequiredTextSchema.max(255).optional(),
  type: requestRequiredTextSchema.max(255).optional(),
  contentBase64: z.string().min(1).max(8 * 1024 * 1024).optional(),
  content: z.string().min(1).max(8 * 1024 * 1024).optional()
}).refine((value) => Boolean(value.fileName ?? value.name), "uploaded file name is required")
  .refine((value) => Boolean(value.contentBase64 ?? value.content), "uploaded file content is required");
const projectResourceFileAppendRequestSchema = requestStrictObject({
  actor: requestIdSchema.optional(),
  files: z.array(uploadedProjectResourceFileSchema).max(10).optional()
}) satisfies z.ZodType<PlatformProjectResourceFileAppendRequest>;
const projectResourceFileCompactionRequestSchema = requestStrictObject({
  actor: requestIdSchema.optional()
}) satisfies z.ZodType<PlatformProjectResourceFileCompactionRequest>;

export async function handleProjectResourceFileRoutes(
  request: IncomingMessage,
  response: ServerResponse,
  url: URL,
  context: ProjectResourceFileRouteContext
): Promise<boolean> {
  const projectFileBySha256Route = matchRoutePath(url, "/api/projects/:projectId/files/by-sha256/:sha256");
  if (projectFileBySha256Route && request.method === "GET") {
    if (!context.projects.findResourceFileBySha256) {
      sendJson(response, { error: "project file content lookup is unavailable" }, 503);
      return true;
    }
    sendJson(response, await context.projects.findResourceFileBySha256(
      projectFileBySha256Route.projectId,
      projectFileBySha256Route.sha256,
      await projectReadOptions(request, url, context.auth)
    ));
    return true;
  }

  const resourceFilesRoute = matchRoutePath(url, "/api/projects/:projectId/resources/:resourceId/files");
  if (resourceFilesRoute && request.method === "GET") {
    const cursor = textValue(url.searchParams.get("cursor"));
    const endTransactionId = textValue(url.searchParams.get("endTransactionId"));
    const branchName = textValue(url.searchParams.get("branchName"));
    const fallbackBranchNames = projectRouteFallbackBranchNames(url);
    const readOptions = await projectReadOptions(request, url, context.auth);
    sendJson(response, await context.projects.listResourceFiles(
      resourceFilesRoute.projectId,
      resourceFilesRoute.resourceId,
      {
        ...readOptions,
        limit: readPositiveIntegerQueryParam(url, "limit", 100),
        ...(cursor ? { cursor } : {}),
        ...(endTransactionId ? { endTransactionId } : {}),
        ...(branchName ? { branchName } : {}),
        ...(branchName && fallbackBranchNames.length ? { fallbackBranchNames } : {})
      }
    ));
    return true;
  }

  const resourceFileBranchesRoute = matchRoutePath(url, "/api/projects/:projectId/resources/:resourceId/file-branches");
  if (resourceFileBranchesRoute && request.method === "GET") {
    if (!context.projects.listResourceFileBranches) {
      sendJson(response, { error: "project resource file branches are unavailable" }, 503);
      return true;
    }
    const cursor = textValue(url.searchParams.get("cursor"));
    const readOptions = await projectReadOptions(request, url, context.auth);
    sendJson(response, await context.projects.listResourceFileBranches(
      resourceFileBranchesRoute.projectId,
      resourceFileBranchesRoute.resourceId,
      {
        ...readOptions,
        limit: readPositiveIntegerQueryParam(url, "limit", 100),
        ...(cursor ? { cursor } : {})
      }
    ));
    return true;
  }

  if (resourceFileBranchesRoute && request.method === "POST") {
    if (!context.projects.createResourceFileBranch) {
      sendJson(response, { error: "project resource file branches are unavailable" }, 503);
      return true;
    }
    const body = await readJsonBodyWithSchema(request, projectResourceFileBranchCreateRequestSchema);
    const actorContext = await projectRouteActorContext(request, url, context.auth);
    sendJson(response, await context.projects.createResourceFileBranch(
      resourceFileBranchesRoute.projectId,
      resourceFileBranchesRoute.resourceId,
      {
        ...body,
        ...projectAccessOptions(actorContext)
      }
    ), 201);
    return true;
  }

  const resourceFileTransactionsRoute = matchRoutePath(url, "/api/projects/:projectId/resources/:resourceId/file-transactions");
  if (resourceFileTransactionsRoute && request.method === "GET") {
    if (!context.projects.listResourceFileTransactions) {
      sendJson(response, { error: "project resource file transaction history is unavailable" }, 503);
      return true;
    }
    const cursor = textValue(url.searchParams.get("cursor"));
    const readOptions = await projectReadOptions(request, url, context.auth);
    sendJson(response, await context.projects.listResourceFileTransactions(
      resourceFileTransactionsRoute.projectId,
      resourceFileTransactionsRoute.resourceId,
      {
        ...readOptions,
        limit: readPositiveIntegerQueryParam(url, "limit", 100),
        ...(cursor ? { cursor } : {})
      }
    ));
    return true;
  }

  if (resourceFilesRoute && request.method === "POST") {
    if (!context.projects.appendResourceFiles) {
      sendJson(response, { error: "project resource file append service is unavailable" }, 503);
      return true;
    }
    const actorContext = await projectRouteActorContext(request, url, context.auth);
    const multipart = String(request.headers["content-type"] ?? "").toLowerCase().startsWith("multipart/form-data");
    // File content is base64 encoded (up to 8 MiB per schema field), so the
    // ordinary 1 MiB JSON limit cannot represent otherwise valid uploads.
    // Keep the entire batch bounded by the existing 10 MiB transport limit.
    let body: PlatformProjectResourceFileAppendRequest;
    if (multipart) {
      const file = requireMultipartFile(request, MAX_PROJECT_RESOURCE_BINARY_FILE_BYTES, "project file");
      const metadata = parseRequestSchema({ fileName: file.fileName, mimeType: file.mimeType }, projectFileMetadataSchema, "multipart file metadata");
      body = { files: [{
        ...metadata,
        content: await file.readBuffer(MAX_PROJECT_RESOURCE_BINARY_FILE_BYTES)
      }] };
    } else {
      body = await readJsonBodyWithLimitAndSchema(request, MAX_REQUEST_BODY_BYTES, projectResourceFileAppendRequestSchema);
    }
    sendJson(response, await context.projects.appendResourceFiles(
      resourceFilesRoute.projectId,
      resourceFilesRoute.resourceId,
      {
        ...body,
        ...projectAccessOptions(actorContext)
      }
    ), 201);
    return true;
  }

  const resourceFilesCompactRoute = matchRoutePath(url, "/api/projects/:projectId/resources/:resourceId/files/compact");
  if (resourceFilesCompactRoute && request.method === "POST") {
    if (!context.projects.compactResourceFiles) {
      sendJson(response, { error: "project resource file compaction service is unavailable" }, 503);
      return true;
    }
    const body = await readJsonBodyWithSchema(request, projectResourceFileCompactionRequestSchema);
    const actorContext = await projectRouteActorContext(request, url, context.auth);
    sendJson(response, await context.projects.compactResourceFiles(
      resourceFilesCompactRoute.projectId,
      resourceFilesCompactRoute.resourceId,
      {
        ...body,
        ...projectAccessOptions(actorContext)
      }
    ));
    return true;
  }

  const parquetPreviewRoute = matchRoutePath(url, "/api/projects/:projectId/resources/:resourceId/files/:fileId/tabular-preview");
  if (parquetPreviewRoute && request.method === "GET") {
    const requestedLimit = Number(url.searchParams.get("limit") ?? 108);
    sendJson(response, await readPlatformProjectParquetPreview({
      projects: context.projects,
      projectId: parquetPreviewRoute.projectId,
      resourceId: parquetPreviewRoute.resourceId,
      fileId: parquetPreviewRoute.fileId,
      access: await projectReadOptions(request, url, context.auth),
      limit: Number.isFinite(requestedLimit) ? Math.max(1, Math.min(500, Math.trunc(requestedLimit))) : 108
    }));
    return true;
  }

  const resourceFileRoute = matchRoutePath(url, "/api/projects/:projectId/resources/:resourceId/files/:fileId");
  if (resourceFileRoute && request.method === "GET") {
    const readOptions = await projectReadOptions(request, url, context.auth);
    if (context.projects.streamResourceFile) {
      try {
        const { file, contentStream } = await context.projects.streamResourceFile(
          resourceFileRoute.projectId,
          resourceFileRoute.resourceId,
          resourceFileRoute.fileId,
          readOptions
        );
        response.writeHead(200, {
          "Content-Type": file.mimeType ?? "application/octet-stream",
          "Content-Length": file.sizeBytes,
          "Content-Disposition": contentDispositionFileName(file.fileName),
          "X-Content-Type-Options": "nosniff",
          "ETag": `"sha256-${file.sha256}"`
        });
        await pipeline(Readable.from(contentStream), response);
        return true;
      } catch (error) {
        const failure = error as { status?: number; code?: string } | undefined;
        if (response.headersSent || response.destroyed) {
          const clientDisconnected = response.destroyed
            && (failure?.code === "ERR_STREAM_PREMATURE_CLOSE" || failure?.code === "ECONNRESET" || failure?.code === "ABORT_ERR");
          if (!clientDisconnected) logPlatformHttpError(error, { statusCode: 500 });
          if (!response.destroyed) response.destroy();
          return true;
        }
        if (failure?.status !== 501) throw error;
      }
    }
    const result = await context.projects.readResourceFile(
      resourceFileRoute.projectId,
      resourceFileRoute.resourceId,
      resourceFileRoute.fileId,
      readOptions
    );
    response.writeHead(200, {
      "Content-Type": result.file.mimeType ?? "application/octet-stream",
      "Content-Length": result.content.byteLength,
      "Content-Disposition": contentDispositionFileName(result.file.fileName),
      "X-Content-Type-Options": "nosniff",
      "ETag": `"sha256-${result.file.sha256}"`
    });
    response.end(result.content);
    return true;
  }

  return false;
}
