import type { IncomingMessage, ServerResponse } from "node:http";
import { once } from "node:events";
import type {
  ActionAttachmentUploadResponse,
  ActionMediaUploadResponse,
  ActionTypeId
} from "#shared/actions";
import {
  actionTypeForScopeWithOverlays
} from "../../actions/registry/service.js";
import type {
  PlatformActionService,
  PlatformFoundryConfigService,
  PlatformObjectService
} from "../../core/runtime/platform_runtime_services.js";
import type { PlatformPersistenceService } from "../../core/persistence/platform_persistence_service.js";
import {
  ACTION_ATTACHMENT_MAX_BYTES,
  type ActionAttachmentService
} from "../../actions/attachments/action_attachment_service.js";
import {
  ACTION_MEDIA_UPLOAD_MAX_BYTES,
  type ActionMediaService
} from "../../actions/attachments/action_media_service.js";
import { sendJson } from "../../http/http.js";
import { requireMultipartFile } from "../../http/multipart.js";
import { HttpRouteError, matchRoutePath, readPositiveIntegerQueryParam, sendRouteError } from "../../http/route_helpers.js";
import type { PlatformProjectService } from "../../platform/projects/platform_project_contract.js";
import type { PlatformTenantScope } from "../../platform/tenancy/platform_tenant_scope.js";
import type { PlatformAuthService } from "../../platform/identity/platform_auth.js";
import { routeObjectSetAccessRequest, routeObjectSetPrincipal } from "../access/route_object_set_principal.js";
import { requireRouteProjectAccess } from "../access/route_project_access.js";
import { listProjectMediaSetItems, readProjectMediaSetItem } from "../../pipeline/outputs/project_media_set_read.js";
import { actionScopeFromUrl } from "./action_route_common.js";

export interface ActionMediaRouteContext {
  actions: PlatformActionService;
  foundryConfig?: PlatformFoundryConfigService;
  objects?: PlatformObjectService;
  projects?: PlatformProjectService;
  auth?: PlatformAuthService;
  persistence?: PlatformPersistenceService;
  attachments?: ActionAttachmentService;
  media?: ActionMediaService;
}

export async function handleActionMediaRoutes(
  request: IncomingMessage,
  response: ServerResponse,
  url: URL,
  context: ActionMediaRouteContext,
  actionTenant: PlatformTenantScope
): Promise<boolean> {
  const mediaItemsRoute = matchRoutePath(url, "/api/media-sets/:mediaSourceRid/items");
  if (request.method === "GET" && mediaItemsRoute) {
    try {
      const scope = actionScopeFromUrl(url);
      if (!scope.projectId) throw new HttpRouteError("Media Set read requires projectId", 400);
      if (!actionTenant.organizationId || !actionTenant.spaceId) {
        throw new HttpRouteError("Media Set read requires verified tenant scope", 403);
      }
      const limit = readPositiveIntegerQueryParam(url, "limit", 100, 500);
      const projectAccess = await requireRouteProjectAccess(request, {
        auth: context.auth, projects: context.projects, scope, mode: "read", area: "Media Set"
      });
      const projectItems = context.projects ? await listProjectMediaSetItems({
        accessOptions: projectAccess.accessOptions,
        limit,
        mediaSetId: mediaItemsRoute.mediaSourceRid,
        projectId: scope.projectId,
        projects: context.projects
      }) : null;
      if (projectItems) {
        sendJson(response, { ok: true, kind: "media_set_items", mediaSourceRid: mediaItemsRoute.mediaSourceRid, projectId: scope.projectId, items: projectItems });
        return true;
      }
      if (!context.media) throw new HttpRouteError("Media Set read service is unavailable", 503);
      const items = await context.media.listCommitted(
        mediaItemsRoute.mediaSourceRid,
        scope.projectId,
        {
          organizationId: actionTenant.organizationId,
          spaceId: actionTenant.spaceId
        },
        limit
      );
      sendJson(response, {
        ok: true,
        kind: "media_set_items",
        mediaSourceRid: mediaItemsRoute.mediaSourceRid,
        projectId: scope.projectId,
        items: items.map((item) => ({
          mediaSourceRid: item.mediaSourceRid,
          mediaId: item.mediaId,
          fileName: item.fileName,
          contentType: item.contentType,
          sizeBytes: item.sizeBytes,
          sha256: item.sha256
        }))
      });
    } catch (error) {
      sendRouteError(response, error);
    }
    return true;
  }

  const mediaContentRoute = matchRoutePath(url, "/api/media-sets/:mediaSourceRid/items/:mediaId/content");
  if (request.method === "GET" && mediaContentRoute) {
    try {
      const scope = actionScopeFromUrl(url);
      if (!scope.projectId) throw new HttpRouteError("Media Set read requires projectId", 400);
      if (!actionTenant.organizationId || !actionTenant.spaceId) {
        throw new HttpRouteError("Media Set read requires verified tenant scope", 403);
      }
      const projectAccess = await requireRouteProjectAccess(request, {
        auth: context.auth, projects: context.projects, scope, mode: "read", area: "Media Set"
      });
      const projectItem = context.projects ? await readProjectMediaSetItem({
        accessOptions: projectAccess.accessOptions,
        mediaId: mediaContentRoute.mediaId,
        mediaSetId: mediaContentRoute.mediaSourceRid,
        projectId: scope.projectId,
        projects: context.projects
      }) : null;
      if (projectItem) {
        response.writeHead(200, {
          "Content-Type": projectItem.item.contentType,
          "Content-Length": String(projectItem.content.byteLength),
          "Cache-Control": "private, max-age=300",
          "X-Content-Type-Options": "nosniff"
        });
        response.end(projectItem.content);
        return true;
      }
      if (!context.media) throw new HttpRouteError("Media Set read service is unavailable", 503);
      const readable = await context.media.streamCommitted(
        mediaContentRoute.mediaSourceRid,
        mediaContentRoute.mediaId,
        scope.projectId,
        {
          organizationId: actionTenant.organizationId,
          spaceId: actionTenant.spaceId
        }
      );
      if (!readable) throw new HttpRouteError("Media item not found", 404);
      response.writeHead(200, {
        "Content-Type": readable.media.contentType,
        "Content-Length": String(readable.media.sizeBytes),
        "Cache-Control": "private, max-age=300",
        "X-Content-Type-Options": "nosniff"
      });
      for await (const chunk of readable.stream) {
        if (!response.write(chunk)) await once(response, "drain");
      }
      response.end();
    } catch (error) {
      sendRouteError(response, error);
    }
    return true;
  }

  const attachmentContentRoute = matchRoutePath(url, "/api/action-attachments/:attachmentId/content");
  if (request.method === "GET" && attachmentContentRoute) {
    try {
      if (!context.attachments || !context.objects) {
        throw new HttpRouteError("Action attachment read service is unavailable", 503);
      }
      const objectTypeId = url.searchParams.get("objectTypeId")?.trim();
      const objectId = url.searchParams.get("objectId")?.trim();
      if (!objectTypeId || !objectId) {
        throw new HttpRouteError("attachment read requires objectTypeId and objectId", 400);
      }
      const access = await routeObjectSetAccessRequest(request, url, "read", context);
      if (!access.organizationId || !access.spaceId) {
        throw new HttpRouteError("attachment read requires verified tenant scope", 403);
      }
      const object = await context.objects.get(objectTypeId, objectId, access);
      if (!object) throw new HttpRouteError("object or attachment not found", 404);
      const isCurrentlyReferenced = await context.attachments.objectPropertyReferencesAttachment(
        attachmentContentRoute.attachmentId,
        objectTypeId,
        objectId,
        object.properties,
        {
          organizationId: access.organizationId,
          spaceId: access.spaceId
        }
      );
      if (!isCurrentlyReferenced) throw new HttpRouteError("object or attachment not found", 404);
      const linked = await context.attachments.streamLinked(
        attachmentContentRoute.attachmentId,
        objectTypeId,
        objectId,
        {
          organizationId: access.organizationId,
          spaceId: access.spaceId
        }
      );
      if (!linked) throw new HttpRouteError("object or attachment not found", 404);
      response.writeHead(200, {
        "Content-Type": linked.attachment.contentType,
        "Content-Length": String(linked.attachment.sizeBytes),
        "Content-Disposition": attachmentContentDisposition(linked.attachment.fileName),
        "X-Content-Type-Options": "nosniff"
      });
      for await (const chunk of linked.stream) {
        if (!response.write(chunk)) await once(response, "drain");
      }
      response.end();
    } catch (error) {
      sendRouteError(response, error);
    }
    return true;
  }

  const actionTypeAttachmentRoute = matchRoutePath(
    url,
    "/api/action-types/:actionTypeId/parameters/:parameterId/attachments"
  );
  if (request.method === "POST" && actionTypeAttachmentRoute) {
    try {
      if (!context.attachments) throw new HttpRouteError("Action attachment storage is unavailable", 503);
      const scope = actionScopeFromUrl(url);
      if (!scope.projectId) throw new HttpRouteError("Action attachment upload requires projectId", 400);
      const access = await routeObjectSetAccessRequest(request, url, "use", context);
      const principal = access.principal ?? await routeObjectSetPrincipal(request, url, context);
      if (!access.organizationId || !access.spaceId || !principal.id) {
        throw new HttpRouteError("Action attachment upload requires verified tenant and principal scope", 403);
      }
      const actionTypeId = actionTypeAttachmentRoute.actionTypeId as ActionTypeId;
      const parameterId = actionTypeAttachmentRoute.parameterId;
      const action = await actionTypeForScopeWithOverlays(context, actionTypeId, scope, access);
      if (!action) throw new HttpRouteError("Action type was not found in the requested project scope", 404);
      const parameter = action.parameters.find((candidate) => candidate.id === parameterId);
      if (parameter?.type !== "attachment") {
        throw new HttpRouteError("Action parameter is not configured for attachments", 409);
      }
      const upload = requireMultipartFile(request, ACTION_ATTACHMENT_MAX_BYTES, "attachment");
      const staged = await context.attachments.stageStream(
        upload.stream(),
        upload.fileName,
        upload.mimeType,
        {
          actionTypeId,
          parameterId,
          projectId: scope.projectId,
          organizationId: access.organizationId,
          spaceId: access.spaceId,
          principalId: principal.id
        }
      );
      const body: ActionAttachmentUploadResponse = {
        ok: true,
        kind: "action_attachment_upload",
        ...staged
      };
      sendJson(response, body, 201);
    } catch (error) {
      sendRouteError(response, error);
    }
    return true;
  }

  const actionTypeMediaRoute = matchRoutePath(
    url,
    "/api/action-types/:actionTypeId/parameters/:parameterId/media"
  );
  if (request.method === "POST" && actionTypeMediaRoute) {
    try {
      if (!context.media) throw new HttpRouteError("Action media staging is unavailable", 503);
      const scope = actionScopeFromUrl(url);
      if (!scope.projectId) throw new HttpRouteError("Action media upload requires projectId", 400);
      const access = await routeObjectSetAccessRequest(request, url, "use", context);
      const principal = access.principal ?? await routeObjectSetPrincipal(request, url, context);
      if (!access.organizationId || !access.spaceId || !principal.id) {
        throw new HttpRouteError("Action media upload requires verified tenant and principal scope", 403);
      }
      const actionTypeId = actionTypeMediaRoute.actionTypeId as ActionTypeId;
      const parameterId = actionTypeMediaRoute.parameterId;
      const action = await actionTypeForScopeWithOverlays(context, actionTypeId, scope, access);
      if (!action) throw new HttpRouteError("Action type was not found in the requested project scope", 404);
      const parameter = action.parameters.find((candidate) => candidate.id === parameterId);
      if (parameter?.type !== "media_reference" || !parameter.mediaSourceRid) {
        throw new HttpRouteError("Action parameter is not bound to a governed Media Set", 409);
      }
      const upload = requireMultipartFile(request, ACTION_MEDIA_UPLOAD_MAX_BYTES, "media file");
      const staged = await context.media.stageStream(
        upload.stream(),
        upload.fileName,
        upload.mimeType,
        parameter.mediaSourceRid,
        {
          actionTypeId,
          parameterId,
          projectId: scope.projectId,
          organizationId: access.organizationId,
          spaceId: access.spaceId,
          principalId: principal.id
        }
      );
      const body: ActionMediaUploadResponse = {
        ok: true,
        kind: "action_media_upload",
        ...staged
      };
      sendJson(response, body, 201);
    } catch (error) {
      sendRouteError(response, error);
    }
    return true;
  }

  return false;
}


function attachmentContentDisposition(fileName: string): string {
  const fallback = fileName.replace(/[^\x20-\x7e]/g, "_").replace(/["\\]/g, "_") || "attachment";
  return `attachment; filename="${fallback}"; filename*=UTF-8''${encodeURIComponent(fileName)}`;
}
