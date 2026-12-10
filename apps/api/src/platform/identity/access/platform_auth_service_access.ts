import {createModelAuthorityCredentialOperations} from "../credentials/platform_model_authority_credential.js";
import { Buffer } from "node:buffer";
import type { IncomingMessage } from "node:http";
import type { PlatformProjectPrincipalDirectoryQuery, PlatformProjectPrincipalRecord } from "#shared/projects";
import {
  assertPlatformPermission,
  hasAnyPlatformPermission,
  PLATFORM_PERMISSION_AUTH_AUDIT_READ,
  PLATFORM_PERMISSION_AUTH_SERVICE_ACCOUNTS_MANAGE,
  PLATFORM_PERMISSION_AUTH_USERS_MANAGE,
  PlatformAuthError,
  publicGroup,
  type PlatformAuthAuthorizationModelResponse,
  type PlatformAuthRouteSession,
  type PlatformAuthSessionResponse,
  type PlatformObjectSecurityReferenceValidationRequest,
  type PlatformAuthService
} from "../model/platform_auth_model.js";
import type { PlatformAuthRepository } from "../repositories/platform_auth_repository.js";
import type { PlatformTenantScope } from "../../tenancy/platform_tenant_scope.js";
import {
  listPlatformAuthUserGroups,
  platformAuthStatus,
  resolvePlatformAuthRequest,
  userTenantScope
} from "../service/platform_auth_service_helpers.js";
import {
  normalizeAuthEventLimit,
  projectPrincipalDirectoryResponse,
  resolveProjectPrincipal
} from "../administration/platform_auth_service_identity_sources.js";
import {
  decodeBoundedBase64UrlJson,
  PLATFORM_CURSOR_MAX_ENCODED_CHARS
} from "../../../core/limits/platform_bounded_encoding.js";
import { issuePlatformFunctionRuntimeToken } from "../credentials/platform_function_runtime_token.js";
import {currentModelExecutionGrant} from "../../model-resources/platform_model_execution_context.js";

type PlatformAuthAccessOperations = Pick<
  PlatformAuthService,
  | "status"
  | "authorizationModel"
  | "grantCatalog"
  | "objectSecurityReferenceCatalog"
  | "validateObjectSecurityReferences"
  | "validateObjectSecurityReferencesForTenant"
  | "currentSession"
  | "issueFunctionRuntimeToken"
  | "captureModelAuthorityCredential"
  | "resolveModelAuthorityCredential"
  | "authorizeRequest"
  | "listEvents"
  | "listProjectPrincipals"
  | "resolveProjectPrincipal"
>;

const PROJECT_PRINCIPAL_DEFAULT_LIMIT = 50;
const PROJECT_PRINCIPAL_MAX_LIMIT = 100;
const OBJECT_SECURITY_REFERENCE_MAX_VALUES = 2_000;

async function validateObjectSecurityReferencesForTenant(
  repository: PlatformAuthRepository,
  requireAuthorizationModel: () => Promise<PlatformAuthAuthorizationModelResponse>,
  request: PlatformObjectSecurityReferenceValidationRequest,
  scope: PlatformTenantScope
) {
  const references = normalizedObjectSecurityReferences(request);
  const referenceCount = Object.values(references).reduce((total, values) => total + values.length, 0);
  if (referenceCount > OBJECT_SECURITY_REFERENCE_MAX_VALUES) {
    throw new PlatformAuthError(
      `object security policies support at most ${OBJECT_SECURITY_REFERENCE_MAX_VALUES} distinct identity references`,
      400
    );
  }
  if (!repository.listGroupsByIds) {
    throw new PlatformAuthError("object security group reference validation is unavailable", 503);
  }
  const [users, groups, authorizationModel] = await Promise.all([
    repository.listUsersByIds(references.userIds, scope),
    repository.listGroupsByIds(references.groupIds, scope),
    requireAuthorizationModel()
  ]);
  const usersById = new Map(users.map((user) => [normalizedReference(user.userId), user]));
  const groupsByReference = new Map(groups.flatMap((group) => [
    [normalizedReference(group.groupId), group] as const,
    [normalizedReference(group.name), group] as const
  ]));
  const roleIds = new Set(authorizationModel.roles.map((role) => normalizedReference(role.id)));
  const permissionIds = new Set(authorizationModel.permissions.map((permission) => normalizedReference(permission.id)));
  return {
    ok: true as const,
    kind: "platform_object_security_reference_validation" as const,
    generatedAt: new Date().toISOString(),
    unknownUserIds: references.userIds.filter((id) => !usersById.has(normalizedReference(id))),
    disabledUserIds: references.userIds.filter((id) => {
      const user = usersById.get(normalizedReference(id));
      return Boolean(user && user.status !== "active");
    }),
    unknownGroupIds: references.groupIds.filter((id) => !groupsByReference.has(normalizedReference(id))),
    disabledGroupIds: references.groupIds.filter((id) => {
      const group = groupsByReference.get(normalizedReference(id));
      return Boolean(group && group.status !== "active");
    }),
    unknownRoleIds: references.roleIds.filter((id) => !roleIds.has(normalizedReference(id))),
    unknownPermissionIds: references.permissionIds.filter((id) => !permissionIds.has(normalizedReference(id)))
  };
}

interface ProjectPrincipalCursor {
  statusRank: number;
  typeRank: number;
  displayName: string;
  principalId: string;
  search?: string;
  principalType?: "user" | "group";
  status?: "active" | "disabled";
}

function normalizedProjectPrincipalQuery(query: PlatformProjectPrincipalDirectoryQuery): Required<Pick<PlatformProjectPrincipalDirectoryQuery, "limit">> & Omit<PlatformProjectPrincipalDirectoryQuery, "limit" | "cursor"> {
  const limit = Math.max(1, Math.min(PROJECT_PRINCIPAL_MAX_LIMIT, Math.floor(query.limit ?? PROJECT_PRINCIPAL_DEFAULT_LIMIT)));
  const search = query.search?.trim().slice(0, 120);
  if (query.principalType && query.principalType !== "user" && query.principalType !== "group") {
    throw new PlatformAuthError("invalid project principal type", 400);
  }
  if (query.status && query.status !== "active" && query.status !== "disabled") {
    throw new PlatformAuthError("invalid project principal status", 400);
  }
  return {
    limit,
    ...(search ? { search } : {}),
    ...(query.principalType ? { principalType: query.principalType } : {}),
    ...(query.status ? { status: query.status } : {})
  };
}

function decodeProjectPrincipalCursor(
  value: string | undefined,
  query: Omit<ReturnType<typeof normalizedProjectPrincipalQuery>, "limit">
): ProjectPrincipalCursor | undefined {
  if (!value) return undefined;
  try {
    const cursor = decodeBoundedBase64UrlJson(
      value,
      PLATFORM_CURSOR_MAX_ENCODED_CHARS,
      "project principal cursor"
    ) as Partial<ProjectPrincipalCursor>;
    if (
      !Number.isInteger(cursor.statusRank) || !Number.isInteger(cursor.typeRank) ||
      typeof cursor.displayName !== "string" || typeof cursor.principalId !== "string" ||
      cursor.search !== query.search || cursor.principalType !== query.principalType || cursor.status !== query.status
    ) throw new Error("invalid cursor");
    return cursor as ProjectPrincipalCursor;
  } catch {
    throw new PlatformAuthError("invalid project principal cursor", 400);
  }
}

function encodeProjectPrincipalCursor(
  principal: PlatformProjectPrincipalRecord,
  query: Omit<ReturnType<typeof normalizedProjectPrincipalQuery>, "limit">
): string {
  return Buffer.from(JSON.stringify({
    statusRank: principal.status === "active" ? 0 : 1,
    typeRank: principal.principalType === "user" ? 0 : 1,
    displayName: principal.displayName.toLowerCase(),
    principalId: principal.principalId,
    ...query
  } satisfies ProjectPrincipalCursor)).toString("base64url");
}

export function createPlatformAuthAccessOperations({
  repository,
  sessionSecret,
  requireAuthorizationModel,
  isPublicRoute
}: {
  repository: PlatformAuthRepository;
  sessionSecret: string;
  requireAuthorizationModel: () => Promise<PlatformAuthAuthorizationModelResponse>;
  isPublicRoute: (method: string | undefined, pathname: string) => boolean;
}): PlatformAuthAccessOperations {
  async function currentSession(request: IncomingMessage, options: { includeStatus: false; recordSeen?: false }): Promise<PlatformAuthRouteSession>;
  async function currentSession(request: IncomingMessage): Promise<PlatformAuthSessionResponse>;
  async function currentSession(request: IncomingMessage, options?: { includeStatus: false; recordSeen?: false }): Promise<PlatformAuthRouteSession> {
    const auth = options?.includeStatus === false ? undefined : await platformAuthStatus(repository);
    const resolution = await resolvePlatformAuthRequest(repository, sessionSecret, request, options?.recordSeen !== false);
    const verifiedGroups = new Set(resolution.principal?.groups);
    const sessionUser = resolution.user && {
      ...resolution.user,
      groups: resolution.user.groups.filter((group) => verifiedGroups.has(group))
    };
    const session: PlatformAuthRouteSession = {
      ok: true,
      authenticated: resolution.authenticated,
      ...(sessionUser ? { user: sessionUser } : {}),
      ...(resolution.principal ? { principal: resolution.principal } : {}),
      ...(resolution.session ? { session: resolution.session } : {}),
      ...(resolution.access ? { access: resolution.access } : {}),
      ...(resolution.warning ? { warning: resolution.warning } : {})
    };
    return auth === undefined ? session : { ...session, auth };
  }

  return {
    ...createModelAuthorityCredentialOperations({repository,secret:sessionSecret,requireAuthorizationModel}),
    status: () => platformAuthStatus(repository),
    authorizationModel: async (actor) => {
      const groups = await listPlatformAuthUserGroups(repository, actor);
      const authorizationModel = await requireAuthorizationModel();
      assertPlatformPermission(
        actor,
        PLATFORM_PERMISSION_AUTH_USERS_MANAGE,
        "authorization model permission is required",
        groups,
        authorizationModel
      );
      return authorizationModel;
    },
    grantCatalog: async (actor) => {
      const actorScope = userTenantScope(actor);
      const groups = await repository.listGroups(actorScope);
      const authorizationModel = await requireAuthorizationModel();
      if (!hasAnyPlatformPermission(actor, [
        PLATFORM_PERMISSION_AUTH_USERS_MANAGE,
        PLATFORM_PERMISSION_AUTH_SERVICE_ACCOUNTS_MANAGE
      ], groups, authorizationModel)) {
        throw new PlatformAuthError("auth grant catalog permission is required", 403);
      }
      return {
        ok: true,
        kind: "platform_auth_grant_catalog",
        generatedAt: authorizationModel.generatedAt,
        roles: authorizationModel.roles,
        permissions: authorizationModel.permissions,
        groups: groups.map(publicGroup)
      };
    },
    objectSecurityReferenceCatalog: async () => {
      const authorizationModel = await requireAuthorizationModel();
      return {
        ok: true,
        kind: "platform_object_security_reference_catalog",
        generatedAt: authorizationModel.generatedAt,
        roles: authorizationModel.roles,
        permissions: authorizationModel.permissions
      };
    },
    validateObjectSecurityReferences: (request, actor) => validateObjectSecurityReferencesForTenant(
      repository,
      requireAuthorizationModel,
      request,
      userTenantScope(actor)
    ),
    validateObjectSecurityReferencesForTenant: (request, scope) => validateObjectSecurityReferencesForTenant(
      repository,
      requireAuthorizationModel,
      request,
      scope
    ),
    currentSession,
    issueFunctionRuntimeToken: (actor, input) => {
      const parent=currentModelExecutionGrant({organizationId:input.tenant?.organizationId??actor.organizationId??"",spaceId:input.tenant?.spaceId??actor.defaultSpaceId??"",actor:actor.userId,projectId:input.projectScope?.projectId});
      const notAfter=parent&&(input.notAfter===undefined||Date.parse(parent.notAfter)<Date.parse(input.notAfter))?parent.notAfter:input.notAfter;
      return issuePlatformFunctionRuntimeToken(actor, {...input,modelExecution:parent?.reference??input.modelExecution,...(notAfter!==undefined?{notAfter}:{})}, sessionSecret);
    },
    authorizeRequest: async (request, url) => {
      if (isPublicRoute(request.method, url.pathname)) return { allowed: true, publicRoute: true };
      const resolution = await resolvePlatformAuthRequest(repository, sessionSecret, request);
      // Authentication at the router boundary must not turn optional MFA into
      // a platform-wide prerequisite for every mutation. High-risk account and
      // administration routes opt into strong authentication explicitly.
      if (resolution.authenticated) return { allowed: true, publicRoute: false, resolution };
      return {
        allowed: false,
        publicRoute: false,
        resolution,
        status: 401,
        body: {
          error: "authentication required"
        }
      };
    },
    listEvents: async (actor, query = {}) => {
      const limit = normalizeAuthEventLimit(query.limit);
      const actorScope = userTenantScope(actor);
      const groups = await listPlatformAuthUserGroups(repository, actor);
      const authorizationModel = await requireAuthorizationModel();
      assertPlatformPermission(
        actor,
        PLATFORM_PERMISSION_AUTH_AUDIT_READ,
        "auth audit permission is required",
        groups,
        authorizationModel
      );
      const [storedEvents, summary] = await Promise.all([
        repository.listEvents({ ...query, limit: limit + 1 }, actorScope),
        repository.countEvents(query, actorScope)
      ]);
      const truncated = storedEvents.length > limit;
      const events = storedEvents.slice(0, limit);
      const last = events.at(-1);
      return {
        ok: true,
        items: events,
        summary,
        page: {
          limit,
          nextCursor: truncated && last
            ? { createdAt: last.createdAt, eventId: last.eventId }
            : null
        }
      };
    },
    listProjectPrincipals: async (actor, query = {}) => {
      const actorScope = userTenantScope(actor);
      const normalized = normalizedProjectPrincipalQuery(query);
      const filters = {
        ...(normalized.search ? { search: normalized.search } : {}),
        ...(normalized.principalType ? { principalType: normalized.principalType } : {}),
        ...(normalized.status ? { status: normalized.status } : {})
      };
      const cursor = decodeProjectPrincipalCursor(query.cursor, filters);
      const [storedPrincipals, total] = await Promise.all([
        repository.listProjectPrincipalDirectory(actorScope, {
          ...filters,
          limit: normalized.limit + 1,
          ...(cursor ? {
            cursorStatusRank: cursor.statusRank,
            cursorTypeRank: cursor.typeRank,
            cursorDisplayName: cursor.displayName,
            cursorPrincipalId: cursor.principalId
          } : {})
        }),
        repository.countProjectPrincipals(actorScope, filters)
      ]);
      const truncated = storedPrincipals.length > normalized.limit;
      const principals = storedPrincipals.slice(0, normalized.limit);
      const last = principals.at(-1);
      return projectPrincipalDirectoryResponse(
        principals,
        total,
        truncated && last ? encodeProjectPrincipalCursor(last, filters) : undefined,
        normalized.limit
      );
    },
    resolveProjectPrincipal: (principalId, actor) =>
      resolveProjectPrincipal(repository, principalId, userTenantScope(actor))
  };
}

function normalizedObjectSecurityReferences(
  request: PlatformObjectSecurityReferenceValidationRequest
): PlatformObjectSecurityReferenceValidationRequest {
  return {
    userIds: uniqueReferences(request.userIds),
    groupIds: uniqueReferences(request.groupIds),
    roleIds: uniqueReferences(request.roleIds),
    permissionIds: uniqueReferences(request.permissionIds)
  };
}

function uniqueReferences(values: string[]): string[] {
  const seen = new Set<string>();
  return values.map((value) => value.trim()).filter((value) => {
    const normalized = normalizedReference(value);
    if (!normalized || seen.has(normalized)) return false;
    seen.add(normalized);
    return true;
  });
}

function normalizedReference(value: string): string {
  return value.trim().toLowerCase();
}
