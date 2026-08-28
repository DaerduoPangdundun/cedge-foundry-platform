import type { IncomingMessage, ServerResponse } from "node:http";
import { z } from "zod";
import type {
  DocumentContentBatchRequest,
  DocumentContentExtractRequest
} from "#shared/content";
import { sendJson } from "../http/http.js";
import { matchRoutePath, readJsonBodyWithSchema, readPositiveIntegerQueryParam } from "../http/route_helpers.js";
import { requestIdSchema, requestPositiveIntegerSchema, requestStrictObject } from "../http/request_schema.js";
import type { PlatformDocumentContentService } from "../core/runtime/platform_runtime_services.js";
import {
  PLATFORM_PERMISSION_PLATFORM_ADMIN,
  type PlatformAuthService
} from "../platform/identity/platform_auth.js";
import type { PlatformProjectService } from "../platform/projects/platform_project_contract.js";
import { projectContextFiltersFromUrl } from "../platform/projects/project_context_filtering.js";
import { requireRoutePermission, requireRouteUser } from "./route_auth.js";
import { requireRouteProjectAccess, type RouteProjectAccessMode } from "./route_project_access.js";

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
  mode: RouteProjectAccessMode
) {
  const filters = projectContextFiltersFromUrl(url);
  const access = await requireRouteProjectAccess(request, {
    auth: context.auth,
    projects: context.projects,
    scope: filters,
    mode,
    area: "document content"
  });
  return {
    ...filters,
    ...access.accessOptions,
    ...(access.actor ? { actor: access.actor } : {}),
    ...(access.actorGroups ? { actorGroups: access.actorGroups } : {})
  };
}

export async function handleDocumentContentRoutes(
  request: IncomingMessage,
  response: ServerResponse,
  url: URL,
  context: DocumentContentRouteContext
): Promise<boolean> {
  const { documentContent } = context;

  if (request.method === "GET" && url.pathname === "/api/document-content") {
    await requireRouteUser(request, context.auth);
    const scope = await documentContentScope(request, url, context, "read");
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
    const scope = await documentContentScope(request, url, context, "read");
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
    const scope = await documentContentScope(request, url, context, "write");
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
    const scope = await documentContentScope(request, url, context, "write");
    const body = await readJsonBodyWithSchema(request, documentContentBatchRequestSchema);
    const result = await documentContent.batch(body, scope);
    sendJson(response, result, result.ok ? 200 : 207);
    return true;
  }

  if (request.method === "GET" && url.pathname === "/api/document-content/jobs") {
    await requireRouteUser(request, context.auth);
    const scope = await documentContentScope(request, url, context, "read");
    const limit = readPositiveIntegerQueryParam(url, "limit", 20);
    sendJson(response, await documentContent.listJobs(limit, scope));
    return true;
  }

  const documentContentJobRoute = matchRoutePath(url, "/api/document-content/jobs/:jobId");
  if (request.method === "GET" && documentContentJobRoute) {
    await requireRouteUser(request, context.auth);
    const scope = await documentContentScope(request, url, context, "read");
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
