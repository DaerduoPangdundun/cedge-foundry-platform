import type { IncomingMessage, ServerResponse } from "node:http";
import { z } from "zod";
import { PLATFORM_FREE_APPLICATION_RESOURCE_TYPE, freeApplicationTextDownload } from "#shared/applications";
import { sendJson } from "../../http/http.js";
import { HttpRouteError, matchRoutePath, readJsonBodyWithLimitAndSchema } from "../../http/route_helpers.js";
import { requestStrictObject } from "../../http/request_schema.js";
import { freeApplicationPublication, resolveFreeApplicationBridge } from "../../platform/applications/publication/free_application_publication.js";
import { createFreeApplicationTextExportStore, type FreeApplicationTextExportScope } from "../../platform/applications/documents/free_application_text_exports.js";
import type { PlatformProjectService } from "../../platform/projects/platform_project_contract.js";
import type { FreeApplicationRouteContext } from "../free_applications.js";
import { requireRouteProjectAccess } from "../access/route_project_access.js";

const stores = new WeakMap<PlatformProjectService, ReturnType<typeof createFreeApplicationTextExportStore>>();
const schema = requestStrictObject({ fileName: z.string(), content: z.string(), mimeType: z.string() });

export async function handleFreeApplicationTextExportRoutes(request: IncomingMessage, response: ServerResponse, url: URL, context: FreeApplicationRouteContext): Promise<boolean> {
  const collection = matchRoutePath(url, "/api/free-apps/:resourceId/text-exports");
  const item = matchRoutePath(url, "/api/free-apps/:resourceId/text-exports/:exportId");
  const route = collection ?? item;
  if (!route) return false;
  if (!(collection && request.method === "POST") && !(item && ["GET", "DELETE"].includes(request.method ?? ""))) throw new HttpRouteError("application export method not allowed", 405);
  const projectId = url.searchParams.get("projectId")?.trim();
  const access = await requireRouteProjectAccess(request, { ...context,
    scope: { ...(projectId ? { projectId } : {}), resourceId: route.resourceId, resourceType: PLATFORM_FREE_APPLICATION_RESOURCE_TYPE },
    mode: "read", area: "free application export"
  });
  const resource = access.resource!, projects = context.projects!;
  const publication = freeApplicationPublication(resource);
  if (resource.status !== "active" || !publication) throw new HttpRouteError("application publication is unavailable", 409);
  if (url.searchParams.get("version") !== String(publication.version)) throw new HttpRouteError("application publication changed; reload the application", 409);
  await resolveFreeApplicationBridge({ projects, agents: context.agents, projectId: resource.projectId, access: access.accessOptions, bridge: publication.bridge });
  const scope: FreeApplicationTextExportScope = { organizationId: access.organizationId, spaceId: access.spaceId, actor: access.actor!,
    projectId: resource.projectId, resourceId: resource.resourceId, version: publication.version };
  let store = stores.get(projects);
  if (!store) { store = createFreeApplicationTextExportStore(); stores.set(projects, store); }
  response.setHeader("Cache-Control", "private, no-store");
  response.setHeader("X-Content-Type-Options", "nosniff");
  if (collection && request.method === "POST") {
    // Keep the platform's 10 MiB HTTP envelope ceiling; decoded text is additionally bounded to 2 MiB.
    const body = await readJsonBodyWithLimitAndSchema(request, 10 * 1024 * 1024, schema);
    let validated: ReturnType<typeof freeApplicationTextDownload>;
    try { validated = freeApplicationTextDownload(body); }
    catch (error) { const message = error instanceof Error ? error.message : "Invalid application text export"; throw new HttpRouteError(message, message.includes("2 MiB") ? 413 : 400); }
    sendJson(response, store.create(scope, validated.request, validated.bytes), 201);
  } else if (item && request.method === "DELETE") {
    await readJsonBodyWithLimitAndSchema(request, 1024, z.object({}).strict());
    store.revoke(scope, item!.exportId); sendJson(response, { ok: true });
  } else {
    const entry = store.get(scope, item!.exportId);
    const asciiName = entry.request.fileName.replace(/[^\x20-\x7e]/gu, "_");
    response.setHeader("Content-Type", `${entry.request.mimeType};charset=utf-8`);
    response.setHeader("Content-Length", entry.content.length);
    const encodedName = encodeURIComponent(entry.request.fileName).replace(/['()*]/gu, char => `%${char.charCodeAt(0).toString(16).toUpperCase()}`);
    response.setHeader("Content-Disposition", `attachment; filename="${asciiName}"; filename*=UTF-8''${encodedName}`);
    response.writeHead(200); response.end(entry.content);
  }
  return true;
}
