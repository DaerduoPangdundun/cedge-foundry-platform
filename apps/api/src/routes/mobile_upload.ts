import {bodylessMutationRequestSchema} from "../http/bodyless_mutation_request_schema.js";
import {readJsonBodyWithLimitAndSchema} from "../http/route_helpers.js";
import type { IncomingMessage, ServerResponse } from "node:http";
import { z } from "zod";
import type { PlatformMobileUploadInitiateRequest } from "#shared";
import { readBuffer, sendJson } from "../http/http.js";
import { HttpRouteError, matchRoutePath, readJsonBodyWithSchema, sendRouteError } from "../http/route_helpers.js";
import { requestRequiredTextSchema, requestStrictObject } from "../http/request_schema.js";
import type { PlatformAuthService } from "../platform/identity/platform_auth.js";
import {
  PLATFORM_MOBILE_UPLOAD_MAX_CHUNK_BYTES,
  type PlatformMobileUploadService
} from "../platform/mobile/platform_mobile_upload_service.js";
import { requireRouteSessionUser, routeSessionTenantScope } from "./route_auth.js";

const initiateSchema = requestStrictObject({
  fileName: requestRequiredTextSchema.max(255),
  mediaType: requestRequiredTextSchema.max(200),
  sizeBytes: z.number().int().positive(),
  sha256: z.string().regex(/^[a-f0-9]{64}$/u),
  chunkSizeBytes: z.number().int().optional()
}) satisfies z.ZodType<PlatformMobileUploadInitiateRequest>;

interface MobileUploadRouteContext { auth?: PlatformAuthService; uploads: PlatformMobileUploadService }

export async function handleMobileUploadRoutes(
  request: IncomingMessage,
  response: ServerResponse,
  url: URL,
  context: MobileUploadRouteContext
): Promise<boolean> {
  if (!/^\/api\/mobile\/uploads(?:\/|$)/u.test(url.pathname)) return false;
  try {
    const session = await requireNativeSession(request, context.auth);
    const actor = { userId: session.user.userId };
    const tenant = routeSessionTenantScope(session);
    if (request.method === "POST" && url.pathname === "/api/mobile/uploads") {
      sendJson(response, await context.uploads.initiate(await readJsonBodyWithSchema(request, initiateSchema), actor, tenant), 201);
      return true;
    }
    const chunk = matchRoutePath(url, "/api/mobile/uploads/:uploadId/chunks/:index");
    if (request.method === "PUT" && chunk) {
      const index = Number(chunk.index);
      if (!Number.isSafeInteger(index) || index < 0) throw new HttpRouteError("upload chunk index is invalid", 400);
      const digest = header(request, "x-content-sha256");
      if (!digest) throw new HttpRouteError("x-content-sha256 header is required", 400);
      const bytes = await readBuffer(request, PLATFORM_MOBILE_UPLOAD_MAX_CHUNK_BYTES);
      sendJson(response, await context.uploads.putChunk(chunk.uploadId, index, bytes, digest, actor, tenant));
      return true;
    }
    const complete = matchRoutePath(url, "/api/mobile/uploads/:uploadId/complete");
    if (request.method === "POST" && complete) {
      await readJsonBodyWithLimitAndSchema(request, 1024, bodylessMutationRequestSchema);
      sendJson(response, await context.uploads.complete(complete.uploadId, actor, tenant));
      return true;
    }
    const upload = matchRoutePath(url, "/api/mobile/uploads/:uploadId");
    if (request.method === "GET" && upload) {
      sendJson(response, await context.uploads.status(upload.uploadId, actor, tenant));
      return true;
    }
    if (request.method === "DELETE" && upload) {
      await readJsonBodyWithLimitAndSchema(request, 1024, bodylessMutationRequestSchema);
      sendJson(response, await context.uploads.cancel(upload.uploadId, actor, tenant));
      return true;
    }
    sendJson(response, { error: "mobile upload endpoint not found" }, 404);
  } catch (error) {
    sendRouteError(response, error);
  }
  return true;
}

async function requireNativeSession(request: IncomingMessage, auth: PlatformAuthService | undefined) {
  const session = await requireRouteSessionUser(request, auth);
  if (session.principal?.source !== "verified_session" || session.session?.credentialSource !== "bearer" || !session.session.nativeDevice) {
    throw new HttpRouteError("a device-bound native Bearer session is required", 403);
  }
  return session;
}

function header(request: IncomingMessage, name: string): string | undefined {
  const value = request.headers[name];
  return (Array.isArray(value) ? value[0] : value)?.trim();
}
