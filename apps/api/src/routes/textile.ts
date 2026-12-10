import type { IncomingMessage, ServerResponse } from "node:http";
import { z } from "zod";
import { TEXTILE_APP_KEY, TEXTILE_ROLES, TEXTILE_STATE_FILE, TEXTILE_STATE_RESOURCE_ID, type TextileRole } from "#shared/textile";
import type { PlatformAuthService } from "../platform/identity/platform_auth.js";
import type { PlatformProjectService } from "../platform/projects/platform_project_contract.js";
import { projectPrincipalRole } from "../platform/projects/model/platform_project_model.js";
import { projectServiceAccessElevation } from "../platform/projects/access/platform_project_access_elevation.js";
import { HttpRouteError, readJsonBodyWithSchema } from "../http/route_helpers.js";
import { sendJson } from "../http/http.js";
import { requireRouteProjectAccess, type RouteProjectAccessResult } from "./access/route_project_access.js";
import { rejectApplicationTokenForUnsupportedRoute } from "./applications/application_restrictions.js";
import { applyTextileCommand, textileCommandAllowed, textileWorkspace, TextileDomainError, validateTextileState } from "../textile/textile_domain.js";

const commandSchema = z.object({
  commandId: z.string().min(1).max(100), expectedRevision: z.number().int().nonnegative(),
  command: z.string().min(1).max(100), payload: z.record(z.string(), z.unknown()),
}).strict();
function rolesForAccess(access: RouteProjectAccessResult): TextileRole[] {
  if (access.unrestricted || access.project && projectPrincipalRole(access.project, { actor: access.actor, groups: access.actorGroups }) === "owner") return [...TEXTILE_ROLES];
  const bindings = access.project?.metadata?.textileRoleBindings;
  const assigned = bindings && typeof bindings === "object" && !Array.isArray(bindings) ? (bindings as Record<string, unknown>)[access.actor!] : undefined;
  return Array.isArray(assigned) ? TEXTILE_ROLES.filter(role => assigned.includes(role)) : [];
}
export async function handleTextileRoutes(request: IncomingMessage, response: ServerResponse, url: URL, context: { projects: PlatformProjectService; auth?: PlatformAuthService }): Promise<boolean> {
  if (!url.pathname.startsWith("/api/textile")) return false;
  rejectApplicationTokenForUnsupportedRoute(request);
  if (!["/api/textile/workspace", "/api/textile/commands"].includes(url.pathname)) { sendJson(response, { error: "textile route not found" }, 404); return true; }
  const write = url.pathname === "/api/textile/commands";
  if (request.method !== (write ? "POST" : "GET")) { sendJson(response, { error: "method not allowed" }, 405); return true; }
  const projectId = url.searchParams.get("projectId")?.trim();
  const access = await requireRouteProjectAccess(request, { auth: context.auth, projects: context.projects, scope: { projectId }, mode: write ? "write" : "read", area: "textile" });
  if (access.project?.metadata?.appKey !== TEXTILE_APP_KEY) throw new HttpRouteError("project is not a textile application", 404);
  const roles = rolesForAccess(access);
  if (!roles.length) throw new HttpRouteError("textile job role has not been assigned", 403);
  const body = write ? await readJsonBodyWithSchema(request, commandSchema) : undefined;
  if (body && !textileCommandAllowed(body.command, roles, body.payload)) throw new HttpRouteError("textile command is not permitted for this job role", 403);
  const storageAccess = { ...access.accessOptions, ...projectServiceAccessElevation("textile-business-ledger", write ? "commit authorized textile business command" : "read role-filtered textile workspace", { projectId, resourceId: TEXTILE_STATE_RESOURCE_ID }) };
  if (!context.projects.getResource) throw new HttpRouteError("textile project resource service is unavailable", 503);
  const resource = (await context.projects.getResource(projectId!, TEXTILE_STATE_RESOURCE_ID, storageAccess)).resource;
  if (!resource || resource.metadata?.appKey !== TEXTILE_APP_KEY) throw new HttpRouteError("textile ledger is unavailable", 409);
  const listing = await context.projects.listResourceFiles(projectId!, resource.resourceId, { ...storageAccess, limit: 100 });
  const candidates = listing.items.filter(file => file.fileName === TEXTILE_STATE_FILE);
  if (candidates.length !== 1) throw new HttpRouteError("textile ledger must have exactly one active state file", 409);
  const stored = await context.projects.readResourceFile(projectId!, resource.resourceId, candidates[0]!.fileId, storageAccess);
  let source;
  try { source = validateTextileState(JSON.parse(Buffer.from(stored.content).toString("utf8")), projectId!); }
  catch (error) {
    if (error instanceof TextileDomainError) { sendJson(response, { error: error.message }, error.status); return true; }
    throw new HttpRouteError("textile ledger is not valid JSON", 409);
  }
  if (!write) { sendJson(response, textileWorkspace(source, roles, access.project!.name)); return true; }
  try {
    // A design version binds a real file in this project, including its verified digest.
    if (body!.command === "upload_design_version") {
      const asset = await context.projects.readResourceFile(projectId!, String(body!.payload.resourceId ?? ""), String(body!.payload.fileId ?? ""), access.accessOptions);
      if (asset.file.sha256 !== body!.payload.sha256) throw new TextileDomainError("花型文件摘要与项目中保存的文件不一致。", 409);
    }
    const applied = applyTextileCommand(source, body!, { projectId: projectId!, actor: access.actor!, roles, occurredAt: new Date().toISOString() });
    if (!applied.replayed) {
      if (!context.projects.replaceResourceFiles) throw new HttpRouteError("versioned textile storage is unavailable", 503);
      const serialized = JSON.stringify(applied.state);
      if (Buffer.byteLength(serialized, "utf8") > 6 * 1024 * 1024) throw new TextileDomainError("台账超过试点单文件容量，须先迁移事件存储。", 409);
      await context.projects.replaceResourceFiles(projectId!, resource.resourceId, {
        ...storageAccess, expectedUpdatedAt: resource.updatedAt,
        files: [{ fileName: TEXTILE_STATE_FILE, mimeType: "application/json", contentBase64: Buffer.from(serialized).toString("base64") }],
      });
    }
    sendJson(response, { ...textileWorkspace(applied.state, roles, access.project!.name), replayed: applied.replayed });
  } catch (error) {
    if (error instanceof TextileDomainError) { sendJson(response, { error: error.message }, error.status); return true; }
    throw error;
  }
  return true;
}
