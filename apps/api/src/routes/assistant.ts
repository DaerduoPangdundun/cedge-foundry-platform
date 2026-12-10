import type { IncomingMessage, ServerResponse } from "node:http";
import type { AskRequest } from "#shared";
import { z } from "zod";
import { sendJson } from "../http/http.js";
import { readJsonBodyWithSchema } from "../http/route_helpers.js";
import { requestPositiveIntegerSchema, requestRequiredTextSchema, requestStrictObject } from "../http/request_schema.js";
import type { PlatformAssistantService } from "../core/runtime/platform_runtime_services.js";
import type { PlatformAuthService } from "../platform/identity/platform_auth.js";
import type { PlatformProjectService } from "../platform/projects/platform_project_contract.js";
import { projectContextFiltersFromUrl } from "../platform/projects/access/project_context_filtering.js";
import { requireRouteUser } from "./route_auth.js";
import { requireRouteProjectAccess } from "./access/route_project_access.js";

interface AssistantRouteContext {
  assistant: PlatformAssistantService;
  projects?: PlatformProjectService;
  auth?: PlatformAuthService;
}

const askRequestSchema = requestStrictObject({
  question: requestRequiredTextSchema,
  useLlm: z.boolean().optional(),
  limit: requestPositiveIntegerSchema.max(100).optional()
}) satisfies z.ZodType<AskRequest>;

export async function handleAssistantRoutes(
  request: IncomingMessage,
  response: ServerResponse,
  url: URL,
  context: AssistantRouteContext
): Promise<boolean> {
  if (request.method !== "POST" || url.pathname !== "/api/ask") {
    return false;
  }

  await requireRouteUser(request, context.auth);
  const filters = projectContextFiltersFromUrl(url);
  const access = await requireRouteProjectAccess(request, {
    auth: context.auth,
    projects: context.projects,
    scope: filters,
    mode: "read",
    area: "assistant"
  });
  const body = await readJsonBodyWithSchema(request, askRequestSchema);

  const answer = await context.assistant.answer(body.question, {
    useLlm: body.useLlm ?? true,
    limit: body.limit ?? 10,
    scope: {
      ...filters,
      ...access.accessOptions,
      ...(access.actor ? { actor: access.actor } : {}),
      ...(access.actorGroups ? { actorGroups: access.actorGroups } : {})
    }
  });
  sendJson(response, answer);
  return true;
}
