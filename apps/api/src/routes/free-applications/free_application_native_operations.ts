import type { IncomingMessage, ServerResponse } from "node:http";
import { z } from "zod";
import { PLATFORM_FREE_APPLICATION_RESOURCE_TYPE } from "#shared/applications";
import { bindPlatformModelAccessContext } from "../../platform/model-resources/platform_model_access_context.js";
import type { FreeApplicationContext } from "../../platform/applications/runtime/free_application_context.js";
import { createRouteAipModelAccess } from "../../http/route_aip_model_access.js";
import { requestHasApplicationToken } from "../../http/application_token_header.js";
import { matchRoutePath, readJsonBodyWithLimitAndSchema, HttpRouteError } from "../../http/route_helpers.js";
import { requestStrictObject, requestJsonObjectSchema, requestIdSchema } from "../../http/request_schema.js";
import { sendJson } from "../../http/http.js";
import { requireRouteProjectAccess } from "../access/route_project_access.js";
import { requireRouteSessionUser } from "../route_auth.js";
const callSchema = requestStrictObject({ alias: z.string().regex(/^[a-zA-Z][a-zA-Z0-9_-]{0,63}$/u), input: requestJsonObjectSchema, idempotencyKey: requestIdSchema.max(128) });
const emptySchema = requestStrictObject({});
const windowSchema = requestStrictObject({ offset: z.number().int().nonnegative().optional(), limit: z.number().int().min(1).max(196608).optional() });
const indexSchema = requestStrictObject({ startOrdinal: z.number().int().nonnegative().optional(), limit: z.number().int().min(1).max(100).optional(), kinds: z.array(z.enum(["vector", "text", "image", "clip", "context"])).max(5).optional(), text: z.string().min(1).max(128).optional() });
export async function nativeApplicationRouteAccess(request: IncomingMessage, context: FreeApplicationContext, authorized: Awaited<ReturnType<typeof requireRouteProjectAccess>>, projectId: string, resourceId: string, write: boolean) {
    if (requestHasApplicationToken(request))
        throw new HttpRouteError("Native application authoring and jobs do not support application SDK credentials.", 403);
    if (!context.auth)
        throw new HttpRouteError("Authentication unavailable.", 503);
    const session = await requireRouteSessionUser(request, context.auth);
    if (session.principal?.source !== "verified_session")
        throw new HttpRouteError("Native application jobs require a verified primary session.", 403);
    return bindPlatformModelAccessContext({ organizationId: authorized.organizationId, spaceId: authorized.spaceId, projectId, resourceId, resourceType: PLATFORM_FREE_APPLICATION_RESOURCE_TYPE,
        mode: write ? "use" as const : "read" as const, principal: authorized.principal }, createRouteAipModelAccess(request, context.auth, session), context.auth.captureModelAuthorityCredential ? () => context.auth!.captureModelAuthorityCredential!(request) : undefined, { additionalAuthority: requestHasApplicationToken(request) });
}
export async function handleFreeApplicationNativeOperationRoutes(request: IncomingMessage, response: ServerResponse, url: URL, context: FreeApplicationContext): Promise<boolean> {
    const catalog = matchRoutePath(url, "/api/free-apps/:resourceId/native-operations/catalog");
    const call = matchRoutePath(url, "/api/free-apps/:resourceId/native-operations/call"), status = matchRoutePath(url, "/api/free-apps/:resourceId/native-operations/jobs/:handle/status"), cancel = matchRoutePath(url, "/api/free-apps/:resourceId/native-operations/jobs/:handle/cancel"), window = matchRoutePath(url, "/api/free-apps/:resourceId/native-operations/jobs/:handle/window"), index = matchRoutePath(url, "/api/free-apps/:resourceId/native-operations/jobs/:handle/index");
    const route = catalog ?? call ?? status ?? cancel ?? window ?? index;
    if (!route)
        return false;
    if (requestHasApplicationToken(request))
        throw new HttpRouteError("Native application authoring and jobs do not support application SDK credentials.", 403);
    response.setHeader("Cache-Control", "private, no-store");
    if (request.method !== (status || catalog ? "GET" : "POST"))
        throw new HttpRouteError("Native operation method not allowed.", 405);
    const service = context.nativeConsumer;
    if (!service || !context.auth)
        throw new HttpRouteError("Native application consumer is unavailable.", 503);
    const projectId = url.searchParams.get("projectId") ?? "", version = Number(url.searchParams.get("version")), artifactSha256 = url.searchParams.get("artifactSha256") ?? "";
    if (!projectId || !catalog && (!Number.isSafeInteger(version) || version < 1 || !/^[a-f0-9]{64}$/u.test(artifactSha256)))
        throw new HttpRouteError("An exact application publication is required.", 400);
    const write = Boolean(catalog || call || cancel), authorized = await requireRouteProjectAccess(request, { ...context, scope: { projectId, resourceId: route.resourceId, resourceType: PLATFORM_FREE_APPLICATION_RESOURCE_TYPE }, mode: write ? "write" : "read", area: "native application" });
    const access = await nativeApplicationRouteAccess(request, context, authorized, projectId, route.resourceId, write);
    const controller = new AbortController(), abort = () => controller.abort(new Error("Native application request disconnected.")), close = () => { if (!response.writableEnded)
        abort(); };
    request.once("aborted", abort);
    response.once("close", close);
    try {
        const scope = { projectId, applicationResourceId: route.resourceId, version, artifactSha256, access, signal: controller.signal };
        let result: unknown;
        if (request.method === "GET" && catalog)
            result = await service.catalog(access, { sourceResourceId: url.searchParams.get("sourceResourceId") ?? "", branchName: url.searchParams.get("branchName") ?? undefined });
        else if (request.method === "POST" && call)
            result = await service.call(scope, await readJsonBodyWithLimitAndSchema(request, 65536, callSchema));
        else if (request.method === "GET" && status)
            result = await service.status(scope, status.handle);
        else if (request.method === "POST" && cancel) {
            await readJsonBodyWithLimitAndSchema(request, 1024, emptySchema);
            result = await service.cancel(scope, cancel.handle);
        }
        else if (request.method === "POST" && window)
            result = await service.window(scope, window.handle, await readJsonBodyWithLimitAndSchema(request, 4096, windowSchema));
        else if (request.method === "POST" && index)
            result = await service.index(scope, index.handle, await readJsonBodyWithLimitAndSchema(request, 4096, indexSchema));
        controller.signal.throwIfAborted();
        sendJson(response, result, call ? 202 : 200);
        return true;
    }
    finally {
        request.removeListener("aborted", abort);
        response.removeListener("close", close);
    }
}
