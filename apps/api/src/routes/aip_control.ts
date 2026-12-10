import {bodylessMutationRequestSchema} from "../http/bodyless_mutation_request_schema.js";
import {readJsonBodyWithLimitAndSchema} from "../http/route_helpers.js";
import type { IncomingMessage, ServerResponse } from "node:http";
import type {
  AipControlSettings,
  AipControlSettingsResponse,
  AipControlSettingsUpdateRequest,
  AipLlmConnectionTestRequest,
  AipModelCredentialDeleteResponse,
  AipModelCredentialsResponse,
  AipModelCredentialUpdateRequest,
  AipModelCredentialUpdateResponse,
  AipProviderConnection,
  AipRegisteredModel,
  PlatformSecretRef
} from "#shared/aip-control";
import { sendJson } from "../http/http.js";
import { createRouteAipModelAccess } from "../http/route_aip_model_access.js";
import {
  PLATFORM_PERMISSION_AIP_CONTROL_MANAGE,
  PLATFORM_PERMISSION_AIP_CREDENTIAL_WRITE_PLATFORM,
  type PlatformAuthRouteSession,
  type PlatformAuthService,
  type PlatformAuthUser
} from "../platform/identity/platform_auth.js";
import type { PlatformAipControlService } from "../core/runtime/platform_runtime_services.js";
import { HttpRouteError, matchRoutePath, readJsonBodyWithSchema, sendRouteError } from "../http/route_helpers.js";
import {
  requireRouteSessionUser,
  requireRouteSessionPermission,
  routeSessionTenantScope,
  sessionHasPlatformPermission
} from "./route_auth.js";
import {
  aipControlSettingsUpdateRequestSchema,
  aipLlmConnectionTestRequestSchema,
  aipModelCredentialUpdateRequestSchema
} from "./system/aip_control_request_schemas.js";

interface AipControlRouteContext {
  aipControl: PlatformAipControlService;
  auth?: PlatformAuthService;
}

export async function handleAipControlRoutes(
  request: IncomingMessage,
  response: ServerResponse,
  url: URL,
  context: AipControlRouteContext
): Promise<boolean> {
  if (url.pathname === "/api/aip-control/llm/probe" && request.method === "POST") {
    try {
      const session = await requireRouteSessionPermission(
        request,
        context.auth,
        PLATFORM_PERMISSION_AIP_CONTROL_MANAGE,
        "AIP connection probes require AIP control management permission"
      );
      const body = await readJsonBodyWithSchema(request, aipLlmConnectionTestRequestSchema);
      sendJson(response, await context.aipControl.testLlmConnection(
        body,
        aipRouteActor(session),
        context.auth ? createRouteAipModelAccess(request, context.auth, session) : undefined
      ));
    } catch (error) {
      sendRouteError(response, error);
    }
    return true;
  }

  if (url.pathname === "/api/aip-control/credentials" && request.method === "GET") {
    try {
      const session = await requireRouteSessionUser(request, context.auth);
      const includeAll = sessionHasPlatformPermission(session, PLATFORM_PERMISSION_AIP_CONTROL_MANAGE);
      const includePlatform = includeAll
        || sessionHasPlatformPermission(session, PLATFORM_PERMISSION_AIP_CREDENTIAL_WRITE_PLATFORM);
      const credentials = await context.aipControl.listModelCredentials(
        aipRouteActor(session),
        { includeAll, includePlatform }
      );
      sendJson(response, aipModelCredentialsResponse(credentials, includeAll));
    } catch (error) {
      sendRouteError(response, error);
    }
    return true;
  }

  const credentialDeleteRoute = matchRoutePath(url, "/api/aip-control/credentials/:credentialRef");
  if (credentialDeleteRoute && request.method === "DELETE") {
    try {
      const session = await requireRouteSessionUser(request, context.auth);
      const actor = session.user;
      const includeAll = sessionHasPlatformPermission(session, PLATFORM_PERMISSION_AIP_CONTROL_MANAGE);
      const includePlatform = includeAll
        || sessionHasPlatformPermission(session, PLATFORM_PERMISSION_AIP_CREDENTIAL_WRITE_PLATFORM);
      const credentials = await context.aipControl.listModelCredentials(
        aipRouteActor(session),
        { includeAll, includePlatform }
      );
      const credential = credentials.find((item) => item.ref === credentialDeleteRoute.credentialRef);
      if (!credential) {
        throw new HttpRouteError("AIP model credential was not found or is not visible to this account", 404);
      }
      if (credential.scope === "platform" && !includePlatform) {
        throw new HttpRouteError("platform model credentials require platform credential permission", 403);
      }
      await readJsonBodyWithLimitAndSchema(request, 1024, bodylessMutationRequestSchema);
      const result = await context.aipControl.deleteModelCredential(
        credentialDeleteRoute.credentialRef,
        aipRouteActor(session)
      );
      sendJson(response, aipModelCredentialDeleteResponse(result, context.aipControl, actor, {
        includePlatformCredentialRefs: includePlatform
      }));
    } catch (error) {
      sendRouteError(response, error);
    }
    return true;
  }

  const credentialRoute = matchRoutePath(url, "/api/aip-control/models/:modelId/credential");
  if (credentialRoute && request.method === "PUT") {
    try {
      const body = await readJsonBodyWithSchema(request, aipModelCredentialUpdateRequestSchema);
      const session = await requireRouteSessionUser(request, context.auth);
      if (body.scope === "platform"
        && !sessionHasPlatformPermission(session, PLATFORM_PERMISSION_AIP_CREDENTIAL_WRITE_PLATFORM)
        && !sessionHasPlatformPermission(session, PLATFORM_PERMISSION_AIP_CONTROL_MANAGE)) {
        throw new HttpRouteError("platform model credentials require platform credential permission", 403);
      }
      const result = await context.aipControl.writeModelCredential(
        credentialRoute.modelId,
        body,
        aipRouteActor(session)
      );
      sendJson(response, aipModelCredentialResponse(result, context.aipControl, session.user));
    } catch (error) {
      sendRouteError(response, error);
    }
    return true;
  }

  const providerCredentialRoute = matchRoutePath(url, "/api/aip-control/providers/:providerConnectionId/credential");
  if (providerCredentialRoute && request.method === "PUT") {
    try {
      const body = await readJsonBodyWithSchema(request, aipModelCredentialUpdateRequestSchema);
      const session = await requireRouteSessionUser(request, context.auth);
      if (body.scope === "platform"
        && !sessionHasPlatformPermission(session, PLATFORM_PERMISSION_AIP_CREDENTIAL_WRITE_PLATFORM)
        && !sessionHasPlatformPermission(session, PLATFORM_PERMISSION_AIP_CONTROL_MANAGE)) {
        throw new HttpRouteError("platform model credentials require platform credential permission", 403);
      }
      const canManageProviderConfiguration = sessionHasPlatformPermission(
        session,
        PLATFORM_PERMISSION_AIP_CONTROL_MANAGE
      );
      if (body.providerConnection !== undefined && !canManageProviderConfiguration) {
        throw new HttpRouteError(
          "provider configuration changes require AIP control management permission",
          403
        );
      }
      const actor = session.user;
      const result = await context.aipControl.writeProviderCredential(
        providerCredentialRoute.providerConnectionId,
        body,
        aipRouteActor(session),
        { allowProviderConfiguration: canManageProviderConfiguration }
      );
      sendJson(response, aipProviderCredentialResponse(result, context.aipControl, actor));
    } catch (error) {
      sendRouteError(response, error);
    }
    return true;
  }

  if (url.pathname !== "/api/aip-control/settings") return false;

  if (request.method === "GET") {
    try {
      const session = await requireRouteSessionUser(request, context.auth);
      const actor = session.user;
      const includePlatformCredentialRefs = sessionHasPlatformPermission(session, PLATFORM_PERMISSION_AIP_CONTROL_MANAGE)
        || sessionHasPlatformPermission(session, PLATFORM_PERMISSION_AIP_CREDENTIAL_WRITE_PLATFORM);
      const settings = await context.aipControl.readSettings(aipRouteTenant(session));
      sendJson(response, aipControlSettingsResponse(settings, context.aipControl, actor, { includePlatformCredentialRefs }));
    } catch (error) {
      sendRouteError(response, error);
    }
    return true;
  }

  if (request.method === "PUT" || request.method === "PATCH") {
    try {
      const session = await requireRouteSessionPermission(
        request,
        context.auth,
        PLATFORM_PERMISSION_AIP_CONTROL_MANAGE,
        "AIP control settings require AIP control management permission"
      );
      const body = await readJsonBodyWithSchema(request, aipControlSettingsUpdateRequestSchema);
      const settings = await context.aipControl.writeSettings({
        ...body,
        actor: session.user.username || session.user.displayName || session.user.userId
      }, aipRouteTenant(session));
      sendJson(response, aipControlSettingsResponse(settings, context.aipControl, session.user, {
        includePlatformCredentialRefs: true
      }));
    } catch (error) {
      sendRouteError(response, error);
    }
    return true;
  }

  return false;
}

function aipModelCredentialsResponse(
  credentials: Awaited<ReturnType<PlatformAipControlService["listModelCredentials"]>>,
  includeAll: boolean
): AipModelCredentialsResponse {
  return {
    ok: true,
    kind: "aip_model_credentials",
    generatedAt: new Date().toISOString(),
    visibility: includeAll ? "all" : "visible",
    credentials
  };
}

function aipRouteTenant(session: PlatformAuthRouteSession & { user: PlatformAuthUser }) {
  return routeSessionTenantScope(session);
}

function aipRouteActor(session: PlatformAuthRouteSession & { user: PlatformAuthUser }) {
  return {
    userId: session.user.userId,
    username: session.user.username,
    displayName: session.user.displayName,
    ...aipRouteTenant(session)
  };
}

function aipControlSettingsResponse(
  settings: AipControlSettings,
  service: PlatformAipControlService,
  actor: PlatformAuthUser | null,
  options: { includePlatformCredentialRefs?: boolean } = {}
): AipControlSettingsResponse {
  const visibleSettings = sanitizeAipControlSettingsForActor(settings, actor, options);
  return {
    ok: true,
    kind: "aip_control_settings",
    generatedAt: new Date().toISOString(),
    settings: visibleSettings,
    effective: service.effectiveSettings(visibleSettings)
  };
}

function aipModelCredentialResponse(
  result: Awaited<ReturnType<PlatformAipControlService["writeModelCredential"]>>,
  service: PlatformAipControlService,
  actor: PlatformAuthUser | null
): AipModelCredentialUpdateResponse {
  const includePlatformCredentialRefs = result.credentialRef.scope === "platform";
  const visibleSettings = sanitizeAipControlSettingsForActor(result.settings, actor, { includePlatformCredentialRefs });
  const visibleModel = sanitizeAipRegisteredModelForActor(result.model, actor, { includePlatformCredentialRefs });
  return {
    ok: true,
    kind: "aip_model_credential",
    generatedAt: new Date().toISOString(),
    settings: visibleSettings,
    effective: service.effectiveSettings(visibleSettings),
    model: visibleModel,
    credentialRef: result.credentialRef
  };
}

function aipProviderCredentialResponse(
  result: Awaited<ReturnType<PlatformAipControlService["writeProviderCredential"]>>,
  service: PlatformAipControlService,
  actor: PlatformAuthUser | null
): AipModelCredentialUpdateResponse {
  const includePlatformCredentialRefs = result.credentialRef.scope === "platform";
  const visibleSettings = sanitizeAipControlSettingsForActor(result.settings, actor, { includePlatformCredentialRefs });
  const visibleProviderConnection = sanitizeAipProviderConnectionForActor(result.providerConnection, actor, { includePlatformCredentialRefs });
  return {
    ok: true,
    kind: "aip_model_credential",
    generatedAt: new Date().toISOString(),
    settings: visibleSettings,
    effective: service.effectiveSettings(visibleSettings),
    providerConnection: visibleProviderConnection,
    credentialRef: result.credentialRef
  };
}

function aipModelCredentialDeleteResponse(
  result: Awaited<ReturnType<PlatformAipControlService["deleteModelCredential"]>>,
  service: PlatformAipControlService,
  actor: PlatformAuthUser | null,
  options: { includePlatformCredentialRefs?: boolean } = {}
): AipModelCredentialDeleteResponse {
  const visibleSettings = sanitizeAipControlSettingsForActor(result.settings, actor, options);
  return {
    ok: true,
    kind: "aip_model_credential_deleted",
    generatedAt: new Date().toISOString(),
    settings: visibleSettings,
    effective: service.effectiveSettings(visibleSettings),
    credentialRef: result.credentialRef
  };
}

function sanitizeAipControlSettingsForActor(
  settings: AipControlSettings,
  actor: PlatformAuthUser | null,
  options: { includePlatformCredentialRefs?: boolean } = {}
): AipControlSettings {
  return {
    ...settings,
    providerConnections: settings.providerConnections.map((connection) =>
      sanitizeAipProviderConnectionForActor(connection, actor, options)
    ),
    registeredModels: settings.registeredModels.map((model) => sanitizeAipRegisteredModelForActor(model, actor, options))
  };
}

function sanitizeAipProviderConnectionForActor(
  connection: AipProviderConnection,
  actor: PlatformAuthUser | null,
  options: { includePlatformCredentialRefs?: boolean } = {}
): AipProviderConnection {
  const visibleRefs = visibleAipCredentialRefs(connection.credentialRefs, actor, options);
  const {
    credentialRefs: _credentialRefs,
    ...rest
  } = connection;
  return {
    ...rest,
    ...(visibleRefs.length ? { credentialRefs: visibleRefs } : {})
  };
}

function sanitizeAipRegisteredModelForActor(
  model: AipRegisteredModel,
  actor: PlatformAuthUser | null,
  options: { includePlatformCredentialRefs?: boolean } = {}
): AipRegisteredModel {
  const visibleRefs = visibleAipCredentialRefs(model.credentialRefs, actor, options);
  const {
    credentialRefs: _credentialRefs,
    ...rest
  } = model;
  return {
    ...rest,
    ...(visibleRefs.length ? { credentialRefs: visibleRefs } : {})
  };
}

function visibleAipCredentialRefs(
  refsInput: PlatformSecretRef[] | undefined,
  actor: PlatformAuthUser | null,
  options: { includePlatformCredentialRefs?: boolean } = {}
): PlatformSecretRef[] {
  const refs = refsInput ?? [];
  const byIdentity = new Map<string, PlatformSecretRef>();
  for (const ref of refs) {
    if (!isVisibleCredentialRef(ref, actor, options)) continue;
    byIdentity.set(credentialRefIdentity(ref), ref);
  }
  return Array.from(byIdentity.values());
}

function isVisibleCredentialRef(
  ref: PlatformSecretRef,
  actor: PlatformAuthUser | null,
  options: { includePlatformCredentialRefs?: boolean } = {}
): boolean {
  if (ref.scope === "platform") return options.includePlatformCredentialRefs === true;
  if (!actor) return false;
  const ownerUserId = cleanOptionalString(ref.ownerUserId);
  const ownerUsername = cleanOptionalString(ref.ownerUsername)?.toLowerCase();
  return Boolean(
    (ownerUserId && ownerUserId === actor.userId)
    || (ownerUsername && ownerUsername === actor.username.toLowerCase())
  );
}

function credentialRefIdentity(ref: PlatformSecretRef): string {
  if (ref.scope === "platform") return `${ref.purpose}:platform`;
  return [
    ref.purpose,
    "user",
    cleanOptionalString(ref.ownerUserId) ?? "",
    cleanOptionalString(ref.ownerUsername)?.toLowerCase() ?? "",
    ref.ref
  ].join(":");
}

function cleanOptionalString(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}
