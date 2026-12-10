import type {IncomingMessage} from "node:http";
import {z} from "zod";
import type {ToolResultRecord} from "#shared";
import {PLATFORM_FREE_APPLICATION_RESOURCE_TYPE} from "#shared/applications";
import {freeApplicationPublication} from "../../platform/applications/publication/free_application_publication.js";
import {HttpRouteError} from "../../http/route_helpers.js";
import {requireToolResultProjectFileSourceAccess, type ToolResultSourceAccessContext} from "./tool_result_source_access.js";

const object = (value: unknown): Record<string, unknown> => value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
const id = z.string().trim().min(1).max(200), sha = z.string().regex(/^[a-f0-9]{64}$/u);
const requestedSources = z.array(z.object({fileId: id, sha256: sha}).strict()).max(8);
const sealedSources = z.array(z.object({fileId: id, resourceId: id, sha256: sha}).strict()).max(8);

/** Optional planning capability: a cached proposal inherits the current access to every original file. */
export async function requireReadonlyTaskResultSourceAccess(request: IncomingMessage,
  context: ToolResultSourceAccessContext, record: ToolResultRecord): Promise<boolean> {
  if (record.tool.name !== "agent.plan_readonly_task") return false;
  const result = object(record.result), input = object(record.input), binding = object(input.applicationBinding);
  const requested = requestedSources.safeParse(input.sources), sealed = sealedSources.safeParse(result.sources);
  if (result.ok !== true || result.kind !== "readonly_task_plan" || result.status !== "proposal" || result.executed !== false
    || result.instructionsExecuted !== false || !requested.success || !sealed.success || requested.data.length !== sealed.data.length
    || !id.safeParse(binding.resourceId).success || !Number.isSafeInteger(binding.version) || Number(binding.version) < 1
    || sealed.data.some(source => !requested.data.some(original => original.fileId === source.fileId && original.sha256 === source.sha256))) {
    throw new HttpRouteError("The sealed task proposal source references are invalid.", 409);
  }
  const access = await requireToolResultProjectFileSourceAccess(request, context, record, sealed.data);
  if (input.actor !== access.actor) throw new HttpRouteError("The task proposal belongs to another actor.", 404);
  const resource = (await context.projects!.getResource!(record.projectId!, String(binding.resourceId), access)).resource;
  const publication = resource && freeApplicationPublication(resource), bridge = publication?.bridge;
  if (!resource || resource.projectId !== record.projectId || resource.resourceId !== binding.resourceId || resource.status !== "active"
    || resource.resourceType !== PLATFORM_FREE_APPLICATION_RESOURCE_TYPE || !bridge?.agent || !bridge.tools.includes(record.tool.name)
    || bridge.agent.resourceId !== record.resourceId || bridge.agent.agentId !== input.agentId || record.resourceType !== "runtime-agent"
    || sealed.data.some(source => !bridge.resourceIds.includes(source.resourceId))) {
    throw new HttpRouteError("The task proposal is outside the current application's authorized scope.", 404);
  }
  const agent = (await context.projects!.getResource!(record.projectId!, bridge.agent.resourceId, access)).resource;
  if (!agent || agent.projectId !== record.projectId || agent.resourceId !== bridge.agent.resourceId || agent.status !== "active" || agent.resourceType !== "runtime-agent") {
    throw new HttpRouteError("The task proposal's current Agent resource access is unavailable.", 404);
  }
  return true;
}
