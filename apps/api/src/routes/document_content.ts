import type { IncomingMessage, ServerResponse } from "node:http";
import { z } from "zod";
import type {
  DocumentContentBatchRequest,
  DocumentContentExtractRequest
} from "#shared/content";
import { sendJson } from "../http/http.js";
import { matchRoutePath, readJsonBodyWithSchema, readPositiveIntegerQueryParam } from "../http/route_helpers.js";
import { requestIdSchema, requestPositiveIntegerSchema, requestStrictObject } from "../http/request_schema.js";
import type { PlatformDocumentContentService } from "../platform/document-content/document_content_contract.js";
import {
  PLATFORM_PERMISSION_PLATFORM_ADMIN,
  type PlatformAuthService
} from "../platform/identity/platform_auth.js";
import type { PlatformProjectService } from "../platform/projects/platform_project_contract.js";
import { projectContextFiltersFromUrl } from "../platform/projects/access/project_context_filtering.js";
import { requireRoutePermission, requireRouteUser, requireRouteSessionUser } from "./route_auth.js";
import {routeObjectReadAccessRequest} from "./access/route_object_set_principal.js";
import {bindToolRouteModelAccess} from "./capabilities/tool_model_access.js";
import { requireRouteProjectAccess, type RouteProjectAccessMode } from "./access/route_project_access.js";

interface DocumentContentRouteContext {
  documentContent: PlatformDocumentContentService;
  projects?: PlatformProjectService;
  auth?: PlatformAuthService;
}

const documentContentExtractRequestSchema = requestStrictObject({
  documentNumber: requestIdSchema.optional(),
  limit: requestPositiveIntegerSchema.max(10_000).optional(),
  maxBytes: requestPositiveIntegerSchema.max(100 * 1024 * 1024).optional(),
  refresh: z.boolean().optional()
}) satisfies z.ZodType<DocumentContentExtractRequest>;
const documentContentBatchRequestSchema = requestStrictObject({
  documentNumbers: z.array(requestIdSchema).max(10_000).optional(),
  limit: requestPositiveIntegerSchema.max(10_000).optional(),
  maxBytes: requestPositiveIntegerSchema.max(100 * 1024 * 1024).optional(),
  refresh: z.boolean().optional(),
  dryRun: z.boolean().optional(),
  extensions: z.array(requestIdSchema).max(1_000).optional(),
  includePdf: z.boolean().optional(),
  order: z.enum(["smallest_first", "largest_first", "document_number"]).optional(),
  persist: z.boolean().optional()
}) satisfies z.ZodType<DocumentContentBatchRequest>;

async function documentContentScope(
  request: IncomingMessage,
  url: URL,
  context: DocumentContentRouteContext,
  mode: RouteProjectAccessMode,
  signal?: AbortSignal
) {
  const filters = projectContextFiltersFromUrl(url);
  const access = await requireRouteProjectAccess(request, {
    auth: context.auth,
    projects: context.projects,
    scope: filters,
    mode,
    area: "document content"
  });
  const session = await requireRouteSessionUser(request, context.auth);
  const objectAccess = await routeObjectReadAccessRequest(request, url, context);
  bindToolRouteModelAccess(request, context.auth, session, objectAccess, async () => {
    await requireRouteProjectAccess(request, {auth: context.auth, projects: context.projects, scope: filters, mode, area: "document content"});
  });
  return {
    ...filters,
    objectAccess,
    ...(signal ? {signal} : {}),
    ...access.accessOptions,
    ...(access.actor ? { actor: access.actor } : {}),
    ...(access.actorGroups ? { actorGroups: access.actorGroups } : {})
  };
}

async function handleDocumentContentRequest(
  request: IncomingMessage,
  response: ServerResponse,
  url: URL,
  context: DocumentContentRouteContext,
  signal: AbortSignal
): Promise<boolean> {
  const { documentContent } = context;

  const fileRoute = matchRoutePath(url, "/api/document-content/files/:fileId");
  if (request.method === "GET" && fileRoute) {
    const scope = await documentContentScope(request, url, context, "read", signal);
    if (!documentContent.read) {sendJson(response, {error: "Native document reads are unavailable"}, 503); return true;}
    const sha256 = url.searchParams.get("sha256") ?? "";
    if (!/^[a-f0-9]{64}$/u.test(sha256)) {sendJson(response, {error: "An exact file sha256 is required"}, 400); return true;}
    const offset = url.searchParams.get("byteOffset");
    if (offset !== null && (!/^\d+$/u.test(offset) || !Number.isSafeInteger(Number(offset)))) {sendJson(response, {error: "Invalid document byte offset"}, 400); return true;}
    sendJson(response, await documentContent.read({action: "read", fileId: fileRoute.fileId, sha256,
      ...(offset !== null ? {byteOffset: Number(offset)} : {}),
      ...(url.searchParams.has("byteLength") ? {byteLength: readPositiveIntegerQueryParam(url, "byteLength", 49152)} : {}),
      ...(url.searchParams.has("pageStart") ? {pageStart: readPositiveIntegerQueryParam(url, "pageStart", 1)} : {}),
      ...(url.searchParams.has("pageLimit") ? {pageLimit: readPositiveIntegerQueryParam(url, "pageLimit", 5)} : {})}, scope));
    return true;
  }

  if (request.method === "GET" && url.pathname === "/api/document-content") {
    await requireRouteUser(request, context.auth);
    const scope = await documentContentScope(request, url, context, "read", signal);
    const candidateLimit = readPositiveIntegerQueryParam(url, "candidateLimit", 25);
    const includeIndexedCandidates = url.searchParams.get("includeIndexedCandidates") !== "false";
    sendJson(response, await documentContent.index({
      candidateLimit,
      includeIndexedCandidates
    }, scope));
    return true;
  }

  if (request.method === "GET" && url.pathname === "/api/document-content/search") {
    await requireRouteUser(request, context.auth);
    const scope = await documentContentScope(request, url, context, "read", signal);
    const query = url.searchParams.get("q") || "";
    const limit = readPositiveIntegerQueryParam(url, "limit", 8);
    sendJson(response, await documentContent.search(query, limit, scope));
    return true;
  }

  if (request.method === "POST" && url.pathname === "/api/document-content/extract") {
    await requireRoutePermission(
      request,
      context.auth,
      PLATFORM_PERMISSION_PLATFORM_ADMIN,
      "document content extraction requires platform admin permission"
    );
    const scope = await documentContentScope(request, url, context, "write", signal);
    const body = await readJsonBodyWithSchema(request, documentContentExtractRequestSchema);
    const result = await documentContent.extract(body, scope);
    sendJson(response, result, result.ok ? 200 : 207);
    return true;
  }

  if (request.method === "POST" && url.pathname === "/api/document-content/batch") {
    await requireRoutePermission(
      request,
      context.auth,
      PLATFORM_PERMISSION_PLATFORM_ADMIN,
      "document content batch extraction requires platform admin permission"
    );
    const scope = await documentContentScope(request, url, context, "write", signal);
    const body = await readJsonBodyWithSchema(request, documentContentBatchRequestSchema);
    const result = await documentContent.batch(body, scope);
    sendJson(response, result, result.ok ? 200 : 207);
    return true;
  }

  if (request.method === "GET" && url.pathname === "/api/document-content/jobs") {
    await requireRouteUser(request, context.auth);
    const scope = await documentContentScope(request, url, context, "read", signal);
    const limit = readPositiveIntegerQueryParam(url, "limit", 20);
    sendJson(response, await documentContent.listJobs(limit, scope));
    return true;
  }

  const documentContentJobRoute = matchRoutePath(url, "/api/document-content/jobs/:jobId");
  if (request.method === "GET" && documentContentJobRoute) {
    await requireRouteUser(request, context.auth);
    const scope = await documentContentScope(request, url, context, "read", signal);
    const { jobId } = documentContentJobRoute;
    const job = await documentContent.getJob(jobId, scope);
    if (!job) {
      sendJson(response, { error: "document content job not found" }, 404);
      return true;
    }
    sendJson(response, { job });
    return true;
  }

  return false;
}

/** Response lifetime covers native IO; a normal request-body close does not cancel a successful read. */
export async function handleDocumentContentRoutes(request: IncomingMessage, response: ServerResponse, url: URL, context: DocumentContentRouteContext): Promise<boolean> {
  if (!["/api/document-content", "/api/document-content/search", "/api/document-content/extract", "/api/document-content/batch", "/api/document-content/jobs"].includes(url.pathname)
    && !matchRoutePath(url, "/api/document-content/files/:fileId") && !matchRoutePath(url, "/api/document-content/jobs/:jobId")) return false;
  const abort = new AbortController();
  const close = () => {if (!response.writableEnded) abort.abort(new Error("Document request disconnected"));};
  response.once("close", close); request.once("aborted", close);
  try {return await handleDocumentContentRequest(request, response, url, context, abort.signal);}
  finally {response.off("close", close); request.off("aborted", close);}
}
