import type { IncomingMessage } from "node:http";
import { randomBytes, randomUUID } from "node:crypto";
import type {
  PlatformAuthAuthenticationMethod,
  PlatformAuthAssuranceLevel,
  PlatformAuthNativeRefreshRequest
} from "#shared/identity";
import {
  headerText,
  constantTimeStringEqual,
  nativeAccessTtlSeconds,
  nativeRefreshTtlSeconds,
  requestIp,
  sessionAudience,
  sessionCredentialFromRequest,
  sessionIssuer,
  sessionTtlSeconds,
  signSessionToken,
  signNativeRefreshToken,
  tokenHash,
  verifyNativeRefreshToken,
  verifySessionToken,
  type PlatformSignedSessionPayload
} from "./platform_auth_session_model.js";
import {
  assertPlatformPermission,
  nowIso,
  PLATFORM_PERMISSION_AUTH_SESSIONS_MANAGE,
  PlatformAuthError,
  publicSession,
  publicUser,
  principalForUser,
  effectiveAccessForUser,
  type PlatformAuthAuthorizationModelResponse,
  type PlatformAuthAdminSessionListQuery,
  type PlatformAuthLoginResponse,
  type PlatformAuthRequestContext,
  type PlatformAuthStoredGroup,
  type PlatformAuthStoredSession,
  type PlatformAuthStoredUser,
  type PlatformAuthUser
} from "../model/platform_auth_model.js";
import type { PlatformAuthRepository } from "../repositories/platform_auth_repository.js";
import {
  publicSessionRecords
} from "../administration/platform_auth_service_identity_sources.js";
import {
  listPlatformAuthUserGroups,
  sessionTenantScope,
  userTenantScope
} from "../service/platform_auth_service_helpers.js";
import { platformTenantScope } from "../../tenancy/platform_tenant_scope.js";

export async function createPlatformAuthSessionForUser(
  repository: PlatformAuthRepository,
  secret: string,
  user: PlatformAuthStoredUser,
  context: PlatformAuthRequestContext
): Promise<PlatformAuthLoginResponse> {
  const prepared = await preparePlatformAuthSessionForUser(repository, secret, user, context);
  await repository.commitLogin(prepared.session, {
    eventType: "auth.login",
    ipAddress: context.ipAddress,
    userAgent: context.userAgent
  });
  return prepared.response;
}

export async function preparePlatformAuthSessionForUser(
  repository: PlatformAuthRepository,
  secret: string,
  user: PlatformAuthStoredUser,
  context: PlatformAuthRequestContext,
  additionalGroups: PlatformAuthStoredGroup[] = [],
  authentication: {
    methods: PlatformAuthAuthenticationMethod[];
    assurance: PlatformAuthAssuranceLevel;
    mfaEnrollmentRequired?: boolean;
  } = {
    methods: ["password"],
    assurance: "single_factor",
    mfaEnrollmentRequired: true
  }
): Promise<{ session: PlatformAuthStoredSession; response: PlatformAuthLoginResponse }> {
  const storedGroups = await listPlatformAuthUserGroups(repository, user);
  const groups = [...storedGroups];
  for (const group of additionalGroups) {
    if (user.groups.includes(group.groupId) && !groups.some((item) => item.groupId === group.groupId)) groups.push(group);
  }
  const authorizationModel = await repository.readAuthorizationModel();
  if (!authorizationModel) throw new PlatformAuthError("authorization model is not configured", 503);
  const tenant = platformTenantScope({
    organizationId: user.organizationId,
    spaceId: user.defaultSpaceId
  });

  const issuedAtSeconds = Math.floor(Date.now() / 1000);
  const nativeSession = context.credentialSource === "bearer";
  const expiresAtSeconds = issuedAtSeconds + (nativeSession ? nativeAccessTtlSeconds() : sessionTtlSeconds());
  const sessionId = randomUUID();
  const payload: PlatformSignedSessionPayload = {
    sub: user.userId,
    name: user.displayName,
    roles: user.roles,
    groups: user.groups,
    permissions: user.permissions,
    org: tenant.organizationId,
    space: tenant.spaceId,
    sid: sessionId,
    jti: randomBytes(16).toString("base64url"),
    amr: authentication.methods,
    acr: authentication.assurance,
    ...(authentication.mfaEnrollmentRequired ? { mfaEnrollmentRequired: true } : {}),
    iat: issuedAtSeconds,
    exp: expiresAtSeconds,
    ...(sessionIssuer() ? { iss: sessionIssuer() } : {}),
    ...(sessionAudience() ? { aud: sessionAudience() } : {})
  };
  const token = signSessionToken(payload, secret);
  const issuedAt = new Date(issuedAtSeconds * 1000).toISOString();
  const expiresAt = new Date(expiresAtSeconds * 1000).toISOString();
  const refreshGeneration = nativeSession ? 1 : undefined;
  const refreshExpiresAtSeconds = nativeSession ? issuedAtSeconds + nativeRefreshTtlSeconds() : undefined;
  const refreshToken = nativeSession && refreshExpiresAtSeconds
    ? signNativeRefreshToken({
        sid: sessionId,
        sub: user.userId,
        org: tenant.organizationId,
        space: tenant.spaceId,
        generation: refreshGeneration!,
        jti: randomBytes(16).toString("base64url"),
        amr: authentication.methods,
        acr: authentication.assurance,
        ...(authentication.mfaEnrollmentRequired ? { mfaEnrollmentRequired: true } : {}),
        iat: issuedAtSeconds,
        exp: refreshExpiresAtSeconds
      }, secret)
    : undefined;
  const refreshExpiresAt = refreshExpiresAtSeconds
    ? new Date(refreshExpiresAtSeconds * 1000).toISOString()
    : undefined;
  const session: PlatformAuthStoredSession = {
    sessionId,
    userId: user.userId,
    organizationId: tenant.organizationId,
    spaceId: tenant.spaceId,
    tokenHash: tokenHash(token),
    issuedAt,
    expiresAt,
    lastSeenAt: issuedAt,
    credentialSource: context.credentialSource ?? "cookie",
    ...(context.userAgent ? { userAgent: context.userAgent } : {}),
    ...(context.ipAddress ? { ipAddress: context.ipAddress } : {}),
    ...(context.nativeDevice ? { nativeDevice: context.nativeDevice } : {}),
    ...(refreshToken ? { refreshTokenHash: tokenHash(refreshToken) } : {}),
    ...(refreshExpiresAt ? { refreshExpiresAt } : {}),
    ...(refreshGeneration ? { refreshGeneration, nativeActivitySinceMs: issuedAtSeconds * 1000 } : {})
  };
  const freshUser = publicUser({
    ...user,
    lastLoginAt: !user.lastLoginAt || Date.parse(issuedAt) > Date.parse(user.lastLoginAt)
      ? issuedAt
      : user.lastLoginAt
  });
  return {
    session,
    response: {
      ok: true,
      user: freshUser,
      principal: principalForUser(freshUser, groups, authorizationModel),
      access: effectiveAccessForUser(freshUser, groups, authorizationModel),
      session: {
        ...publicSession(session),
        authenticationMethods: authentication.methods,
        assurance: authentication.assurance,
        ...(authentication.mfaEnrollmentRequired ? { mfaEnrollmentRequired: true } : {})
      },
      token,
      expiresAt,
      ...(nativeSession ? { expiresIn: nativeAccessTtlSeconds() } : {}),
      ...(refreshToken ? { refreshToken } : {}),
      ...(refreshExpiresAt ? { refreshExpiresAt } : {})
    }
  };
}

export function createPlatformAuthSessionOperations({
  repository,
  secret,
  requireAuthorizationModel
}: {
  repository: PlatformAuthRepository;
  secret: string;
  requireAuthorizationModel: () => Promise<PlatformAuthAuthorizationModelResponse>;
}) {
  async function listOwnSessions(
    actor: PlatformAuthUser,
    currentSessionId?: string,
    query: PlatformAuthAdminSessionListQuery = {}
  ) {
    const actorScope = userTenantScope(actor);
    const limit = Math.min(100, Math.max(1, Math.trunc(query.limit ?? 25)));
    const [sourceSessions, counts] = await Promise.all([
      repository.listSessions(actor.userId, actorScope, {
        activeOnly: query.status === "active",
        cursorIssuedAt: query.cursorIssuedAt,
        cursorSessionId: query.cursorSessionId,
        limit: limit + 1
      }),
      repository.countSessions(actorScope, actor.userId)
    ]);
    const truncated = sourceSessions.length > limit;
    const sessions = sourceSessions.slice(0, limit);
    const cursorSession = truncated ? sessions.at(-1) : undefined;
    return {
      ok: true as const,
      items: await publicSessionRecords(repository, sessions, currentSessionId, actorScope),
      summary: {
        active: counts.active,
        inactive: Math.max(0, counts.total - counts.active),
        total: counts.total
      },
      page: {
        limit,
        nextCursor: cursorSession ? { issuedAt: cursorSession.issuedAt, sessionId: cursorSession.sessionId } : null
      }
    };
  }

  async function revokeWithAudit(
    session: PlatformAuthStoredSession,
    reason: string,
    event: Omit<Parameters<PlatformAuthRepository["appendEvent"]>[0], "userId" | "sessionId" | "organizationId" | "spaceId">
  ): Promise<PlatformAuthStoredSession> {
    if (session.revokedAt) return session;
    const previous = { ...session };
    const scope = sessionTenantScope(session);
    await repository.commitSessionRevocation(session, reason, event);
    return await repository.getSession(session.sessionId, scope) ?? {
      ...previous,
      revokedAt: nowIso(),
      revokedReason: reason
    };
  }

  async function refreshNativeSession(
    request: PlatformAuthNativeRefreshRequest,
    context: PlatformAuthRequestContext
  ): Promise<PlatformAuthLoginResponse> {
    const refreshToken = request.refreshToken.trim();
    const verified = verifyNativeRefreshToken(refreshToken, secret);
    if (!verified.ok) throw new PlatformAuthError("invalid or expired native refresh token", 401);

    const claims = verified.payload;
    const scope = { organizationId: claims.org, spaceId: claims.space };
    const session = await repository.getSession(claims.sid, scope);
    if (
      !session
      || session.userId !== claims.sub
      || session.credentialSource !== "bearer"
      || session.revokedAt
      || !session.refreshExpiresAt
      || Date.parse(session.refreshExpiresAt) <= Date.now()
    ) {
      throw new PlatformAuthError("invalid or expired native refresh token", 401);
    }

    const expectedHash = tokenHash(refreshToken);
    const deviceMatches = Boolean(
      session.nativeDevice?.deviceId
      && constantTimeStringEqual(session.nativeDevice.deviceId, request.deviceId.trim())
    );
    const currentTokenMatches = Boolean(
      session.refreshTokenHash
      && constantTimeStringEqual(session.refreshTokenHash, expectedHash)
      && session.refreshGeneration === claims.generation
    );
    if (!deviceMatches || !currentTokenMatches) {
      await revokeWithAudit(session, "native_refresh_reuse_detected", {
        eventType: "auth.native_refresh_rejected",
        ipAddress: context.ipAddress,
        userAgent: context.userAgent,
        payload: {
          reason: deviceMatches ? "refresh_token_reuse" : "device_mismatch",
          deviceId: request.deviceId.trim()
        }
      });
      throw new PlatformAuthError("invalid or expired native refresh token", 401);
    }

    const storedUser = await repository.getUser(session.userId, scope);
    if (!storedUser || storedUser.status !== "active") {
      throw new PlatformAuthError("native session user is disabled or missing", 401);
    }
    const groups = await listPlatformAuthUserGroups(repository, storedUser);
    const authorizationModel = await repository.readAuthorizationModel();
    if (!authorizationModel) throw new PlatformAuthError("authorization model is not configured", 503);

    const refreshedAt = Date.now();
    const issuedAtSeconds = Math.floor(refreshedAt / 1000);
    const expiresAtSeconds = issuedAtSeconds + nativeAccessTtlSeconds();
    const refreshExpiresAtSeconds = issuedAtSeconds + nativeRefreshTtlSeconds();
    const nextGeneration = claims.generation + 1;
    const methods = claims.amr ?? ["password"];
    const assurance = claims.acr ?? "single_factor";
    const accessPayload: PlatformSignedSessionPayload = {
      sub: storedUser.userId,
      name: storedUser.displayName,
      roles: storedUser.roles,
      groups: storedUser.groups,
      permissions: storedUser.permissions,
      org: claims.org,
      space: claims.space,
      sid: session.sessionId,
      jti: randomBytes(16).toString("base64url"),
      amr: methods,
      acr: assurance,
      ...(claims.mfaEnrollmentRequired ? { mfaEnrollmentRequired: true } : {}),
      iat: issuedAtSeconds,
      exp: expiresAtSeconds,
      ...(sessionIssuer() ? { iss: sessionIssuer() } : {}),
      ...(sessionAudience() ? { aud: sessionAudience() } : {})
    };
    const accessToken = signSessionToken(accessPayload, secret);
    const nextRefreshToken = signNativeRefreshToken({
      sid: session.sessionId,
      sub: storedUser.userId,
      org: claims.org,
      space: claims.space,
      generation: nextGeneration,
      jti: randomBytes(16).toString("base64url"),
      amr: methods,
      acr: assurance,
      ...(claims.mfaEnrollmentRequired ? { mfaEnrollmentRequired: true } : {}),
      iat: issuedAtSeconds,
      exp: refreshExpiresAtSeconds
    }, secret);
    const issuedAt = new Date(issuedAtSeconds * 1000).toISOString();
    const expiresAt = new Date(expiresAtSeconds * 1000).toISOString();
    const refreshExpiresAt = new Date(refreshExpiresAtSeconds * 1000).toISOString();
    const nextSession: PlatformAuthStoredSession = {
      ...session,
      tokenHash: tokenHash(accessToken),
      issuedAt,
      expiresAt,
      lastSeenAt: issuedAt,
      refreshTokenHash: tokenHash(nextRefreshToken),
      refreshExpiresAt,
      refreshGeneration: nextGeneration,
      nativeActivitySinceMs: Date.parse(session.expiresAt) > refreshedAt
        ? session.nativeActivitySinceMs ?? Date.parse(session.issuedAt)
        : issuedAtSeconds * 1000,
      userAgent: context.userAgent ?? session.userAgent,
      ipAddress: context.ipAddress ?? session.ipAddress
    };
    const rotated = await repository.rotateNativeSession(session, nextSession, expectedHash, {
      eventType: "auth.native_session_refreshed",
      ipAddress: context.ipAddress,
      userAgent: context.userAgent,
      payload: {
        generation: nextGeneration,
        deviceId: session.nativeDevice?.deviceId
      }
    });
    if (!rotated) {
      await revokeWithAudit(session, "native_refresh_reuse_detected", {
        eventType: "auth.native_refresh_rejected",
        ipAddress: context.ipAddress,
        userAgent: context.userAgent,
        payload: { reason: "concurrent_refresh_reuse" }
      });
      throw new PlatformAuthError("invalid or expired native refresh token", 401);
    }

    const user = publicUser(storedUser);
    return {
      ok: true,
      user,
      principal: principalForUser(user, groups, authorizationModel),
      access: effectiveAccessForUser(user, groups, authorizationModel),
      session: {
        ...publicSession(nextSession),
        authenticationMethods: methods,
        assurance,
        ...(claims.mfaEnrollmentRequired ? { mfaEnrollmentRequired: true } : {})
      },
      token: accessToken,
      expiresIn: nativeAccessTtlSeconds(),
      expiresAt,
      refreshToken: nextRefreshToken,
      refreshExpiresAt
    };
  }

  async function revokeSessionForActor(
    sessionId: string,
    actor: PlatformAuthUser,
    currentSessionId: string | undefined,
    allowSessionManagement: boolean
  ) {
    const actorScope = userTenantScope(actor);
    let canManageSessions = false;
    if (allowSessionManagement) {
      const groups = await listPlatformAuthUserGroups(repository, actor);
      assertPlatformPermission(
        actor,
        PLATFORM_PERMISSION_AUTH_SESSIONS_MANAGE,
        "auth session management permission is required",
        groups,
        await requireAuthorizationModel()
      );
      canManageSessions = true;
    }
    const session = await repository.getSession(sessionId, actorScope);
    if (!session) throw new PlatformAuthError("session not found", 404);
    if (session.userId !== actor.userId && !canManageSessions) {
      throw new PlatformAuthError("cannot revoke another user's session", 403);
    }
    const reason = session.userId === actor.userId ? "user_revoked" : "admin_revoked";
    const updated = await revokeWithAudit(session, reason, {
      eventType: "auth.session_revoked",
      actorUserId: actor.userId,
      payload: { reason }
    });
    const [record] = await publicSessionRecords(repository, [updated], currentSessionId, sessionTenantScope(updated));
    return { ok: true as const, session: record };
  }

  return {
    refreshNativeSession,
    logout: async (request: IncomingMessage) => {
      const credential = sessionCredentialFromRequest(request);
      if (!credential) return { ok: true as const };
      const verified = verifySessionToken(credential.token, secret);
      if (!verified.ok) return { ok: true as const };
      const scope = { organizationId: verified.payload.org, spaceId: verified.payload.space };
      const session = await repository.getSession(verified.payload.sid, scope);
      if (!session || session.userId !== verified.payload.sub || session.revokedAt) return { ok: true as const };
      await revokeWithAudit(session, "logout", {
        eventType: "auth.logout",
        ipAddress: requestIp(request),
        userAgent: headerText(request, "user-agent")
      });
      return { ok: true as const };
    },
    listOwnSessions,
    revokeOwnSession: (sessionId: string, actor: PlatformAuthUser, currentSessionId?: string) =>
      revokeSessionForActor(sessionId, actor, currentSessionId, false),
    revokeOtherOwnSessions: async (actor: PlatformAuthUser, currentSessionId?: string) => {
      if (!currentSessionId) throw new PlatformAuthError("current session is required", 409);
      const actorScope = userTenantScope(actor);
      const revokedSessions = await repository.commitOtherSessionRevocations(
        actor.userId,
        "user_revoked_other_sessions",
        currentSessionId,
        actorScope,
        {
          eventType: "auth.other_sessions_revoked",
          actorUserId: actor.userId,
        }
      );
      return { ok: true as const, revokedSessions };
    },
    listSessions: async (
      actor: PlatformAuthUser,
      currentSessionId?: string,
      query: PlatformAuthAdminSessionListQuery = {}
    ) => {
      const actorScope = userTenantScope(actor);
      const groups = await listPlatformAuthUserGroups(repository, actor);
      assertPlatformPermission(
        actor,
        PLATFORM_PERMISSION_AUTH_SESSIONS_MANAGE,
        "auth session management permission is required",
        groups,
        await requireAuthorizationModel()
      );
      const limit = Math.min(100, Math.max(1, Math.trunc(query.limit ?? 100)));
      const [sourceSessions, counts] = await Promise.all([
        repository.listSessions(undefined, actorScope, {
          activeOnly: query.status === "active",
          cursorIssuedAt: query.cursorIssuedAt,
          cursorSessionId: query.cursorSessionId,
          limit: limit + 1
        }),
        repository.countSessions(actorScope)
      ]);
      const truncated = sourceSessions.length > limit;
      const sessions = sourceSessions.slice(0, limit);
      const cursorSession = truncated ? sessions.at(-1) : undefined;
      return {
        ok: true as const,
        items: await publicSessionRecords(repository, sessions, currentSessionId, actorScope),
        summary: {
          active: counts.active,
          inactive: Math.max(0, counts.total - counts.active),
          total: counts.total
        },
        page: {
          limit,
          nextCursor: cursorSession ? {
              issuedAt: cursorSession.issuedAt,
              sessionId: cursorSession.sessionId
            } : null
        }
      };
    },
    revokeSession: (sessionId: string, actor: PlatformAuthUser, currentSessionId?: string) =>
      revokeSessionForActor(sessionId, actor, currentSessionId, true)
  };
}
