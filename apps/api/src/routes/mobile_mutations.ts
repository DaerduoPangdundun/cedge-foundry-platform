import type { IncomingMessage, ServerResponse } from "node:http";
import { z } from "zod";
import type { PlatformMobileMutationBatchRequest } from "#shared";
import { sendJson } from "../http/http.js";
import { HttpRouteError, readJsonBodyWithSchema, sendRouteError } from "../http/route_helpers.js";
import { requestRequiredTextSchema, requestStrictObject } from "../http/request_schema.js";
import type { PlatformAuthService } from "../platform/identity/platform_auth.js";
import type { createPlatformMobileMutationService } from "../platform/mobile/platform_mobile_mutation_service.js";
import { requireRouteSessionUser, routeSessionTenantScope } from "./route_auth.js";
import { platformMobilePushRegistrationSchema, platformMobilePushUnregisterSchema } from "./mobile_push.js";

const mutationIdentity = {
  mutationId: requestRequiredTextSchema.max(160),
  idempotencyKey: requestRequiredTextSchema.max(240)
};
const mutationSchema = z.discriminatedUnion("kind", [
  requestStrictObject({ ...mutationIdentity, kind: z.literal("mobile.push_registration.upsert"), payload: platformMobilePushRegistrationSchema }),
  requestStrictObject({
    ...mutationIdentity,
    kind: z.literal("mobile.push_registration.revoke"),
    payload: requestStrictObject({ registrationId: requestRequiredTextSchema.max(200), ...platformMobilePushUnregisterSchema.shape })
  }),
  requestStrictObject({
    ...mutationIdentity,
    kind: z.literal("mobile.upload.cancel"),
    payload: requestStrictObject({ uploadId: requestRequiredTextSchema.max(200) })
  })
]);
const batchSchema = requestStrictObject({
  batchId: requestRequiredTextSchema.max(160),
  mutations: z.array(mutationSchema).min(1).max(50)
}) satisfies z.ZodType<PlatformMobileMutationBatchRequest>;

interface MobileMutationRouteContext {
  auth?: PlatformAuthService;
  mutations: ReturnType<typeof createPlatformMobileMutationService>;
}

export async function handleMobileMutationRoutes(
  request: IncomingMessage,
  response: ServerResponse,
  url: URL,
  context: MobileMutationRouteContext
): Promise<boolean> {
  if (request.method === "POST" && url.pathname === "/api/mobile/mutation-batches") {
    try {
      const session = await requireRouteSessionUser(request, context.auth);
      if (session.principal?.source !== "verified_session" || session.session?.credentialSource !== "bearer" || !session.session.nativeDevice) {
        throw new HttpRouteError("a device-bound native Bearer session is required", 403);
      }
      const body = await readJsonBodyWithSchema(request, batchSchema);
      sendJson(response, await context.mutations.applyBatch(body, {
        actor: { userId: session.user.userId, username: session.user.username, displayName: session.user.displayName },
        tenant: routeSessionTenantScope(session)
      }));
    } catch (error) {
      sendRouteError(response, error);
    }
    return true;
  }
  if (url.pathname === "/api/mobile/mutation-batches") {
    sendJson(response, { error: "mobile mutation endpoint not found" }, 404);
    return true;
  }
  return false;
}
