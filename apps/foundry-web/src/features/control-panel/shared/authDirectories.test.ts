import { describe, expect, it, vi } from "vitest";
import type {
  PlatformAuthApiKey,
  PlatformAuthAdminSessionsResponse,
  PlatformAuthAuditEvent,
  PlatformAuthAuditEventsResponse,
  PlatformAuthGroup,
  PlatformAuthGroupsResponse,
  PlatformAuthIdentitySource,
  PlatformAuthIdentitySourcesResponse,
  PlatformAuthServiceAccount,
  PlatformAuthServiceAccountsResponse,
  PlatformAuthSessionRecord,
  PlatformAuthUser,
  PlatformAuthUsersResponse
} from "../../../shared/types";
import {
  adminSessionsPath,
  auditEventDirectoryPath,
  groupDirectoryPath,
  identitySourceDirectoryPath,
  loadCompleteAdminSessionDirectory,
  loadCompleteAuditEventDirectory,
  loadCompleteGroupDirectory,
  loadCompleteIdentitySourceDirectory,
  loadCompleteServiceAccountDirectory,
  loadCompleteUserDirectory,
  serviceAccountApiKeyDirectoryPath,
  serviceAccountDirectoryPath,
  userDirectoryPath
} from "./authDirectories";

describe("Control Panel authentication directories", () => {
  it("encodes bounded tuple-cursor paths", () => {
    expect(adminSessionsPath("all", {
      issuedAt: "2026-07-10T03:00:00.000Z",
      sessionId: "session/a"
    })).toBe(
      "/api/auth/admin/sessions?limit=100&status=all&cursorIssuedAt=2026-07-10T03%3A00%3A00.000Z&cursorSessionId=session%2Fa"
    );
    expect(identitySourceDirectoryPath({ name: "Okta APAC", sourceId: "source/a" }, 25)).toBe(
      "/api/auth/identity-sources?limit=25&cursorName=Okta+APAC&cursorSourceId=source%2Fa"
    );
    expect(auditEventDirectoryPath({ createdAt: "2026-07-10T03:00:00.000Z", eventId: "event/a" }, 50)).toBe(
      "/api/auth/events?limit=50&cursorCreatedAt=2026-07-10T03%3A00%3A00.000Z&cursorEventId=event%2Fa"
    );
    expect(serviceAccountDirectoryPath({ name: "agent ops", serviceAccountId: "svc/a" })).toBe(
      "/api/auth/service-accounts?limit=100&cursorName=agent+ops&cursorServiceAccountId=svc%2Fa"
    );
    expect(serviceAccountApiKeyDirectoryPath("svc/a", {
      createdAt: "2026-07-10T03:00:00.000Z",
      apiKeyId: "key/a"
    })).toBe(
      "/api/auth/service-accounts/svc%2Fa/api-keys?limit=100&cursorCreatedAt=2026-07-10T03%3A00%3A00.000Z&cursorApiKeyId=key%2Fa"
    );
    expect(userDirectoryPath({ username: "admin user", userId: "user/a" }, 25)).toBe(
      "/api/auth/users?limit=25&cursorUsername=admin+user&cursorUserId=user%2Fa"
    );
    expect(groupDirectoryPath({ name: "operators", groupId: "group/a" }, 25)).toBe(
      "/api/auth/groups?limit=25&cursorName=operators&cursorGroupId=group%2Fa"
    );
  });

  it("loads and de-duplicates every admin session page", async () => {
    const fetcher = vi.fn(async (path: string): Promise<PlatformAuthAdminSessionsResponse> =>
      path.includes("cursorSessionId")
        ? sessionResponse([session("session-2"), session("session-1")], 3)
        : sessionResponse(
          [session("session-3"), session("session-2")],
          3,
          { issuedAt: "2026-07-10T02:00:00.000Z", sessionId: "session-2" }
        ));

    const sessions = await loadCompleteAdminSessionDirectory({ fetcher });

    expect(sessions.map((session) => session.sessionId)).toEqual(["session-3", "session-2", "session-1"]);
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it("rejects incomplete and repeated identity-source directories", async () => {
    await expect(loadCompleteIdentitySourceDirectory({
      fetcher: async () => identityResponse([identitySource("source-1")], 2)
    })).rejects.toThrow("identity source directory ended early (1/2)");

    const cursor = { name: "source", sourceId: "source-1" };
    await expect(loadCompleteIdentitySourceDirectory({
      fetcher: async () => identityResponse([], 2, cursor)
    })).rejects.toThrow("identity source directory returned a repeated cursor");
  });

  it("propagates cancellation and enforces the audit export item budget", async () => {
    const controller = new AbortController();
    const cancelled = loadCompleteAuditEventDirectory({
      signal: controller.signal,
      fetcher: async (_path, signal) => {
        controller.abort(new DOMException("superseded", "AbortError"));
        signal?.throwIfAborted();
        return auditResponse([], 0);
      }
    });
    await expect(cancelled).rejects.toMatchObject({ name: "AbortError" });

    await expect(loadCompleteAuditEventDirectory({
      maxItems: 1,
      fetcher: async () => auditResponse([auditEvent("event-2"), auditEvent("event-1")], 2)
    })).rejects.toThrow("audit event directory exceeded the 1-item safety limit");
  });

  it("hydrates complete API-key directories with bounded service-account traversal", async () => {
    const first = serviceAccount("svc-1", [apiKey("key-2", "svc-1")], 2, {
      createdAt: "2026-07-10T02:00:00.000Z",
      apiKeyId: "key-2"
    });
    const second = serviceAccount("svc-2", [apiKey("key-3", "svc-2")], 1);
    const fetcher = vi.fn(async (): Promise<PlatformAuthServiceAccountsResponse> =>
      serviceAccountResponse([first, second], 2));
    const apiKeyFetcher = vi.fn(async (_path: string) => ({
      ok: true as const,
      serviceAccountId: "svc-1",
      items: [apiKey("key-2", "svc-1"), apiKey("key-1", "svc-1")],
      summary: { active: 2, expired: 0, revoked: 0, total: 2 },
      page: { limit: 100, nextCursor: null }
    }));

    const accounts = await loadCompleteServiceAccountDirectory({
      apiKeyConcurrency: 2,
      apiKeyFetcher,
      fetcher
    });

    expect(accounts.map((account) => account.serviceAccountId)).toEqual(["svc-1", "svc-2"]);
    expect(accounts[0]?.apiKeys.map((key) => key.apiKeyId)).toEqual(["key-2", "key-1"]);
    expect(accounts[0]?.apiKeyPage).toEqual({ limit: 100, nextCursor: null });
    expect(apiKeyFetcher).toHaveBeenCalledTimes(1);
    expect(apiKeyFetcher.mock.calls[0]?.[0]).toContain("cursorApiKeyId=key-2");
  });

  it("loads complete user and group directories", async () => {
    const users = await loadCompleteUserDirectory({
      fetcher: async () => userResponse([user("user-1")], 1)
    });
    const groups = await loadCompleteGroupDirectory({
      fetcher: async () => groupResponse([group("group-1")], 1)
    });

    expect(users.map((item) => item.userId)).toEqual(["user-1"]);
    expect(groups.map((item) => item.groupId)).toEqual(["group-1"]);
  });
});

function sessionResponse(
  sessions: PlatformAuthSessionRecord[],
  total: number,
  nextCursor?: PlatformAuthAdminSessionsResponse["page"]["nextCursor"]
): PlatformAuthAdminSessionsResponse {
  return {
    ok: true,
    items: sessions,
    summary: { active: total, inactive: 0, total },
    page: { limit: 100, nextCursor: nextCursor ?? null }
  };
}

function identityResponse(
  sources: PlatformAuthIdentitySource[],
  total: number,
  nextCursor?: PlatformAuthIdentitySourcesResponse["page"]["nextCursor"]
): PlatformAuthIdentitySourcesResponse {
  return {
    ok: true,
    items: sources,
    summary: { active: total, disabled: 0, external: total, loginEnabled: total, total },
    page: { limit: 100, nextCursor: nextCursor ?? null }
  };
}

function auditResponse(
  events: PlatformAuthAuditEvent[],
  total: number,
  nextCursor?: PlatformAuthAuditEventsResponse["page"]["nextCursor"]
): PlatformAuthAuditEventsResponse {
  return {
    ok: true,
    items: events,
    summary: { total, byEventType: {} },
    page: { limit: 500, nextCursor: nextCursor ?? null }
  };
}

function session(sessionId: string): PlatformAuthSessionRecord {
  return {
    sessionId,
    userId: "admin",
    credentialSource: "cookie",
    active: true,
    current: false,
    issuedAt: "2026-07-10T00:00:00.000Z",
    lastSeenAt: "2026-07-10T00:00:00.000Z",
    expiresAt: "2026-07-11T00:00:00.000Z"
  } as PlatformAuthSessionRecord;
}

function identitySource(sourceId: string): PlatformAuthIdentitySource {
  return {
    sourceId,
    realmId: "realm",
    name: sourceId,
    displayName: sourceId,
    type: "oidc",
    status: "active",
    authenticationMode: "external_sso",
    userProvisioning: "just_in_time",
    groupProvisioning: "external_managed",
    managedInPlatform: true,
    emailDomains: [],
    loginEnabled: true,
    userCount: 0,
    groupCount: 0,
    createdAt: "2026-07-10T00:00:00.000Z",
    updatedAt: "2026-07-10T00:00:00.000Z"
  } as PlatformAuthIdentitySource;
}

function auditEvent(eventId: string): PlatformAuthAuditEvent {
  return {
    eventId,
    eventType: "auth.login",
    actorUserId: "admin",
    createdAt: "2026-07-10T00:00:00.000Z",
    payload: {}
  };
}

function serviceAccountResponse(
  serviceAccounts: PlatformAuthServiceAccount[],
  total: number
): PlatformAuthServiceAccountsResponse {
  return {
    ok: true,
    items: serviceAccounts,
    summary: {
      active: total,
      disabled: 0,
      total,
      apiKeys: { active: total, expired: 0, revoked: 0, total }
    },
    page: { limit: 100, nextCursor: null }
  };
}

function serviceAccount(
  serviceAccountId: string,
  apiKeys: PlatformAuthApiKey[],
  keyTotal: number,
  nextCursor?: PlatformAuthServiceAccount["apiKeyPage"]["nextCursor"]
): PlatformAuthServiceAccount {
  return {
    serviceAccountId,
    userId: `user-${serviceAccountId}`,
    name: serviceAccountId,
    displayName: serviceAccountId,
    status: "active",
    roles: [],
    groups: [],
    permissions: [],
    apiKeys,
    apiKeySummary: { active: keyTotal, expired: 0, revoked: 0, total: keyTotal },
    apiKeyPage: { limit: 100, nextCursor: nextCursor ?? null },
    createdAt: "2026-07-10T00:00:00.000Z",
    updatedAt: "2026-07-10T00:00:00.000Z"
  };
}

function apiKey(apiKeyId: string, serviceAccountId: string): PlatformAuthApiKey {
  return {
    apiKeyId,
    serviceAccountId,
    name: apiKeyId,
    tokenPrefix: "fnd_test",
    status: "active",
    createdAt: "2026-07-10T00:00:00.000Z",
    updatedAt: "2026-07-10T00:00:00.000Z"
  };
}

function userResponse(users: PlatformAuthUser[], total: number): PlatformAuthUsersResponse {
  return {
    ok: true,
    items: users,
    summary: { active: total, disabled: 0, total, withEmail: total, withExternalIdentity: 0 },
    page: { limit: 100, nextCursor: null }
  };
}

function groupResponse(groups: PlatformAuthGroup[], total: number): PlatformAuthGroupsResponse {
  return {
    ok: true,
    items: groups,
    summary: { active: total, disabled: 0, total },
    page: { limit: 100, nextCursor: null }
  };
}

function user(userId: string): PlatformAuthUser {
  return {
    userId,
    username: userId,
    displayName: userId,
    status: "active",
    roles: [],
    groups: [],
    permissions: [],
    createdAt: "2026-07-10T00:00:00.000Z",
    updatedAt: "2026-07-10T00:00:00.000Z"
  };
}

function group(groupId: string): PlatformAuthGroup {
  return {
    groupId,
    name: groupId,
    displayName: groupId,
    status: "active",
    roles: [],
    permissions: [],
    createdAt: "2026-07-10T00:00:00.000Z",
    updatedAt: "2026-07-10T00:00:00.000Z"
  };
}
