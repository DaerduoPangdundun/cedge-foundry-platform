import {readNativeJsonBodyWithSchema} from "../../http/read_native_json_body_with_schema.js";
import {deleteObjectSetBodySchema,saveObjectSetBodySchema,objectQueryBodySchema} from "../../platform/objects/http/object_route_request_schemas.js";
import type { IncomingMessage, ServerResponse } from "node:http";
import { MAX_REQUEST_BODY_BYTES, sendJson } from "../../http/http.js";
import { matchRoutePath } from "../../http/route_helpers.js";
import {
  objectQueryRouteRequest,
  ObjectRouteError,
  readObjectSetQueryRequestBody,
  readDeleteSavedObjectSetRequestBody,
  readSaveObjectSetRequestBody,
  savedObjectSetReadRouteOptions,
  savedObjectSetRouteLimit
} from "../../platform/objects/http/route_model.js";
import type {
  PlatformObjectService,
  PlatformObjectSetAccessMode
} from "../../core/runtime/platform_runtime_services.js";
import type { PlatformProjectService } from "../../platform/projects/platform_project_contract.js";
import {
  routeObjectSetPrincipal,
  type RouteObjectSetPrincipalContext
} from "../access/route_object_set_principal.js";
import {nativeObjectSourceRouteReadAccessRequest as routeObjectReadAccessRequest,
  nativeObjectSourceRouteAccessRequest as routeObjectSetAccessRequest} from "../capabilities/native_object_source_access.js";

export interface ObjectSetRouteContext extends RouteObjectSetPrincipalContext {
  objects: PlatformObjectService;
  projects?: PlatformProjectService;
}

export interface ObjectSetRouteDependencies {
  requireObjectScopeAccess(
    request: IncomingMessage,
    url: URL,
    context: ObjectSetRouteContext,
    mode: PlatformObjectSetAccessMode
  ): Promise<void>;
}

export async function handleObjectSetRoutes(
  request: IncomingMessage,
  response: ServerResponse,
  url: URL,
  context: ObjectSetRouteContext,
  dependencies: ObjectSetRouteDependencies
): Promise<boolean> {
  const { objects } = context;
  const { requireObjectScopeAccess } = dependencies;

  if (request.method === "GET" && url.pathname === "/api/object-sets/saved") {
    if (!objects.listSavedObjectSets) throw new ObjectRouteError("saved ObjectSets are not supported", 501);
    await requireObjectScopeAccess(request, url, context, "read");
    sendJson(response, await objects.listSavedObjectSets(
      savedObjectSetRouteLimit(url),
      await routeObjectSetAccessRequest(request, url, "read", context)
    ));
    return true;
  }

  const savedObjectSetRoute = matchRoutePath(url, "/api/object-sets/saved/:objectSetId");
  if (request.method === "GET" && savedObjectSetRoute) {
    if (!objects.getSavedObjectSet) throw new ObjectRouteError("saved ObjectSets are not supported", 501);
    await requireObjectScopeAccess(request, url, context, "read");
    const objectSet = await objects.getSavedObjectSet(
      savedObjectSetRoute.objectSetId,
      await routeObjectSetAccessRequest(request, url, "read", context),
      savedObjectSetReadRouteOptions(url)
    );
    if (!objectSet) {
      sendJson(response, { error: "saved object set not found" }, 404);
      return true;
    }
    if (objectSet.access && !objectSet.access.ok) {
      sendJson(response, { error: "saved object set access denied", access: objectSet.access }, 403);
      return true;
    }
    sendJson(response, objectSet);
    return true;
  }

  if (request.method === "DELETE" && savedObjectSetRoute) {
    if (!objects.deleteSavedObjectSet) throw new ObjectRouteError("saved ObjectSet deletion is not supported", 501);
    await requireObjectScopeAccess(request, url, context, "write");
    const principal = await routeObjectSetPrincipal(request, url, context);
    const access = await routeObjectSetAccessRequest(request, url, "write", context, principal);
    const deleted = await objects.deleteSavedObjectSet(
      savedObjectSetRoute.objectSetId,
      await readNativeJsonBodyWithSchema(request, MAX_REQUEST_BODY_BYTES, deleteObjectSetBodySchema, readDeleteSavedObjectSetRequestBody),
      access
    );
    if (!deleted) {
      sendJson(response, { error: "saved object set not found" }, 404);
      return true;
    }
    sendJson(response, deleted);
    return true;
  }

  if (request.method === "POST" && url.pathname === "/api/object-sets/save") {
    if (!objects.saveObjectSet) throw new ObjectRouteError("saved ObjectSets are not supported", 501);
    await requireObjectScopeAccess(request, url, context, "write");
    const principal = await routeObjectSetPrincipal(request, url, context);
    const access = await routeObjectSetAccessRequest(request, url, "write", context, principal);
    const body = await readNativeJsonBodyWithSchema(request, MAX_REQUEST_BODY_BYTES, saveObjectSetBodySchema, readSaveObjectSetRequestBody);
    sendJson(response, await objects.saveObjectSet(
      {
        ...body,
        owner: principal.id
      },
      access
    ));
    return true;
  }

  if (request.method === "GET" && url.pathname === "/api/object-sets/search") {
    await requireObjectScopeAccess(request, url, context, "read");
    sendJson(response, await objects.objectSet(
      objectQueryRouteRequest(url),
      await routeObjectReadAccessRequest(request, url, context)
    ));
    return true;
  }

  if (request.method === "POST" && url.pathname === "/api/object-sets/query") {
    await requireObjectScopeAccess(request, url, context, "read");
    sendJson(response, await objects.objectSet(
      await readNativeJsonBodyWithSchema(request, MAX_REQUEST_BODY_BYTES, objectQueryBodySchema, readObjectSetQueryRequestBody),
      await routeObjectReadAccessRequest(request, url, context)
    ));
    return true;
  }

  return false;
}
