import assert from "node:assert/strict";
import { createServer, type IncomingMessage, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { describe, it } from "node:test";
import type {
  PlatformAuthAuditEvent,
  PlatformAuthAuditEventQuery,
  PlatformAuthAdminSessionListQuery,
  PlatformAuthAuthorizationModelResponse,
  PlatformAuthApiKey,
  PlatformAuthCreateApiKeyRequest,
  PlatformAuthCreateGroupRequest,
  PlatformAuthCreateIdentitySourceRequest,
  PlatformAuthCreateServiceAccountRequest,
  PlatformAuthCreateUserRequest,
  PlatformAuthExternalLoginCallbackRequest,
  PlatformAuthExternalLoginStartRequest,
  PlatformAuthGroup,
  PlatformAuthIdentitySource,
  PlatformAuthLoginRequest,
  PlatformAuthLoginOptionsRequest,
  PlatformAuthPasswordRecoveryQuestionRequest,
  PlatformAuthPasswordRecoveryResetRequest,
  PlatformAuthRegisterRequest,
  PlatformAuthWebAuthnCompleteAuthenticationRequest,
  PlatformAuthWebAuthnRegistrationVerifyRequest,
  PlatformAuthWebAuthnStartAuthenticationRequest,
  PlatformAuthTotpDisableRequest,
  PlatformAuthTotpEnableRequest,
  PlatformAuthResetPasswordRequest,
  PlatformAuthSessionRecord,
  PlatformAuthServiceAccount,
  PlatformAuthService,
  PlatformAuthUpdateServiceAccountRequest,
  PlatformAuthUpdateIdentitySourceRequest,
  PlatformAuthUpdateGroupRequest,
  PlatformAuthUpdateUserRequest,
  PlatformAuthUser
} from "../platform/identity/platform_auth.js";
import {
  PLATFORM_PERMISSION_AUTH_AUDIT_READ,
  PLATFORM_PERMISSION_AUTH_IDENTITY_SOURCES_MANAGE,
  PLATFORM_PERMISSION_AUTH_SERVICE_ACCOUNTS_MANAGE,
  PLATFORM_PERMISSION_AUTH_SESSIONS_MANAGE,
  PLATFORM_PERMISSION_AUTH_USERS_MANAGE,
  PlatformAuthError
} from "../platform/identity/platform_auth.js";
import { handleAuthRoutes, platformAuthRequestOrigin } from "./auth.js";
import { normalizedOrigin } from "../platform/identity/platform_auth_service_external_login.js";

type JsonObject = Record<string, unknown>;

interface ApiResponse {
  status: number;
  body: JsonObject;
  location?: string | null;
  setCookie?: string | null;
}

interface ApiRequestOptions {
  method?: string;
  body?: unknown;
  formBody?: URLSearchParams;
  redirect?: RequestRedirect;
}

describe("auth routes", () => {
  it("does not build external authentication callbacks from attacker-controlled forwarded hosts", () => {
    const previous = process.env.PLATFORM_PUBLIC_ORIGIN;
    delete process.env.PLATFORM_PUBLIC_ORIGIN;
    try {
      const loopback = {
        headers: { host: "127.0.0.1:8790", "x-forwarded-host": "attacker.example", "x-forwarded-proto": "https" },
        socket: { encrypted: false }
      } as unknown as IncomingMessage;
      assert.equal(platformAuthRequestOrigin(loopback), "http://127.0.0.1:8790");

      const missingHost = {
        headers: {},
        socket: { encrypted: false }
      } as unknown as IncomingMessage;
      assert.throws(() => platformAuthRequestOrigin(missingHost), /request host is required/u);

      const hostile = {
        headers: { host: "attacker.example" },
        socket: { encrypted: false }
      } as unknown as IncomingMessage;
      assert.throws(() => platformAuthRequestOrigin(hostile), /PLATFORM_PUBLIC_ORIGIN is required/u);

      process.env.PLATFORM_PUBLIC_ORIGIN = "https://foundry.example.com";
      assert.equal(platformAuthRequestOrigin(hostile), "https://foundry.example.com");
      process.env.PLATFORM_PUBLIC_ORIGIN = "http://foundry.example.com/path";
      assert.throws(() => platformAuthRequestOrigin(hostile), /must be a secure HTTP\(S\) origin/u);
    } finally {
      if (previous === undefined) delete process.env.PLATFORM_PUBLIC_ORIGIN;
      else process.env.PLATFORM_PUBLIC_ORIGIN = previous;
    }
  });

  it("rejects invalid external authentication origins instead of substituting loopback", () => {
    assert.throws(() => normalizedOrigin("not-an-origin"), /absolute HTTP\(S\) origin/u);
    assert.throws(() => normalizedOrigin("https://foundry.example/path"), /absolute HTTP\(S\) origin/u);
    assert.equal(normalizedOrigin("https://foundry.example"), "https://foundry.example");
  });

  it("routes authorization model requests through the auth service", async () => {
    const calls: string[] = [];
    await withAuthApi(authService(calls), async ({ request }) => {
      const model = await request("/api/auth/authorization-model");
      assert.equal(model.status, 200);
      assert.equal(model.body.kind, "platform_auth_authorization_model");
      assert.equal((model.body.permissions as unknown[]).length, 1);
      assert.equal((model.body.roles as unknown[]).length, 1);
      assert.equal((model.body.roleSets as unknown[]).length, 1);
    });

    assert.deepEqual(calls, [
      "authorizationModel"
    ]);
  });

  it("routes the shared grant catalog for account administration editors", async () => {
    const calls: string[] = [];
    await withAuthApi(authService(calls), async ({ request }) => {
      const catalog = await request("/api/auth/grant-catalog");
      assert.equal(catalog.status, 200);
      assert.equal(catalog.body.kind, "platform_auth_grant_catalog");
      assert.equal((catalog.body.roles as unknown[]).length, 1);
      assert.equal((catalog.body.groups as unknown[]).length, 1);
    });
    assert.deepEqual(calls, ["grantCatalog"]);
  });

  it("requires a verified session before auth management routes call the service", async () => {
    const calls: string[] = [];
    const actor = authUser();
    const auth = {
      ...authService(calls),
      currentSession: async () => ({
        ok: true as const,
        authenticated: true as const,
        user: actor,
        principal: {
          id: actor.userId,
          displayName: actor.displayName,
          roles: actor.roles,
          groups: actor.groups,
          permissions: actor.permissions,
          source: "unknown" as const
        },
        session: authSession(),
        auth: authStatus()
      })
    };

    await withAuthApi(auth, async ({ request }) => {
      const model = await request("/api/auth/authorization-model");
      assert.equal(model.status, 401);
      assert.equal(model.body.error, "authentication required");

      const sessions = await request("/api/auth/admin/sessions");
      assert.equal(sessions.status, 401);
      assert.equal(sessions.body.error, "authentication required");

      const ownSessions = await request("/api/auth/me/sessions");
      assert.equal(ownSessions.status, 401);
      assert.equal(ownSessions.body.error, "authentication required");

      const revoke = await request("/api/auth/admin/sessions/session_other", {
        method: "DELETE"
      });
      assert.equal(revoke.status, 401);
      assert.equal(revoke.body.error, "authentication required");

      const legacySessions = await request("/api/auth/sessions");
      assert.equal(legacySessions.status, 404);

      const legacyRevoke = await request("/api/auth/sessions/session_other", { method: "DELETE" });
      assert.equal(legacyRevoke.status, 404);

      const revokeOwn = await request("/api/auth/me/sessions/session_other", {
        method: "DELETE"
      });
      assert.equal(revokeOwn.status, 401);
      assert.equal(revokeOwn.body.error, "authentication required");

      const mfa = await request("/api/auth/mfa");
      assert.equal(mfa.status, 401);
      assert.equal(mfa.body.error, "authentication required");

      const setupTotp = await request("/api/auth/mfa/totp/setup", { method: "POST" });
      assert.equal(setupTotp.status, 401);
      assert.equal(setupTotp.body.error, "authentication required");

      const enableTotp = await request("/api/auth/mfa/totp/enable", {
        method: "POST",
        body: { code: "123456" }
      });
      assert.equal(enableTotp.status, 401);
      assert.equal(enableTotp.body.error, "authentication required");

      const disableTotp = await request("/api/auth/mfa/totp", {
        method: "DELETE",
        body: { code: "123456" }
      });
      assert.equal(disableTotp.status, 401);
      assert.equal(disableTotp.body.error, "authentication required");

      const webauthnRegistrationOptions = await request("/api/auth/webauthn/register/options", { method: "POST" });
      assert.equal(webauthnRegistrationOptions.status, 401);
      assert.equal(webauthnRegistrationOptions.body.error, "authentication required");

      const webauthnRegistration = await request("/api/auth/webauthn/register", {
        method: "POST",
        body: { response: { id: "credential_1" } }
      });
      assert.equal(webauthnRegistration.status, 401);
      assert.equal(webauthnRegistration.body.error, "authentication required");
    });

    assert.deepEqual(calls, []);
  });

  it("refreshes CSRF cookies for verified session reads", async () => {
    const calls: string[] = [];
    await withAuthApi(authService(calls), async ({ request }) => {
      const session = await request("/api/auth/session");

      assert.equal(session.status, 200);
      assert.equal(session.setCookie?.includes("platform_csrf="), true);
    });
  });

  it("routes MFA management requests through the current verified user", async () => {
    const calls: string[] = [];
    await withAuthApi(authService(calls), async ({ request }) => {
      const status = await request("/api/auth/mfa");
      assert.equal(status.status, 200);
      assert.equal((status.body.mfa as JsonObject).totpEnabled, false);

      const setup = await request("/api/auth/mfa/totp/setup", { method: "POST" });
      assert.equal(setup.status, 201);
      assert.equal(setup.body.secret, "JBSWY3DPEHPK3PXP");
      assert.equal(String(setup.body.otpauthUrl).startsWith("otpauth://totp/"), true);

      const enabled = await request("/api/auth/mfa/totp/enable", {
        method: "POST",
        body: { code: "123456" }
      });
      assert.equal(enabled.status, 200);
      assert.equal((enabled.body.mfa as JsonObject).totpEnabled, true);

      const disabled = await request("/api/auth/mfa/totp", {
        method: "DELETE",
        body: { code: "654321" }
      });
      assert.equal(disabled.status, 200);
      assert.equal((disabled.body.mfa as JsonObject).totpEnabled, false);
    });

    assert.deepEqual(calls, [
      "mfaStatus:user_admin",
      "mfaStatus:user_admin",
      "setupTotp:user_admin",
      "mfaStatus:user_admin",
      "enableTotp:user_admin:123456",
      "disableTotp:user_admin:654321"
    ]);
  });

  it("routes WebAuthn passkey registration and authentication requests", async () => {
    const calls: string[] = [];
    await withAuthApi(authService(calls), async ({ request }) => {
      const registrationOptions = await request("/api/auth/webauthn/register/options", { method: "POST" });
      assert.equal(registrationOptions.status, 200);
      assert.equal((registrationOptions.body.options as JsonObject).challenge, "register-challenge");

      const registration = await request("/api/auth/webauthn/register", {
        method: "POST",
        body: { label: "Laptop", response: { id: "credential_1" } }
      });
      assert.equal(registration.status, 200);
      assert.equal((((registration.body.mfa as JsonObject).passkeys as JsonObject[])[0]).label, "Laptop");

      const deleted = await request("/api/auth/webauthn/credentials/credential_1", { method: "DELETE" });
      assert.equal(deleted.status, 200);
      assert.equal(deleted.body.credentialId, "credential_1");

      const authenticationOptions = await request("/api/auth/webauthn/authenticate/options", {
        method: "POST",
        body: { organizationId: "org-acme", spaceId: "space-shrimp", usernameOrEmail: "admin" }
      });
      assert.equal(authenticationOptions.status, 200);
      assert.equal((authenticationOptions.body.options as JsonObject).challenge, "auth-challenge");

      const authentication = await request("/api/auth/webauthn/authenticate", {
        method: "POST",
        body: {
          organizationId: "org-acme",
          spaceId: "space-shrimp",
          usernameOrEmail: "admin",
          response: { id: "credential_1" }
        }
      });
      assert.equal(authentication.status, 200);
      assert.equal((authentication.body.user as PlatformAuthUser).username, "admin");
      assert.equal(authentication.setCookie?.includes("platform_session="), true);
    });

    assert.deepEqual(calls, [
      "mfaStatus:user_admin",
      "startWebAuthnRegistration:user_admin",
      "mfaStatus:user_admin",
      "completeWebAuthnRegistration:user_admin:Laptop",
      "deleteWebAuthnCredential:user_admin:credential_1",
      "startWebAuthnAuthentication:org-acme:space-shrimp:admin",
      "completeWebAuthnAuthentication:org-acme:space-shrimp:admin:credential_1"
    ]);
  });

  it("requires auth management permission before auth administration routes call the service", async () => {
    const calls: string[] = [];
    await withAuthApi(authService(calls, authUser({
      roles: ["project-viewer"],
      permissions: []
    })), async ({ request }) => {
      for (const [path, options, permission] of [
        ["/api/auth/events", {}, PLATFORM_PERMISSION_AUTH_AUDIT_READ],
        ["/api/auth/users", {}, PLATFORM_PERMISSION_AUTH_USERS_MANAGE],
        ["/api/auth/groups", {}, PLATFORM_PERMISSION_AUTH_USERS_MANAGE],
        ["/api/auth/identity-sources", {}, PLATFORM_PERMISSION_AUTH_IDENTITY_SOURCES_MANAGE],
        ["/api/auth/service-accounts", {}, PLATFORM_PERMISSION_AUTH_SERVICE_ACCOUNTS_MANAGE],
        ["/api/auth/users", { method: "POST", body: { username: "operator" } }, PLATFORM_PERMISSION_AUTH_USERS_MANAGE],
        ["/api/auth/groups", { method: "POST", body: { name: "operators" } }, PLATFORM_PERMISSION_AUTH_USERS_MANAGE],
        ["/api/auth/service-accounts", { method: "POST", body: { name: "mcp-bot" } }, PLATFORM_PERMISSION_AUTH_SERVICE_ACCOUNTS_MANAGE]
      ] as Array<[string, ApiRequestOptions, string]>) {
        const response = await request(path, options);
        assert.equal(response.status, 403);
        assert.equal(response.body.error, `${permission} permission is required`);
      }
      const grantCatalog = await request("/api/auth/grant-catalog");
      assert.equal(grantCatalog.status, 403);
      assert.equal(grantCatalog.body.error, "auth grant catalog permission is required");
    });

    assert.deepEqual(calls, []);
  });

  it("blocks permissioned administration until strong authentication enrollment", async () => {
    const calls: string[] = [];
    const service = authService(calls);
    const currentSession = service.currentSession;
    service.currentSession = async (request) => ({
      ...(await currentSession(request)),
      session: authSession({
        authenticationMethods: ["password"],
        assurance: "single_factor",
        mfaEnrollmentRequired: true
      })
    });
    await withAuthApi(service, async ({ request }) => {
      const response = await request("/api/auth/users");
      assert.equal(response.status, 403);
      assert.equal(response.body.error, "strong authentication is required; use a passkey or complete multi-factor authentication");

      const mfaStatus = await request("/api/auth/mfa");
      assert.equal(mfaStatus.status, 200);
      const totpSetup = await request("/api/auth/mfa/totp/setup", { method: "POST" });
      assert.equal(totpSetup.status, 201);
      const passkeyOptions = await request("/api/auth/webauthn/register/options", { method: "POST" });
      assert.equal(passkeyOptions.status, 200);
    });
    assert.deepEqual(calls, [
      "mfaStatus:user_admin",
      "mfaStatus:user_admin",
      "setupTotp:user_admin",
      "mfaStatus:user_admin",
      "startWebAuthnRegistration:user_admin"
    ]);
  });

  it("requires strong authentication to enroll an additional factor on an MFA-enabled account", async () => {
    const calls: string[] = [];
    const service = authService(calls);
    const currentSession = service.currentSession;
    service.currentSession = async (request) => ({
      ...(await currentSession(request)),
      session: authSession({
        authenticationMethods: ["password"],
        assurance: "single_factor"
      })
    });
    const existingMfaStatus = service.mfaStatus;
    service.mfaStatus = async (actor) => {
      const status = await existingMfaStatus(actor);
      return { ...status, mfa: { ...status.mfa, totpEnabled: true } };
    };
    await withAuthApi(service, async ({ request }) => {
      const setupTotp = await request("/api/auth/mfa/totp/setup", { method: "POST" });
      assert.equal(setupTotp.status, 403);
      assert.equal(setupTotp.body.error, "strong authentication is required; use a passkey or complete multi-factor authentication");

      const enableTotp = await request("/api/auth/mfa/totp/enable", {
        method: "POST",
        body: { code: "123456" }
      });
      assert.equal(enableTotp.status, 403);

      const registrationOptions = await request("/api/auth/webauthn/register/options", { method: "POST" });
      assert.equal(registrationOptions.status, 403);

      const registration = await request("/api/auth/webauthn/register", {
        method: "POST",
        body: { response: { id: "credential_1" } }
      });
      assert.equal(registration.status, 403);
    });

    assert.deepEqual(calls, [
      "mfaStatus:user_admin",
      "mfaStatus:user_admin",
      "mfaStatus:user_admin",
      "mfaStatus:user_admin"
    ]);
  });

  it("does not let user managers cross into identity, service-account, session, or audit administration", async () => {
    const calls: string[] = [];
    const usersOnlyManager = authUser({
      roles: [],
      permissions: [PLATFORM_PERMISSION_AUTH_USERS_MANAGE]
    });
    await withAuthApi(authService(calls, usersOnlyManager), async ({ request }) => {
      assert.equal((await request("/api/auth/users")).status, 200);
      assert.equal((await request("/api/auth/grant-catalog")).status, 200);
      for (const [path, permission] of [
        ["/api/auth/identity-sources", PLATFORM_PERMISSION_AUTH_IDENTITY_SOURCES_MANAGE],
        ["/api/auth/service-accounts", PLATFORM_PERMISSION_AUTH_SERVICE_ACCOUNTS_MANAGE],
        ["/api/auth/admin/sessions", PLATFORM_PERMISSION_AUTH_SESSIONS_MANAGE],
        ["/api/auth/events", PLATFORM_PERMISSION_AUTH_AUDIT_READ]
      ] as const) {
        const response = await request(path);
        assert.equal(response.status, 403);
        assert.equal(response.body.error, `${permission} permission is required`);
      }
    });

    assert.deepEqual(calls, ["listUsers", "grantCatalog"]);
  });

  it("lets service-account managers read grant choices without user-directory access", async () => {
    const calls: string[] = [];
    const serviceAccountManager = authUser({
      roles: [],
      permissions: [PLATFORM_PERMISSION_AUTH_SERVICE_ACCOUNTS_MANAGE]
    });
    await withAuthApi(authService(calls, serviceAccountManager), async ({ request }) => {
      assert.equal((await request("/api/auth/grant-catalog")).status, 200);
      assert.equal((await request("/api/auth/service-accounts")).status, 200);
      const users = await request("/api/auth/users");
      assert.equal(users.status, 403);
      assert.equal(users.body.error, `${PLATFORM_PERMISSION_AUTH_USERS_MANAGE} permission is required`);
    });
    assert.deepEqual(calls, ["grantCatalog", "listServiceAccounts"]);
  });

  it("routes login option discovery through the auth service", async () => {
    const calls: string[] = [];
    await withAuthApi(authService(calls), async ({ request }) => {
      const login = await request("/api/auth/login", {
        method: "POST",
        body: {
          organizationId: "org-acme",
          spaceId: "space-shrimp",
          usernameOrEmail: "person@example.com",
          password: "tenant-password-2026"
        }
      });
      assert.equal(login.status, 200);
      assert.equal(login.setCookie?.includes("platform_session="), true);
      const options = await request("/api/auth/login-options", {
        method: "POST",
        body: {
          organizationId: "org-acme",
          spaceId: "space-shrimp",
          usernameOrEmail: "person@example.com"
        }
      });
      assert.equal(options.status, 200);
      assert.equal(options.body.method, "local_password");
      assert.equal(options.body.passwordLoginEnabled, true);
    });

    assert.deepEqual(calls, [
      "login:org-acme:space-shrimp:person@example.com",
      "loginOptions:org-acme:space-shrimp:person@example.com"
    ]);
  });

  it("routes public registration and security-question recovery", async () => {
    const calls: string[] = [];
    await withAuthApi(authService(calls), async ({ request }) => {
      const challenge = await request("/api/auth/password-recovery/question", {
        method: "POST",
        body: { organizationId: "org-acme", spaceId: "space-shrimp", usernameOrEmail: "recover-me" }
      });
      assert.equal(challenge.status, 200);
      assert.equal(challenge.body.question, "first_project");

      const reset = await request("/api/auth/password-recovery/reset", {
        method: "POST",
        body: {
          organizationId: "org-acme",
          spaceId: "space-shrimp",
          usernameOrEmail: "recover-me",
          answer: "Blue Project",
          newPassword: "Recovered-password-2026!"
        }
      });
      assert.equal(reset.status, 200);
      assert.equal(reset.body.revokedSessions, 2);

      const created = await request("/api/auth/register", {
        method: "POST",
        body: {
          username: "new-user",
          email: "new-user@example.com",
          password: "new-user-password-2026",
          passwordRecoveryQuestion: "first_project",
          passwordRecoveryAnswer: "Blue Project"
        }
      });
      assert.equal(created.status, 201);
      assert.match(String(created.setCookie), /platform_session=/);
    });
    assert.deepEqual(calls, [
      "passwordRecoveryQuestion:org-acme:space-shrimp:recover-me",
      "resetPasswordWithRecovery:org-acme:space-shrimp:recover-me:Blue Project",
      "register:new-user:new-user@example.com:first_project"
    ]);
  });

  it("routes external SSO start requests through the auth service", async () => {
    const calls: string[] = [];
    await withAuthApi(authService(calls), async ({ request }) => {
      const postStart = await request("/api/auth/sso/source_corp_oidc/start", {
        method: "POST",
        body: {
          organizationId: "org-acme",
          spaceId: "space-shrimp",
          usernameOrEmail: "person@example.com",
          returnTo: "/foundry/"
        }
      });
      assert.equal(postStart.status, 200);
      assert.equal(postStart.body.redirectUrl, "https://login.example.com/oauth2/authorize?state=test-state");

      const getStart = await request("/api/auth/sso/source_corp_oidc/start?organizationId=org-acme&spaceId=space-shrimp&login_hint=person%40example.com", {
        redirect: "manual"
      });
      assert.equal(getStart.status, 302);
      assert.equal(getStart.location, "https://login.example.com/oauth2/authorize?state=test-state");
    });

    assert.deepEqual(calls, [
      "startExternalLogin:source_corp_oidc:org-acme:space-shrimp:person@example.com:/foundry/",
      "startExternalLogin:source_corp_oidc:org-acme:space-shrimp:person@example.com:"
    ]);
  });

  it("routes external SSO callback through the auth service and starts a session", async () => {
    const calls: string[] = [];
    await withAuthApi(authService(calls), async ({ request }) => {
      const callback = await request("/api/auth/sso/source_corp_oidc/callback?code=auth-code&state=test-state", {
        redirect: "manual"
      });
      assert.equal(callback.status, 302);
      assert.equal(callback.location, "/foundry/?section=files");
      assert.equal(callback.setCookie?.includes("platform_session=test-token"), true);
      assert.equal(callback.setCookie?.includes("platform_csrf="), true);
    });

    assert.deepEqual(calls, [
      "completeExternalLogin:source_corp_oidc:auth-code:test-state"
    ]);
  });

  it("routes SAML POST callbacks through the auth service and starts a session", async () => {
    const calls: string[] = [];
    await withAuthApi(authService(calls), async ({ request }) => {
      const callback = await request("/api/auth/sso/source_corp_saml/callback", {
        method: "POST",
        formBody: new URLSearchParams({
          SAMLResponse: "signed-saml-response",
          RelayState: "test-state"
        }),
        redirect: "manual"
      });
      assert.equal(callback.status, 302);
      assert.equal(callback.location, "/foundry/?section=files");
      assert.equal(callback.setCookie?.includes("platform_session=test-token"), true);
      assert.equal(callback.setCookie?.includes("platform_csrf="), true);
    });

    assert.deepEqual(calls, [
      "completeExternalLogin:source_corp_saml:signed-saml-response:test-state"
    ]);
  });

  it("routes auth group list, create, and update requests through the auth service", async () => {
    const calls: string[] = [];
    await withAuthApi(authService(calls), async ({ request }) => {
      const list = await request("/api/auth/groups?limit=2&cursorName=admins&cursorGroupId=group-admins");
      assert.equal(list.status, 200);
      assert.equal(((list.body.items as PlatformAuthGroup[])[0]).name, "aip-managers");
      assert.equal((await request("/api/auth/groups?cursorName=admins")).status, 400);

      const create = await request("/api/auth/groups", {
        method: "POST",
        body: {
          name: "operators",
          permissions: [PLATFORM_PERMISSION_AUTH_USERS_MANAGE]
        }
      });
      assert.equal(create.status, 201);
      assert.equal((create.body.group as PlatformAuthGroup).name, "operators");

      const update = await request("/api/auth/groups/group_aip_managers", {
        method: "PATCH",
        body: {
          expectedUpdatedAt: "2026-07-01T00:00:00.000Z",
          displayName: "AIP Operators"
        }
      });
      assert.equal(update.status, 200);
      assert.equal((update.body.group as PlatformAuthGroup).displayName, "AIP Operators");

      const deleted = await request("/api/auth/groups/group_aip_managers", {
        method: "DELETE",
        body: { expectedUpdatedAt: "2026-07-01T00:00:00.000Z" }
      });
      assert.equal(deleted.status, 200);
      assert.equal(deleted.body.groupId, "group_aip_managers");
    });

    assert.deepEqual(calls, [
      "listGroups",
      "createGroup:operators",
      "updateGroup:group_aip_managers:2026-07-01T00:00:00.000Z",
      "deleteGroup:group_aip_managers:2026-07-01T00:00:00.000Z"
    ]);
  });

  it("routes auth user list, create, update, and delete requests through the auth service", async () => {
    const calls: string[] = [];
    await withAuthApi(authService(calls), async ({ request }) => {
      const list = await request("/api/auth/users?limit=2&cursorUsername=admin&cursorUserId=user-admin");
      assert.equal(list.status, 200);
      assert.equal(((list.body.items as PlatformAuthUser[])[0]).username, "admin");
      assert.equal((await request("/api/auth/users?cursorUserId=user-admin")).status, 400);

      const create = await request("/api/auth/users", {
        method: "POST",
        body: {
          username: "operator",
          displayName: "Operator",
          roles: ["operator"]
        }
      });
      assert.equal(create.status, 201);
      assert.equal((create.body.user as PlatformAuthUser).username, "operator");

      const update = await request("/api/auth/users/user_operator", {
        method: "PATCH",
        body: {
          expectedUpdatedAt: "2026-07-01T00:00:00.000Z",
          displayName: "AIP Operator"
        }
      });
      assert.equal(update.status, 200);
      assert.equal((update.body.user as PlatformAuthUser).displayName, "AIP Operator");

      const deleted = await request("/api/auth/users/user_operator", {
        method: "DELETE",
        body: { expectedUpdatedAt: "2026-07-01T00:00:00.000Z" }
      });
      assert.equal(deleted.status, 200);
      assert.equal(deleted.body.userId, "user_operator");
    });

    assert.deepEqual(calls, [
      "listUsers",
      "createUser:operator",
      "updateUser:user_operator:AIP Operator:2026-07-01T00:00:00.000Z",
      "deleteUser:user_operator:2026-07-01T00:00:00.000Z"
    ]);
  });

  it("routes identity source requests through the auth service", async () => {
    const calls: string[] = [];
    await withAuthApi(authService(calls), async ({ request }) => {
      const list = await request("/api/auth/identity-sources");
      assert.equal(list.status, 200);
      assert.equal(((list.body.items as PlatformAuthIdentitySource[])[0]).realmId, "internal");

      const create = await request("/api/auth/identity-sources", {
        method: "POST",
        body: {
          name: "corp-oidc",
          type: "oidc",
          clientSecret: "secret-value"
        }
      });
      assert.equal(create.status, 201);
      assert.equal((create.body.source as PlatformAuthIdentitySource).name, "corp-oidc");

      const update = await request("/api/auth/identity-sources/source_corp_oidc", {
        method: "PATCH",
        body: {
          expectedUpdatedAt: "2026-07-01T00:00:00.000Z",
          loginEnabled: true
        }
      });
      assert.equal(update.status, 200);
      assert.equal((update.body.source as PlatformAuthIdentitySource).loginEnabled, true);

      const deleted = await request("/api/auth/identity-sources/source_corp_oidc", {
        method: "DELETE",
        body: { expectedUpdatedAt: "2026-07-01T00:00:00.000Z" }
      });
      assert.equal(deleted.status, 200);
      assert.equal(deleted.body.sourceId, "source_corp_oidc");
    });

    assert.deepEqual(calls, [
      "listIdentitySources",
      "createIdentitySource:corp-oidc:secret",
      "updateIdentitySource:source_corp_oidc:true:2026-07-01T00:00:00.000Z",
      "deleteIdentitySource:source_corp_oidc:2026-07-01T00:00:00.000Z"
    ]);
  });

  it("routes service account and api key requests through the auth service", async () => {
    const calls: string[] = [];
    await withAuthApi(authService(calls), async ({ request }) => {
      const list = await request("/api/auth/service-accounts");
      assert.equal(list.status, 200);
      assert.equal(((list.body.items as PlatformAuthServiceAccount[])[0]).name, "mcp-client");

      const create = await request("/api/auth/service-accounts", {
        method: "POST",
        body: {
          name: "mcp-bot",
          displayName: "MCP Bot",
          roles: ["project-viewer"],
          groups: ["group_integrations"],
          permissions: ["logic.run"]
        }
      });
      assert.equal(create.status, 201);
      assert.equal((create.body.serviceAccount as PlatformAuthServiceAccount).name, "mcp-bot");

      const update = await request("/api/auth/service-accounts/service_account_mcp_client", {
        method: "PATCH",
        body: {
          expectedUpdatedAt: "2026-07-01T00:00:00.000Z",
          displayName: "MCP Client",
          status: "disabled"
        }
      });
      assert.equal(update.status, 200);
      assert.equal((update.body.serviceAccount as PlatformAuthServiceAccount).status, "disabled");

      const key = await request("/api/auth/service-accounts/service_account_mcp_client/api-keys", {
        method: "POST",
        body: {
          name: "dingding",
          expiresAt: "2027-01-01T00:00:00.000Z"
        }
      });
      assert.equal(key.status, 201);
      assert.equal(key.body.token, "fpat_test_token");
      assert.equal((key.body.apiKey as PlatformAuthApiKey).name, "dingding");

      const keyList = await request("/api/auth/service-accounts/service_account_mcp_client/api-keys?limit=1");
      assert.equal(keyList.status, 200);
      assert.equal(((keyList.body.items as PlatformAuthApiKey[])[0]).name, "dingding");

      const deleteKey = await request("/api/auth/service-accounts/service_account_mcp_client/api-keys/api_key_dingding", {
        method: "DELETE",
        body: { expectedUpdatedAt: "2026-07-01T00:00:00.000Z" }
      });
      assert.equal(deleteKey.status, 200);
      assert.equal((deleteKey.body.apiKey as PlatformAuthApiKey).status, "revoked");

      const deleteAccount = await request("/api/auth/service-accounts/service_account_mcp_client", {
        method: "DELETE",
        body: { expectedUpdatedAt: "2026-07-01T00:00:00.000Z" }
      });
      assert.equal(deleteAccount.status, 200);
      assert.equal(deleteAccount.body.serviceAccountId, "service_account_mcp_client");
      assert.equal(deleteAccount.body.apiKeyCount, 1);
    });

    assert.deepEqual(calls, [
      "listServiceAccounts",
      "createServiceAccount:mcp-bot:project-viewer:group_integrations:logic.run",
      "updateServiceAccount:service_account_mcp_client:MCP Client:disabled:2026-07-01T00:00:00.000Z",
      "createServiceAccountApiKey:service_account_mcp_client:dingding:2027-01-01T00:00:00.000Z",
      "listServiceAccountApiKeys:service_account_mcp_client:1",
      "revokeServiceAccountApiKey:service_account_mcp_client:api_key_dingding:2026-07-01T00:00:00.000Z",
      "deleteServiceAccount:service_account_mcp_client:2026-07-01T00:00:00.000Z"
    ]);
  });

  it("routes auth session list and revoke requests through the auth service", async () => {
    const calls: string[] = [];
    await withAuthApi(authService(calls), async ({ request }) => {
      const list = await request("/api/auth/admin/sessions?limit=25&status=active&cursorIssuedAt=2026-07-01T00%3A00%3A00.000Z&cursorSessionId=session_cursor");
      assert.equal(list.status, 200);
      assert.equal(((list.body.items as PlatformAuthSessionRecord[])[0]).sessionId, "session_current");
      assert.equal((list.body.summary as { total: number }).total, 1);
      assert.equal((list.body.page as { limit: number }).limit, 25);

      const revoke = await request("/api/auth/admin/sessions/session_other", {
        method: "DELETE"
      });
      assert.equal(revoke.status, 200);
      assert.equal((revoke.body.session as PlatformAuthSessionRecord).revokedReason, "admin_revoked");
    });

    assert.deepEqual(calls, [
      "listSessions:session_current:25:active:2026-07-01T00:00:00.000Z:session_cursor",
      "revokeSession:session_other:session_current"
    ]);
  });

  it("rejects incomplete audit, identity, service-account, and API-key directory cursors", async () => {
    const calls: string[] = [];
    await withAuthApi(authService(calls), async ({ request }) => {
      const identity = await request("/api/auth/identity-sources?cursorName=corp");
      assert.equal(identity.status, 400);
      assert.match(String(identity.body.error), /cursorName and cursorSourceId/);

      const accounts = await request("/api/auth/service-accounts?cursorServiceAccountId=svc-one");
      assert.equal(accounts.status, 400);
      assert.match(String(accounts.body.error), /cursorName and cursorServiceAccountId/);

      const keys = await request("/api/auth/service-accounts/svc-one/api-keys?cursorCreatedAt=not-a-date&cursorApiKeyId=key-one");
      assert.equal(keys.status, 400);
      assert.match(String(keys.body.error), /cursorCreatedAt must be an ISO timestamp/);

      const audit = await request("/api/auth/events?cursorCreatedAt=2026-07-11T00%3A00%3A00.000Z");
      assert.equal(audit.status, 400);
      assert.match(String(audit.body.error), /cursorCreatedAt and cursorEventId/);
    });
    assert.deepEqual(calls, []);
  });

  it("rejects incomplete or invalid personal and admin session paging queries", async () => {
    const calls: string[] = [];
    await withAuthApi(authService(calls), async ({ request }) => {
      const incompleteCursor = await request("/api/auth/admin/sessions?cursorIssuedAt=2026-07-01T00:00:00.000Z");
      assert.equal(incompleteCursor.status, 400);
      assert.equal(incompleteCursor.body.error, "cursorIssuedAt and cursorSessionId must be provided together");

      const invalidStatus = await request("/api/auth/admin/sessions?status=revoked");
      assert.equal(invalidStatus.status, 400);
      assert.equal(invalidStatus.body.error, "status must be active or all");

      const incompleteOwnCursor = await request("/api/auth/me/sessions?cursorSessionId=session_cursor");
      assert.equal(incompleteOwnCursor.status, 400);
      assert.equal(incompleteOwnCursor.body.error, "cursorIssuedAt and cursorSessionId must be provided together");

      const invalidOwnStatus = await request("/api/auth/me/sessions?status=revoked");
      assert.equal(invalidOwnStatus.status, 400);
      assert.equal(invalidOwnStatus.body.error, "status must be active or all");
    });
    assert.deepEqual(calls, []);
  });

  it("returns backend role assignment validation errors from the user API", async () => {
    const calls: string[] = [];
    const auth: PlatformAuthService = {
      ...authService(calls),
      createUser: async () => {
        throw new PlatformAuthError("removed auth role: admin; use platform-admin", 400);
      }
    };
    await withAuthApi(auth, async ({ request }) => {
      const response = await request("/api/auth/users", {
        method: "POST",
        body: { username: "legacy-admin", roles: ["admin"] }
      });
      assert.equal(response.status, 400);
      assert.equal(response.body.error, "removed auth role: admin; use platform-admin");
    });
  });

  it("keeps tenant-wide session endpoints behind auth management permission", async () => {
    const calls: string[] = [];
    const operator = authUser({ roles: ["operator"], permissions: [] });
    await withAuthApi(authService(calls, operator), async ({ request }) => {
      const adminList = await request("/api/auth/admin/sessions");
      assert.equal(adminList.status, 403);
      assert.equal(adminList.body.error, `${PLATFORM_PERMISSION_AUTH_SESSIONS_MANAGE} permission is required`);

      const ownList = await request("/api/auth/me/sessions");
      assert.equal(ownList.status, 200);
    });

    assert.deepEqual(calls, ["listOwnSessions:session_current"]);
  });

  it("routes account-center session requests through self-scoped auth service methods", async () => {
    const calls: string[] = [];
    await withAuthApi(authService(calls), async ({ request }) => {
      const list = await request("/api/auth/me/sessions?limit=25&status=all&cursorIssuedAt=2026-07-01T00%3A00%3A00.000Z&cursorSessionId=session_cursor");
      assert.equal(list.status, 200);
      assert.equal(((list.body.items as PlatformAuthSessionRecord[])[0]).sessionId, "session_current");
      assert.equal((list.body.summary as { total: number }).total, 1);
      assert.equal((list.body.page as { limit: number }).limit, 25);

      const revoke = await request("/api/auth/me/sessions/session_other", {
        method: "DELETE"
      });
      assert.equal(revoke.status, 200);
      assert.equal((revoke.body.session as PlatformAuthSessionRecord).revokedReason, "user_revoked");

      const revokeOthers = await request("/api/auth/me/sessions/revoke-others", { method: "POST" });
      assert.equal(revokeOthers.status, 200);
      assert.equal(revokeOthers.body.revokedSessions, 2);
    });

    assert.deepEqual(calls, [
      "listOwnSessions:session_current:25:all:2026-07-01T00:00:00.000Z:session_cursor",
      "revokeOwnSession:session_other:session_current",
      "revokeOtherOwnSessions:session_current"
    ]);
  });

  it("routes admin password reset requests through the auth service", async () => {
    const calls: string[] = [];
    await withAuthApi(authService(calls), async ({ request }) => {
      const reset = await request("/api/auth/users/user_operator/password", {
        method: "POST",
        body: {
          expectedUpdatedAt: "2026-07-01T00:00:00.000Z",
          newPassword: "next-secret-2026"
        }
      });
      assert.equal(reset.status, 200);
      assert.equal((reset.body.user as PlatformAuthUser).userId, "user_operator");
      assert.equal(reset.body.revokedSessions, 2);
    });

    assert.deepEqual(calls, [
      "resetUserPassword:user_operator:next-secret-2026:2026-07-01T00:00:00.000Z"
    ]);
  });

  it("issues native Bearer tokens without setting browser cookies and rotates refresh tokens", async () => {
    const calls: string[] = [];
    await withAuthApi(authService(calls), async ({ request }) => {
      const login = await request("/api/auth/native/login", {
        method: "POST",
        body: {
          organizationId: "org-acme",
          spaceId: "space-shrimp",
          usernameOrEmail: "admin",
          password: "correct-password-2026",
          device: {
            deviceId: "ios-device-001",
            deviceName: "Operations iPhone",
            platform: "ios",
            appId: "com.example.foundry",
            appVersion: "1.0.0"
          }
        }
      });
      assert.equal(login.status, 200);
      assert.equal(login.body.tokenType, "Bearer");
      assert.equal(login.body.accessToken, "test-token");
      assert.equal(login.body.refreshToken, "test-refresh-token");
      assert.equal(login.setCookie, null);
      assert.equal((login.body.session as PlatformAuthSessionRecord).credentialSource, "bearer");

      const refresh = await request("/api/auth/native/refresh", {
        method: "POST",
        body: {
          refreshToken: "test-refresh-token",
          deviceId: "ios-device-001"
        }
      });
      assert.equal(refresh.status, 200);
      assert.equal(refresh.body.accessToken, "rotated-test-token");
      assert.equal(refresh.body.refreshToken, "rotated-test-refresh-token");
      assert.equal(refresh.setCookie, null);
    });
    assert.deepEqual(calls, [
      "login:org-acme:space-shrimp:admin",
      "refreshNativeSession:ios-device-001:bearer"
    ]);
  });

  it("starts native SSO and exchanges its PKCE authorization code without browser cookies", async () => {
    const calls: string[] = [];
    await withAuthApi(authService(calls), async ({ request }) => {
      const start = await request("/api/auth/native/sso/source_corp_oidc/start", {
        method: "POST",
        body: {
          organizationId: "org-acme",
          spaceId: "space-shrimp",
          usernameOrEmail: "person@example.com",
          redirectUri: "foundry://auth/callback",
          codeChallenge: "A".repeat(43),
          codeChallengeMethod: "S256",
          device: { deviceId: "ios-device-001", platform: "ios" }
        }
      });
      assert.equal(start.status, 200);
      assert.equal(start.body.protocol, "oidc");
      assert.equal(start.setCookie, null);

      const exchange = await request("/api/auth/native/sso/exchange", {
        method: "POST",
        body: {
          authorizationCode: "pac1.opaque-code",
          codeVerifier: "v".repeat(43)
        }
      });
      assert.equal(exchange.status, 200);
      assert.equal(exchange.body.accessToken, "rotated-test-token");
      assert.equal(exchange.body.refreshToken, "rotated-test-refresh-token");
      assert.equal(exchange.setCookie, null);
    });
    assert.deepEqual(calls, [
      "startNativeExternalLogin:source_corp_oidc:org-acme:space-shrimp:ios-device-001",
      "exchangeNativeExternalLogin:pac1.opaque-code"
    ]);
  });

  it("routes auth audit event requests through the auth service", async () => {
    const calls: string[] = [];
    await withAuthApi(authService(calls), async ({ request }) => {
      const events = await request("/api/auth/events?limit=25&eventType=auth.user_updated&cursorCreatedAt=2026-07-11T00%3A00%3A00.000Z&cursorEventId=42");
      assert.equal(events.status, 200);
      assert.equal((events.body.page as { limit: number }).limit, 25);
      assert.equal((events.body.summary as { total: number }).total, 1);
      assert.equal(((events.body.items as PlatformAuthAuditEvent[])[0]).eventType, "auth.user_updated");
    });

    assert.deepEqual(calls, [
      "listEvents:25:auth.user_updated:2026-07-11T00:00:00.000Z:42"
    ]);
  });
});

async function withAuthApi(
  auth: PlatformAuthService,
  task: (api: { request: (path: string, options?: ApiRequestOptions) => Promise<ApiResponse> }) => Promise<void>
): Promise<void> {
  const server = createServer(async (incoming, response) => {
    const url = new URL(incoming.url ?? "/", "http://127.0.0.1");
    if (await handleAuthRoutes(incoming, response, url, { auth })) return;
    response.writeHead(404);
    response.end();
  });

  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = (server.address() as AddressInfo).port;
  try {
    await task({
      request: async (path, options = {}) => {
        const body = options.formBody !== undefined
          ? options.formBody.toString()
          : options.body === undefined ? undefined : JSON.stringify(options.body);
        const response = await fetch(`http://127.0.0.1:${port}${path}`, {
          method: options.method ?? "GET",
          redirect: options.redirect,
          headers: options.formBody !== undefined
            ? { "Content-Type": "application/x-www-form-urlencoded" }
            : { "Content-Type": "application/json" },
          body
        });
        return {
          status: response.status,
          body: response.headers.get("content-type")?.includes("application/json")
            ? await response.json() as JsonObject
            : {},
          location: response.headers.get("location"),
          setCookie: response.headers.get("set-cookie")
        };
      }
    });
  } finally {
    await closeServer(server);
  }
}

function authService(calls: string[], actor: PlatformAuthUser = authUser()): PlatformAuthService {
  return {
    currentSession: async () => ({
      ok: true,
      authenticated: true,
      user: actor,
      principal: {
        id: actor.userId,
        displayName: actor.displayName,
        roles: actor.roles,
        groups: actor.groups,
        permissions: actor.permissions,
        source: "verified_session"
      },
      session: authSession(),
      auth: authStatus()
    }),
    authorizationModel: async () => {
      calls.push("authorizationModel");
      return authAuthorizationModel();
    },
    grantCatalog: async () => {
      calls.push("grantCatalog");
      const model = authAuthorizationModel();
      return {
        ok: true,
        kind: "platform_auth_grant_catalog",
        generatedAt: model.generatedAt,
        roles: model.roles,
        permissions: model.permissions,
        groups: [authGroup()]
      };
    },
    loginOptions: async (request: PlatformAuthLoginOptionsRequest) => {
      calls.push(`loginOptions:${request.organizationId}:${request.spaceId}:${request.usernameOrEmail}`);
      return {
        ok: true,
        identifier: request.usernameOrEmail ?? "",
        method: "local_password",
        passwordLoginEnabled: true,
        externalLoginEnabled: false,
        identitySource: {
          sourceId: "internal",
          realmId: "internal",
          displayName: "Speed internal identity source",
          type: "internal",
          authenticationMode: "local_password"
        }
      };
    },
    login: async (
      request: PlatformAuthLoginRequest,
      context: Parameters<PlatformAuthService["login"]>[1]
    ) => {
      calls.push(`login:${request.organizationId}:${request.spaceId}:${request.usernameOrEmail}`);
      const native = context.credentialSource === "bearer";
      const session = authSession({
        organizationId: request.organizationId,
        spaceId: request.spaceId,
        ...(native ? { credentialSource: "bearer", nativeDevice: context.nativeDevice } : {})
      });
      return {
        ok: true,
        user: actor,
        principal: { id: actor.userId, displayName: actor.displayName, roles: actor.roles, groups: actor.groups, permissions: actor.permissions },
        session,
        token: "test-token",
        expiresAt: session.expiresAt,
        ...(native ? {
          expiresIn: 900,
          refreshToken: "test-refresh-token",
          refreshExpiresAt: "2026-08-01T00:00:00.000Z"
        } : {})
      };
    },
    refreshNativeSession: async (
      request: Parameters<PlatformAuthService["refreshNativeSession"]>[0],
      context: Parameters<PlatformAuthService["refreshNativeSession"]>[1]
    ) => {
      calls.push(`refreshNativeSession:${request.deviceId}:${context.credentialSource}`);
      const session = authSession({
        credentialSource: "bearer",
        nativeDevice: { deviceId: request.deviceId, platform: "ios" }
      });
      return {
        ok: true,
        user: actor,
        principal: { id: actor.userId, displayName: actor.displayName, roles: actor.roles, groups: actor.groups, permissions: actor.permissions },
        session,
        token: "rotated-test-token",
        expiresIn: 900,
        expiresAt: session.expiresAt,
        refreshToken: "rotated-test-refresh-token",
        refreshExpiresAt: "2026-08-02T00:00:00.000Z"
      };
    },
    register: async (request: PlatformAuthRegisterRequest) => {
      calls.push(`register:${request.username}:${request.email}:${request.passwordRecoveryQuestion}`);
      const session = authSession();
      return {
        ok: true,
        user: actor,
        principal: { id: actor.userId, displayName: actor.displayName, roles: actor.roles, groups: actor.groups, permissions: actor.permissions },
        session,
        token: "test-token",
        expiresAt: session.expiresAt
      };
    },
    passwordRecoveryQuestion: async (request: PlatformAuthPasswordRecoveryQuestionRequest) => {
      calls.push(`passwordRecoveryQuestion:${request.organizationId}:${request.spaceId}:${request.usernameOrEmail}`);
      return { ok: true, identifier: request.usernameOrEmail ?? "", question: "first_project" };
    },
    resetPasswordWithRecovery: async (request: PlatformAuthPasswordRecoveryResetRequest) => {
      calls.push(`resetPasswordWithRecovery:${request.organizationId}:${request.spaceId}:${request.usernameOrEmail}:${request.answer}`);
      return { ok: true, revokedSessions: 2 };
    },
    startExternalLogin: async (sourceId: string, request: PlatformAuthExternalLoginStartRequest) => {
      calls.push(`startExternalLogin:${sourceId}:${request.organizationId}:${request.spaceId}:${request.usernameOrEmail ?? request.loginHint ?? ""}:${request.returnTo ?? ""}`);
      return {
        ok: true,
        protocol: "oidc",
        identitySource: {
          sourceId,
          realmId: "corp-oidc",
          displayName: "Corporate OIDC",
          type: "oidc",
          authenticationMode: "external_sso"
        },
        redirectUrl: "https://login.example.com/oauth2/authorize?state=test-state",
        callbackUrl: "http://127.0.0.1/api/auth/sso/source_corp_oidc/callback",
        state: "test-state",
        nonce: "test-nonce",
        expiresAt: new Date(Date.now() + 600_000).toISOString()
      };
    },
    startNativeExternalLogin: async (
      sourceId: string,
      request: Parameters<PlatformAuthService["startNativeExternalLogin"]>[1]
    ) => {
      calls.push(`startNativeExternalLogin:${sourceId}:${request.organizationId}:${request.spaceId}:${request.device.deviceId}`);
      return {
        ok: true,
        protocol: "oidc",
        identitySource: {
          sourceId,
          realmId: "corp-oidc",
          displayName: "Corporate OIDC",
          type: "oidc",
          authenticationMode: "external_sso"
        },
        redirectUrl: "https://login.example.com/oauth2/authorize?state=test-state",
        callbackUrl: "http://127.0.0.1/api/auth/sso/source_corp_oidc/callback",
        state: "test-state",
        nonce: "test-nonce",
        expiresAt: new Date(Date.now() + 600_000).toISOString()
      };
    },
    exchangeNativeExternalLogin: async (
      request: Parameters<PlatformAuthService["exchangeNativeExternalLogin"]>[0]
    ) => {
      calls.push(`exchangeNativeExternalLogin:${request.authorizationCode}`);
      const session = authSession({
        credentialSource: "bearer",
        nativeDevice: { deviceId: "ios-device-001", platform: "ios" }
      });
      return {
        ok: true,
        user: actor,
        principal: { id: actor.userId, displayName: actor.displayName, roles: actor.roles, groups: actor.groups, permissions: actor.permissions },
        session,
        token: "rotated-test-token",
        expiresIn: 900,
        expiresAt: session.expiresAt,
        refreshToken: "rotated-test-refresh-token",
        refreshExpiresAt: "2026-08-02T00:00:00.000Z"
      };
    },
    completeExternalLogin: async (sourceId: string, request: PlatformAuthExternalLoginCallbackRequest) => {
      calls.push(`completeExternalLogin:${sourceId}:${request.code ?? request.samlResponse}:${request.state ?? request.relayState}`);
      const session = authSession();
      return {
        ok: true,
        user: actor,
        principal: { id: actor.userId, displayName: actor.displayName, roles: actor.roles, groups: actor.groups, permissions: actor.permissions },
        session,
        token: "test-token",
        expiresAt: session.expiresAt,
        identitySource: {
          sourceId,
          realmId: "corp-oidc",
          displayName: "Corporate OIDC",
          type: "oidc",
          authenticationMode: "external_sso"
        },
        returnTo: "/foundry/?section=files"
      };
    },
    listSessions: async (
      _actor: PlatformAuthUser,
      currentSessionId?: string,
      query: PlatformAuthAdminSessionListQuery = {}
    ) => {
      calls.push(query.limit || query.status || query.cursorIssuedAt || query.cursorSessionId
        ? `listSessions:${currentSessionId}:${query.limit}:${query.status}:${query.cursorIssuedAt}:${query.cursorSessionId}`
        : `listSessions:${currentSessionId}`);
      return {
        ok: true,
        items: [authSession()],
        summary: { active: 1, inactive: 0, total: 1 },
        page: { limit: query.limit ?? 100, nextCursor: null }
      };
    },
    listOwnSessions: async (
      _actor: PlatformAuthUser,
      currentSessionId?: string,
      query: PlatformAuthAdminSessionListQuery = {}
    ) => {
      calls.push(query.limit || query.status || query.cursorIssuedAt || query.cursorSessionId
        ? `listOwnSessions:${currentSessionId}:${query.limit}:${query.status}:${query.cursorIssuedAt}:${query.cursorSessionId}`
        : `listOwnSessions:${currentSessionId}`);
      return {
        ok: true,
        items: [authSession()],
        summary: { active: 1, inactive: 0, total: 1 },
        page: { limit: query.limit ?? 25, nextCursor: null }
      };
    },
    revokeOwnSession: async (sessionId: string, _actor: PlatformAuthUser, currentSessionId?: string) => {
      calls.push(`revokeOwnSession:${sessionId}:${currentSessionId}`);
      return {
        ok: true,
        session: authSession({
          sessionId,
          revokedAt: new Date(1).toISOString(),
          revokedReason: "user_revoked",
          active: false
        })
      };
    },
    revokeOtherOwnSessions: async (_actor: PlatformAuthUser, currentSessionId?: string) => {
      calls.push(`revokeOtherOwnSessions:${currentSessionId}`);
      return { ok: true, revokedSessions: 2 };
    },
    revokeSession: async (sessionId: string, _actor: PlatformAuthUser, currentSessionId?: string) => {
      calls.push(`revokeSession:${sessionId}:${currentSessionId}`);
      return {
        ok: true,
        session: authSession({
          sessionId,
          revokedAt: new Date(1).toISOString(),
          revokedReason: "admin_revoked",
          active: false
        })
      };
    },
    listEvents: async (_actor: PlatformAuthUser, query?: PlatformAuthAuditEventQuery) => {
      calls.push(`listEvents:${query?.limit}:${query?.eventType}:${query?.cursorCreatedAt ?? ""}:${query?.cursorEventId ?? ""}`);
      return {
        ok: true,
        items: [{
          eventId: "event_1",
          eventType: query?.eventType ?? "auth.user_updated",
          userId: "user_operator",
          actorUserId: "user_admin",
          payload: { status: "active" },
          createdAt: new Date(0).toISOString()
        }],
        summary: { total: 1, byEventType: { [query?.eventType ?? "auth.user_updated"]: 1 } },
        page: { limit: query?.limit ?? 100, nextCursor: null }
      };
    },
    listUsers: async () => {
      calls.push("listUsers");
      return {
        ok: true,
        items: [authUser()],
        summary: { active: 1, disabled: 0, total: 1, withEmail: 1, withExternalIdentity: 0 },
        page: { limit: 100, nextCursor: null }
      };
    },
    createUser: async (request: PlatformAuthCreateUserRequest) => {
      calls.push(`createUser:${request.username}`);
      return {
        ok: true,
        user: authUser({
          userId: "user_operator",
          username: request.username ?? "operator",
          displayName: request.displayName ?? request.username ?? "operator",
          roles: request.roles ?? []
        })
      };
    },
    updateUser: async (userId: string, request: PlatformAuthUpdateUserRequest) => {
      calls.push(`updateUser:${userId}:${request.displayName}:${request.expectedUpdatedAt}`);
      return {
        ok: true,
        user: authUser({
          userId,
          username: "operator",
          displayName: request.displayName ?? "Operator"
        })
      };
    },
    deleteUser: async (userId: string, request: { expectedUpdatedAt: string }) => {
      calls.push(`deleteUser:${userId}:${request.expectedUpdatedAt}`);
      return {
        ok: true,
        userId,
        revokedSessions: 1
      };
    },
    listGroups: async () => {
      calls.push("listGroups");
      return {
        ok: true,
        items: [authGroup()],
        summary: { active: 1, disabled: 0, total: 1 },
        page: { limit: 100, nextCursor: null }
      };
    },
    listIdentitySources: async () => {
      calls.push("listIdentitySources");
      return {
        ok: true,
        items: [authIdentitySource()],
        summary: { active: 1, disabled: 0, external: 0, loginEnabled: 1, total: 1 },
        page: { limit: 100, nextCursor: null }
      };
    },
    createIdentitySource: async (request: PlatformAuthCreateIdentitySourceRequest) => {
      calls.push(`createIdentitySource:${request.name}:${request.clientSecret ? "secret" : "no-secret"}`);
      return {
        ok: true,
        source: authIdentitySource({
          sourceId: "source_corp_oidc",
          realmId: request.name ?? "corp-oidc",
          name: request.name ?? "corp-oidc",
          displayName: request.displayName ?? request.name ?? "corp-oidc",
          type: request.type ?? "oidc",
          authenticationMode: "external_sso",
          clientSecretRef: {
            kind: "platform_secret_ref",
            scope: "platform",
            purpose: "identity_source_client_secret",
            ref: "auth:identity-source:source_corp_oidc:client-secret"
          }
        })
      };
    },
    updateIdentitySource: async (sourceId: string, request: PlatformAuthUpdateIdentitySourceRequest) => {
      calls.push(`updateIdentitySource:${sourceId}:${request.loginEnabled}:${request.expectedUpdatedAt}`);
      return {
        ok: true,
        source: authIdentitySource({
          sourceId,
          realmId: "corp-oidc",
          name: "corp-oidc",
          displayName: "Corporate OIDC",
          type: "oidc",
          authenticationMode: "external_sso",
          loginEnabled: request.loginEnabled === true
        })
      };
    },
    deleteIdentitySource: async (sourceId: string, request: { expectedUpdatedAt: string }) => {
      calls.push(`deleteIdentitySource:${sourceId}:${request.expectedUpdatedAt}`);
      return {
        ok: true,
        sourceId,
        realmId: "corp-oidc",
        userCount: 0,
        groupCount: 0
      };
    },
    listServiceAccounts: async () => {
      calls.push("listServiceAccounts");
      return {
        ok: true,
        items: [authServiceAccount()],
        summary: { active: 1, disabled: 0, total: 1, apiKeys: { active: 1, expired: 0, revoked: 0, total: 1 } },
        page: { limit: 100, nextCursor: null }
      };
    },
    listServiceAccountApiKeys: async (serviceAccountId: string, _actor: PlatformAuthUser, query?: { limit?: number }) => {
      calls.push(`listServiceAccountApiKeys:${serviceAccountId}:${query?.limit ?? ""}`);
      return {
        ok: true,
        serviceAccountId,
        items: [authApiKey({ name: "dingding" })],
        summary: { active: 1, expired: 0, revoked: 0, total: 1 },
        page: { limit: query?.limit ?? 100, nextCursor: null }
      };
    },
    createServiceAccount: async (request: PlatformAuthCreateServiceAccountRequest) => {
      calls.push(`createServiceAccount:${request.name}:${request.roles?.join(",") ?? ""}:${request.groups?.join(",") ?? ""}:${request.permissions?.join(",") ?? ""}`);
      return {
        ok: true,
        serviceAccount: authServiceAccount({
          serviceAccountId: "service_account_mcp_bot",
          userId: "user_service_account_mcp_bot",
          name: request.name ?? "mcp-bot",
          displayName: request.displayName ?? request.name ?? "mcp-bot",
          description: request.description,
          roles: request.roles ?? [],
          groups: request.groups ?? [],
          permissions: request.permissions ?? []
        })
      };
    },
    updateServiceAccount: async (serviceAccountId: string, request: PlatformAuthUpdateServiceAccountRequest) => {
      calls.push(`updateServiceAccount:${serviceAccountId}:${request.displayName}:${request.status}:${request.expectedUpdatedAt}`);
      return {
        ok: true,
        serviceAccount: authServiceAccount({
          serviceAccountId,
          displayName: request.displayName ?? "MCP Client",
          description: request.description,
          status: request.status ?? "active",
          roles: request.roles ?? ["project-viewer"],
          groups: request.groups ?? [],
          permissions: request.permissions ?? ["logic.run"]
        })
      };
    },
    deleteServiceAccount: async (serviceAccountId: string, request: { expectedUpdatedAt: string }) => {
      calls.push(`deleteServiceAccount:${serviceAccountId}:${request.expectedUpdatedAt}`);
      return {
        ok: true,
        serviceAccountId,
        userId: "user_service_account_mcp_client",
        apiKeyCount: 1
      };
    },
    createServiceAccountApiKey: async (serviceAccountId: string, request: PlatformAuthCreateApiKeyRequest) => {
      calls.push(`createServiceAccountApiKey:${serviceAccountId}:${request.name}:${request.expiresAt}`);
      return {
        ok: true,
        serviceAccount: authServiceAccount({ serviceAccountId }),
        apiKey: authApiKey({
          name: request.name ?? "default",
          expiresAt: request.expiresAt
        }),
        token: "fpat_test_token"
      };
    },
    revokeServiceAccountApiKey: async (serviceAccountId: string, apiKeyId: string, request: { expectedUpdatedAt: string }) => {
      calls.push(`revokeServiceAccountApiKey:${serviceAccountId}:${apiKeyId}:${request.expectedUpdatedAt}`);
      return {
        ok: true,
        serviceAccount: authServiceAccount({ serviceAccountId }),
        apiKey: authApiKey({
          apiKeyId,
          status: "revoked",
          revokedAt: new Date(1).toISOString(),
          revokedReason: "admin_revoked"
        })
      };
    },
    createGroup: async (request: PlatformAuthCreateGroupRequest) => {
      calls.push(`createGroup:${request.name}`);
      return {
        ok: true,
        group: authGroup({
          groupId: "group_operators",
          name: request.name ?? "operators",
          displayName: request.displayName ?? request.name ?? "operators",
          permissions: request.permissions ?? []
        })
      };
    },
    updateGroup: async (groupId: string, request: PlatformAuthUpdateGroupRequest) => {
      calls.push(`updateGroup:${groupId}:${request.expectedUpdatedAt}`);
      return {
        ok: true,
        group: authGroup({
          groupId,
          displayName: request.displayName ?? "AIP Managers"
        })
      };
    },
    deleteGroup: async (groupId: string, request: { expectedUpdatedAt: string }) => {
      calls.push(`deleteGroup:${groupId}:${request.expectedUpdatedAt}`);
      return {
        ok: true,
        groupId,
        userCount: 0
      };
    },
    mfaStatus: async (_actor: PlatformAuthUser) => {
      calls.push(`mfaStatus:${_actor.userId}`);
      return {
        ok: true,
        mfa: {
          totpEnabled: false
        }
      };
    },
    setupTotp: async (_actor: PlatformAuthUser) => {
      calls.push(`setupTotp:${_actor.userId}`);
      return {
        ok: true,
        secret: "JBSWY3DPEHPK3PXP",
        otpauthUrl: "otpauth://totp/Foundry%20Platform%3Aadmin?secret=JBSWY3DPEHPK3PXP&issuer=Foundry+Platform"
      };
    },
    enableTotp: async (_actor: PlatformAuthUser, request: PlatformAuthTotpEnableRequest) => {
      calls.push(`enableTotp:${_actor.userId}:${request.code}`);
      return {
        ok: true,
        mfa: {
          totpEnabled: true,
          enabledAt: new Date(0).toISOString()
        }
      };
    },
    disableTotp: async (_actor: PlatformAuthUser, request: PlatformAuthTotpDisableRequest) => {
      calls.push(`disableTotp:${_actor.userId}:${request.code}`);
      return {
        ok: true,
        mfa: {
          totpEnabled: false
        }
      };
    },
    startWebAuthnRegistration: async (_actor: PlatformAuthUser) => {
      calls.push(`startWebAuthnRegistration:${_actor.userId}`);
      return {
        ok: true,
        options: {
          challenge: "register-challenge"
        }
      };
    },
    completeWebAuthnRegistration: async (_actor: PlatformAuthUser, request: PlatformAuthWebAuthnRegistrationVerifyRequest) => {
      calls.push(`completeWebAuthnRegistration:${_actor.userId}:${request.label}`);
      return {
        ok: true,
        mfa: {
          totpEnabled: false,
          passkeys: [{
            credentialId: "credential_1",
            label: request.label,
            createdAt: new Date(0).toISOString()
          }]
        }
      };
    },
    deleteWebAuthnCredential: async (_actor: PlatformAuthUser, credentialId: string) => {
      calls.push(`deleteWebAuthnCredential:${_actor.userId}:${credentialId}`);
      return {
        ok: true,
        credentialId,
        mfa: { totpEnabled: false, passkeys: [] }
      };
    },
    startWebAuthnAuthentication: async (request: PlatformAuthWebAuthnStartAuthenticationRequest) => {
      calls.push(`startWebAuthnAuthentication:${request.organizationId}:${request.spaceId}:${request.usernameOrEmail}`);
      return {
        ok: true,
        options: {
          challenge: "auth-challenge"
        }
      };
    },
    completeWebAuthnAuthentication: async (request: PlatformAuthWebAuthnCompleteAuthenticationRequest) => {
      const response = request.response as { id?: string } | undefined;
      calls.push(`completeWebAuthnAuthentication:${request.organizationId}:${request.spaceId}:${request.usernameOrEmail}:${response?.id}`);
      const session = authSession();
      return {
        ok: true,
        user: actor,
        principal: { id: actor.userId, displayName: actor.displayName, roles: actor.roles, groups: actor.groups, permissions: actor.permissions },
        session,
        token: "test-token",
        expiresAt: session.expiresAt
      };
    },
    resetUserPassword: async (userId: string, request: PlatformAuthResetPasswordRequest) => {
      calls.push(`resetUserPassword:${userId}:${request.newPassword}:${request.expectedUpdatedAt}`);
      return {
        ok: true,
        user: authUser({
          userId,
          username: "operator",
          displayName: "Operator"
        }),
        revokedSessions: 2
      };
    }
  } as unknown as PlatformAuthService;
}

function authUser(patch: Partial<PlatformAuthUser> = {}): PlatformAuthUser {
  return {
    userId: "user_admin",
    username: "admin",
    displayName: "Admin",
    status: "active",
    roles: ["platform-admin"],
    groups: [],
    permissions: [],
    createdAt: new Date(0).toISOString(),
    updatedAt: new Date(0).toISOString(),
    ...patch
  };
}

function authAuthorizationModel(): PlatformAuthAuthorizationModelResponse {
  return {
    ok: true,
    kind: "platform_auth_authorization_model",
    generatedAt: new Date(0).toISOString(),
    permissions: [{
      id: PLATFORM_PERMISSION_AUTH_USERS_MANAGE,
      label: "User and group administration",
      description: "Manage users and groups.",
      category: "Platform security"
    }],
    roles: [{
      id: "platform-admin",
      label: "Platform administrator",
      description: "Full platform administration role.",
      permissions: [PLATFORM_PERMISSION_AUTH_USERS_MANAGE],
      builtIn: true
    }],
    roleSets: [{
      id: "project-defaults",
      scope: "project",
      label: "Project defaults",
      description: "Default project role set.",
      columns: [{
        id: "viewer",
        label: "Viewer",
        description: "Can view project resources.",
        permissions: []
      }],
      operationGroups: [{
        id: "resources",
        label: "Resources",
        operations: [{
          id: "project.resource.read",
          label: "View project resources",
          grants: ["viewer"]
        }]
      }]
    }]
  };
}

function authGroup(patch: Partial<PlatformAuthGroup> = {}): PlatformAuthGroup {
  return {
    groupId: "group_aip_managers",
    name: "aip-managers",
    displayName: "AIP Managers",
    status: "active",
    roles: [],
    permissions: [PLATFORM_PERMISSION_AUTH_USERS_MANAGE],
    createdAt: new Date(0).toISOString(),
    updatedAt: new Date(0).toISOString(),
    ...patch
  };
}

function authIdentitySource(patch: Partial<PlatformAuthIdentitySource> = {}): PlatformAuthIdentitySource {
  return {
    sourceId: "internal",
    realmId: "internal",
    name: "internal",
    displayName: "Speed internal identity source",
    type: "internal",
    status: "active",
    authenticationMode: "local_password",
    userProvisioning: "platform_managed",
    groupProvisioning: "platform_managed",
    managedInPlatform: true,
    loginEnabled: true,
    userCount: 1,
    groupCount: 1,
    createdAt: new Date(0).toISOString(),
    updatedAt: new Date(0).toISOString(),
    ...patch
  };
}

function authApiKey(patch: Partial<PlatformAuthApiKey> = {}): PlatformAuthApiKey {
  return {
    apiKeyId: "api_key_dingding",
    serviceAccountId: "service_account_mcp_client",
    name: "dingding",
    tokenPrefix: "fpat_test",
    status: "active",
    createdBy: "user_admin",
    createdAt: new Date(0).toISOString(),
    updatedAt: new Date(0).toISOString(),
    ...patch
  };
}

function authServiceAccount(patch: Partial<PlatformAuthServiceAccount> = {}): PlatformAuthServiceAccount {
  return {
    serviceAccountId: "service_account_mcp_client",
    userId: "user_service_account_mcp_client",
    name: "mcp-client",
    displayName: "MCP Client",
    description: "Machine identity for external MCP clients.",
    status: "active",
    roles: ["project-viewer"],
    groups: [],
    permissions: ["logic.run"],
    apiKeys: [authApiKey()],
    apiKeySummary: { active: 1, expired: 0, revoked: 0, total: 1 },
    apiKeyPage: { limit: 100, nextCursor: null },
    createdBy: "user_admin",
    createdAt: new Date(0).toISOString(),
    updatedAt: new Date(0).toISOString(),
    ...patch
  };
}

function authSession(patch: Partial<PlatformAuthSessionRecord> = {}): PlatformAuthSessionRecord {
  return {
    sessionId: "session_current",
    userId: "user_admin",
    issuedAt: new Date(0).toISOString(),
    expiresAt: new Date(Date.now() + 60_000).toISOString(),
    lastSeenAt: new Date(0).toISOString(),
    credentialSource: "cookie",
    authenticationMethods: ["password", "totp"],
    assurance: "multi_factor",
    active: true,
    current: true,
    user: {
      userId: "user_admin",
      username: "admin",
      displayName: "Admin",
      status: "active"
    },
    ...patch
  };
}

function authStatus() {
  return {
    ok: true as const,
    kind: "platform_auth_status" as const,
    generatedAt: new Date(0).toISOString(),
    enabled: true,
    requireLogin: true,
    bootstrapRequired: false,
    users: {
      total: 1,
      active: 1,
      disabled: 0
    },
    sessions: {
      active: 1
    },
    persistence: {
      backend: "postgres" as const
    },
    cookie: {
      name: "platform_identity_session",
      secure: false,
      sameSite: "Lax" as const,
      httpOnly: true as const,
      maxAgeSeconds: 3600
    }
  };
}

function closeServer(server: Server): Promise<void> {
  return new Promise((resolve, reject) => {
    server.close((error) => error ? reject(error) : resolve());
  });
}
