import { mkdtemp, rm } from "node:fs/promises";
import { createHash, createSign, generateKeyPairSync, scrypt as scryptCallback, type KeyObject } from "node:crypto";
import type { IncomingMessage } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import type { PlatformRateLimitService } from "../../core/limits/platform_rate_limit.js";
import {
  createPlatformAuthService
} from "./platform_auth_service.js";
import {
  createStoredPlatformAuthIdentitySource,
  createStoredPlatformAuthGroup,
  createStoredPlatformAuthUser
} from "./platform_auth_service_helpers.js";
import { platformAuthApiKeyTokenHash } from "./platform_auth_api_keys.js";
import {
  totpCode
} from "./platform_auth_totp.js";
import { MemoryPlatformAuthRepository } from "./platform_auth_memory_repository.test_support.js";
import type { PlatformAuthServiceOptions } from "./platform_auth_service.js";
import {
  DEFAULT_PLATFORM_AUTH_REALM_ID,
  DEFAULT_PLATFORM_ORGANIZATION_ID,
  DEFAULT_PLATFORM_SPACE_ID,
  PLATFORM_PERMISSION_AIP_CONTROL_MANAGE,
  PLATFORM_PERMISSION_AUTH_AUDIT_READ,
  PLATFORM_PERMISSION_AUTH_IDENTITY_SOURCES_MANAGE,
  PLATFORM_PERMISSION_AUTH_SERVICE_ACCOUNTS_MANAGE,
  PLATFORM_PERMISSION_AUTH_SESSIONS_MANAGE,
  PLATFORM_PERMISSION_AUTH_USERS_MANAGE,
  PLATFORM_PERMISSION_LOGIC_RUN,
  PLATFORM_PERMISSION_PLATFORM_ADMIN,
  PlatformAuthError,
  type PlatformAuthStoredIdentitySource,
  type PlatformAuthStoredServiceAccount,
  type PlatformAuthStoredSession
} from "./platform_auth_model.js";
import {
  PLATFORM_AUTH_DEV_ADMIN_BYPASS_ENV_FLAG,
  PLATFORM_AUTH_DEV_ADMIN_DISPLAY_NAME_ENV_FLAG,
  PLATFORM_AUTH_DEV_ADMIN_EMAIL_ENV_FLAG,
  PLATFORM_AUTH_DEV_ADMIN_USERNAME_ENV_FLAG,
  PLATFORM_AUTH_DEV_ADMIN_PASSWORD_ENV_FLAG,
  PLATFORM_AUTH_NATIVE_REDIRECT_URIS_ENV_FLAG,
  PLATFORM_IDENTITY_SESSION_SECRET_ENV_FLAG
} from "../../core/runtime/runtime_env.js";
import { createMemoryPlatformPersistence } from "../../core/persistence/platform_persistence_memory.test_support.js";
import { createPlatformSecretStore } from "../secrets/platform_secret_store.js";
import type { PlatformTenantScope } from "../tenancy/platform_tenant_scope.js";
import { listAllUserSessionSnapshots } from "./platform_auth_service_user_mutations.js";

let appRoot = "";
const DEFAULT_LOGIN_TENANT = {
  organizationId: DEFAULT_PLATFORM_ORGANIZATION_ID,
  spaceId: DEFAULT_PLATFORM_SPACE_ID
} as const;
const ENV_KEYS = [
  PLATFORM_AUTH_DEV_ADMIN_BYPASS_ENV_FLAG,
  PLATFORM_AUTH_DEV_ADMIN_USERNAME_ENV_FLAG,
  PLATFORM_AUTH_DEV_ADMIN_DISPLAY_NAME_ENV_FLAG,
  PLATFORM_AUTH_DEV_ADMIN_EMAIL_ENV_FLAG,
  PLATFORM_AUTH_DEV_ADMIN_PASSWORD_ENV_FLAG,
  PLATFORM_AUTH_NATIVE_REDIRECT_URIS_ENV_FLAG,
  PLATFORM_IDENTITY_SESSION_SECRET_ENV_FLAG,
  "NODE_ENV",
  "GOOGLE_OAUTH_CLIENT_ID",
  "GOOGLE_OAUTH_CLIENT_SECRET",
  "GOOGLE_OAUTH_ALLOWED_DOMAINS"
];
const originalEnv = new Map<string, string | undefined>();
const testAuthRepositories = new WeakMap<ReturnType<typeof createPlatformAuthService>, MemoryPlatformAuthRepository>();

class ConcurrentApiKeyActivityRepository extends MemoryPlatformAuthRepository {
  apiKeyLastUsedWrites = 0;

  override async getApiKey(apiKeyId: string, scope: PlatformTenantScope = {}) {
    const apiKey = await super.getApiKey(apiKeyId, scope);
    return apiKey ? { ...apiKey } : null;
  }

  override async updateApiKeyLastUsed(
    apiKeyId: string,
    at: string,
    scope: PlatformTenantScope = {}
  ): Promise<void> {
    this.apiKeyLastUsedWrites += 1;
    await new Promise<void>((resolve) => setImmediate(resolve));
    const apiKey = await super.getApiKey(apiKeyId, scope);
    const previousMs = apiKey?.lastUsedAt ? Date.parse(apiKey.lastUsedAt) : Number.NEGATIVE_INFINITY;
    const candidateMs = Date.parse(at);
    if (apiKey && Number.isFinite(candidateMs) && candidateMs - previousMs >= 5 * 60 * 1000) {
      apiKey.lastUsedAt = at;
    }
  }
}

describe("platform auth service groups", () => {
  beforeEach(async () => {
    appRoot = await mkdtemp(join(tmpdir(), "platform-auth-service-"));
    for (const key of ENV_KEYS) {
      originalEnv.set(key, process.env[key]);
      delete process.env[key];
    }
  });

  afterEach(async () => {
    for (const key of ENV_KEYS) {
      const value = originalEnv.get(key);
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    originalEnv.clear();
    if (appRoot) await rm(appRoot, { recursive: true, force: true });
    appRoot = "";
  });

  it("traverses every user session snapshot beyond one repository page", async () => {
    const repository = new MemoryPlatformAuthRepository();
    const scope = { organizationId: "default", spaceId: DEFAULT_PLATFORM_SPACE_ID };
    const base = Date.parse("2026-07-01T00:00:00.000Z");
    for (let index = 0; index < 1001; index += 1) {
      const at = new Date(base + index).toISOString();
      await repository.createSession({
        sessionId: `session-${String(index).padStart(4, "0")}`,
        userId: "user-many-sessions",
        organizationId: scope.organizationId,
        spaceId: scope.spaceId,
        tokenHash: `hash-${index}`,
        issuedAt: at,
        expiresAt: "2027-07-01T00:00:00.000Z",
        lastSeenAt: at,
        credentialSource: "cookie"
      });
    }

    const snapshots = await listAllUserSessionSnapshots({
      repository,
      userId: "user-many-sessions",
      scope
    });
    assert.equal(snapshots.length, 1001);
    assert.equal(new Set(snapshots.map((session) => session.sessionId)).size, 1001);
  });

  it("seeds the authorization model and expands login principals from it", async () => {
    const auth = createTestAuthService();
    await auth.ready();
    const admin = await loginAdmin(auth);

    const model = await auth.authorizationModel(admin.user);

    assert.equal(model.ok, true);
    assert.equal(model.permissions.some((permission) => permission.id === PLATFORM_PERMISSION_AUTH_USERS_MANAGE), true);
    assert.equal(model.roles.some((role) =>
      role.id === "platform-admin" &&
      role.permissions.includes(PLATFORM_PERMISSION_AUTH_USERS_MANAGE)
    ), true);
    assert.equal(model.roles.some((role) => role.id === "admin"), false);
    assert.equal(model.roleSets.some((roleSet) => roleSet.id === "project-defaults"), true);
    assert.equal(admin.principal.permissions?.includes(PLATFORM_PERMISSION_AUTH_USERS_MANAGE), true);
    assert.deepEqual(admin.user.roles, ["platform-admin"]);
    assert.deepEqual(admin.user.permissions, []);
    assert.deepEqual(admin.access?.roles.map((role) => role.id), ["platform-admin"]);
    assert.equal(admin.access?.permissions.some((permission) => permission.id === PLATFORM_PERMISSION_PLATFORM_ADMIN), true);
  });

  it("fails closed when an unauthenticated account flow omits either tenant dimension", async () => {
    const auth = createTestAuthService();
    await auth.ready();
    await loginAdmin(auth);
    const tenantError = (error: unknown) => error instanceof PlatformAuthError
      && error.status === 400
      && error.message === "organizationId and spaceId are required for login routing";

    await assert.rejects(
      () => auth.login({
        usernameOrEmail: "admin",
        password: "admin-password-2026"
      } as unknown as Parameters<typeof auth.login>[0], {}),
      tenantError
    );
    await assert.rejects(
      () => auth.loginOptions({
        organizationId: DEFAULT_LOGIN_TENANT.organizationId,
        usernameOrEmail: "admin"
      } as unknown as Parameters<typeof auth.loginOptions>[0]),
      tenantError
    );
    await assert.rejects(
      () => auth.passwordRecoveryQuestion({
        spaceId: DEFAULT_LOGIN_TENANT.spaceId,
        usernameOrEmail: "admin"
      } as unknown as Parameters<typeof auth.passwordRecoveryQuestion>[0], {}),
      tenantError
    );
    await assert.rejects(
      () => auth.startWebAuthnAuthentication({
        usernameOrEmail: "admin"
      } as unknown as Parameters<typeof auth.startWebAuthnAuthentication>[0], {}, "https://foundry.example.com"),
      tenantError
    );
    await assert.rejects(
      () => auth.startExternalLogin("missing-source", {
        usernameOrEmail: "admin"
      } as unknown as Parameters<typeof auth.startExternalLogin>[1], {}, "https://foundry.example.com"),
      tenantError
    );
  });

  it("creates a public account with no implicit workspace permissions", async () => {
    const auth = createTestAuthService();
    await auth.ready();
    await loginAdmin(auth);

    const registration = await auth.register({
      username: "public-user",
      email: "public-user@example.com",
      displayName: "Public User",
      password: "public-user-password-2026",
      passwordRecoveryQuestion: "first_project",
      passwordRecoveryAnswer: "Launch Project"
    }, { ipAddress: "203.0.113.44", userAgent: "registration-test" });

    assert.equal(registration.user.username, "public-user");
    assert.deepEqual(registration.user.roles, ["account-user"]);
    assert.deepEqual(registration.user.permissions, []);
    assert.equal(registration.principal.permissions?.length ?? 0, 0);
    assert.equal(registration.user.passwordRecovery?.question, "first_project");
    const stored = await testAuthRepositories.get(auth)?.findUser("public-user", DEFAULT_LOGIN_TENANT);
    assert.equal(stored?.realmId, "accounts");
    assert.notEqual(stored?.passwordRecovery?.answerHash, "Launch Project");
  });

  it("resets a public account password with the configured recovery answer", async () => {
    const auth = createTestAuthService();
    await auth.ready();
    await loginAdmin(auth);
    await auth.register({
      username: "recover-public-user",
      email: "recover-public-user@example.com",
      password: "recover-public-old-password-2026",
      passwordRecoveryQuestion: "first_project",
      passwordRecoveryAnswer: "Blue Project"
    }, {});

    const challenge = await auth.passwordRecoveryQuestion({ ...DEFAULT_LOGIN_TENANT, usernameOrEmail: "recover-public-user" }, {});
    assert.equal(challenge.question, "first_project");
    await assert.rejects(
      () => auth.resetPasswordWithRecovery({ ...DEFAULT_LOGIN_TENANT,
        usernameOrEmail: "recover-public-user",
        answer: "wrong answer",
        newPassword: "recover-public-new-password-2026"
      }, {}),
      (error) => error instanceof PlatformAuthError && error.status === 401
    );
    const reset = await auth.resetPasswordWithRecovery({ ...DEFAULT_LOGIN_TENANT,
      usernameOrEmail: "recover-public-user",
      answer: " blue project ",
      newPassword: "recover-public-new-password-2026"
    }, {});
    assert.equal(reset.ok, true);
    const login = await auth.login({ ...DEFAULT_LOGIN_TENANT,
      usernameOrEmail: "recover-public-user",
      password: "recover-public-new-password-2026"
    }, {});
    assert.equal(login.user.username, "recover-public-user");
  });

  it("keeps password recovery routed to the explicitly selected tenant", async () => {
    const repository = new MemoryPlatformAuthRepository();
    const auth = createTestAuthService({ repository });
    await auth.ready();
    const platformUser = await createStoredPlatformAuthUser({
      username: "shared-recovery-user",
      password: "platform-old-password-2026",
      passwordRecoveryQuestion: "first_project",
      passwordRecoveryAnswer: "Platform Project"
    }, { admin: false });
    await repository.createUser(platformUser);
    const acmeUser = await createStoredPlatformAuthUser({
      username: "shared-recovery-user",
      password: "acme-old-password-2026",
      passwordRecoveryQuestion: "favorite_teacher",
      passwordRecoveryAnswer: "ACME Teacher"
    }, { admin: false });
    acmeUser.organizationId = "org-acme";
    acmeUser.defaultSpaceId = "space-acme";
    await repository.createUser(acmeUser);

    const acmeScope = { organizationId: "org-acme", spaceId: "space-acme" } as const;
    const challenge = await auth.passwordRecoveryQuestion({
      ...acmeScope,
      usernameOrEmail: "shared-recovery-user"
    }, {});
    assert.equal(challenge.question, "favorite_teacher");
    await assert.rejects(
      () => auth.resetPasswordWithRecovery({
        ...acmeScope,
        usernameOrEmail: "shared-recovery-user",
        answer: "Platform Project",
        newPassword: "should-not-apply-2026"
      }, {}),
      (error) => error instanceof PlatformAuthError && error.status === 401
    );
    await auth.resetPasswordWithRecovery({
      ...acmeScope,
      usernameOrEmail: "shared-recovery-user",
      answer: "ACME Teacher",
      newPassword: "acme-new-password-2026"
    }, {});
    assert.equal((await auth.login({
      ...acmeScope,
      usernameOrEmail: "shared-recovery-user",
      password: "acme-new-password-2026"
    }, {})).user.userId, acmeUser.userId);
    assert.equal((await auth.login({
      ...DEFAULT_LOGIN_TENANT,
      usernameOrEmail: "shared-recovery-user",
      password: "platform-old-password-2026"
    }, {})).user.userId, platformUser.userId);
  });

  it("records login activity without changing the user management version", async () => {
    const repository = new MemoryPlatformAuthRepository();
    const auth = createTestAuthService({ repository });
    await auth.ready();
    await seedTestPlatformAdmin(auth);
    const before = await repository.findUser("admin", DEFAULT_LOGIN_TENANT);
    assert.ok(before);

    const login = await auth.login({
      ...DEFAULT_LOGIN_TENANT,
      username: "admin",
      password: "admin-password-2026"
    }, {});
    const after = await repository.getUser(before.userId, DEFAULT_LOGIN_TENANT);

    assert.equal(login.user.updatedAt, before.updatedAt);
    assert.equal(after?.updatedAt, before.updatedAt);
    assert.ok(after?.lastLoginAt);
  });

  it("keeps the login aggregate unchanged when the login audit cannot commit", async () => {
    const repository = new FailingSessionAuditRepository();
    const auth = createTestAuthService({ repository });
    await auth.ready();
    await auth.bootstrap({
      username: "atomic-login-admin",
      displayName: "Atomic Login Admin",
      password: "atomic-login-password-2026"
    }, {});
    const beforeUser = await repository.findUser("atomic-login-admin", DEFAULT_LOGIN_TENANT);
    const beforeSessions = await repository.listSessions(beforeUser?.userId, DEFAULT_LOGIN_TENANT);

    repository.failEventType = "auth.login";
    await assert.rejects(
      () => auth.login({ ...DEFAULT_LOGIN_TENANT,
        usernameOrEmail: "atomic-login-admin",
        password: "atomic-login-password-2026"
      }, {}),
      /simulated auth\.login audit failure/
    );

    const afterUser = await repository.findUser("atomic-login-admin", DEFAULT_LOGIN_TENANT);
    const afterSessions = await repository.listSessions(beforeUser?.userId, DEFAULT_LOGIN_TENANT);
    assert.equal(afterUser?.lastLoginAt, beforeUser?.lastLoginAt);
    assert.equal(afterUser?.updatedAt, beforeUser?.updatedAt);
    assert.deepEqual(afterSessions.map((session) => session.sessionId), beforeSessions.map((session) => session.sessionId));
  });

  it("migrates the legacy bootstrap grant bundle to the canonical administrator role", async () => {
    const repository = new MemoryPlatformAuthRepository();
    await repository.ready();
    const canonical = await createStoredPlatformAuthUser({
      username: "admin",
      displayName: "Platform Admin",
      password: "admin-password-2026"
    }, { admin: true });
    await repository.createUser({
      ...canonical,
      roles: ["admin", "operator"],
      permissions: ["platform.admin"]
    });
    const legacyGroup = createStoredPlatformAuthGroup({
      name: "legacy-admins",
      roles: ["admin", "operator"],
      permissions: ["platform.admin"]
    });
    await repository.createGroup(legacyGroup);
    const auth = createTestAuthService({ repository });

    await auth.ready();

    const migrated = await repository.findUser("admin", DEFAULT_LOGIN_TENANT);
    assert.deepEqual(migrated?.roles, ["platform-admin"]);
    assert.deepEqual(migrated?.permissions, []);
    const migratedGroup = await repository.getGroup(legacyGroup.groupId, DEFAULT_LOGIN_TENANT);
    assert.deepEqual(migratedGroup?.roles, ["platform-admin"]);
    assert.deepEqual(migratedGroup?.permissions, []);
    const events = await repository.listEvents({ eventType: "auth.legacy_admin_role_removed" }, DEFAULT_LOGIN_TENANT);
    assert.equal(events.length, 2);
    await auth.ready();
    assert.equal((await repository.listEvents({ eventType: "auth.legacy_admin_role_removed" }, DEFAULT_LOGIN_TENANT)).length, 2);
  });

  it("restores legacy user and group assignments when migration audit fails", async () => {
    const userRepository = new FailingPrincipalRepository();
    await userRepository.ready();
    const canonicalUser = await createStoredPlatformAuthUser({
      username: "legacy-user-audit",
      password: "legacy-user-audit-password-2026"
    }, { admin: true });
    await userRepository.createUser({
      ...canonicalUser,
      roles: ["admin", "operator"],
      permissions: ["platform.admin"]
    });
    userRepository.failEventType = "auth.legacy_admin_role_removed";
    const userAuth = createTestAuthService({ repository: userRepository });
    await assert.rejects(
      () => userAuth.ready(),
      /simulated auth.legacy_admin_role_removed audit failure/
    );
    assert.deepEqual((await userRepository.getUser(canonicalUser.userId, DEFAULT_LOGIN_TENANT))?.roles, ["admin", "operator"]);
    assert.deepEqual((await userRepository.getUser(canonicalUser.userId, DEFAULT_LOGIN_TENANT))?.permissions, ["platform.admin"]);

    const groupRepository = new FailingPrincipalRepository();
    await groupRepository.ready();
    const legacyGroup = createStoredPlatformAuthGroup({
      name: "legacy-group-audit",
      roles: ["admin", "operator"],
      permissions: ["platform.admin"]
    });
    await groupRepository.createGroup(legacyGroup);
    groupRepository.failEventType = "auth.legacy_admin_role_removed";
    const groupAuth = createTestAuthService({ repository: groupRepository });
    await assert.rejects(
      () => groupAuth.ready(),
      /simulated auth.legacy_admin_role_removed audit failure/
    );
    assert.deepEqual((await groupRepository.getGroup(legacyGroup.groupId, DEFAULT_LOGIN_TENANT))?.roles, ["admin", "operator"]);
    assert.deepEqual((await groupRepository.getGroup(legacyGroup.groupId, DEFAULT_LOGIN_TENANT))?.permissions, ["platform.admin"]);
  });

  it("requires user management permission before exposing the authorization model", async () => {
    const auth = createTestAuthService();
    await auth.ready();
    const admin = await loginAdmin(auth);
    const operator = await auth.createUser({
      username: "model-operator",
      password: "secret-pass-2026"
    }, admin.user);

    await assert.rejects(
      () => auth.authorizationModel(operator.user),
      (error) => error instanceof PlatformAuthError
        && error.status === 403
        && error.message === "authorization model permission is required"
    );
  });

  it("does not create a platform administrator during service readiness", async () => {
    const repository = new MemoryPlatformAuthRepository();
    const auth = createTestAuthService({ repository });
    await auth.ready();

    assert.equal(await repository.findUser("admin", DEFAULT_LOGIN_TENANT), null);
    const status = await auth.status();
    assert.equal(status.bootstrapRequired, true);
    assert.equal(status.users.total, 0);
    assert.equal(status.apiKeys?.managed, true);
    assert.equal(status.apiKeys?.enabled, true);
    assert.equal(status.apiKeys?.active, 0);
  });

  it("bootstraps a weak administrator password with a persistent risk warning", async () => {
    const repository = new MemoryPlatformAuthRepository();
    const auth = createTestAuthService({ repository });
    await auth.ready();

    const bootstrap = await auth.bootstrap({
      username: "admin",
      displayName: "Platform Admin",
      password: "1234567890"
    }, {});
    assert.equal(bootstrap.user.roles.includes("platform-admin"), true);
    assert.equal(bootstrap.user.passwordRisk?.changeRequired, true);
    assert.equal(bootstrap.user.passwordRisk?.reason, "legacy_weak_password");

    const login = await auth.login({
      ...DEFAULT_LOGIN_TENANT,
      usernameOrEmail: "admin",
      password: "1234567890"
    }, {});
    assert.equal(login.user.passwordRisk?.changeRequired, true);
    assert.equal((await repository.findUser("admin", DEFAULT_LOGIN_TENANT))?.passwordRisk?.changeRequired, true);
  });

  it("removes bootstrap accounts when session or lifecycle audit creation fails", async () => {
    const bootstrapAuditRepository = new FailingRegistrationRepository();
    const bootstrapAuditAuth = createTestAuthService({ repository: bootstrapAuditRepository });
    await bootstrapAuditAuth.ready();
    bootstrapAuditRepository.failEventType = "auth.bootstrap";
    await assert.rejects(
      () => bootstrapAuditAuth.bootstrap({
        username: "failed-bootstrap",
        password: "failed-bootstrap-password-2026"
      }, {}),
      /simulated auth.bootstrap audit failure/
    );
    assert.equal(await bootstrapAuditRepository.countUsers(DEFAULT_LOGIN_TENANT), 0);
    assert.equal((await bootstrapAuditRepository.listSessions(undefined, DEFAULT_LOGIN_TENANT)).length, 0);

    const bootstrapSessionRepository = new FailingRegistrationRepository();
    const bootstrapSessionAuth = createTestAuthService({ repository: bootstrapSessionRepository });
    await bootstrapSessionAuth.ready();
    bootstrapSessionRepository.failCreateSession = true;
    await assert.rejects(
      () => bootstrapSessionAuth.bootstrap({
        username: "failed-bootstrap-session",
        password: "failed-bootstrap-session-password-2026"
      }, {}),
      /simulated session create failure/
    );
    assert.equal(await bootstrapSessionRepository.countUsers(DEFAULT_LOGIN_TENANT), 0);

  });

  it("keeps login rejection consistent when audit storage fails", async () => {
    const repository = new FailingSessionAuditRepository();
    const auth = createTestAuthService({ repository });
    await auth.ready();
    await loginAdmin(auth);

    repository.failEventType = "auth.login_failed";
    for (let attempt = 0; attempt < 5; attempt += 1) {
      await assert.rejects(
        () => auth.login({ ...DEFAULT_LOGIN_TENANT, usernameOrEmail: "admin", password: `wrong-audit-password-${attempt}` }, {}),
        (error) => error instanceof PlatformAuthError
          && error.status === 401
          && error.message === "invalid username or password"
      );
    }
    await assert.rejects(
      () => auth.login({ ...DEFAULT_LOGIN_TENANT, usernameOrEmail: "admin", password: "admin-password-2026" }, {}),
      (error) => error instanceof PlatformAuthError
        && error.status === 429
        && error.message === "too many login attempts; try again later"
    );

  });

  it("keeps dev admin bypass disabled unless explicitly requested", async () => {
    const auth = createTestAuthService();
    await auth.ready();
    await auth.bootstrap({
      username: "admin",
      displayName: "Platform Admin",
      password: "old-secret-2026"
    }, {});
    process.env[PLATFORM_AUTH_DEV_ADMIN_USERNAME_ENV_FLAG] = "admin";
    process.env[PLATFORM_AUTH_DEV_ADMIN_PASSWORD_ENV_FLAG] = "new-secret-2026";

    await assert.rejects(
      () => auth.login({ ...DEFAULT_LOGIN_TENANT, usernameOrEmail: "admin", password: "new-secret-2026" }, {}),
      (error) => error instanceof PlatformAuthError
        && error.status === 401
        && error.message === "invalid username or password"
    );
  });

  it("lets explicit local dev admin bypass sign in without overwriting persisted credentials", async () => {
    const auth = createTestAuthService();
    await auth.ready();
    await auth.bootstrap({
      username: "admin",
      displayName: "Platform Admin",
      password: "old-secret-2026"
    }, {});
    process.env[PLATFORM_AUTH_DEV_ADMIN_BYPASS_ENV_FLAG] = "true";
    process.env[PLATFORM_AUTH_DEV_ADMIN_USERNAME_ENV_FLAG] = "admin";
    process.env[PLATFORM_AUTH_DEV_ADMIN_DISPLAY_NAME_ENV_FLAG] = "Platform Dev Admin";
    process.env[PLATFORM_AUTH_DEV_ADMIN_PASSWORD_ENV_FLAG] = "new-secret-2026";

    const otherTenant = { organizationId: "org-acme", spaceId: "space-acme" } as const;
    await assert.rejects(
      () => auth.login({ ...otherTenant, usernameOrEmail: "admin", password: "new-secret-2026" }, {}),
      (error) => error instanceof PlatformAuthError
        && error.status === 401
        && error.message === "invalid username or password"
    );
    assert.equal(await testAuthRepositories.get(auth)?.findUser("admin", otherTenant), null);

    const login = await auth.login({ ...DEFAULT_LOGIN_TENANT, usernameOrEmail: "admin", password: "new-secret-2026" }, {});

    assert.equal(login.user.username, "admin");
    assert.equal(login.user.displayName, "Platform Dev Admin");
    assert.equal(login.principal.roles?.includes("platform-admin"), true);
    assert.equal(login.principal.permissions?.includes(PLATFORM_PERMISSION_AUTH_USERS_MANAGE), true);
    const session = await auth.currentSession(requestWithSession(login.token));
    assert.equal(session.authenticated, true);
    assert.equal(session.user?.username, "admin");
    assert.deepEqual(session.access?.roles.map((role) => role.id), ["platform-admin"]);
    assert.equal(session.access?.permissions.some((permission) => permission.id === PLATFORM_PERMISSION_PLATFORM_ADMIN), true);
    process.env[PLATFORM_AUTH_DEV_ADMIN_BYPASS_ENV_FLAG] = "false";
    assert.equal((await auth.login({ ...DEFAULT_LOGIN_TENANT, usernameOrEmail: "admin", password: "old-secret-2026" }, {})).user.username, "admin");
    await assert.rejects(
      () => auth.login({ ...DEFAULT_LOGIN_TENANT, usernameOrEmail: "admin", password: "new-secret-2026" }, {}),
      (error) => error instanceof PlatformAuthError && error.status === 401
    );
  });

  it("fails closed when dev admin bypass is configured in production", async () => {
    const auth = createTestAuthService();
    await auth.ready();
    await auth.bootstrap({
      username: "admin",
      displayName: "Platform Admin",
      password: "persisted-production-secret-2026"
    }, {});
    process.env.NODE_ENV = "production";
    process.env[PLATFORM_AUTH_DEV_ADMIN_BYPASS_ENV_FLAG] = "true";
    process.env[PLATFORM_AUTH_DEV_ADMIN_USERNAME_ENV_FLAG] = "admin";
    process.env[PLATFORM_AUTH_DEV_ADMIN_PASSWORD_ENV_FLAG] = "dev-bypass-secret-2026";

    await assert.rejects(
      () => auth.login({ ...DEFAULT_LOGIN_TENANT, usernameOrEmail: "admin", password: "dev-bypass-secret-2026" }, {}),
      (error) => error instanceof PlatformAuthError
        && error.status === 401
        && error.message === "invalid username or password"
    );
    assert.equal((await auth.login({ ...DEFAULT_LOGIN_TENANT,
      usernameOrEmail: "admin",
      password: "persisted-production-secret-2026"
    }, {})).user.username, "admin");
  });

  it("rolls back dev admin creation and elevation when audit persistence fails", async () => {
    const repository = new FailingSessionAuditRepository();
    const auth = createTestAuthService({ repository });
    await auth.ready();
    process.env[PLATFORM_AUTH_DEV_ADMIN_BYPASS_ENV_FLAG] = "true";
    process.env[PLATFORM_AUTH_DEV_ADMIN_USERNAME_ENV_FLAG] = "dev-admin";
    process.env[PLATFORM_AUTH_DEV_ADMIN_DISPLAY_NAME_ENV_FLAG] = "Platform Dev Admin";
    process.env[PLATFORM_AUTH_DEV_ADMIN_PASSWORD_ENV_FLAG] = "dev-admin-secret-2026";

    repository.failEventType = "auth.dev_admin_bypass_created";
    await assert.rejects(
      () => auth.login({ ...DEFAULT_LOGIN_TENANT, usernameOrEmail: "dev-admin", password: "dev-admin-secret-2026" }, {}),
      /simulated auth\.dev_admin_bypass_created audit failure/
    );
    assert.equal(await repository.findUser("dev-admin", DEFAULT_LOGIN_TENANT), null);

    const existing = await createStoredPlatformAuthUser({
      username: "dev-admin",
      displayName: "Ordinary Developer",
      password: "persisted-secret-2026",
      roles: ["operator"]
    }, { admin: false });
    await repository.createUser(existing);
    repository.failEventType = "auth.dev_admin_bypass_login";
    await assert.rejects(
      () => auth.login({ ...DEFAULT_LOGIN_TENANT, usernameOrEmail: "dev-admin", password: "dev-admin-secret-2026" }, {}),
      /simulated auth\.dev_admin_bypass_login audit failure/
    );
    const restored = await repository.findUser("dev-admin", DEFAULT_LOGIN_TENANT);
    assert.equal(restored?.displayName, "Ordinary Developer");
    assert.deepEqual(restored?.roles, ["operator"]);
  });

  it("throttles repeated local password failures by username", async () => {
    const auth = createTestAuthService();
    await auth.ready();
    await auth.bootstrap({
      username: "admin",
      displayName: "Platform Admin",
      password: "correct-password-2026"
    }, {});

    for (let index = 0; index < 5; index += 1) {
      await assert.rejects(
        () => auth.login({ ...DEFAULT_LOGIN_TENANT, usernameOrEmail: "admin", password: `wrong-password-${index}` }, { ipAddress: `203.0.113.${index + 1}` }),
        (error) => error instanceof PlatformAuthError
          && error.status === 401
          && error.message === "invalid username or password"
      );
    }

    await assert.rejects(
      () => auth.login({ ...DEFAULT_LOGIN_TENANT, usernameOrEmail: "admin", password: "correct-password-2026" }, { ipAddress: "203.0.113.99" }),
      (error) => error instanceof PlatformAuthError
        && error.status === 429
        && error.message === "too many login attempts; try again later"
    );
  });

  it("throttles repeated local password failures by IP address", async () => {
    const auth = createTestAuthService();
    await auth.ready();
    await auth.bootstrap({
      username: "admin",
      displayName: "Platform Admin",
      password: "correct-password-2026"
    }, {});

    for (let index = 0; index < 5; index += 1) {
      await assert.rejects(
        () => auth.login({ ...DEFAULT_LOGIN_TENANT, usernameOrEmail: `missing-${index}`, password: "wrong-password-2026" }, { ipAddress: "203.0.113.10" }),
        (error) => error instanceof PlatformAuthError
          && error.status === 401
          && error.message === "invalid username or password"
      );
    }

    await assert.rejects(
      () => auth.login({ ...DEFAULT_LOGIN_TENANT, usernameOrEmail: "admin", password: "correct-password-2026" }, { ipAddress: "203.0.113.10" }),
      (error) => error instanceof PlatformAuthError
        && error.status === 429
        && error.message === "too many login attempts; try again later"
    );
  });

  it("uses shared rate limit infrastructure for local password throttling when available", async () => {
    const repository = new MemoryPlatformAuthRepository();
    const rateLimits = new FakePlatformRateLimitService();
    const firstAuth = createTestAuthService({ repository, rateLimits });
    const secondAuth = createTestAuthService({ repository, rateLimits });
    await firstAuth.ready();
    await firstAuth.bootstrap({
      username: "admin",
      displayName: "Platform Admin",
      password: "correct-password-2026"
    }, {});

    for (let index = 0; index < 5; index += 1) {
      await assert.rejects(
        () => firstAuth.login({ ...DEFAULT_LOGIN_TENANT, usernameOrEmail: "admin", password: `wrong-password-${index}` }, { ipAddress: "203.0.113.20" }),
        (error) => error instanceof PlatformAuthError
          && error.status === 401
          && error.message === "invalid username or password"
      );
    }

    await assert.rejects(
      () => secondAuth.login({ ...DEFAULT_LOGIN_TENANT, usernameOrEmail: "admin", password: "correct-password-2026" }, { ipAddress: "203.0.113.21" }),
      (error) => error instanceof PlatformAuthError
        && error.status === 429
        && error.message === "too many login attempts; try again later"
    );

    assert.equal(rateLimits.keys.some((key) => key.includes("auth-login:login:platform:platform-default:admin")), true);
  });

  it("falls back to in-memory login throttling when the shared rate limiter is unavailable", async () => {
    const repository = new MemoryPlatformAuthRepository();
    const rateLimits = new FailingPlatformRateLimitService();
    const auth = createTestAuthService({ repository, rateLimits });
    await auth.ready();
    await auth.bootstrap({
      username: "admin",
      displayName: "Platform Admin",
      password: "correct-password-2026"
    }, {});

    for (let index = 0; index < 5; index += 1) {
      await assert.rejects(
        () => auth.login({ ...DEFAULT_LOGIN_TENANT, usernameOrEmail: "admin", password: `wrong-password-${index}` }, { ipAddress: "203.0.113.30" }),
        (error) => error instanceof PlatformAuthError
          && error.status === 401
          && error.message === "invalid username or password"
      );
    }

    await assert.rejects(
      () => auth.login({ ...DEFAULT_LOGIN_TENANT, usernameOrEmail: "admin", password: "correct-password-2026" }, { ipAddress: "203.0.113.30" }),
      (error) => error instanceof PlatformAuthError
        && error.status === 429
        && error.message === "too many login attempts; try again later"
    );
    assert.equal(rateLimits.consumeCount > 0, true);
  });

  it("marks legacy weak local password logins for password rotation and clears the risk on change", async () => {
    const repository = new MemoryPlatformAuthRepository();
    const auth = createTestAuthService({ repository });
    await auth.ready();
    const user = await createStoredPlatformAuthUser({
      username: "admin",
      displayName: "Platform Admin",
      password: "correct-password-2026"
    }, { admin: true });
    await repository.createUser({
      ...user,
      passwordHash: await legacyPasswordHash("123456"),
      passwordUpdatedAt: new Date(0).toISOString()
    });

    const login = await auth.login({ ...DEFAULT_LOGIN_TENANT, usernameOrEmail: "admin", password: "123456" }, {});

    assert.deepEqual(login.session.authenticationMethods, ["password"]);
    assert.equal(login.session.assurance, "single_factor");
    assert.equal(login.session.mfaEnrollmentRequired, true);
    assert.equal(login.user.passwordRisk?.changeRequired, true);
    assert.equal(login.user.passwordRisk?.reason, "legacy_weak_password");
    assert.equal((await auth.currentSession(requestWithSession(login.token))).user?.passwordRisk?.changeRequired, true);

    await auth.changePassword(requestWithSession(login.token), {
      currentPassword: "123456",
      newPassword: "new-strong-password-2026"
    });

    assert.equal((await auth.currentSession(requestWithSession(login.token))).user?.passwordRisk, undefined);
  });

  it("requires TOTP after MFA enrollment and lets users disable it with a valid code", async () => {
    const auth = createTestAuthService();
    await auth.ready();
    const admin = await auth.bootstrap({
      username: "admin",
      email: "admin@example.com",
      displayName: "Platform Admin",
      password: "correct-password-2026"
    }, {});

    const setup = await auth.setupTotp(admin.user);
    assert.equal(setup.ok, true);
    assert.match(setup.secret, /^[A-Z2-7]+$/);
    assert.equal(setup.otpauthUrl.startsWith("otpauth://totp/"), true);
    assert.equal((await auth.mfaStatus(admin.user)).mfa.totpEnabled, false);

    await assert.rejects(
      () => auth.enableTotp(admin.user, { code: "000000" }),
      (error) => error instanceof PlatformAuthError
        && error.status === 401
        && error.message === "multi-factor authentication code is invalid"
    );

    const code = totpCode(setup.secret);
    const enabled = await auth.enableTotp(admin.user, { code });
    assert.equal(enabled.mfa.totpEnabled, true);
    assert.equal((await auth.mfaStatus(admin.user)).mfa.totpEnabled, true);

    await assert.rejects(
      () => auth.login({ ...DEFAULT_LOGIN_TENANT, usernameOrEmail: "admin", password: "correct-password-2026" }, {}),
      (error) => error instanceof PlatformAuthError
        && error.status === 401
        && error.message === "multi-factor authentication code is required"
    );

    const login = await auth.login({ ...DEFAULT_LOGIN_TENANT,
      usernameOrEmail: "admin",
      password: "correct-password-2026",
      totpCode: code
    }, {});
    assert.equal(login.user.mfa?.totpEnabled, true);
    assert.deepEqual(login.session.authenticationMethods, ["password", "totp"]);
    assert.equal(login.session.assurance, "multi_factor");
    assert.equal(login.session.mfaEnrollmentRequired, undefined);

    await assert.rejects(
      () => auth.login({ ...DEFAULT_LOGIN_TENANT,
        usernameOrEmail: "admin",
        password: "correct-password-2026",
        totpCode: code
      }, {}),
      (error) => error instanceof PlatformAuthError
        && error.status === 401
        && error.message === "multi-factor authentication code is required"
    );

    const nextWindowCode = totpCode(setup.secret, Date.now() + 30_000);
    const disabled = await auth.disableTotp(login.user, { code: nextWindowCode });
    assert.equal(disabled.mfa.totpEnabled, false);
    const passwordOnly = await auth.login({ ...DEFAULT_LOGIN_TENANT, usernameOrEmail: "admin", password: "correct-password-2026" }, {});
    assert.equal(passwordOnly.user.username, "admin");
    assert.equal(passwordOnly.session.assurance, "single_factor");
    assert.equal(passwordOnly.session.mfaEnrollmentRequired, true);
  });

  it("allows authenticated mutations without making MFA a platform-wide prerequisite", async () => {
    const auth = createTestAuthService();
    await auth.ready();
    const passwordOnly = await loginAdmin(auth);
    assert.equal(passwordOnly.session.mfaEnrollmentRequired, true);
    const passwordReadAccess = await auth.authorizeRequest(
      requestWithSession(passwordOnly.token),
      new URL("https://foundry.example.com/api/projects")
    );
    assert.equal(passwordReadAccess.allowed, true);

    const passwordMutationRequest = requestWithSession(passwordOnly.token);
    passwordMutationRequest.method = "POST";
    const passwordMutationAccess = await auth.authorizeRequest(
      passwordMutationRequest,
      new URL("https://foundry.example.com/api/projects")
    );
    assert.equal(passwordMutationAccess.allowed, true);

    const setup = await auth.setupTotp(passwordOnly.user);
    const code = totpCode(setup.secret);
    await auth.enableTotp(passwordOnly.user, { code });
    const strongLogin = await auth.login({ ...DEFAULT_LOGIN_TENANT,
      usernameOrEmail: "admin",
      password: "admin-password-2026",
      totpCode: code
    }, {});
    const strongMutationRequest = requestWithSession(strongLogin.token);
    strongMutationRequest.method = "POST";
    const allowed = await auth.authorizeRequest(
      strongMutationRequest,
      new URL("https://foundry.example.com/api/projects")
    );
    assert.equal(allowed.allowed, true);
  });

  it("restores TOTP state when lifecycle audit persistence fails", async () => {
    const repository = new FailingSessionAuditRepository();
    const auth = createTestAuthService({ repository });
    await auth.ready();
    const admin = await loginAdmin(auth);

    repository.failEventType = "auth.mfa_totp_setup_started";
    await assert.rejects(() => auth.setupTotp(admin.user), /simulated auth.mfa_totp_setup_started audit failure/);
    assert.equal((await repository.getUser(admin.user.userId, DEFAULT_LOGIN_TENANT))?.mfa?.totp?.pendingSecret, undefined);

    repository.failEventType = null;
    const setup = await auth.setupTotp(admin.user);
    const code = totpCode(setup.secret);
    repository.failEventType = "auth.mfa_totp_enabled";
    await assert.rejects(() => auth.enableTotp(admin.user, { code }), /simulated auth.mfa_totp_enabled audit failure/);
    assert.equal((await auth.mfaStatus(admin.user)).mfa.totpEnabled, false);

    repository.failEventType = null;
    await auth.enableTotp(admin.user, { code });
    repository.failEventType = "auth.mfa_totp_disabled";
    await assert.rejects(() => auth.disableTotp(admin.user, { code }), /simulated auth.mfa_totp_disabled audit failure/);
    assert.equal((await auth.mfaStatus(admin.user)).mfa.totpEnabled, true);
  });

  it("registers WebAuthn passkeys and authenticates with the stored credential", async () => {
    const repository = new FailingPasskeyAuditRepository();
    const auth = createTestAuthService({
      repository,
      webauthn: {
        generateRegistrationOptions: async () => ({
          rp: { name: "Foundry Platform", id: "speed.example.com" },
          user: { id: "user_admin", name: "admin", displayName: "Platform Admin" },
          challenge: "register-challenge",
          pubKeyCredParams: [],
          excludeCredentials: []
        }),
        verifyRegistrationResponse: async () => ({
          verified: true,
          registrationInfo: {
            fmt: "none",
            aaguid: "00000000-0000-0000-0000-000000000000",
            credential: {
              id: "credential_1",
              publicKey: new Uint8Array([1, 2, 3, 4]),
              counter: 1,
              transports: ["internal"]
            },
            credentialType: "public-key",
            attestationObject: new Uint8Array(),
            userVerified: true,
            credentialDeviceType: "multiDevice",
            credentialBackedUp: true,
            origin: "https://foundry.example.com"
          }
        }),
        generateAuthenticationOptions: async () => ({
          challenge: "auth-challenge",
          rpId: "speed.example.com",
          allowCredentials: [{ id: "credential_1", type: "public-key" }],
          userVerification: "preferred"
        }),
        verifyAuthenticationResponse: async () => ({
          verified: true,
          authenticationInfo: {
            credentialID: "credential_1",
            newCounter: 2,
            userVerified: true,
            credentialDeviceType: "multiDevice",
            credentialBackedUp: true,
            origin: "https://foundry.example.com",
            rpID: "speed.example.com"
          }
        })
      }
    });
    await auth.ready();
    const admin = await auth.bootstrap({
      username: "admin",
      email: "admin@example.com",
      displayName: "Platform Admin",
      password: "correct-password-2026"
    }, {});

    const registrationOptions = await auth.startWebAuthnRegistration(admin.user, {}, "https://foundry.example.com");
    assert.equal((registrationOptions.options as { challenge: string }).challenge, "register-challenge");
    repository.failWebAuthnRegistrationEvent = true;
    await assert.rejects(
      () => auth.completeWebAuthnRegistration(
        admin.user,
        { label: "Work laptop", response: { id: "credential_1" } },
        {},
        "https://foundry.example.com"
      ),
      /simulated passkey registration audit failure/
    );
    assert.equal((await auth.mfaStatus(admin.user)).mfa.passkeys?.length ?? 0, 0);
    repository.failWebAuthnRegistrationEvent = false;
    const registration = await auth.completeWebAuthnRegistration(
      admin.user,
      { label: "Work laptop", response: { id: "credential_1" } },
      {},
      "https://foundry.example.com"
    );
    assert.equal(registration.mfa.passkeys?.[0]?.label, "Work laptop");
    assert.equal(registration.mfa.passkeys?.[0]?.backedUp, true);

    const options = await auth.startWebAuthnAuthentication(
      { ...DEFAULT_LOGIN_TENANT, usernameOrEmail: "admin" },
      {},
      "https://foundry.example.com"
    );
    assert.equal((options.options as { challenge: string }).challenge, "auth-challenge");
    const login = await auth.completeWebAuthnAuthentication(
      { ...DEFAULT_LOGIN_TENANT, usernameOrEmail: "admin", response: { id: "credential_1" } },
      {},
      "https://foundry.example.com"
    );

    assert.equal(login.user.username, "admin");
    assert.equal(login.user.mfa?.passkeys?.[0]?.lastUsedAt !== undefined, true);
    assert.deepEqual(login.session.authenticationMethods, ["passkey"]);
    assert.equal(login.session.assurance, "phishing_resistant");

    const tenantAdmin = await createStoredPlatformAuthUser({
      username: "admin",
      email: "admin@acme.example.com",
      password: "acme-password-2026"
    }, { admin: false });
    tenantAdmin.organizationId = "org-acme";
    tenantAdmin.defaultSpaceId = "space-acme";
    await repository.createUser(tenantAdmin);
    await auth.startWebAuthnRegistration(tenantAdmin, {}, "https://foundry.example.com");
    await auth.completeWebAuthnRegistration(
      tenantAdmin,
      { label: "ACME laptop", response: { id: "credential_1" } },
      {},
      "https://foundry.example.com"
    );
    const tenantLoginScope = { organizationId: "org-acme", spaceId: "space-acme" } as const;
    await auth.startWebAuthnAuthentication(
      { ...tenantLoginScope, usernameOrEmail: "admin" },
      {},
      "https://foundry.example.com"
    );
    const tenantLogin = await auth.completeWebAuthnAuthentication(
      { ...tenantLoginScope, usernameOrEmail: "admin", response: { id: "credential_1" } },
      {},
      "https://foundry.example.com"
    );
    assert.equal(tenantLogin.session.organizationId, "org-acme");
    assert.equal(tenantLogin.session.spaceId, "space-acme");
    assert.equal((await repository.listEvents({ eventType: "auth.webauthn_login" }, tenantLoginScope)).length, 1);

    repository.failWebAuthnLoginEvent = true;
    await auth.startWebAuthnAuthentication(
      { ...DEFAULT_LOGIN_TENANT, usernameOrEmail: "admin" },
      {},
      "https://foundry.example.com"
    );
    await assert.rejects(
      () => auth.completeWebAuthnAuthentication(
        { ...DEFAULT_LOGIN_TENANT, usernameOrEmail: "admin", response: { id: "credential_1" } },
        {},
        "https://foundry.example.com"
      ),
      /simulated passkey audit failure/
    );
    const sessions = await repository.listSessions(admin.user.userId, DEFAULT_LOGIN_TENANT);
    assert.equal(sessions.filter((session) => session.revokedReason === "audit_failed").length, 0);
    assert.equal((await repository.listEvents({ eventType: "auth.webauthn_login" }, DEFAULT_LOGIN_TENANT)).length, 1);

    repository.failWebAuthnLoginEvent = false;
    repository.failWebAuthnDeleteEvent = true;
    await assert.rejects(
      () => auth.deleteWebAuthnCredential(admin.user, "credential_1", {}),
      /simulated passkey deletion audit failure/
    );
    assert.equal((await auth.mfaStatus(admin.user)).mfa.passkeys?.length, 1);

    repository.failWebAuthnDeleteEvent = false;
    const deleted = await auth.deleteWebAuthnCredential(admin.user, "credential_1", {});
    assert.equal(deleted.credentialId, "credential_1");
    assert.equal(deleted.mfa.passkeys?.length ?? 0, 0);
    await assert.rejects(
      () => auth.startWebAuthnAuthentication({ ...DEFAULT_LOGIN_TENANT, usernameOrEmail: "admin" }, {}, "https://foundry.example.com"),
      /passkey is not registered/
    );
  });

  it("normalizes group membership and exposes inherited permissions on login principals", async () => {
    const auth = createTestAuthService();
    await auth.ready();
    const admin = await loginAdmin(auth);

    const group = await auth.createGroup({
      name: "aip-managers",
      displayName: "AIP Managers",
      permissions: [PLATFORM_PERMISSION_AIP_CONTROL_MANAGE]
    }, admin.user);
    const user = await auth.createUser({
      username: "aip-user",
      password: "secret-pass-2026",
      groups: ["aip-managers"]
    }, admin.user);

    assert.deepEqual(user.user.groups, [group.group.groupId]);

    const login = await auth.login({ ...DEFAULT_LOGIN_TENANT,
      username: "aip-user",
      password: "secret-pass-2026"
    }, {});

    assert.equal(login.principal.permissions?.includes(PLATFORM_PERMISSION_AIP_CONTROL_MANAGE), true);
    assert.equal(login.principal.permissions?.includes(PLATFORM_PERMISSION_AUTH_USERS_MANAGE), false);
  });

  it("recomputes permissions for an existing session after group grants change", async () => {
    const auth = createTestAuthService();
    await auth.ready();
    const admin = await loginAdmin(auth);

    const group = await auth.createGroup({
      name: "session-aip-managers",
      displayName: "Session AIP Managers",
      permissions: [PLATFORM_PERMISSION_AIP_CONTROL_MANAGE]
    }, admin.user);
    await auth.createUser({
      username: "session-aip-user",
      password: "secret-pass-2026",
      groups: [group.group.groupId]
    }, admin.user);
    const login = await auth.login({ ...DEFAULT_LOGIN_TENANT,
      username: "session-aip-user",
      password: "secret-pass-2026"
    }, {});

    const before = await auth.currentSession(requestWithSession(login.token));
    assert.equal(before.authenticated, true);
    assert.equal(before.principal?.permissions?.includes(PLATFORM_PERMISSION_AIP_CONTROL_MANAGE), true);

    await auth.updateGroup(group.group.groupId, {
      permissions: [],
      expectedUpdatedAt: group.group.updatedAt
    }, admin.user);

    const after = await auth.currentSession(requestWithSession(login.token));
    assert.equal(after.authenticated, true);
    assert.equal(after.user?.userId, login.user.userId);
    assert.equal(after.principal?.permissions?.includes(PLATFORM_PERMISSION_AIP_CONTROL_MANAGE), false);
  });

  it("authenticates service-account API keys as verified platform principals", async () => {
    const auth = createTestAuthService();
    await auth.ready();
    const admin = await loginAdmin(auth);
    const serviceAccount = await auth.createServiceAccount({
      name: "mcp-service-user",
      displayName: "MCP Service User",
      permissions: [PLATFORM_PERMISSION_AIP_CONTROL_MANAGE]
    }, admin.user);
    const key = await auth.createServiceAccountApiKey(serviceAccount.serviceAccount.serviceAccountId, {
      name: "MCP integration key"
    }, admin.user);

    const session = await auth.currentSession(requestWithBearer(key.token));

    assert.equal(session.authenticated, true);
    assert.equal(session.user?.userId, serviceAccount.serviceAccount.userId);
    assert.equal(session.principal?.source, "api_key");
    assert.equal(session.principal?.permissions?.includes(PLATFORM_PERMISSION_AIP_CONTROL_MANAGE), true);
    assert.equal(session.session, undefined);

    const rejected = await auth.currentSession(requestWithBearer("wrong-key"));
    assert.equal(rejected.authenticated, false);
    assert.equal(rejected.principal, undefined);
    assert.equal(rejected.auth.apiKeys?.enabled, true);

    const currentKey = await testAuthRepositories.get(auth)?.getApiKey(key.apiKey.apiKeyId, DEFAULT_LOGIN_TENANT);
    assert.ok(currentKey);
    const revoked = await auth.revokeServiceAccountApiKey(
      serviceAccount.serviceAccount.serviceAccountId,
      key.apiKey.apiKeyId,
      { expectedUpdatedAt: currentKey.updatedAt },
      admin.user
    );
    assert.equal(revoked.apiKey.status, "revoked");
    assert.equal(revoked.apiKey.revokedBy, admin.user.userId);
    assert.equal(revoked.apiKey.revokedReason, "admin_revoked");
    assert.equal(revoked.serviceAccount.apiKeys.length, 1);
    assert.equal(revoked.serviceAccount.apiKeys[0]?.apiKeyId, key.apiKey.apiKeyId);
    assert.equal(revoked.serviceAccount.apiKeys[0]?.status, "revoked");
    const afterRevoke = await auth.currentSession(requestWithBearer(key.token));
    assert.equal(afterRevoke.authenticated, false);
    const accounts = await auth.listServiceAccounts(admin.user);
    assert.equal(accounts.items[0]?.apiKeys.length, 1);
    assert.equal(accounts.items[0]?.apiKeys[0]?.status, "revoked");
    const events = await auth.listEvents(admin.user, {
      eventType: "auth.service_account_api_key_revoked",
      limit: 10
    });
    assert.equal(events.items.length, 1);
    await assert.rejects(
      () => auth.revokeServiceAccountApiKey(
        serviceAccount.serviceAccount.serviceAccountId,
        key.apiKey.apiKeyId,
        { expectedUpdatedAt: revoked.apiKey.updatedAt },
        admin.user
      ),
      /api key is already revoked/
    );
  });

  it("authenticates a non-default tenant API key and coalesces concurrent activity writes", async () => {
    const repository = new ConcurrentApiKeyActivityRepository();
    const auth = createTestAuthService({ repository });
    await auth.ready();
    const tenantAdmin = await createStoredPlatformAuthUser({
      username: "farm-a-service-account-admin",
      password: "secret-pass-2026",
      permissions: [
        PLATFORM_PERMISSION_AUTH_SERVICE_ACCOUNTS_MANAGE,
        PLATFORM_PERMISSION_AIP_CONTROL_MANAGE
      ]
    }, { admin: false });
    tenantAdmin.organizationId = "org-shrimp-farms";
    tenantAdmin.defaultSpaceId = "space-farm-a";
    await repository.createUser(tenantAdmin);

    const serviceAccount = await auth.createServiceAccount({
      name: "farm-a-telemetry-writer",
      permissions: [PLATFORM_PERMISSION_AIP_CONTROL_MANAGE]
    }, tenantAdmin);
    const key = await auth.createServiceAccountApiKey(serviceAccount.serviceAccount.serviceAccountId, {
      name: "Farm A telemetry key"
    }, tenantAdmin);

    const sessions = await Promise.all(Array.from({ length: 64 }, () =>
      auth.currentSession(requestWithBearer(key.token))
    ));

    assert.equal(sessions.every((session) => session.authenticated), true);
    assert.equal(sessions.every((session) => session.user?.organizationId === "org-shrimp-farms"), true);
    assert.equal(sessions.every((session) => session.user?.defaultSpaceId === "space-farm-a"), true);
    assert.equal(repository.apiKeyLastUsedWrites, 1);
    const scope = { organizationId: "org-shrimp-farms", spaceId: "space-farm-a" };
    const stored = await repository.getApiKey(key.apiKey.apiKeyId, scope);
    assert.ok(stored?.lastUsedAt);
    assert.equal(stored.updatedAt, key.apiKey.updatedAt);
    assert.equal(await repository.getApiKey(key.apiKey.apiKeyId, {
      organizationId: DEFAULT_PLATFORM_ORGANIZATION_ID,
      spaceId: DEFAULT_PLATFORM_SPACE_ID
    }), null);

    const revoked = await auth.revokeServiceAccountApiKey(
      serviceAccount.serviceAccount.serviceAccountId,
      key.apiKey.apiKeyId,
      { expectedUpdatedAt: key.apiKey.updatedAt },
      tenantAdmin
    );
    assert.equal(revoked.apiKey.status, "revoked");
  });

  it("rejects every legacy API key format", async () => {
    const repository = new MemoryPlatformAuthRepository();
    const auth = createTestAuthService({ repository });
    await auth.ready();
    const tenantAdmin = await createStoredPlatformAuthUser({
      username: "legacy-key-admin",
      password: "secret-pass-2026",
      permissions: [PLATFORM_PERMISSION_AUTH_SERVICE_ACCOUNTS_MANAGE]
    }, { admin: false });
    tenantAdmin.organizationId = "org-legacy-farm";
    tenantAdmin.defaultSpaceId = "space-legacy-farm";
    await repository.createUser(tenantAdmin);
    const serviceAccount = await auth.createServiceAccount({ name: "legacy-farm-collector" }, tenantAdmin);
    const key = await auth.createServiceAccountApiKey(serviceAccount.serviceAccount.serviceAccountId, {
      name: "Legacy farm collector key"
    }, tenantAdmin);
    const scope = { organizationId: tenantAdmin.organizationId, spaceId: tenantAdmin.defaultSpaceId };
    const stored = await repository.getApiKey(key.apiKey.apiKeyId, scope);
    assert.ok(stored);

    const scopedLegacyToken = `fpat_${Buffer.from(JSON.stringify({
      apiKeyId: key.apiKey.apiKeyId,
      organizationId: scope.organizationId,
      spaceId: scope.spaceId
    }), "utf8").toString("base64url")}_legacy_secret_with_underscores`;
    await repository.restoreApiKey({
      ...stored,
      tokenHash: platformAuthApiKeyTokenHash(scopedLegacyToken),
      tokenPrefix: scopedLegacyToken.slice(0, 18)
    });
    const rejectedScopedLegacy = await auth.currentSession(requestWithBearer(scopedLegacyToken));
    assert.equal(rejectedScopedLegacy.authenticated, false);
    assert.equal(rejectedScopedLegacy.warning, "invalid api key");

    const tenantlessLegacyToken = `fpat_${key.apiKey.apiKeyId
      .replace(/^apikey_/, "")
      .replaceAll("-", "")}_${"a".repeat(26)}`;
    await repository.restoreApiKey({
      ...(await repository.getApiKey(key.apiKey.apiKeyId, scope))!,
      tokenHash: platformAuthApiKeyTokenHash(tenantlessLegacyToken),
      tokenPrefix: tenantlessLegacyToken.slice(0, 18)
    });
    const rejectedLegacy = await auth.currentSession(requestWithBearer(tenantlessLegacyToken));
    assert.equal(rejectedLegacy.authenticated, false);
    assert.equal(rejectedLegacy.warning, "invalid api key");
  });

  it("authenticates an attenuated tenant-bound Function runtime principal", async () => {
    const auth = createTestAuthService();
    await auth.ready();
    const admin = await loginAdmin(auth);
    const grant = auth.issueFunctionRuntimeToken(admin.user, {
      functionId: "function.platform-sdk",
      runId: "invocation-one",
      ttlSeconds: 60
    });

    const session = await auth.currentSession(requestWithBearer(grant.token));

    assert.equal(session.authenticated, true);
    assert.equal(session.user?.userId, admin.user.userId);
    assert.equal(session.principal?.source, "function_runtime");
    assert.deepEqual(session.principal?.permissions, [PLATFORM_PERMISSION_LOGIC_RUN]);
    assert.equal(
      session.principal?.permissions?.includes(PLATFORM_PERMISSION_PLATFORM_ADMIN),
      false
    );
    const tampered = await auth.currentSession(
      requestWithBearer(`${grant.token.slice(0, -1)}x`)
    );
    assert.equal(tampered.authenticated, false);
  });

  it("authenticates a project runtime token as an isolated project principal", async () => {
    const auth = createTestAuthService();
    await auth.ready();
    const admin = await loginAdmin(auth);
    const projectPrincipalId = "project_runtime:org-default:space-default:project-one";
    const grant = auth.issueFunctionRuntimeToken(admin.user, {
      functionId: "function.project-scoped",
      runId: "invocation-project-one",
      projectScope: {
        kind: "project_scope",
        projectId: "project-one",
        principalId: projectPrincipalId
      }
    });

    const session = await auth.currentSession(requestWithBearer(grant.token));

    assert.equal(session.authenticated, true);
    assert.equal(session.user?.userId, admin.user.userId);
    assert.equal(session.principal?.id, projectPrincipalId);
    assert.equal(session.principal?.source, "function_runtime");
    assert.deepEqual(session.principal?.roles, []);
    assert.deepEqual(session.principal?.groups, []);
    assert.deepEqual(session.principal?.permissions, []);
    assert.deepEqual(session.principal?.attributes, {
      organizationId: admin.user.organizationId,
      spaceId: admin.user.defaultSpaceId,
      projectId: "project-one",
      authority: "project_scope"
    });
    assert.deepEqual(session.access, { roles: [], groups: [], permissions: [] });
  });

  it("pages service accounts and API-key audit history with exact summaries", async () => {
    const auth = createTestAuthService();
    await auth.ready();
    const admin = await loginAdmin(auth);
    const first = await auth.createServiceAccount({ name: "automation-a", displayName: "Automation A" }, admin.user);
    await auth.createServiceAccount({ name: "automation-b", displayName: "Automation B" }, admin.user);
    const firstKey = await auth.createServiceAccountApiKey(first.serviceAccount.serviceAccountId, { name: "first" }, admin.user);
    await auth.createServiceAccountApiKey(first.serviceAccount.serviceAccountId, { name: "second" }, admin.user);

    const firstPage = await auth.listServiceAccounts(admin.user, { limit: 1 });
    assert.deepEqual(firstPage.summary, {
      active: 2,
      disabled: 0,
      total: 2,
      apiKeys: { active: 2, expired: 0, revoked: 0, total: 2 }
    });
    assert.equal(firstPage.items.length, 1);
    assert.equal(firstPage.page.nextCursor !== null, true);
    assert.ok(firstPage.page.nextCursor);
    const secondPage = await auth.listServiceAccounts(admin.user, {
      limit: 1,
      cursorName: firstPage.page.nextCursor!.name,
      cursorServiceAccountId: firstPage.page.nextCursor!.serviceAccountId
    });
    assert.equal(secondPage.items.length, 1);
    assert.notEqual(secondPage.items[0]?.serviceAccountId, firstPage.items[0]?.serviceAccountId);
    assert.equal(secondPage.page.nextCursor !== null, false);

    const keyPage = await auth.listServiceAccountApiKeys(first.serviceAccount.serviceAccountId, admin.user, { limit: 1 });
    assert.deepEqual(keyPage.summary, { active: 2, expired: 0, revoked: 0, total: 2 });
    assert.equal(keyPage.items.length, 1);
    assert.equal(keyPage.page.nextCursor !== null, true);
    assert.ok(keyPage.page.nextCursor);
    const nextKeyPage = await auth.listServiceAccountApiKeys(first.serviceAccount.serviceAccountId, admin.user, {
      limit: 1,
      cursorCreatedAt: keyPage.page.nextCursor!.createdAt,
      cursorApiKeyId: keyPage.page.nextCursor!.apiKeyId
    });
    assert.equal(nextKeyPage.items.length, 1);
    assert.notEqual(nextKeyPage.items[0]?.apiKeyId, keyPage.items[0]?.apiKeyId);

    await auth.revokeServiceAccountApiKey(first.serviceAccount.serviceAccountId, firstKey.apiKey.apiKeyId, { expectedUpdatedAt: firstKey.apiKey.updatedAt }, admin.user);
    const afterRevoke = await auth.listServiceAccountApiKeys(first.serviceAccount.serviceAccountId, admin.user);
    assert.deepEqual(afterRevoke.summary, { active: 1, expired: 0, revoked: 1, total: 2 });
  });

  it("deletes service accounts with their API keys and backing user", async () => {
    const auth = createTestAuthService();
    await auth.ready();
    const admin = await loginAdmin(auth);
    const serviceAccount = await auth.createServiceAccount({
      name: "delete-me-service",
      displayName: "Delete Me Service",
      permissions: [PLATFORM_PERMISSION_AIP_CONTROL_MANAGE]
    }, admin.user);
    const key = await auth.createServiceAccountApiKey(serviceAccount.serviceAccount.serviceAccountId, {
      name: "temporary key"
    }, admin.user);

    const beforeDelete = await auth.currentSession(requestWithBearer(key.token));
    assert.equal(beforeDelete.authenticated, true);

    const deleted = await auth.deleteServiceAccount(serviceAccount.serviceAccount.serviceAccountId, { expectedUpdatedAt: serviceAccount.serviceAccount.updatedAt }, admin.user);
    assert.equal(deleted.serviceAccountId, serviceAccount.serviceAccount.serviceAccountId);
    assert.equal(deleted.userId, serviceAccount.serviceAccount.userId);
    assert.equal(deleted.apiKeyCount, 1);

    const afterDelete = await auth.currentSession(requestWithBearer(key.token));
    assert.equal(afterDelete.authenticated, false);
    const accounts = await auth.listServiceAccounts(admin.user);
    assert.equal(accounts.items.some((account) => account.serviceAccountId === serviceAccount.serviceAccount.serviceAccountId), false);
  });

  it("compensates failed service-account writes and records deletion only after persistence succeeds", async () => {
    const repository = new FailingServiceAccountRepository();
    const auth = createTestAuthService({ repository });
    await auth.ready();
    const admin = await loginAdmin(auth);
    const initialUserCount = (await repository.listUsers(DEFAULT_LOGIN_TENANT)).length;

    repository.failCreateServiceAccount = true;
    await assert.rejects(
      () => auth.createServiceAccount({
        name: "compensated-service",
        displayName: "Compensated Service"
      }, admin.user),
      /simulated service account create failure/
    );
    assert.equal((await repository.listUsers(DEFAULT_LOGIN_TENANT)).length, initialUserCount);
    assert.equal((await repository.listServiceAccounts(DEFAULT_LOGIN_TENANT)).length, 0);
    assert.equal((await repository.listEvents({ eventType: "auth.service_account_created" }, DEFAULT_LOGIN_TENANT)).length, 0);

    repository.failCreateServiceAccount = false;
    const created = await auth.createServiceAccount({
      name: "compensated-service",
      displayName: "Compensated Service"
    }, admin.user);
    const accountId = created.serviceAccount.serviceAccountId;
    const userId = created.serviceAccount.userId;

    repository.failUpdateServiceAccount = true;
    await assert.rejects(
      () => auth.updateServiceAccount(accountId, { expectedUpdatedAt: created.serviceAccount.updatedAt, displayName: "Partially Updated" }, admin.user),
      /simulated service account update failure/
    );
    assert.equal((await repository.getServiceAccount(accountId, DEFAULT_LOGIN_TENANT))?.displayName, "Compensated Service");
    assert.equal((await repository.getUser(userId, DEFAULT_LOGIN_TENANT))?.displayName, "Compensated Service");
    assert.equal((await repository.listEvents({ eventType: "auth.service_account_updated" }, DEFAULT_LOGIN_TENANT)).length, 0);

    repository.failDeleteUser = true;
    await assert.rejects(
      () => auth.deleteServiceAccount(accountId, { expectedUpdatedAt: created.serviceAccount.updatedAt }, admin.user),
      /simulated backing user delete failure/
    );
    assert.notEqual(await repository.getServiceAccount(accountId, DEFAULT_LOGIN_TENANT), null);
    assert.equal((await repository.listEvents({ eventType: "auth.service_account_deleted" }, DEFAULT_LOGIN_TENANT)).length, 0);

    repository.failDeleteUser = false;
    const deleted = await auth.deleteServiceAccount(accountId, { expectedUpdatedAt: created.serviceAccount.updatedAt }, admin.user);
    assert.equal(deleted.serviceAccountId, accountId);
    assert.equal(await repository.getServiceAccount(accountId, DEFAULT_LOGIN_TENANT), null);
    assert.equal((await repository.listEvents({ eventType: "auth.service_account_deleted" }, DEFAULT_LOGIN_TENANT)).length, 1);
  });

  it("restores service accounts and API keys when lifecycle audit persistence fails", async () => {
    const repository = new FailingServiceAccountRepository();
    const auth = createTestAuthService({ repository });
    await auth.ready();
    const admin = await loginAdmin(auth);
    const initialUserCount = (await repository.listUsers(DEFAULT_LOGIN_TENANT)).length;

    repository.failEventType = "auth.service_account_created";
    await assert.rejects(
      () => auth.createServiceAccount({ name: "audit-service", displayName: "Audit Service" }, admin.user),
      /simulated auth.service_account_created audit failure/
    );
    assert.equal((await repository.listUsers(DEFAULT_LOGIN_TENANT)).length, initialUserCount);
    assert.equal((await repository.listServiceAccounts(DEFAULT_LOGIN_TENANT)).length, 0);

    repository.failEventType = null;
    const created = await auth.createServiceAccount({ name: "audit-service", displayName: "Audit Service" }, admin.user);
    const accountId = created.serviceAccount.serviceAccountId;
    const userId = created.serviceAccount.userId;

    repository.failEventType = "auth.service_account_updated";
    await assert.rejects(
      () => auth.updateServiceAccount(accountId, { expectedUpdatedAt: created.serviceAccount.updatedAt, displayName: "Changed" }, admin.user),
      /simulated auth.service_account_updated audit failure/
    );
    assert.equal((await repository.getServiceAccount(accountId, DEFAULT_LOGIN_TENANT))?.displayName, "Audit Service");
    assert.equal((await repository.getUser(userId, DEFAULT_LOGIN_TENANT))?.displayName, "Audit Service");

    repository.failEventType = null;
    const firstKey = await auth.createServiceAccountApiKey(accountId, { name: "first" }, admin.user);
    repository.failEventType = "auth.service_account_api_key_created";
    await assert.rejects(
      () => auth.createServiceAccountApiKey(accountId, { name: "second" }, admin.user),
      /simulated auth.service_account_api_key_created audit failure/
    );
    assert.equal((await repository.listApiKeys(accountId, DEFAULT_LOGIN_TENANT)).length, 1);

    repository.failEventType = "auth.service_account_api_key_revoked";
    await assert.rejects(
      () => auth.revokeServiceAccountApiKey(accountId, firstKey.apiKey.apiKeyId, { expectedUpdatedAt: firstKey.apiKey.updatedAt }, admin.user),
      /simulated auth.service_account_api_key_revoked audit failure/
    );
    assert.equal((await repository.getApiKey(firstKey.apiKey.apiKeyId, DEFAULT_LOGIN_TENANT))?.status, "active");

    repository.failEventType = "auth.service_account_deleted";
    await assert.rejects(
      () => auth.deleteServiceAccount(accountId, { expectedUpdatedAt: created.serviceAccount.updatedAt }, admin.user),
      /simulated auth.service_account_deleted audit failure/
    );
    assert.notEqual(await repository.getUser(userId, DEFAULT_LOGIN_TENANT), null);
    assert.notEqual(await repository.getServiceAccount(accountId, DEFAULT_LOGIN_TENANT), null);
    assert.equal((await repository.getApiKey(firstKey.apiKey.apiKeyId, DEFAULT_LOGIN_TENANT))?.status, "active");
  });

  it("lists the internal identity source with user and group counts", async () => {
    const auth = createTestAuthService();
    await auth.ready();
    const admin = await loginAdmin(auth);
    await auth.createGroup({
      name: "internal-operators",
      displayName: "Internal Operators"
    }, admin.user);
    await auth.createUser({
      username: "internal-user",
      password: "secret-pass-2026"
    }, admin.user);

    const sources = await auth.listIdentitySources(admin.user);
    const internal = sources.items.find((source) => source.realmId === "internal");

    assert.equal(sources.ok, true);
    assert.equal(internal?.sourceId, "internal");
    assert.equal(internal?.type, "internal");
    assert.equal(internal?.authenticationMode, "local_password");
    assert.equal(internal?.managedInPlatform, true);
    assert.equal(internal?.userCount, 2);
    assert.equal(internal?.groupCount, 1);
    assert.deepEqual(sources.summary, { active: 1, disabled: 0, external: 0, loginEnabled: 1, total: 1 });
    assert.deepEqual(sources.page, { limit: 100, nextCursor: null });
  });

  it("pages identity-provider administration without hiding the shared internal realm", async () => {
    const auth = createTestAuthService();
    await auth.ready();
    const admin = await loginAdmin(auth);
    for (const name of ["corp-a", "corp-b"]) {
      await auth.createIdentitySource({
        name,
        displayName: name.toUpperCase(),
        type: "oidc",
        status: "disabled",
        loginEnabled: false
      }, admin.user);
    }

    const firstPage = await auth.listIdentitySources(admin.user, { limit: 1 });
    assert.deepEqual(firstPage.summary, { active: 1, disabled: 2, external: 2, loginEnabled: 1, total: 3 });
    assert.equal(firstPage.items.length, 1);
    assert.equal(firstPage.page.nextCursor !== null, true);
    assert.ok(firstPage.page.nextCursor);
    const secondPage = await auth.listIdentitySources(admin.user, {
      limit: 1,
      cursorName: firstPage.page.nextCursor!.name,
      cursorSourceId: firstPage.page.nextCursor!.sourceId
    });
    assert.equal(secondPage.items.length, 1);
    assert.notEqual(secondPage.items[0]?.sourceId, firstPage.items[0]?.sourceId);
  });

  it("creates and updates an external identity source with client secret stored as a reference", async () => {
    const auth = createTestAuthService();
    await auth.ready();
    const admin = await loginAdmin(auth);

    const created = await auth.createIdentitySource({
      name: "corp-oidc",
      displayName: "Corporate OIDC",
      type: "oidc",
      issuer: "https://login.example.com",
      clientId: "speed-foundry",
      clientSecret: "super-secret-client-value",
      emailDomains: ["example.com"],
      authorizationEndpoint: "https://login.example.com/oauth2/authorize",
      tokenEndpoint: "https://login.example.com/oauth2/token",
      jwksUri: "https://login.example.com/.well-known/jwks.json",
      scopes: ["openid", "profile", "email"]
    }, admin.user);

    assert.equal(created.source.realmId, "corp-oidc");
    assert.equal(created.source.type, "oidc");
    assert.equal(created.source.authenticationMode, "external_sso");
    assert.deepEqual(created.source.emailDomains, ["example.com"]);
    assert.equal(created.source.clientId, "speed-foundry");
    assert.equal(created.source.clientSecretRef?.kind, "platform_secret_ref");
    assert.equal(created.source.clientSecretRef?.purpose, "identity_source_client_secret");
    assert.equal(JSON.stringify(created).includes("super-secret-client-value"), false);

    const updated = await auth.updateIdentitySource(created.source.sourceId, {
      expectedUpdatedAt: created.source.updatedAt,
      status: "active",
      loginEnabled: true,
      clientSecret: "rotated-secret-client-value"
    }, admin.user);

    assert.equal(updated.source.status, "active");
    assert.equal(updated.source.loginEnabled, true);
    assert.equal(updated.source.clientSecretRef?.ref, created.source.clientSecretRef?.ref);
    assert.equal(JSON.stringify(updated).includes("rotated-secret-client-value"), false);

    const options = await auth.loginOptions({ ...DEFAULT_LOGIN_TENANT,
      usernameOrEmail: "new-person@example.com"
    });
    assert.equal(options.method, "external_sso");
    assert.equal(options.externalLoginEnabled, true);
    assert.equal(options.passwordLoginEnabled, false);
    assert.equal(options.identitySource.sourceId, created.source.sourceId);
    const externalLoginUrl = new URL(options.externalLoginUrl ?? "", "https://foundry.example.com");
    assert.equal(externalLoginUrl.pathname, `/api/auth/sso/${encodeURIComponent(created.source.sourceId)}/start`);
    assert.equal(externalLoginUrl.searchParams.get("organizationId"), DEFAULT_LOGIN_TENANT.organizationId);
    assert.equal(externalLoginUrl.searchParams.get("spaceId"), DEFAULT_LOGIN_TENANT.spaceId);
    assert.equal(externalLoginUrl.searchParams.get("login_hint"), "new-person@example.com");

    const externalStart = await auth.startExternalLogin(created.source.sourceId, { ...DEFAULT_LOGIN_TENANT,
      usernameOrEmail: "new-person@example.com",
      returnTo: "/foundry/?section=files"
    }, {}, "https://foundry.example.com");
    const redirect = new URL(externalStart.redirectUrl);
    assert.equal(externalStart.protocol, "oidc");
    assert.equal(externalStart.callbackUrl, `https://foundry.example.com/api/auth/sso/${encodeURIComponent(created.source.sourceId)}/callback`);
    assert.equal(redirect.origin, "https://login.example.com");
    assert.equal(redirect.pathname, "/oauth2/authorize");
    assert.equal(redirect.searchParams.get("response_type"), "code");
    assert.equal(redirect.searchParams.get("client_id"), "speed-foundry");
    assert.equal(redirect.searchParams.get("redirect_uri"), externalStart.callbackUrl);
    assert.equal(redirect.searchParams.get("scope"), "openid profile email");
    assert.equal(redirect.searchParams.get("login_hint"), "new-person@example.com");
    assert.equal(redirect.searchParams.get("state"), externalStart.state);
    assert.equal(redirect.searchParams.get("nonce"), externalStart.nonce);
    assert.notEqual(externalStart.state.includes("new-person@example.com"), true);

    await auth.createUser({
      username: "external-user",
      email: "external-user@example.com",
      password: "secret-pass-2026",
      realmId: created.source.realmId
    }, admin.user);
    const userOptions = await auth.loginOptions({ ...DEFAULT_LOGIN_TENANT,
      usernameOrEmail: "external-user"
    });
    assert.equal(userOptions.method, "external_sso");
    assert.equal(userOptions.identitySource.realmId, created.source.realmId);

    await assert.rejects(
      () => auth.login({ ...DEFAULT_LOGIN_TENANT,
        username: "external-user",
        password: "secret-pass-2026"
      }, {}),
      (error) => error instanceof PlatformAuthError
        && error.status === 409
        && error.message === "use your organization single sign-on"
    );

    const sources = await auth.listIdentitySources(admin.user);
    const external = sources.items.find((source) => source.sourceId === created.source.sourceId);
    assert.equal(external?.clientSecretRef?.status, "configured");
    assert.equal(external?.userCount, 1);
    assert.equal(external?.groupCount, 0);
  });

  it("allows incomplete identity source drafts but rejects enabling incomplete protocol configuration", async () => {
    const auth = createTestAuthService();
    await auth.ready();
    const admin = await loginAdmin(auth);

    const oidcDraft = await auth.createIdentitySource({
      name: "draft-oidc",
      displayName: "Draft OIDC",
      type: "oidc",
      status: "disabled",
      loginEnabled: false,
      clientId: "speed-foundry"
    }, admin.user);

    assert.equal(oidcDraft.source.status, "disabled");
    assert.equal(oidcDraft.source.loginEnabled, false);
    await assert.rejects(
      () => auth.updateIdentitySource(oidcDraft.source.sourceId, {
        expectedUpdatedAt: oidcDraft.source.updatedAt,
        status: "active",
        loginEnabled: true
      }, admin.user),
      (error) => error instanceof PlatformAuthError
        && error.status === 409
        && error.message === "OIDC identity source requires authorization, token, and JWKS endpoints plus a client id"
    );

    await assert.rejects(
      () => auth.createIdentitySource({
        name: "incomplete-saml",
        displayName: "Incomplete SAML",
        type: "saml",
        status: "active",
        loginEnabled: true,
        ssoUrl: "https://login.example.com/saml/sso"
      }, admin.user),
      (error) => error instanceof PlatformAuthError
        && error.status === 409
        && error.message === "SAML identity source requires an SSO URL and IdP signing certificate"
    );
  });

  it("rolls back identity source client secrets when repository persistence fails", async () => {
    const repository = new FailingIdentitySourceRepository();
    const persistence = createMemoryPlatformPersistence();
    const auth = createPlatformAuthService(appRoot, {}, persistence, { repository });
    testAuthRepositories.set(auth, repository);
    await auth.ready();
    const admin = await loginAdmin(auth);
    const secretStore = createPlatformSecretStore(appRoot, {}, persistence);
    const request = {
      name: "compensated-oidc",
      displayName: "Compensated OIDC",
      type: "oidc" as const,
      status: "active" as const,
      loginEnabled: true,
      clientId: "speed-foundry",
      clientSecret: "client-secret-before",
      authorizationEndpoint: "https://login.example.com/oauth2/authorize",
      tokenEndpoint: "https://login.example.com/oauth2/token",
      jwksUri: "https://login.example.com/.well-known/jwks.json"
    };

    repository.failCreateIdentitySource = true;
    await assert.rejects(
      () => auth.createIdentitySource(request, admin.user),
      /simulated identity source create failure/
    );
    assert.deepEqual(
      await secretStore.listSecrets({ purpose: "identity_source_client_secret" }, DEFAULT_LOGIN_TENANT),
      []
    );

    repository.failCreateIdentitySource = false;
    const created = await auth.createIdentitySource(request, admin.user);
    assert.equal(await secretStore.getSecret(created.source.clientSecretRef!.ref, DEFAULT_LOGIN_TENANT), "client-secret-before");

    repository.failUpdateIdentitySource = true;
    await assert.rejects(
      () => auth.updateIdentitySource(created.source.sourceId, {
        expectedUpdatedAt: created.source.updatedAt,
        clientSecret: "client-secret-after"
      }, admin.user),
      /simulated identity source update failure/
    );
    assert.equal(await secretStore.getSecret(created.source.clientSecretRef!.ref, DEFAULT_LOGIN_TENANT), "client-secret-before");
    const persisted = await repository.getIdentitySource(created.source.sourceId, DEFAULT_LOGIN_TENANT);
    assert.equal(persisted?.clientSecretRef?.ref, created.source.clientSecretRef?.ref);
  });

  it("deletes identity source client secrets and restores them when source deletion fails", async () => {
    const repository = new FailingIdentitySourceRepository();
    const persistence = createMemoryPlatformPersistence();
    const auth = createPlatformAuthService(appRoot, {}, persistence, { repository });
    testAuthRepositories.set(auth, repository);
    await auth.ready();
    const admin = await loginAdmin(auth);
    const secretStore = createPlatformSecretStore(appRoot, {}, persistence);
    const request = {
      name: "retired-secret-oidc",
      displayName: "Retired Secret OIDC",
      type: "oidc" as const,
      status: "active" as const,
      loginEnabled: true,
      clientId: "speed-foundry",
      clientSecret: "identity-source-secret",
      authorizationEndpoint: "https://retired.example.com/oauth2/authorize",
      tokenEndpoint: "https://retired.example.com/oauth2/token",
      jwksUri: "https://retired.example.com/.well-known/jwks.json"
    };
    const created = await auth.createIdentitySource(request, admin.user);
    const secretRef = created.source.clientSecretRef!;
    assert.equal(await secretStore.getSecret(secretRef, DEFAULT_LOGIN_TENANT), "identity-source-secret");

    repository.failDeleteIdentitySource = true;
    await assert.rejects(
      () => auth.deleteIdentitySource(created.source.sourceId, { expectedUpdatedAt: created.source.updatedAt }, admin.user),
      /simulated identity source delete failure/
    );
    assert.equal(await secretStore.getSecret(secretRef, DEFAULT_LOGIN_TENANT), "identity-source-secret");
    assert.notEqual(await repository.getIdentitySource(created.source.sourceId, DEFAULT_LOGIN_TENANT), null);

    repository.failDeleteIdentitySource = false;
    const deleted = await auth.deleteIdentitySource(created.source.sourceId, { expectedUpdatedAt: created.source.updatedAt }, admin.user);
    assert.equal(deleted.sourceId, created.source.sourceId);
    assert.equal(await secretStore.getSecret(secretRef, DEFAULT_LOGIN_TENANT), null);
    assert.equal(await repository.getIdentitySource(created.source.sourceId, DEFAULT_LOGIN_TENANT), null);
    const events = await repository.listEvents({ eventType: "auth.identity_source_deleted" }, DEFAULT_LOGIN_TENANT);
    assert.equal(events.length, 1);
    assert.equal(events[0]?.payload.clientSecretDeleted, true);
  });

  it("restores identity sources and client secrets when lifecycle audit writes fail", async () => {
    const repository = new FailingIdentitySourceRepository();
    const persistence = createMemoryPlatformPersistence();
    const auth = createPlatformAuthService(appRoot, {}, persistence, { repository });
    testAuthRepositories.set(auth, repository);
    await auth.ready();
    const admin = await loginAdmin(auth);
    const secretStore = createPlatformSecretStore(appRoot, {}, persistence);
    const request = {
      name: "audit-compensated-oidc",
      displayName: "Audit Compensated OIDC",
      type: "oidc" as const,
      status: "active" as const,
      loginEnabled: true,
      clientId: "speed-foundry",
      clientSecret: "identity-source-secret-before",
      authorizationEndpoint: "https://audit.example.com/oauth2/authorize",
      tokenEndpoint: "https://audit.example.com/oauth2/token",
      jwksUri: "https://audit.example.com/.well-known/jwks.json"
    };

    repository.failEventType = "auth.identity_source_created";
    await assert.rejects(
      () => auth.createIdentitySource(request, admin.user),
      /simulated auth.identity_source_created audit failure/
    );
    assert.equal(await repository.getIdentitySource(request.name, DEFAULT_LOGIN_TENANT), null);
    assert.deepEqual(await secretStore.listSecrets({ purpose: "identity_source_client_secret" }, DEFAULT_LOGIN_TENANT), []);

    repository.failEventType = null;
    const created = await auth.createIdentitySource(request, admin.user);
    const secretRef = created.source.clientSecretRef!;
    assert.equal(await secretStore.getSecret(secretRef, DEFAULT_LOGIN_TENANT), "identity-source-secret-before");

    repository.failEventType = "auth.identity_source_updated";
    await assert.rejects(
      () => auth.updateIdentitySource(created.source.sourceId, {
        expectedUpdatedAt: created.source.updatedAt,
        displayName: "Changed but rolled back",
        clientSecret: "identity-source-secret-after"
      }, admin.user),
      /simulated auth.identity_source_updated audit failure/
    );
    assert.equal((await repository.getIdentitySource(created.source.sourceId, DEFAULT_LOGIN_TENANT))?.displayName, created.source.displayName);
    assert.equal(await secretStore.getSecret(secretRef, DEFAULT_LOGIN_TENANT), "identity-source-secret-before");
    assert.equal((await repository.listEvents({ eventType: "auth.identity_source_updated" }, DEFAULT_LOGIN_TENANT)).length, 0);

    repository.failEventType = "auth.identity_source_deleted";
    await assert.rejects(
      () => auth.deleteIdentitySource(created.source.sourceId, { expectedUpdatedAt: created.source.updatedAt }, admin.user),
      /simulated auth.identity_source_deleted audit failure/
    );
    assert.notEqual(await repository.getIdentitySource(created.source.sourceId, DEFAULT_LOGIN_TENANT), null);
    assert.equal(await secretStore.getSecret(secretRef, DEFAULT_LOGIN_TENANT), "identity-source-secret-before");
    assert.equal((await repository.listEvents({ eventType: "auth.identity_source_deleted" }, DEFAULT_LOGIN_TENANT)).length, 0);
  });

  it("configures Google OIDC sign-in from runtime environment", async () => {
    process.env.GOOGLE_OAUTH_CLIENT_ID = "google-client-id.apps.googleusercontent.com";
    process.env.GOOGLE_OAUTH_CLIENT_SECRET = "google-client-secret";
    process.env.GOOGLE_OAUTH_ALLOWED_DOMAINS = "example.com, company.com";
    const auth = createTestAuthService();
    await auth.ready();

    const status = await auth.status();
    const googleProvider = status.externalProviders?.find((provider) => provider.sourceId === "google");
    assert.equal(googleProvider?.displayName, "Google");
    assert.equal(googleProvider?.type, "oidc");

    const admin = await loginAdmin(auth);
    const sources = await auth.listIdentitySources(admin.user);
    const google = sources.items.find((source) => source.sourceId === "google");
    assert.equal(google?.realmId, "google");
    assert.equal(google?.status, "active");
    assert.equal(google?.loginEnabled, true);
    assert.equal(google?.clientId, "google-client-id.apps.googleusercontent.com");
    assert.equal(google?.clientSecretRef?.status, "configured");
    assert.deepEqual(google?.emailDomains, ["example.com", "company.com"]);
    assert.equal(JSON.stringify(status).includes("google-client-secret"), false);
    assert.equal(JSON.stringify(sources).includes("google-client-secret"), false);

    const start = await auth.startExternalLogin("google", { ...DEFAULT_LOGIN_TENANT,
      returnTo: "/foundry/"
    }, {}, "http://127.0.0.1:8790");
    const redirect = new URL(start.redirectUrl);
    assert.equal(start.callbackUrl, "http://127.0.0.1:8790/api/auth/sso/google/callback");
    assert.equal(redirect.origin, "https://accounts.google.com");
    assert.equal(redirect.pathname, "/o/oauth2/v2/auth");
    assert.equal(redirect.searchParams.get("client_id"), "google-client-id.apps.googleusercontent.com");
    assert.equal(redirect.searchParams.get("redirect_uri"), start.callbackUrl);
    assert.equal(redirect.searchParams.get("scope"), "openid email profile");

    const options = await auth.loginOptions({ ...DEFAULT_LOGIN_TENANT,
      usernameOrEmail: "person@example.com"
    });
    assert.equal(options.method, "external_sso");
    assert.equal(options.identitySource.sourceId, "google");
    const googleLoginUrl = new URL(options.externalLoginUrl ?? "", "https://foundry.example.com");
    assert.equal(googleLoginUrl.pathname, "/api/auth/sso/google/start");
    assert.equal(googleLoginUrl.searchParams.get("organizationId"), DEFAULT_LOGIN_TENANT.organizationId);
    assert.equal(googleLoginUrl.searchParams.get("spaceId"), DEFAULT_LOGIN_TENANT.spaceId);
    assert.equal(googleLoginUrl.searchParams.get("login_hint"), "person@example.com");
  });

  it("updates an existing google realm identity source without changing its source id", async () => {
    const auth = createTestAuthService();
    await auth.ready();
    const admin = await loginAdmin(auth);
    const existing = await auth.createIdentitySource({
      name: "manual-google",
      realmId: "google",
      displayName: "Manual Google",
      type: "oidc",
      status: "disabled",
      loginEnabled: false,
      issuer: "https://accounts.google.com",
      clientId: "old-client-id",
      clientSecret: "old-secret",
      authorizationEndpoint: "https://accounts.google.com/o/oauth2/v2/auth",
      tokenEndpoint: "https://oauth2.googleapis.com/token",
      jwksUri: "https://www.googleapis.com/oauth2/v3/certs"
    }, admin.user);

    process.env.GOOGLE_OAUTH_CLIENT_ID = "google-client-id.apps.googleusercontent.com";
    process.env.GOOGLE_OAUTH_CLIENT_SECRET = "google-client-secret";
    await auth.ready();

    const status = await auth.status();
    const googleProvider = status.externalProviders?.find((provider) => provider.realmId === "google");
    assert.equal(googleProvider?.sourceId, existing.source.sourceId);

    const start = await auth.startExternalLogin("google", { ...DEFAULT_LOGIN_TENANT,}, {}, "http://127.0.0.1:8790");
    const redirect = new URL(start.redirectUrl);
    assert.equal(redirect.searchParams.get("client_id"), "google-client-id.apps.googleusercontent.com");
    assert.equal(start.identitySource.sourceId, existing.source.sourceId);
  });

  it("deletes external identity sources only when no principals remain", async () => {
    const auth = createTestAuthService();
    await auth.ready();
    const admin = await loginAdmin(auth);

    const created = await auth.createIdentitySource({
      name: "retired-oidc",
      displayName: "Retired OIDC",
      type: "oidc",
      issuer: "https://retired-login.example.com",
      clientId: "speed-foundry",
      clientSecret: "super-secret-client-value",
      authorizationEndpoint: "https://retired-login.example.com/oauth2/authorize",
      tokenEndpoint: "https://retired-login.example.com/oauth2/token",
      jwksUri: "https://retired-login.example.com/.well-known/jwks.json"
    }, admin.user);

    const occupied = await auth.createIdentitySource({
      name: "occupied-oidc",
      displayName: "Occupied OIDC",
      type: "oidc",
      issuer: "https://occupied-login.example.com",
      clientId: "speed-foundry",
      clientSecret: "super-secret-client-value",
      authorizationEndpoint: "https://occupied-login.example.com/oauth2/authorize",
      tokenEndpoint: "https://occupied-login.example.com/oauth2/token",
      jwksUri: "https://occupied-login.example.com/.well-known/jwks.json"
    }, admin.user);
    await auth.createUser({
      username: "occupied-user",
      email: "occupied-user@example.com",
      password: "secret-pass-2026",
      realmId: occupied.source.realmId
    }, admin.user);
    await assert.rejects(
      () => auth.deleteIdentitySource(occupied.source.sourceId, { expectedUpdatedAt: occupied.source.updatedAt }, admin.user),
      (error) => error instanceof PlatformAuthError
        && error.status === 409
        && error.message === "identity source still has users or groups"
    );

    const deleted = await auth.deleteIdentitySource(created.source.sourceId, { expectedUpdatedAt: created.source.updatedAt }, admin.user);
    assert.equal(deleted.ok, true);
    assert.equal(deleted.sourceId, created.source.sourceId);
    assert.equal(deleted.userCount, 0);
    assert.equal(deleted.groupCount, 0);

    const sources = await auth.listIdentitySources(admin.user);
    assert.equal(sources.items.some((source) => source.sourceId === created.source.sourceId), false);

    const internalSource = sources.items.find((source) => source.sourceId === "internal");
    assert.ok(internalSource);
    await assert.rejects(
      () => auth.deleteIdentitySource("internal", { expectedUpdatedAt: internalSource.updatedAt }, admin.user),
      (error) => error instanceof PlatformAuthError
        && error.status === 409
        && error.message === "internal identity source is managed by the platform"
    );
  });

  it("discovers OIDC endpoints from issuer metadata when configuring an identity source", async () => {
    const discoveryRequests: string[] = [];
    const auth = createTestAuthService({
      fetch: async (url) => {
        const target = String(url);
        discoveryRequests.push(target);
        if (target === "https://login.example.com/.well-known/openid-configuration") {
          return jsonResponse({
            issuer: "https://login.example.com",
            authorization_endpoint: "https://login.example.com/oauth2/authorize",
            token_endpoint: "https://login.example.com/oauth2/token",
            jwks_uri: "https://login.example.com/.well-known/jwks.json",
            scopes_supported: ["openid", "profile", "email", "groups"]
          });
        }
        if (target === "https://login2.example.com/.well-known/openid-configuration") {
          return jsonResponse({
            issuer: "https://login2.example.com",
            authorization_endpoint: "https://login2.example.com/oauth2/authorize",
            token_endpoint: "https://login2.example.com/oauth2/token",
            jwks_uri: "https://login2.example.com/.well-known/jwks.json",
            scopes_supported: ["openid", "profile", "email"]
          });
        }
        return jsonResponse({ error: "not found" }, 404);
      }
    });
    await auth.ready();
    const admin = await loginAdmin(auth);

    const created = await auth.createIdentitySource({
      name: "discovered-oidc",
      displayName: "Discovered OIDC",
      type: "oidc",
      status: "active",
      loginEnabled: true,
      issuer: "https://login.example.com",
      clientId: "speed-foundry",
      clientSecret: "super-secret-client-value",
      emailDomains: ["example.com"]
    }, admin.user);

    assert.equal(created.source.discoveryUrl, "https://login.example.com/.well-known/openid-configuration");
    assert.equal(created.source.authorizationEndpoint, "https://login.example.com/oauth2/authorize");
    assert.equal(created.source.tokenEndpoint, "https://login.example.com/oauth2/token");
    assert.equal(created.source.jwksUri, "https://login.example.com/.well-known/jwks.json");
    assert.deepEqual(created.source.scopes, ["openid", "profile", "email", "groups"]);
    assert.equal(discoveryRequests.includes("https://login.example.com/.well-known/openid-configuration"), true);

    const start = await auth.startExternalLogin(created.source.sourceId, { ...DEFAULT_LOGIN_TENANT,
      usernameOrEmail: "person@example.com"
    }, {}, "https://foundry.example.com");
    assert.equal(new URL(start.redirectUrl).origin, "https://login.example.com");

    const updated = await auth.updateIdentitySource(created.source.sourceId, {
      expectedUpdatedAt: created.source.updatedAt,
      issuer: "https://login2.example.com",
      discoveryUrl: undefined
    }, admin.user);

    assert.equal(updated.source.issuer, "https://login2.example.com");
    assert.equal(updated.source.discoveryUrl, "https://login2.example.com/.well-known/openid-configuration");
    assert.equal(updated.source.authorizationEndpoint, "https://login2.example.com/oauth2/authorize");
    assert.equal(updated.source.tokenEndpoint, "https://login2.example.com/oauth2/token");
    assert.equal(updated.source.jwksUri, "https://login2.example.com/.well-known/jwks.json");
    assert.equal(discoveryRequests.includes("https://login2.example.com/.well-known/openid-configuration"), true);
  });

  it("rejects OIDC discovery metadata when the discovered issuer does not match the source", async () => {
    const auth = createTestAuthService({
      fetch: async () => jsonResponse({
        issuer: "https://other-login.example.com",
        authorization_endpoint: "https://other-login.example.com/oauth2/authorize",
        token_endpoint: "https://other-login.example.com/oauth2/token",
        jwks_uri: "https://other-login.example.com/.well-known/jwks.json"
      })
    });
    await auth.ready();
    const admin = await loginAdmin(auth);

    await assert.rejects(
      () => auth.createIdentitySource({
        name: "mismatched-oidc",
        displayName: "Mismatched OIDC",
        type: "oidc",
        status: "active",
        loginEnabled: true,
        issuer: "https://login.example.com",
        clientId: "speed-foundry",
        clientSecret: "super-secret-client-value",
        emailDomains: ["example.com"]
      }, admin.user),
      (error) => error instanceof PlatformAuthError
        && error.status === 400
        && error.message === "OIDC discovery issuer does not match identity source issuer"
    );
  });

  it("completes an OIDC callback by verifying the id token and provisioning an external user", async () => {
    const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
    const jwk = {
      ...publicKey.export({ format: "jwk" }),
      kid: "test-key",
      alg: "RS256",
      use: "sig"
    };
    let tokenRequestBody = "";
    let expectedNonce = "";
    let tokenClaims: Record<string, unknown> = {
      iss: "https://login.example.com",
      aud: "speed-foundry",
      sub: "oidc-subject-1",
      email: "new-person@example.com",
      preferred_username: "new-person",
      name: "New Person",
      speed_groups: ["aip-admins", "operators"]
    };
    const repository = new FailingSessionAuditRepository();
    const auth = createTestAuthService({
      repository,
      fetch: async (url, init) => {
        const target = String(url);
        if (target === "https://login.example.com/oauth2/token") {
          tokenRequestBody = String(init?.body ?? "");
          const idToken = signedOidcToken(privateKey, {
            ...tokenClaims,
            nonce: expectedNonce
          }, "test-key");
          return jsonResponse({ id_token: idToken, token_type: "Bearer" });
        }
        if (target === "https://login.example.com/.well-known/jwks.json") {
          return jsonResponse({ keys: [jwk] });
        }
        return jsonResponse({ error: "not found" }, 404);
      }
    });
    await auth.ready();
    const admin = await loginAdmin(auth);
    const created = await auth.createIdentitySource({
      name: "corp-oidc-callback",
      displayName: "Corporate OIDC Callback",
      type: "oidc",
      status: "active",
      loginEnabled: true,
      issuer: "https://login.example.com",
      clientId: "speed-foundry",
      clientSecret: "super-secret-client-value",
      emailDomains: ["example.com"],
      groupProvisioning: "just_in_time",
      groupClaim: "speed_groups",
      authorizationEndpoint: "https://login.example.com/oauth2/authorize",
      tokenEndpoint: "https://login.example.com/oauth2/token",
      jwksUri: "https://login.example.com/.well-known/jwks.json",
      scopes: ["openid", "profile", "email"]
    }, admin.user);
    const externalAdminGroup = await auth.createGroup({
      name: "aip-admins",
      displayName: "AIP Admins",
      realmId: created.source.realmId,
      permissions: [PLATFORM_PERMISSION_AIP_CONTROL_MANAGE]
    }, admin.user);

    repository.failEventType = "auth.external_user_created";
    const failedProvisioningStart = await auth.startExternalLogin(created.source.sourceId, { ...DEFAULT_LOGIN_TENANT,
      usernameOrEmail: "new-person@example.com"
    }, {}, "https://foundry.example.com");
    expectedNonce = failedProvisioningStart.nonce;
    await assert.rejects(
      () => auth.completeExternalLogin(created.source.sourceId, {
        code: "failed-user-provisioning-code",
        state: failedProvisioningStart.state
      }, {}, "https://foundry.example.com"),
      /simulated auth.external_user_created audit failure/
    );
    assert.equal(await repository.findUser("new-person@example.com", DEFAULT_LOGIN_TENANT), null);
    assert.equal(
      (await repository.listGroups(DEFAULT_LOGIN_TENANT)).some((group) =>
        group.realmId === created.source.realmId && group.displayName === "operators"
      ),
      false
    );
    repository.failEventType = null;

    const start = await auth.startExternalLogin(created.source.sourceId, { ...DEFAULT_LOGIN_TENANT,
      usernameOrEmail: "new-person@example.com",
      returnTo: "/foundry/?section=files"
    }, {}, "https://foundry.example.com");
    expectedNonce = start.nonce;
    const completed = await auth.completeExternalLogin(created.source.sourceId, {
      code: "auth-code",
      state: start.state
    }, {}, "https://foundry.example.com");

    assert.equal(completed.returnTo, "/foundry/?section=files");
    assert.equal(completed.identitySource.realmId, created.source.realmId);
    assert.equal(completed.user.email, "new-person@example.com");
    assert.equal(completed.user.realmId, created.source.realmId);
    assert.equal(completed.user.displayName, "New Person");
    assert.equal(completed.user.externalIdentities?.[0]?.sourceId, created.source.sourceId);
    assert.equal(completed.user.externalIdentities?.[0]?.subject, "oidc-subject-1");
    assert.equal(completed.user.groups.includes(externalAdminGroup.group.groupId), true);
    assert.equal(completed.principal.permissions?.includes(PLATFORM_PERMISSION_AIP_CONTROL_MANAGE), true);
    assert.equal(completed.principal.permissions?.includes(PLATFORM_PERMISSION_AUTH_USERS_MANAGE), false);
    assert.deepEqual(completed.session.authenticationMethods, ["oidc"]);
    assert.equal(completed.session.assurance, "federated");
    assert.equal(completed.session.mfaEnrollmentRequired, true);
    assert.equal(tokenRequestBody.includes("code=auth-code"), true);
    assert.equal(tokenRequestBody.includes("client_secret=super-secret-client-value"), true);

    const session = await auth.currentSession(requestWithSession(completed.token));
    assert.equal(session.authenticated, true);
    assert.equal(session.user?.email, "new-person@example.com");

    process.env[PLATFORM_AUTH_NATIVE_REDIRECT_URIS_ENV_FLAG] = "foundry://auth/callback";
    const codeVerifier = "v".repeat(43);
    const codeChallenge = createHash("sha256").update(codeVerifier, "ascii").digest("base64url");
    const nativeStart = await auth.startNativeExternalLogin(created.source.sourceId, {
      ...DEFAULT_LOGIN_TENANT,
      usernameOrEmail: "new-person@example.com",
      redirectUri: "foundry://auth/callback",
      codeChallenge,
      codeChallengeMethod: "S256",
      device: {
        deviceId: "ios-device-001",
        deviceName: "Operations iPhone",
        platform: "ios",
        appId: "com.example.foundry",
        appVersion: "1.0.0"
      }
    }, {}, "https://foundry.example.com");
    expectedNonce = nativeStart.nonce;
    const nativeCallback = await auth.completeExternalLogin(created.source.sourceId, {
      code: "native-auth-code",
      state: nativeStart.state
    }, {}, "https://foundry.example.com");
    assert.equal(nativeCallback.session.credentialSource, "bearer");
    assert.equal(nativeCallback.session.nativeDevice?.deviceId, "ios-device-001");
    const nativeRedirect = new URL(nativeCallback.returnTo);
    const authorizationCode = nativeRedirect.searchParams.get("code");
    assert.ok(authorizationCode);
    assert.equal(nativeRedirect.searchParams.has("access_token"), false);
    assert.equal(nativeRedirect.searchParams.has("refresh_token"), false);

    const nativeExchange = await auth.exchangeNativeExternalLogin({
      authorizationCode,
      codeVerifier
    }, {});
    assert.equal(nativeExchange.session.credentialSource, "bearer");
    assert.equal(nativeExchange.session.nativeDevice?.deviceId, "ios-device-001");
    assert.notEqual(nativeExchange.refreshToken, nativeCallback.refreshToken);
    assert.equal((await auth.currentSession(requestWithBearer(nativeExchange.token))).authenticated, true);

    await assert.rejects(
      () => auth.exchangeNativeExternalLogin({ authorizationCode, codeVerifier }, {}),
      (error) => error instanceof PlatformAuthError && error.status === 401
    );
    assert.equal((await auth.currentSession(requestWithBearer(nativeExchange.token))).authenticated, false);

    tokenClaims = {
      iss: "https://login.example.com",
      aud: "speed-foundry",
      sub: "oidc-subject-1",
      email: "renamed-person@example.com",
      preferred_username: "renamed-person",
      name: "Renamed Person",
      speed_groups: ["operators"]
    };
    const secondStart = await auth.startExternalLogin(created.source.sourceId, { ...DEFAULT_LOGIN_TENANT,
      usernameOrEmail: "renamed-person@example.com"
    }, {}, "https://foundry.example.com");
    expectedNonce = secondStart.nonce;
    const secondCompleted = await auth.completeExternalLogin(created.source.sourceId, {
      code: "second-auth-code",
      state: secondStart.state
    }, {}, "https://foundry.example.com");

    assert.equal(secondCompleted.user.userId, completed.user.userId);
    assert.equal(secondCompleted.user.email, "renamed-person@example.com");
    assert.equal(secondCompleted.user.displayName, "Renamed Person");
    assert.equal(secondCompleted.user.externalIdentities?.length, 1);
    assert.equal(secondCompleted.user.externalIdentities?.[0]?.subject, "oidc-subject-1");
    assert.equal(secondCompleted.user.groups.includes(externalAdminGroup.group.groupId), false);
    assert.equal(secondCompleted.principal.permissions?.includes(PLATFORM_PERMISSION_AIP_CONTROL_MANAGE), false);

    const beforeFailedCompletion = await repository.getUser(completed.user.userId, DEFAULT_LOGIN_TENANT);
    assert.ok(beforeFailedCompletion);
    tokenClaims = {
      ...tokenClaims,
      email: "should-rollback@example.com",
      name: "Should Roll Back",
      speed_groups: ["operators", "temporary-audit-group"]
    };
    repository.failEventType = "auth.external_login_completed";
    const failedStart = await auth.startExternalLogin(created.source.sourceId, { ...DEFAULT_LOGIN_TENANT,
      usernameOrEmail: "renamed-person@example.com"
    }, {}, "https://foundry.example.com");
    expectedNonce = failedStart.nonce;
    await assert.rejects(
      () => auth.completeExternalLogin(created.source.sourceId, {
        code: "audit-failed-auth-code",
        state: failedStart.state
      }, {}, "https://foundry.example.com"),
      /simulated auth.external_login_completed audit failure/
    );
    const externalSessions = await repository.listSessions(completed.user.userId, {
      organizationId: completed.session.organizationId,
      spaceId: completed.session.spaceId
    });
    assert.equal(externalSessions.filter((session) => session.revokedReason === "audit_failed").length, 0);
    const afterFailedCompletion = await repository.getUser(completed.user.userId, DEFAULT_LOGIN_TENANT);
    assert.equal(afterFailedCompletion?.email, beforeFailedCompletion.email);
    assert.equal(afterFailedCompletion?.displayName, beforeFailedCompletion.displayName);
    assert.deepEqual(afterFailedCompletion?.groups, beforeFailedCompletion.groups);
    assert.equal(
      (await repository.listGroups(DEFAULT_LOGIN_TENANT)).some((group) =>
        group.realmId === created.source.realmId && group.displayName === "temporary-audit-group"
      ),
      false
    );
    repository.failEventType = null;

    const sources = await auth.listIdentitySources(admin.user);
    const external = sources.items.find((source) => source.sourceId === created.source.sourceId);
    assert.equal(external?.userCount, 1);
    assert.equal(external?.groupCount, 2);
  });

  it("provisions external OIDC users inside the identity source organization", async () => {
    const repository = new MemoryPlatformAuthRepository();
    const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
    const jwk = {
      ...publicKey.export({ format: "jwk" }),
      kid: "tenant-key",
      alg: "RS256",
      use: "sig"
    };
    let expectedNonce = "";
    const auth = createTestAuthService({
      repository,
      fetch: async (url) => {
        const target = String(url);
        if (target === "https://tenant-login.example.com/oauth2/token") {
          return jsonResponse({
            id_token: signedOidcToken(privateKey, {
              iss: "https://tenant-login.example.com",
              aud: "tenant-foundry",
              sub: "tenant-subject-1",
              email: "tenant-user@example.com",
              preferred_username: "tenant-user",
              name: "Tenant User",
              speed_groups: ["operators"],
              nonce: expectedNonce
            }, "tenant-key")
          });
        }
        if (target === "https://tenant-login.example.com/.well-known/jwks.json") {
          return jsonResponse({ keys: [jwk] });
        }
        return jsonResponse({ error: "not found" }, 404);
      }
    });
    await auth.ready();

    const acmeAdmin = await createStoredPlatformAuthUser({
      username: "acme-sso-admin",
      password: "secret-pass-2026",
      permissions: [
        PLATFORM_PERMISSION_AUTH_USERS_MANAGE,
        PLATFORM_PERMISSION_AUTH_IDENTITY_SOURCES_MANAGE
      ]
    }, { admin: false });
    acmeAdmin.organizationId = "org-acme";
    acmeAdmin.defaultSpaceId = "space-acme";
    await repository.createUser(acmeAdmin);

    const acmeGroup = createStoredPlatformAuthGroup({
      name: "acme-oidc-operators",
      displayName: "ACME Operators",
      realmId: "acme-oidc"
    }, { actor: acmeAdmin });
    await repository.createGroup(acmeGroup);

    const otherUser = await createStoredPlatformAuthUser({
      username: "other-sso-admin",
      password: "secret-pass-2026"
    }, { admin: false });
    otherUser.organizationId = "org-other";
    otherUser.defaultSpaceId = "space-other";
    await repository.createUser(otherUser);
    await repository.createGroup(createStoredPlatformAuthGroup({
      name: "acme-oidc-operators",
      displayName: "Other Operators",
      realmId: "acme-oidc"
    }, { actor: otherUser }));

    const source = await auth.createIdentitySource({
      name: "acme-oidc",
      displayName: "ACME OIDC",
      type: "oidc",
      status: "active",
      loginEnabled: true,
      realmId: "acme-oidc",
      issuer: "https://tenant-login.example.com",
      clientId: "tenant-foundry",
      clientSecret: "tenant-secret",
      emailDomains: ["example.com"],
      groupProvisioning: "external_managed",
      groupClaim: "speed_groups",
      authorizationEndpoint: "https://tenant-login.example.com/oauth2/authorize",
      tokenEndpoint: "https://tenant-login.example.com/oauth2/token",
      jwksUri: "https://tenant-login.example.com/.well-known/jwks.json"
    }, acmeAdmin);

    assert.equal(source.source.organizationId, "org-acme");
    assert.equal(source.source.defaultSpaceId, "space-acme");

    await assert.rejects(
      () => auth.startExternalLogin(source.source.sourceId, {
        ...DEFAULT_LOGIN_TENANT,
        usernameOrEmail: "tenant-user@example.com"
      }, {}, "https://foundry.example.com"),
      (error) => error instanceof PlatformAuthError
        && error.status === 404
        && error.message === "identity source not found"
    );
    const acmeLoginTenant = { organizationId: "org-acme", spaceId: "space-acme" } as const;
    const tenantOptions = await auth.loginOptions({
      ...acmeLoginTenant,
      usernameOrEmail: "tenant-user@example.com"
    });
    assert.equal(tenantOptions.identitySource.sourceId, source.source.sourceId);
    const tenantExternalLoginUrl = new URL(tenantOptions.externalLoginUrl ?? "", "https://foundry.example.com");
    assert.equal(tenantExternalLoginUrl.searchParams.get("organizationId"), "org-acme");
    assert.equal(tenantExternalLoginUrl.searchParams.get("spaceId"), "space-acme");

    const start = await auth.startExternalLogin(source.source.sourceId, { ...acmeLoginTenant,
      usernameOrEmail: "tenant-user@example.com"
    }, {}, "https://foundry.example.com");
    expectedNonce = start.nonce;
    const completed = await auth.completeExternalLogin(source.source.sourceId, {
      code: "tenant-code",
      state: start.state
    }, {}, "https://foundry.example.com");

    assert.equal(completed.user.organizationId, "org-acme");
    assert.equal(completed.user.defaultSpaceId, "space-acme");
    assert.deepEqual(completed.user.groups, [acmeGroup.groupId]);
    assert.equal(completed.session.organizationId, "org-acme");
    assert.equal(completed.session.spaceId, "space-acme");

    const acmeUsers = await repository.listUsers({ organizationId: "org-acme", spaceId: "space-acme" });
    assert.equal(acmeUsers.some((user) => user.email === "tenant-user@example.com"), true);
    const otherUsers = await repository.listUsers({ organizationId: "org-other", spaceId: "space-other" });
    assert.equal(otherUsers.some((user) => user.email === "tenant-user@example.com"), false);
  });

  it("completes a SAML callback by validating the response and provisioning an external user", async () => {
    const { publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
    const idpCertificate = publicKey.export({ type: "spki", format: "pem" }).toString();
    let callbackUrl = "";
    const auth = createTestAuthService({
      samlResponseValidator: async (source, request, url) => {
        callbackUrl = url;
        assert.equal(source.type, "saml");
        assert.equal(request.samlResponse, "signed-saml-response");
        return {
          iss: "https://idp.example.com/metadata",
          sub: "saml-subject-1",
          email: "saml-person@example.com",
          preferred_username: "saml-person",
          name: "SAML Person",
          groups: ["saml-admins"]
        };
      }
    });
    await auth.ready();
    const admin = await loginAdmin(auth);
    const created = await auth.createIdentitySource({
      name: "corp-saml",
      displayName: "Corporate SAML",
      type: "saml",
      status: "active",
      loginEnabled: true,
      issuer: "https://idp.example.com/metadata",
      ssoUrl: "https://idp.example.com/sso",
      entityId: "https://foundry.example.com/saml/sp",
      x509Certificate: idpCertificate,
      emailDomains: ["example.com"],
      groupProvisioning: "just_in_time"
    }, admin.user);
    const externalAdminGroup = await auth.createGroup({
      name: "saml-admins",
      displayName: "SAML Admins",
      realmId: created.source.realmId,
      permissions: [PLATFORM_PERMISSION_AIP_CONTROL_MANAGE]
    }, admin.user);

    const start = await auth.startExternalLogin(created.source.sourceId, { ...DEFAULT_LOGIN_TENANT,
      usernameOrEmail: "saml-person@example.com",
      returnTo: "/foundry/?section=control-panel"
    }, {}, "https://foundry.example.com");

    const redirectUrl = new URL(start.redirectUrl);
    assert.equal(start.protocol, "saml");
    assert.equal(redirectUrl.origin, "https://idp.example.com");
    assert.equal(Boolean(redirectUrl.searchParams.get("SAMLRequest")), true);
    assert.equal(redirectUrl.searchParams.get("RelayState"), start.state);

    const completed = await auth.completeExternalLogin(created.source.sourceId, {
      samlResponse: "signed-saml-response",
      relayState: start.state
    }, {}, "https://foundry.example.com");

    assert.equal(callbackUrl, `https://foundry.example.com/api/auth/sso/${created.source.sourceId}/callback`);
    assert.equal(completed.returnTo, "/foundry/?section=control-panel");
    assert.equal(completed.identitySource.realmId, created.source.realmId);
    assert.equal(completed.user.email, "saml-person@example.com");
    assert.equal(completed.user.realmId, created.source.realmId);
    assert.equal(completed.user.displayName, "SAML Person");
    assert.equal(completed.user.externalIdentities?.[0]?.sourceId, created.source.sourceId);
    assert.equal(completed.user.externalIdentities?.[0]?.subject, "saml-subject-1");
    assert.equal(completed.user.groups.includes(externalAdminGroup.group.groupId), true);
    assert.equal(completed.principal.permissions?.includes(PLATFORM_PERMISSION_AIP_CONTROL_MANAGE), true);

    const session = await auth.currentSession(requestWithSession(completed.token));
    assert.equal(session.authenticated, true);
    assert.equal(session.user?.email, "saml-person@example.com");
  });

  it("lets a group-delegated user manage users but prevents removing their own management grant", async () => {
    const auth = createTestAuthService();
    await auth.ready();
    const admin = await loginAdmin(auth);
    const group = await auth.createGroup({
      name: "user-managers",
      displayName: "User Managers",
      permissions: [
        PLATFORM_PERMISSION_AUTH_USERS_MANAGE,
        PLATFORM_PERMISSION_AUTH_SERVICE_ACCOUNTS_MANAGE
      ]
    }, admin.user);
    await auth.createUser({
      username: "delegated-manager",
      password: "secret-pass-2026",
      groups: [group.group.groupId]
    }, admin.user);
    const delegated = await auth.login({ ...DEFAULT_LOGIN_TENANT,
      username: "delegated-manager",
      password: "secret-pass-2026"
    }, {});

    const created = await auth.createUser({
      username: "created-by-delegated",
      password: "secret-pass-2026"
    }, delegated.user);
    assert.equal(created.user.username, "created-by-delegated");

    await assert.rejects(
      () => auth.updateGroup(group.group.groupId, {
        permissions: [],
        expectedUpdatedAt: group.group.updatedAt
      }, delegated.user),
      (error) => error instanceof PlatformAuthError
        && error.status === 409
        && error.message === "cannot remove your own user management access"
    );
  });

  it("keeps delegated auth administration permissions isolated by resource", async () => {
    const auth = createTestAuthService();
    await auth.ready();
    const admin = await loginAdmin(auth);
    const createManager = async (username: string, permission: string) => (
      await auth.createUser({
        username,
        password: "secret-pass-2026",
        permissions: [permission]
      }, admin.user)
    ).user;
    const usersManager = await createManager("users-only-manager", PLATFORM_PERMISSION_AUTH_USERS_MANAGE);
    const identityManager = await createManager("identity-only-manager", PLATFORM_PERMISSION_AUTH_IDENTITY_SOURCES_MANAGE);
    const serviceAccountManager = await createManager("service-only-manager", PLATFORM_PERMISSION_AUTH_SERVICE_ACCOUNTS_MANAGE);
    const sessionManager = await createManager("session-only-manager", PLATFORM_PERMISSION_AUTH_SESSIONS_MANAGE);
    const auditReader = await createManager("audit-only-reader", PLATFORM_PERMISSION_AUTH_AUDIT_READ);

    assert.equal((await auth.listUsers(usersManager)).ok, true);
    await assert.rejects(
      () => auth.listIdentitySources(usersManager),
      (error) => error instanceof PlatformAuthError && error.status === 403
    );
    await assert.rejects(
      () => auth.listServiceAccounts(usersManager),
      (error) => error instanceof PlatformAuthError && error.status === 403
    );
    await assert.rejects(
      () => auth.listSessions(usersManager),
      (error) => error instanceof PlatformAuthError && error.status === 403
    );
    await assert.rejects(
      () => auth.listEvents(usersManager),
      (error) => error instanceof PlatformAuthError && error.status === 403
    );

    assert.equal((await auth.listIdentitySources(identityManager)).ok, true);
    assert.equal((await auth.listServiceAccounts(serviceAccountManager)).ok, true);
    assert.equal((await auth.grantCatalog(usersManager)).kind, "platform_auth_grant_catalog");
    assert.equal((await auth.grantCatalog(serviceAccountManager)).kind, "platform_auth_grant_catalog");
    assert.equal((await auth.listSessions(sessionManager)).ok, true);
    assert.equal((await auth.listEvents(auditReader)).ok, true);
    await assert.rejects(
      () => auth.listUsers(identityManager),
      (error) => error instanceof PlatformAuthError && error.status === 403
    );
    await assert.rejects(
      () => auth.listEvents(sessionManager),
      (error) => error instanceof PlatformAuthError && error.status === 403
    );
    await assert.rejects(
      () => auth.grantCatalog(identityManager),
      (error) => error instanceof PlatformAuthError
        && error.status === 403
        && error.message === "auth grant catalog permission is required"
    );
  });

  it("prevents delegated user managers from granting permissions they do not have", async () => {
    const auth = createTestAuthService();
    await auth.ready();
    const admin = await loginAdmin(auth);
    const managerGroup = await auth.createGroup({
      name: "delegated-user-managers",
      displayName: "Delegated User Managers",
      permissions: [
        PLATFORM_PERMISSION_AUTH_USERS_MANAGE,
        PLATFORM_PERMISSION_AUTH_SERVICE_ACCOUNTS_MANAGE
      ]
    }, admin.user);
    const auditReaderGroup = await auth.createGroup({
      name: "audit-readers",
      displayName: "Audit Readers",
      permissions: [PLATFORM_PERMISSION_AUTH_AUDIT_READ]
    }, admin.user);
    await auth.createUser({
      username: "delegated-grant-manager",
      password: "secret-pass-2026",
      groups: [managerGroup.group.groupId]
    }, admin.user);
    const delegated = await auth.login({ ...DEFAULT_LOGIN_TENANT,
      username: "delegated-grant-manager",
      password: "secret-pass-2026"
    }, {});

    await assert.rejects(
      () => auth.createUser({
        username: "promoted-user",
        password: "secret-pass-2026",
        roles: ["platform-admin"]
      }, delegated.user),
      (error) => error instanceof PlatformAuthError
        && error.status === 403
        && error.message === "cannot grant permissions you do not have"
    );
    await assert.rejects(
      () => auth.createUser({
        username: "group-promoted-user",
        password: "secret-pass-2026",
        groups: [auditReaderGroup.group.groupId]
      }, delegated.user),
      (error) => error instanceof PlatformAuthError
        && error.status === 403
        && error.message === "cannot grant permissions you do not have"
    );
    await assert.rejects(
      () => auth.createServiceAccount({
        name: "promoted-service",
        permissions: [PLATFORM_PERMISSION_PLATFORM_ADMIN]
      }, delegated.user),
      (error) => error instanceof PlatformAuthError
        && error.status === 403
        && error.message === "cannot grant permissions you do not have"
    );

    const allowed = await auth.createUser({
      username: "same-scope-user",
      password: "secret-pass-2026",
      permissions: [PLATFORM_PERMISSION_AUTH_USERS_MANAGE]
    }, delegated.user);
    assert.equal(allowed.user.permissions.includes(PLATFORM_PERMISSION_AUTH_USERS_MANAGE), true);
  });

  it("rejects the removed admin role on both new and existing assignments", async () => {
    const auth = createTestAuthService();
    await auth.ready();
    const admin = await loginAdmin(auth);

    for (const create of [
      () => auth.createUser({ username: "legacy-user", password: "secret-pass-2026", roles: ["admin"] }, admin.user),
      () => auth.createGroup({ name: "legacy-group", roles: ["admin"] }, admin.user),
      () => auth.createServiceAccount({ name: "legacy-service", roles: ["admin"] }, admin.user)
    ]) {
      await assert.rejects(
        create,
        (error) => error instanceof PlatformAuthError
          && error.status === 400
          && error.message === "removed auth role: admin; use platform-admin"
      );
    }

    await assert.rejects(
      () => auth.createUser({ username: "unknown-role-user", password: "secret-pass-2026", roles: ["made-up-role"] }, admin.user),
      (error) => error instanceof PlatformAuthError
        && error.status === 400
        && error.message === "unknown auth role: made-up-role"
    );
    await assert.rejects(
      () => auth.createUser({ username: "unknown-permission-user", password: "secret-pass-2026", permissions: ["made-up.permission"] }, admin.user),
      (error) => error instanceof PlatformAuthError
        && error.status === 400
        && error.message === "unknown auth permission: made-up.permission"
    );

    const existingAdmin = await auth.updateUser(admin.user.userId, {
      displayName: "Platform Admin Updated",
      roles: admin.user.roles,
      expectedUpdatedAt: admin.user.updatedAt
    }, admin.user);
    assert.equal(existingAdmin.user.roles.includes("platform-admin"), true);

    const repository = testAuthRepositories.get(auth);
    assert.ok(repository);
    const legacyGroup = await auth.createGroup({ name: "existing-legacy-group", roles: ["operator"] }, admin.user);
    const storedGroup = await repository.getGroup(legacyGroup.group.groupId, DEFAULT_LOGIN_TENANT);
    assert.ok(storedGroup);
    await repository.updateGroup({ ...storedGroup, roles: ["admin"] });
    await assert.rejects(
      () => auth.updateGroup(storedGroup.groupId, {
        displayName: "Existing Legacy Group Updated",
        roles: ["admin"],
        expectedUpdatedAt: storedGroup.updatedAt
      }, admin.user),
      (error) => error instanceof PlatformAuthError
        && error.status === 400
        && error.message === "removed auth role: admin; use platform-admin"
    );

    const legacyServiceAccount = await auth.createServiceAccount({ name: "existing-legacy-service", roles: ["operator"] }, admin.user);
    const storedServiceUser = await repository.getUser(legacyServiceAccount.serviceAccount.userId, DEFAULT_LOGIN_TENANT);
    assert.ok(storedServiceUser);
    await repository.updateUser({ ...storedServiceUser, roles: ["admin"] });
    await assert.rejects(
      () => auth.updateServiceAccount(legacyServiceAccount.serviceAccount.serviceAccountId, {
        expectedUpdatedAt: legacyServiceAccount.serviceAccount.updatedAt,
        displayName: "Existing Legacy Service Updated",
        roles: ["admin"]
      }, admin.user),
      (error) => error instanceof PlatformAuthError
        && error.status === 400
        && error.message === "removed auth role: admin; use platform-admin"
    );

    const operator = await auth.createUser({
      username: "compatibility-role-target",
      password: "secret-pass-2026",
      roles: ["operator"]
    }, admin.user);
    await assert.rejects(
      () => auth.updateUser(operator.user.userId, {
        roles: ["operator", "admin"],
        expectedUpdatedAt: operator.user.updatedAt
      }, admin.user),
      (error) => error instanceof PlatformAuthError
        && error.status === 400
        && error.message === "removed auth role: admin; use platform-admin"
    );
  });

  it("requires fresh user and group versions before replacing permission assignments", async () => {
    const auth = createTestAuthService();
    await auth.ready();
    const admin = await loginAdmin(auth);
    const user = await auth.createUser({
      username: "concurrent-permission-user",
      password: "secret-pass-2026"
    }, admin.user);
    const group = await auth.createGroup({ name: "concurrent-permission-group" }, admin.user);

    await assert.rejects(
      () => auth.updateUser(user.user.userId, { displayName: "Missing version" } as never, admin.user),
      (error) => error instanceof PlatformAuthError && error.status === 400
    );
    const updatedUser = await auth.updateUser(user.user.userId, {
      permissions: [PLATFORM_PERMISSION_AUTH_USERS_MANAGE],
      expectedUpdatedAt: user.user.updatedAt
    }, admin.user);
    assert.notEqual(updatedUser.user.updatedAt, user.user.updatedAt);
    await assert.rejects(
      () => auth.updateUser(user.user.userId, {
        permissions: [],
        expectedUpdatedAt: user.user.updatedAt
      }, admin.user),
      (error) => error instanceof PlatformAuthError
        && error.status === 409
        && /refresh before saving/.test(error.message)
    );

    const updatedGroup = await auth.updateGroup(group.group.groupId, {
      permissions: [PLATFORM_PERMISSION_AUTH_USERS_MANAGE],
      expectedUpdatedAt: group.group.updatedAt
    }, admin.user);
    assert.notEqual(updatedGroup.group.updatedAt, group.group.updatedAt);
    await assert.rejects(
      () => auth.updateGroup(group.group.groupId, {
        permissions: [],
        expectedUpdatedAt: group.group.updatedAt
      }, admin.user),
      (error) => error instanceof PlatformAuthError
        && error.status === 409
        && /refresh before saving/.test(error.message)
    );
  });

  it("rejects stale versions across identity administration lifecycle mutations", async () => {
    const auth = createTestAuthService();
    await auth.ready();
    const admin = await loginAdmin(auth);

    const account = await auth.createServiceAccount({ name: "concurrent-service-account" }, admin.user);
    const updatedAccount = await auth.updateServiceAccount(account.serviceAccount.serviceAccountId, {
      expectedUpdatedAt: account.serviceAccount.updatedAt,
      displayName: "Concurrent Service Account"
    }, admin.user);
    await assert.rejects(
      () => auth.updateServiceAccount(account.serviceAccount.serviceAccountId, {
        expectedUpdatedAt: account.serviceAccount.updatedAt,
        description: "stale update"
      }, admin.user),
      (error) => error instanceof PlatformAuthError && error.status === 409 && /refresh before saving/.test(error.message)
    );
    await assert.rejects(
      () => auth.deleteServiceAccount(account.serviceAccount.serviceAccountId, { expectedUpdatedAt: account.serviceAccount.updatedAt }, admin.user),
      (error) => error instanceof PlatformAuthError && error.status === 409 && /refresh before saving/.test(error.message)
    );

    const key = await auth.createServiceAccountApiKey(account.serviceAccount.serviceAccountId, { name: "concurrent-key" }, admin.user);
    await auth.currentSession(requestWithBearer(key.token));
    const keyAfterUse = await testAuthRepositories.get(auth)?.getApiKey(key.apiKey.apiKeyId, DEFAULT_LOGIN_TENANT);
    assert.equal(keyAfterUse?.updatedAt, key.apiKey.updatedAt);
    const revokedKey = await auth.revokeServiceAccountApiKey(
      account.serviceAccount.serviceAccountId,
      key.apiKey.apiKeyId,
      { expectedUpdatedAt: key.apiKey.updatedAt },
      admin.user
    );
    assert.equal(revokedKey.apiKey.status, "revoked");

    const source = await auth.createIdentitySource({
      name: "concurrent-identity-source",
      type: "oidc",
      loginEnabled: false
    }, admin.user);
    const updatedSource = await auth.updateIdentitySource(source.source.sourceId, {
      expectedUpdatedAt: source.source.updatedAt,
      displayName: "Concurrent identity source"
    }, admin.user);
    await assert.rejects(
      () => auth.updateIdentitySource(source.source.sourceId, {
        expectedUpdatedAt: source.source.updatedAt,
        description: "stale update"
      }, admin.user),
      (error) => error instanceof PlatformAuthError && error.status === 409 && /refresh before saving/.test(error.message)
    );
    await assert.rejects(
      () => auth.deleteIdentitySource(source.source.sourceId, { expectedUpdatedAt: source.source.updatedAt }, admin.user),
      (error) => error instanceof PlatformAuthError && error.status === 409 && /refresh before saving/.test(error.message)
    );

    const user = await auth.createUser({ username: "concurrent-lifecycle-user", password: "secret-pass-2026" }, admin.user);
    const updatedUser = await auth.updateUser(user.user.userId, {
      expectedUpdatedAt: user.user.updatedAt,
      displayName: "Concurrent lifecycle user"
    }, admin.user);
    await assert.rejects(
      () => auth.resetUserPassword(user.user.userId, {
        expectedUpdatedAt: user.user.updatedAt,
        newPassword: "next-secret-pass-2026"
      }, admin.user),
      (error) => error instanceof PlatformAuthError && error.status === 409 && /refresh before saving/.test(error.message)
    );
    await assert.rejects(
      () => auth.deleteUser(user.user.userId, { expectedUpdatedAt: user.user.updatedAt }, admin.user),
      (error) => error instanceof PlatformAuthError && error.status === 409 && /refresh before saving/.test(error.message)
    );

    const group = await auth.createGroup({ name: "concurrent-lifecycle-group" }, admin.user);
    const updatedGroup = await auth.updateGroup(group.group.groupId, {
      expectedUpdatedAt: group.group.updatedAt,
      displayName: "Concurrent lifecycle group"
    }, admin.user);
    await assert.rejects(
      () => auth.deleteGroup(group.group.groupId, { expectedUpdatedAt: group.group.updatedAt }, admin.user),
      (error) => error instanceof PlatformAuthError && error.status === 409 && /refresh before saving/.test(error.message)
    );

    await auth.deleteGroup(group.group.groupId, { expectedUpdatedAt: updatedGroup.group.updatedAt }, admin.user);
    await auth.deleteUser(user.user.userId, { expectedUpdatedAt: updatedUser.user.updatedAt }, admin.user);
    await auth.deleteIdentitySource(source.source.sourceId, { expectedUpdatedAt: updatedSource.source.updatedAt }, admin.user);
    const currentAccount = (await auth.listServiceAccounts(admin.user)).items.find((item) => item.serviceAccountId === account.serviceAccount.serviceAccountId);
    assert.ok(currentAccount);
    await auth.deleteServiceAccount(account.serviceAccount.serviceAccountId, { expectedUpdatedAt: currentAccount.updatedAt }, admin.user);
    assert.notEqual(updatedAccount.serviceAccount.updatedAt, account.serviceAccount.updatedAt);
  });

  it("deletes users and groups with lifecycle guards", async () => {
    const auth = createTestAuthService();
    await auth.ready();
    const admin = await loginAdmin(auth);
    const group = await auth.createGroup({
      name: "temporary-operators",
      displayName: "Temporary Operators"
    }, admin.user);
    const created = await auth.createUser({
      username: "temporary-user",
      password: "secret-pass-2026",
      groups: [group.group.groupId]
    }, admin.user);
    const login = await auth.login({ ...DEFAULT_LOGIN_TENANT,
      username: "temporary-user",
      password: "secret-pass-2026"
    }, {});

    await assert.rejects(
      () => auth.deleteUser(admin.user.userId, { expectedUpdatedAt: admin.user.updatedAt }, admin.user),
      (error) => error instanceof PlatformAuthError
        && error.status === 409
        && error.message === "cannot delete your own user"
    );
    await assert.rejects(
      () => auth.deleteGroup(group.group.groupId, { expectedUpdatedAt: group.group.updatedAt }, admin.user),
      (error) => error instanceof PlatformAuthError
        && error.status === 409
        && error.message === "group still has users"
    );

    const currentUser = await testAuthRepositories.get(auth)?.getUser(created.user.userId, DEFAULT_LOGIN_TENANT);
    assert.ok(currentUser);
    const deletedUser = await auth.deleteUser(created.user.userId, { expectedUpdatedAt: currentUser.updatedAt }, admin.user);
    assert.equal(deletedUser.userId, created.user.userId);
    assert.equal(deletedUser.revokedSessions, 1);
    const sessions = await auth.listSessions(admin.user, admin.session.sessionId);
    assert.equal(sessions.items.find((session) => session.sessionId === login.session.sessionId), undefined);

    const deletedGroup = await auth.deleteGroup(group.group.groupId, { expectedUpdatedAt: group.group.updatedAt }, admin.user);
    assert.equal(deletedGroup.groupId, group.group.groupId);
    assert.equal(deletedGroup.userCount, 0);
    const groups = await auth.listGroups(admin.user);
    assert.equal(groups.items.some((item) => item.groupId === group.group.groupId), false);
  });

  it("pages user and group administration directories with exact summaries", async () => {
    const auth = createTestAuthService();
    await auth.ready();
    const admin = await loginAdmin(auth);
    await auth.createUser({ username: "beta-user", email: "beta@example.com", password: "secret-pass-2026" }, admin.user);
    await auth.createUser({ username: "gamma-user", password: "secret-pass-2026" }, admin.user);
    await auth.createGroup({ name: "beta-group" }, admin.user);
    await auth.createGroup({ name: "gamma-group" }, admin.user);
    await auth.createGroup({ name: "omega-group" }, admin.user);

    const firstUsers = await auth.listUsers(admin.user, { limit: 2 });
    assert.equal(firstUsers.items.length, 2);
    assert.equal(firstUsers.page.nextCursor !== null, true);
    assert.equal(firstUsers.summary.total >= 3, true);
    assert.equal(firstUsers.summary.withEmail >= 1, true);
    const userCursor = firstUsers.page.nextCursor;
    assert.ok(userCursor);
    const secondUsers = await auth.listUsers(admin.user, {
      limit: 2,
      cursorUsername: userCursor.username,
      cursorUserId: userCursor.userId
    });
    assert.equal(secondUsers.items.some((user) => firstUsers.items.some((first) => first.userId === user.userId)), false);

    const firstGroups = await auth.listGroups(admin.user, { limit: 2 });
    assert.equal(firstGroups.items.length, 2);
    assert.equal(firstGroups.summary.total, 3);
    assert.equal(firstGroups.page.nextCursor !== null, true);
    const groupCursor = firstGroups.page.nextCursor;
    assert.ok(groupCursor);
    const secondGroups = await auth.listGroups(admin.user, {
      limit: 2,
      cursorName: groupCursor.name,
      cursorGroupId: groupCursor.groupId
    });
    assert.deepEqual(secondGroups.items.map((group) => group.name), ["omega-group"]);

    const firstPrincipals = await auth.listProjectPrincipals(admin.user, { limit: 2 });
    assert.equal(firstPrincipals.items.length, 2);
    assert.equal(firstPrincipals.total, 6);
    assert.ok(firstPrincipals.page.nextCursor);
    const resolvedAdmin = await auth.resolveProjectPrincipal(admin.user.userId, admin.user);
    assert.deepEqual(resolvedAdmin.groups, []);
    assert.equal(resolvedAdmin.permissions?.includes(PLATFORM_PERMISSION_PLATFORM_ADMIN), true);
    const secondPrincipals = await auth.listProjectPrincipals(admin.user, {
      limit: 2,
      cursor: firstPrincipals.page.nextCursor
    });
    assert.equal(
      secondPrincipals.items.some((principal) =>
        firstPrincipals.items.some((first) => first.principalId === principal.principalId)),
      false
    );
    const searchedGroups = await auth.listProjectPrincipals(admin.user, {
      limit: 10,
      principalType: "group",
      status: "active",
      search: "beta"
    });
    assert.equal(searchedGroups.total, 1);
    assert.deepEqual(searchedGroups.items.map((principal) => principal.displayName), ["beta-group"]);
    await assert.rejects(
      () => auth.listProjectPrincipals(admin.user, { cursor: "not-a-cursor" }),
      (error) => error instanceof PlatformAuthError && error.status === 400
    );
  });

  it("rolls back failed user disabling and records user or group deletion only after persistence", async () => {
    const repository = new FailingPrincipalRepository();
    const auth = createTestAuthService({ repository });
    await auth.ready();
    const admin = await loginAdmin(auth);
    const user = await auth.createUser({
      username: "principal-compensation-user",
      password: "secret-pass-2026"
    }, admin.user);
    const group = await auth.createGroup({
      name: "principal-compensation-group"
    }, admin.user);

    repository.failRevokeUserSessions = true;
    await assert.rejects(
      () => auth.updateUser(user.user.userId, {
        status: "disabled",
        expectedUpdatedAt: user.user.updatedAt
      }, admin.user),
      /simulated session revocation failure/
    );
    assert.equal((await repository.getUser(user.user.userId, DEFAULT_LOGIN_TENANT))?.status, "active");
    assert.equal((await repository.listEvents({ eventType: "auth.user_updated" }, DEFAULT_LOGIN_TENANT)).length, 0);

    repository.failRevokeUserSessions = false;
    repository.failDeleteUser = true;
    await assert.rejects(
      () => auth.deleteUser(user.user.userId, { expectedUpdatedAt: user.user.updatedAt }, admin.user),
      /simulated user delete failure/
    );
    assert.notEqual(await repository.getUser(user.user.userId, DEFAULT_LOGIN_TENANT), null);
    assert.equal((await repository.listEvents({ eventType: "auth.user_deleted" }, DEFAULT_LOGIN_TENANT)).length, 0);

    repository.failDeleteUser = false;
    await auth.deleteUser(user.user.userId, { expectedUpdatedAt: user.user.updatedAt }, admin.user);
    assert.equal(await repository.getUser(user.user.userId, DEFAULT_LOGIN_TENANT), null);
    assert.equal((await repository.listEvents({ eventType: "auth.user_deleted" }, DEFAULT_LOGIN_TENANT)).length, 1);

    repository.failDeleteGroup = true;
    await assert.rejects(
      () => auth.deleteGroup(group.group.groupId, { expectedUpdatedAt: group.group.updatedAt }, admin.user),
      /simulated group delete failure/
    );
    assert.notEqual(await repository.getGroup(group.group.groupId, DEFAULT_LOGIN_TENANT), null);
    assert.equal((await repository.listEvents({ eventType: "auth.group_deleted" }, DEFAULT_LOGIN_TENANT)).length, 0);

    repository.failDeleteGroup = false;
    await auth.deleteGroup(group.group.groupId, { expectedUpdatedAt: group.group.updatedAt }, admin.user);
    assert.equal(await repository.getGroup(group.group.groupId, DEFAULT_LOGIN_TENANT), null);
    assert.equal((await repository.listEvents({ eventType: "auth.group_deleted" }, DEFAULT_LOGIN_TENANT)).length, 1);
  });

  it("restores users, groups, and sessions when principal lifecycle audit writes fail", async () => {
    const repository = new FailingPrincipalRepository();
    const auth = createTestAuthService({ repository });
    await auth.ready();
    const admin = await loginAdmin(auth);

    repository.failEventType = "auth.user_created";
    await assert.rejects(
      () => auth.createUser({ username: "audit-user", password: "secret-pass-2026" }, admin.user),
      /simulated auth.user_created audit failure/
    );
    assert.equal(await repository.findUser("audit-user", DEFAULT_LOGIN_TENANT), null);

    repository.failEventType = null;
    const createdUser = await auth.createUser({
      username: "audit-user",
      displayName: "Audit User",
      password: "secret-pass-2026"
    }, admin.user);
    const login = await auth.login({ ...DEFAULT_LOGIN_TENANT, username: "audit-user", password: "secret-pass-2026" }, {});
    const sessionScope = {
      organizationId: login.session.organizationId,
      spaceId: login.session.spaceId
    };

    repository.failEventType = "auth.user_updated";
    const currentUser = await repository.getUser(createdUser.user.userId, DEFAULT_LOGIN_TENANT);
    assert.ok(currentUser);
    await assert.rejects(
      () => auth.updateUser(createdUser.user.userId, {
        displayName: "Changed User",
        expectedUpdatedAt: currentUser.updatedAt
      }, admin.user),
      /simulated auth.user_updated audit failure/
    );
    assert.equal((await repository.getUser(createdUser.user.userId, DEFAULT_LOGIN_TENANT))?.displayName, "Audit User");
    const restoredUser = await repository.getUser(createdUser.user.userId, DEFAULT_LOGIN_TENANT);
    assert.ok(restoredUser);
    await assert.rejects(
      () => auth.updateUser(createdUser.user.userId, {
        status: "disabled",
        expectedUpdatedAt: restoredUser.updatedAt
      }, admin.user),
      /simulated auth.user_updated audit failure/
    );
    assert.equal((await repository.getUser(createdUser.user.userId, DEFAULT_LOGIN_TENANT))?.status, "active");
    assert.equal((await repository.getSession(login.session.sessionId, sessionScope))?.revokedAt, undefined);

    repository.failEventType = "auth.user_deleted";
    const userBeforeDelete = await repository.getUser(createdUser.user.userId, DEFAULT_LOGIN_TENANT);
    assert.ok(userBeforeDelete);
    await assert.rejects(
      () => auth.deleteUser(createdUser.user.userId, { expectedUpdatedAt: userBeforeDelete.updatedAt }, admin.user),
      /simulated auth.user_deleted audit failure/
    );
    assert.notEqual(await repository.getUser(createdUser.user.userId, DEFAULT_LOGIN_TENANT), null);
    assert.equal((await repository.getSession(login.session.sessionId, sessionScope))?.revokedAt, undefined);

    repository.failEventType = "auth.group_created";
    await assert.rejects(
      () => auth.createGroup({ name: "audit-group" }, admin.user),
      /simulated auth.group_created audit failure/
    );
    assert.equal(await repository.getGroup("audit-group", DEFAULT_LOGIN_TENANT), null);

    repository.failEventType = null;
    const createdGroup = await auth.createGroup({ name: "audit-group", displayName: "Audit Group" }, admin.user);
    repository.failEventType = "auth.group_updated";
    await assert.rejects(
      () => auth.updateGroup(createdGroup.group.groupId, {
        displayName: "Changed Group",
        expectedUpdatedAt: createdGroup.group.updatedAt
      }, admin.user),
      /simulated auth.group_updated audit failure/
    );
    assert.equal((await repository.getGroup(createdGroup.group.groupId, DEFAULT_LOGIN_TENANT))?.displayName, "Audit Group");

    repository.failEventType = "auth.group_deleted";
    await assert.rejects(
      () => auth.deleteGroup(createdGroup.group.groupId, { expectedUpdatedAt: createdGroup.group.updatedAt }, admin.user),
      /simulated auth.group_deleted audit failure/
    );
    assert.notEqual(await repository.getGroup(createdGroup.group.groupId, DEFAULT_LOGIN_TENANT), null);
  });

  it("lists sessions by actor scope and lets users revoke their own sessions", async () => {
    const auth = createTestAuthService();
    await auth.ready();
    const admin = await loginAdmin(auth);
    await auth.createUser({
      username: "operator-user",
      password: "secret-pass-2026"
    }, admin.user);
    const firstLogin = await auth.login({ ...DEFAULT_LOGIN_TENANT,
      username: "operator-user",
      password: "secret-pass-2026"
    }, {});
    const secondLogin = await auth.login({ ...DEFAULT_LOGIN_TENANT,
      username: "operator-user",
      password: "secret-pass-2026"
    }, {});

    const userSessions = await auth.listOwnSessions(firstLogin.user, firstLogin.session.sessionId);
    assert.equal(userSessions.items.length, 2);
    assert.equal(userSessions.items.every((session) => session.userId === firstLogin.user.userId), true);
    assert.equal(userSessions.items.some((session) => session.current), true);
    assert.deepEqual(userSessions.summary, { active: 2, inactive: 0, total: 2 });

    const firstPage = await auth.listOwnSessions(firstLogin.user, firstLogin.session.sessionId, { limit: 1 });
    assert.equal(firstPage.items.length, 1);
    assert.equal(firstPage.page.nextCursor !== null, true);
    assert.ok(firstPage.page.nextCursor);
    const secondPage = await auth.listOwnSessions(firstLogin.user, firstLogin.session.sessionId, {
      limit: 1,
      cursorIssuedAt: firstPage.page.nextCursor.issuedAt,
      cursorSessionId: firstPage.page.nextCursor.sessionId
    });
    assert.equal(secondPage.items.length, 1);
    assert.notEqual(secondPage.items[0]?.sessionId, firstPage.items[0]?.sessionId);
    assert.deepEqual(secondPage.summary, { active: 2, inactive: 0, total: 2 });

    await assert.rejects(
      () => auth.listSessions(firstLogin.user, firstLogin.session.sessionId),
      (error) => error instanceof PlatformAuthError
        && error.status === 403
        && error.message === "auth session management permission is required"
    );
    await assert.rejects(
      () => auth.revokeSession(secondLogin.session.sessionId, firstLogin.user, firstLogin.session.sessionId),
      (error) => error instanceof PlatformAuthError
        && error.status === 403
        && error.message === "auth session management permission is required"
    );

    const adminSessions = await auth.listSessions(admin.user, admin.session.sessionId);
    assert.equal(adminSessions.items.length >= 3, true);

    const revoked = await auth.revokeOwnSession(secondLogin.session.sessionId, firstLogin.user, firstLogin.session.sessionId);
    assert.equal(revoked.session.active, false);
    assert.equal(revoked.session.revokedReason, "user_revoked");

    const refreshed = await auth.listOwnSessions(firstLogin.user, firstLogin.session.sessionId);
    assert.deepEqual(refreshed.summary, { active: 1, inactive: 1, total: 2 });
    const revokedAgain = refreshed.items.find((session) => session.sessionId === secondLogin.session.sessionId);
    assert.equal(revokedAgain?.active, false);
  });

  it("revokes every other personal session while preserving the current session", async () => {
    const auth = createTestAuthService();
    await auth.ready();
    const admin = await loginAdmin(auth);
    const secondLogin = await loginAdmin(auth);
    const thirdLogin = await loginAdmin(auth);

    const result = await auth.revokeOtherOwnSessions(admin.user, admin.session.sessionId);
    assert.equal(result.revokedSessions, 2);
    const sessions = await auth.listOwnSessions(admin.user, admin.session.sessionId);
    assert.equal(sessions.items.find((session) => session.sessionId === admin.session.sessionId)?.active, true);
    assert.equal(sessions.items.find((session) => session.sessionId === secondLogin.session.sessionId)?.active, false);
    assert.equal(sessions.items.find((session) => session.sessionId === thirdLogin.session.sessionId)?.active, false);
    assert.deepEqual(sessions.summary, { active: 1, inactive: 2, total: 3 });
  });

  it("restores other personal sessions when bulk sign-out audit persistence fails", async () => {
    const repository = new FailingSessionAuditRepository();
    const auth = createTestAuthService({ repository });
    await auth.ready();
    const admin = await loginAdmin(auth);
    const secondLogin = await loginAdmin(auth);
    repository.failEventType = "auth.other_sessions_revoked";

    await assert.rejects(
      () => auth.revokeOtherOwnSessions(admin.user, admin.session.sessionId),
      /simulated auth.other_sessions_revoked audit failure/
    );
    const sessions = await auth.listOwnSessions(admin.user, admin.session.sessionId);
    assert.equal(sessions.items.find((session) => session.sessionId === admin.session.sessionId)?.active, true);
    assert.equal(sessions.items.find((session) => session.sessionId === secondLogin.session.sessionId)?.active, true);
    assert.deepEqual(sessions.summary, { active: 2, inactive: 0, total: 2 });
  });

  it("compensates failed login, session revocation, and logout audit writes", async () => {
    const repository = new FailingSessionAuditRepository();
    const auth = createTestAuthService({ repository });
    await auth.ready();
    const admin = await loginAdmin(auth);
    const adminScope = {
      organizationId: admin.session.organizationId,
      spaceId: admin.session.spaceId
    };
    const storedAdmin = await repository.findUser("admin", adminScope);
    assert.ok(storedAdmin);
    const baselineLastLoginAt = "2026-01-01T00:00:00.000Z";
    await repository.updateUser({
      ...storedAdmin,
      lastLoginAt: baselineLastLoginAt,
      updatedAt: baselineLastLoginAt
    });
    const baselineSessions = await repository.listSessions(admin.user.userId, adminScope);

    repository.failEventType = "auth.login";
    await assert.rejects(
      () => auth.login({ ...DEFAULT_LOGIN_TENANT, usernameOrEmail: "admin", password: "admin-password-2026" }, {}),
      /simulated auth.login audit failure/
    );
    assert.equal((await repository.listSessions(admin.user.userId, adminScope)).length, baselineSessions.length);
    assert.equal((await repository.getUser(admin.user.userId, adminScope))?.lastLoginAt, baselineLastLoginAt);

    repository.failEventType = null;
    const secondLogin = await auth.login({ ...DEFAULT_LOGIN_TENANT,
      usernameOrEmail: "admin",
      password: "admin-password-2026"
    }, {});
    repository.failEventType = "auth.session_revoked";
    await assert.rejects(
      () => auth.revokeOwnSession(secondLogin.session.sessionId, secondLogin.user, secondLogin.session.sessionId),
      /simulated auth.session_revoked audit failure/
    );
    assert.equal((await repository.getSession(secondLogin.session.sessionId, adminScope))?.revokedAt, undefined);
    assert.equal((await repository.listEvents({ eventType: "auth.session_revoked" }, DEFAULT_LOGIN_TENANT)).length, 0);

    repository.failEventType = "auth.logout";
    await assert.rejects(
      () => auth.logout(requestWithSession(secondLogin.token)),
      /simulated auth.logout audit failure/
    );
    assert.equal((await repository.getSession(secondLogin.session.sessionId, adminScope))?.revokedAt, undefined);
    assert.equal((await repository.listEvents({ eventType: "auth.logout" }, DEFAULT_LOGIN_TENANT)).length, 0);
  });

  it("keeps account-center session access self-scoped for administrators", async () => {
    const auth = createTestAuthService();
    await auth.ready();
    const admin = await loginAdmin(auth);
    await auth.createUser({
      username: "account-center-other-user",
      password: "secret-pass-2026"
    }, admin.user);
    const otherLogin = await auth.login({ ...DEFAULT_LOGIN_TENANT,
      username: "account-center-other-user",
      password: "secret-pass-2026"
    }, {});

    const ownSessions = await auth.listOwnSessions(admin.user, admin.session.sessionId);
    assert.equal(ownSessions.items.length >= 1, true);
    assert.equal(ownSessions.items.every((session) => session.userId === admin.user.userId), true);
    assert.equal(
      ownSessions.items.some((session) => session.sessionId === otherLogin.session.sessionId),
      false
    );

    await assert.rejects(
      () => auth.revokeOwnSession(otherLogin.session.sessionId, admin.user, admin.session.sessionId),
      (error) => error instanceof PlatformAuthError
        && error.status === 403
        && error.message === "cannot revoke another user's session"
    );

    const managedSessions = await auth.listSessions(admin.user, admin.session.sessionId);
    assert.equal(
      managedSessions.items.find((session) => session.sessionId === otherLogin.session.sessionId)?.active,
      true
    );
  });

  it("returns exact session totals and stable cursor pages for administrators", async () => {
    const auth = createTestAuthService();
    await auth.ready();
    const admin = await loginAdmin(auth);
    await auth.createUser({
      username: "paged-session-user",
      password: "secret-pass-2026"
    }, admin.user);
    await auth.login({ ...DEFAULT_LOGIN_TENANT, username: "paged-session-user", password: "secret-pass-2026" }, {});
    await auth.login({ ...DEFAULT_LOGIN_TENANT, username: "paged-session-user", password: "secret-pass-2026" }, {});

    const firstPage = await auth.listSessions(admin.user, admin.session.sessionId, {
      limit: 1,
      status: "all"
    });
    assert.deepEqual(firstPage.summary, { active: 3, inactive: 0, total: 3 });
    assert.equal(firstPage.items.length, 1);
    assert.equal(firstPage.page.nextCursor !== null, true);
    assert.ok(firstPage.page.nextCursor);

    const secondPage = await auth.listSessions(admin.user, admin.session.sessionId, {
      limit: 1,
      status: "all",
      cursorIssuedAt: firstPage.page.nextCursor.issuedAt,
      cursorSessionId: firstPage.page.nextCursor.sessionId
    });
    assert.equal(secondPage.items.length, 1);
    assert.notEqual(secondPage.items[0]?.sessionId, firstPage.items[0]?.sessionId);
    assert.deepEqual(secondPage.summary, firstPage.summary);
  });

  it("revokes other user sessions on password change and all sessions when a user is disabled", async () => {
    const auth = createTestAuthService();
    await auth.ready();
    const admin = await loginAdmin(auth);
    const created = await auth.createUser({
      username: "session-user",
      password: "secret-pass-2026"
    }, admin.user);
    const firstLogin = await auth.login({ ...DEFAULT_LOGIN_TENANT,
      username: "session-user",
      password: "secret-pass-2026"
    }, {});
    const secondLogin = await auth.login({ ...DEFAULT_LOGIN_TENANT,
      username: "session-user",
      password: "secret-pass-2026"
    }, {});

    await auth.changePassword(requestWithSession(firstLogin.token), {
      currentPassword: "secret-pass-2026",
      newPassword: "next-secret-2026"
    });

    let sessions = await auth.listOwnSessions(firstLogin.user, firstLogin.session.sessionId);
    assert.equal(sessions.items.find((session) => session.sessionId === firstLogin.session.sessionId)?.active, true);
    const revokedByPassword = sessions.items.find((session) => session.sessionId === secondLogin.session.sessionId);
    assert.equal(revokedByPassword?.active, false);
    assert.equal(revokedByPassword?.revokedReason, "password_changed");

    const thirdLogin = await auth.login({ ...DEFAULT_LOGIN_TENANT,
      username: "session-user",
      password: "next-secret-2026"
    }, {});
    const currentUser = await testAuthRepositories.get(auth)?.getUser(created.user.userId, DEFAULT_LOGIN_TENANT);
    assert.ok(currentUser);
    await auth.updateUser(created.user.userId, {
      status: "disabled",
      expectedUpdatedAt: currentUser.updatedAt
    }, admin.user);

    sessions = await auth.listSessions(admin.user, admin.session.sessionId);
    const disabledUserSession = sessions.items.find((session) => session.sessionId === thirdLogin.session.sessionId);
    assert.equal(disabledUserSession?.active, false);
    assert.equal(disabledUserSession?.revokedReason, "user_disabled");
  });

  it("lets managers reset another user's password and revokes that user's sessions", async () => {
    const auth = createTestAuthService();
    await auth.ready();
    const admin = await loginAdmin(auth);
    const created = await auth.createUser({
      username: "reset-user",
      password: "secret-pass-2026"
    }, admin.user);
    const firstLogin = await auth.login({ ...DEFAULT_LOGIN_TENANT,
      username: "reset-user",
      password: "secret-pass-2026"
    }, {});
    const secondLogin = await auth.login({ ...DEFAULT_LOGIN_TENANT,
      username: "reset-user",
      password: "secret-pass-2026"
    }, {});

    const userBeforeReset = await testAuthRepositories.get(auth)?.getUser(created.user.userId, DEFAULT_LOGIN_TENANT);
    assert.ok(userBeforeReset);
    const reset = await auth.resetUserPassword(created.user.userId, {
      expectedUpdatedAt: userBeforeReset.updatedAt,
      newPassword: "next-secret-2026"
    }, admin.user);

    assert.equal(reset.user.userId, created.user.userId);
    assert.equal(reset.revokedSessions, 2);

    const sessions = await auth.listSessions(admin.user, admin.session.sessionId);
    for (const sessionId of [firstLogin.session.sessionId, secondLogin.session.sessionId]) {
      const revoked = sessions.items.find((session) => session.sessionId === sessionId);
      assert.equal(revoked?.active, false);
      assert.equal(revoked?.revokedReason, "password_reset");
    }

    await assert.rejects(
      () => auth.login({ ...DEFAULT_LOGIN_TENANT,
        username: "reset-user",
        password: "secret-pass-2026"
      }, {}),
      (error) => error instanceof PlatformAuthError
        && error.status === 401
        && error.message === "invalid username or password"
    );

    const freshLogin = await auth.login({ ...DEFAULT_LOGIN_TENANT,
      username: "reset-user",
      password: "next-secret-2026"
    }, {});
    assert.equal(freshLogin.user.userId, created.user.userId);

    await assert.rejects(
      () => auth.resetUserPassword(admin.user.userId, {
        expectedUpdatedAt: admin.user.updatedAt,
        newPassword: "next-secret-2026"
      }, admin.user),
      (error) => error instanceof PlatformAuthError
        && error.status === 409
        && error.message === "use change-password for your own account"
    );
  });

  it("restores prior password credentials when session revocation fails", async () => {
    const repository = new FailingPrincipalRepository();
    const auth = createTestAuthService({ repository });
    await auth.ready();
    const admin = await loginAdmin(auth);
    const created = await auth.createUser({
      username: "password-compensation-user",
      password: "original-password-2026"
    }, admin.user);
    const login = await auth.login({ ...DEFAULT_LOGIN_TENANT,
      username: "password-compensation-user",
      password: "original-password-2026"
    }, {});
    const original = await repository.getUser(created.user.userId, DEFAULT_LOGIN_TENANT);

    repository.failRevokeUserSessions = true;
    await assert.rejects(
      () => auth.changePassword(requestWithSession(login.token), {
        currentPassword: "original-password-2026",
        newPassword: "changed-password-2026"
      }),
      /simulated session revocation failure/
    );
    assert.equal((await repository.getUser(created.user.userId, DEFAULT_LOGIN_TENANT))?.passwordHash, original?.passwordHash);
    assert.equal((await repository.listEvents({
      eventType: "auth.password_changed",
      userId: created.user.userId
    }, DEFAULT_LOGIN_TENANT)).length, 0);

    await assert.rejects(
      () => auth.resetUserPassword(created.user.userId, {
        expectedUpdatedAt: original!.updatedAt,
        newPassword: "manager-reset-password-2026"
      }, admin.user),
      /simulated session revocation failure/
    );
    assert.equal((await repository.getUser(created.user.userId, DEFAULT_LOGIN_TENANT))?.passwordHash, original?.passwordHash);
    assert.equal((await repository.listEvents({
      eventType: "auth.password_reset",
      userId: created.user.userId
    }, DEFAULT_LOGIN_TENANT)).length, 0);

  });

  it("keeps password credentials and sessions unchanged when password audit persistence fails", async () => {
    const repository = new FailingPrincipalRepository();
    const auth = createTestAuthService({ repository });
    await auth.ready();
    const admin = await loginAdmin(auth);
    const created = await auth.createUser({
      username: "password-audit-atomic-user",
      password: "password-audit-original-2026"
    }, admin.user);
    const firstLogin = await auth.login({ ...DEFAULT_LOGIN_TENANT,
      username: "password-audit-atomic-user",
      password: "password-audit-original-2026"
    }, {});
    const secondLogin = await auth.login({ ...DEFAULT_LOGIN_TENANT,
      username: "password-audit-atomic-user",
      password: "password-audit-original-2026"
    }, {});
    const original = await repository.getUser(created.user.userId, DEFAULT_LOGIN_TENANT);

    repository.failEventType = "auth.password_changed";
    await assert.rejects(
      () => auth.changePassword(requestWithSession(firstLogin.token), {
        currentPassword: "password-audit-original-2026",
        newPassword: "password-audit-changed-2026"
      }),
      /simulated auth\.password_changed audit failure/
    );
    assert.equal((await repository.getUser(created.user.userId, DEFAULT_LOGIN_TENANT))?.passwordHash, original?.passwordHash);
    assert.equal((await auth.currentSession(requestWithSession(secondLogin.token))).authenticated, true);

    repository.failEventType = "auth.password_reset";
    const userBeforeAdminReset = await repository.getUser(created.user.userId, DEFAULT_LOGIN_TENANT);
    assert.ok(userBeforeAdminReset);
    await assert.rejects(
      () => auth.resetUserPassword(created.user.userId, {
        expectedUpdatedAt: userBeforeAdminReset.updatedAt,
        newPassword: "password-audit-reset-2026"
      }, admin.user),
      /simulated auth\.password_reset audit failure/
    );
    assert.equal((await repository.getUser(created.user.userId, DEFAULT_LOGIN_TENANT))?.passwordHash, original?.passwordHash);
    assert.equal((await auth.currentSession(requestWithSession(firstLogin.token))).authenticated, true);
    assert.equal((await auth.currentSession(requestWithSession(secondLogin.token))).authenticated, true);
  });

  it("lists recent audit events for audit readers only", async () => {
    const auth = createTestAuthService();
    await auth.ready();
    const admin = await loginAdmin(auth);
    const created = await auth.createUser({
      username: "audit-user",
      password: "secret-pass-2026"
    }, admin.user);
    await auth.updateUser(created.user.userId, {
      displayName: "Audit User",
      expectedUpdatedAt: created.user.updatedAt
    }, admin.user);

    const events = await auth.listEvents(admin.user, { limit: 1 });
    assert.equal(events.ok, true);
    assert.equal(events.page.limit, 1);
    assert.equal(events.page.nextCursor !== null, true);
    assert.ok(events.page.nextCursor);
    assert.equal(events.summary.total >= 3, true);
    assert.equal((events.summary.byEventType["auth.user_created"] ?? 0) >= 1, true);
    assert.equal((events.summary.byEventType["auth.user_updated"] ?? 0) >= 1, true);
    const nextEvents = await auth.listEvents(admin.user, {
      limit: 1,
      cursorCreatedAt: events.page.nextCursor!.createdAt,
      cursorEventId: events.page.nextCursor!.eventId
    });
    assert.equal(nextEvents.items.length, 1);
    assert.notEqual(nextEvents.items[0]?.eventId, events.items[0]?.eventId);

    const userEvents = await auth.listEvents(admin.user, { userId: created.user.userId, limit: 1 });
    assert.equal(userEvents.items.every((event) => event.userId === created.user.userId), true);
    assert.equal(userEvents.items.length, 1);
    assert.equal(userEvents.summary.total, 2);
    assert.equal(userEvents.page.nextCursor !== null, true);

    await assert.rejects(
      () => auth.listEvents(created.user, { limit: 1 }),
      (error) => error instanceof PlatformAuthError
        && error.status === 403
        && error.message === "auth audit permission is required"
    );
  });

  it("scopes identity management directories to the actor organization", async () => {
    const repository = new MemoryPlatformAuthRepository();
    const auth = createTestAuthService({ repository });
    await auth.ready();

    const acmeAdmin = await createStoredPlatformAuthUser({
      username: "acme-admin",
      password: "secret-pass-2026",
      permissions: [
        PLATFORM_PERMISSION_AUTH_USERS_MANAGE,
        PLATFORM_PERMISSION_AUTH_IDENTITY_SOURCES_MANAGE
      ]
    }, { admin: false });
    acmeAdmin.organizationId = "org-acme";
    acmeAdmin.defaultSpaceId = "space-acme";
    await repository.createUser(acmeAdmin);
    const acmeGroup = createStoredPlatformAuthGroup({
      name: "acme-auth-managers",
      permissions: [PLATFORM_PERMISSION_AUTH_USERS_MANAGE]
    }, { actor: acmeAdmin });
    await repository.createGroup(acmeGroup);

    const otherUser = await createStoredPlatformAuthUser({
      username: "other-user",
      password: "secret-pass-2026"
    }, { admin: false });
    otherUser.organizationId = "org-other";
    otherUser.defaultSpaceId = "space-other";
    await repository.createUser(otherUser);
    const otherGroup = createStoredPlatformAuthGroup({
      name: "other-auth-managers"
    }, {
      actor: {
        ...otherUser,
        roles: [],
        groups: [],
        permissions: [],
        organizationId: "org-other",
        defaultSpaceId: "space-other"
      }
    });
    await repository.createGroup(otherGroup);
    const otherSource = createStoredPlatformAuthIdentitySource({
      name: "other-oidc",
      displayName: "Other OIDC",
      type: "oidc",
      emailDomains: ["other.example.com"],
      issuer: "https://login.other.example.com"
    }, { actor: otherUser });
    await repository.createIdentitySource(otherSource);

    const listedUsers = await auth.listUsers(acmeAdmin);
    assert.deepEqual(listedUsers.items.map((user) => user.username), ["acme-admin"]);

    const listedGroups = await auth.listGroups(acmeAdmin);
    assert.deepEqual(listedGroups.items.map((group) => group.name), ["acme-auth-managers"]);

    const principals = await auth.listProjectPrincipals(acmeAdmin);
    assert.equal(principals.items.some((principal) => principal.principalId === acmeAdmin.userId), true);
    assert.equal(principals.items.some((principal) => principal.principalId === otherUser.userId), false);

    const sources = await auth.listIdentitySources(acmeAdmin);
    const internal = sources.items.find((source) => source.realmId === DEFAULT_PLATFORM_AUTH_REALM_ID);
    assert.equal(internal?.userCount, 1);
    assert.equal(internal?.groupCount, 1);
    assert.equal(sources.items.some((source) => source.sourceId === otherSource.sourceId), false);

    await assert.rejects(
      () => auth.updateIdentitySource(otherSource.sourceId, { expectedUpdatedAt: otherSource.updatedAt, displayName: "Leaked OIDC" }, acmeAdmin),
      (error) => error instanceof PlatformAuthError
        && error.status === 404
        && error.message === "identity source not found"
    );

    await assert.rejects(
      () => auth.resolveProjectPrincipal(otherUser.userId, acmeAdmin),
      (error) => error instanceof PlatformAuthError
        && error.status === 404
        && error.message === "project principal not found"
    );

    const created = await auth.createUser({
      username: "acme-created",
      password: "secret-pass-2026"
    }, acmeAdmin);
    assert.equal(created.user.organizationId, "org-acme");
    assert.equal(created.user.defaultSpaceId, "space-acme");

    await assert.rejects(
      () => auth.login({ ...DEFAULT_LOGIN_TENANT,
        username: "acme-created",
        password: "secret-pass-2026"
      }, {}),
      (error) => error instanceof PlatformAuthError
        && error.status === 401
        && error.message === "invalid username or password"
    );

    const acmeLogin = await auth.login({
      username: "acme-created",
      password: "secret-pass-2026",
      organizationId: "org-acme",
      spaceId: "space-acme"
    }, {});
    assert.equal(acmeLogin.user.organizationId, "org-acme");
    assert.equal(acmeLogin.user.defaultSpaceId, "space-acme");

    const createdGroup = await auth.createGroup({
      name: "acme-created-group"
    }, acmeAdmin);
    assert.equal(createdGroup.group.organizationId, "org-acme");
    assert.equal(createdGroup.group.defaultSpaceId, "space-acme");

    const platformAdmin = await loginAdmin(auth);
    assert.equal(platformAdmin.user.organizationId, "platform");
    assert.equal(platformAdmin.user.defaultSpaceId, DEFAULT_PLATFORM_SPACE_ID);
  });

  it("keeps local account identifiers organization-scoped and space-independent", async () => {
    const repository = new MemoryPlatformAuthRepository();
    const auth = createTestAuthService({ repository });
    await auth.ready();
    const admin = await loginAdmin(auth);

    await auth.createUser({
      username: "global-local-user",
      email: "global-local@example.com",
      password: "secret-pass-2026"
    }, admin.user);

    const acmeAdmin = await createStoredPlatformAuthUser({
      username: "acme-unique-admin",
      password: "secret-pass-2026",
      permissions: [PLATFORM_PERMISSION_AUTH_USERS_MANAGE]
    }, { admin: false });
    acmeAdmin.organizationId = "org-acme";
    acmeAdmin.defaultSpaceId = "space-acme";
    await repository.createUser(acmeAdmin);

    const acmeUser = await auth.createUser({
      username: "global-local-user",
      email: "global-local@example.com",
      password: "acme-secret-pass-2026"
    }, acmeAdmin);
    assert.equal(acmeUser.user.organizationId, "org-acme");
    assert.notEqual(
      (await repository.findUser("global-local-user", DEFAULT_LOGIN_TENANT))?.userId,
      (await repository.findUser("global-local-user", { organizationId: "org-acme", spaceId: "space-acme" }))?.userId
    );
    assert.equal((await auth.login({
      ...DEFAULT_LOGIN_TENANT,
      usernameOrEmail: "global-local-user",
      password: "secret-pass-2026"
    }, {})).user.organizationId, DEFAULT_LOGIN_TENANT.organizationId);
    assert.equal((await auth.login({
      organizationId: "org-acme",
      spaceId: "space-acme",
      usernameOrEmail: "global-local-user",
      password: "acme-secret-pass-2026"
    }, {})).user.organizationId, "org-acme");
    await assert.rejects(
      () => auth.login({
        organizationId: "org-acme",
        spaceId: "space-acme",
        usernameOrEmail: "global-local-user",
        password: "secret-pass-2026"
      }, {}),
      (error) => error instanceof PlatformAuthError
        && error.status === 401
        && error.message === "invalid username or password"
    );

    const acmeSecondSpaceAdmin = await createStoredPlatformAuthUser({
      username: "acme-second-space-admin",
      password: "secret-pass-2026",
      permissions: [PLATFORM_PERMISSION_AUTH_USERS_MANAGE]
    }, { admin: false });
    acmeSecondSpaceAdmin.organizationId = "org-acme";
    acmeSecondSpaceAdmin.defaultSpaceId = "space-acme-2";
    await repository.createUser(acmeSecondSpaceAdmin);

    await assert.rejects(
      () => auth.createUser({
        username: "global-local-user",
        email: "other-local@example.com",
        password: "secret-pass-2026"
      }, acmeSecondSpaceAdmin),
      (error) => error instanceof PlatformAuthError
        && error.status === 409
        && error.message === "username already exists"
    );

    await assert.rejects(
      () => auth.createUser({
        username: "other-local-user",
        email: "global-local@example.com",
        password: "secret-pass-2026"
      }, acmeSecondSpaceAdmin),
      (error) => error instanceof PlatformAuthError
        && error.status === 409
        && error.message === "email already exists"
    );
  });

  it("issues device-bound native Bearer sessions and revokes the family on refresh replay", async () => {
    const auth = createTestAuthService();
    await auth.ready();
    await seedTestPlatformAdmin(auth);
    const native = await auth.login({
      ...DEFAULT_LOGIN_TENANT,
      username: "admin",
      password: "admin-password-2026"
    }, {
      credentialSource: "bearer",
      nativeDevice: {
        deviceId: "ios-device-001",
        deviceName: "Operations iPhone",
        platform: "ios",
        appId: "com.example.foundry",
        appVersion: "1.0.0"
      },
      userAgent: "FoundryMobile/1.0.0",
      ipAddress: "127.0.0.1"
    });

    assert.equal(native.session.credentialSource, "bearer");
    assert.equal(native.session.nativeDevice?.platform, "ios");
    assert.equal(native.expiresIn, 15 * 60);
    assert.ok(native.refreshToken);
    assert.ok(native.refreshExpiresAt);
    assert.equal((await auth.currentSession(requestWithBearer(native.token))).authenticated, true);

    const refreshed = await auth.refreshNativeSession({
      refreshToken: native.refreshToken!,
      deviceId: "ios-device-001"
    }, {
      credentialSource: "bearer",
      userAgent: "FoundryMobile/1.0.1",
      ipAddress: "127.0.0.2"
    });
    assert.notEqual(refreshed.token, native.token);
    assert.notEqual(refreshed.refreshToken, native.refreshToken);
    assert.equal((await auth.currentSession(requestWithBearer(native.token))).authenticated, false);
    assert.equal((await auth.currentSession(requestWithBearer(refreshed.token))).authenticated, true);

    await assert.rejects(
      () => auth.refreshNativeSession({
        refreshToken: native.refreshToken!,
        deviceId: "ios-device-001"
      }, { credentialSource: "bearer" }),
      (error) => error instanceof PlatformAuthError
        && error.status === 401
        && error.message === "invalid or expired native refresh token"
    );
    assert.equal((await auth.currentSession(requestWithBearer(refreshed.token))).authenticated, false);
  });
});

async function loginAdmin(auth: ReturnType<typeof createPlatformAuthService>) {
  await seedTestPlatformAdmin(auth);
  return auth.login({ ...DEFAULT_LOGIN_TENANT,
    username: "admin",
    password: "admin-password-2026"
  }, {});
}

function createTestAuthService(options: PlatformAuthServiceOptions = {}) {
  const repository = options.repository ?? new MemoryPlatformAuthRepository();
  const auth = createPlatformAuthService(appRoot, {}, createMemoryPlatformPersistence(), {
    objectSecurityReferenceUsage: async () => ({ total: 0, usages: [] }),
    ...options,
    repository
  });
  if (repository instanceof MemoryPlatformAuthRepository) {
    testAuthRepositories.set(auth, repository);
  }
  return auth;
}

function legacyPasswordHash(password: string): Promise<string> {
  return new Promise((resolve, reject) => {
    scryptCallback(password, "legacy-test-salt", 64, { N: 16384, r: 8, p: 1, maxmem: 32 * 1024 * 1024 }, (error, key) => {
      if (error) reject(error);
      else resolve(`scrypt_sha256_v1$legacy-test-salt$${key.toString("base64url")}`);
    });
  });
}

class FailingRegistrationRepository extends MemoryPlatformAuthRepository {
  failCreateSession = false;
  failEventType: string | null = null;

  override async createSession(session: PlatformAuthStoredSession): Promise<void> {
    if (this.failCreateSession) throw new Error("simulated session create failure");
    await super.createSession(session);
  }

  override async appendEvent(
    event: Parameters<MemoryPlatformAuthRepository["appendEvent"]>[0]
  ): Promise<void> {
    if (event.eventType === this.failEventType) {
      throw new Error(`simulated ${event.eventType} audit failure`);
    }
    await super.appendEvent(event);
  }
}

class FailingIdentitySourceRepository extends MemoryPlatformAuthRepository {
  failCreateIdentitySource = false;
  failUpdateIdentitySource = false;
  failDeleteIdentitySource = false;
  failEventType: string | null = null;

  override async createIdentitySource(source: PlatformAuthStoredIdentitySource): Promise<void> {
    if (this.failCreateIdentitySource) throw new Error("simulated identity source create failure");
    await super.createIdentitySource(source);
  }

  override async updateIdentitySource(source: PlatformAuthStoredIdentitySource): Promise<void> {
    if (this.failUpdateIdentitySource) throw new Error("simulated identity source update failure");
    await super.updateIdentitySource(source);
  }

  override async deleteIdentitySource(sourceId: string, scope: PlatformTenantScope = {}): Promise<void> {
    if (this.failDeleteIdentitySource) throw new Error("simulated identity source delete failure");
    await super.deleteIdentitySource(sourceId, scope);
  }

  override async appendEvent(
    event: Parameters<MemoryPlatformAuthRepository["appendEvent"]>[0]
  ): Promise<void> {
    if (event.eventType === this.failEventType) {
      throw new Error(`simulated ${event.eventType} audit failure`);
    }
    await super.appendEvent(event);
  }
}

class FailingServiceAccountRepository extends MemoryPlatformAuthRepository {
  failCreateServiceAccount = false;
  failUpdateServiceAccount = false;
  failDeleteUser = false;
  failEventType: string | null = null;

  override async createServiceAccount(account: PlatformAuthStoredServiceAccount): Promise<void> {
    if (this.failCreateServiceAccount) throw new Error("simulated service account create failure");
    await super.createServiceAccount(account);
  }

  override async updateServiceAccount(account: PlatformAuthStoredServiceAccount): Promise<void> {
    if (this.failUpdateServiceAccount) throw new Error("simulated service account update failure");
    await super.updateServiceAccount(account);
  }

  override async deleteUser(userId: string, scope: PlatformTenantScope = {}): Promise<void> {
    if (this.failDeleteUser) throw new Error("simulated backing user delete failure");
    await super.deleteUser(userId, scope);
  }

  override async appendEvent(
    event: Parameters<MemoryPlatformAuthRepository["appendEvent"]>[0]
  ): Promise<void> {
    if (event.eventType === this.failEventType) {
      throw new Error(`simulated ${event.eventType} audit failure`);
    }
    await super.appendEvent(event);
  }
}

class FailingPrincipalRepository extends MemoryPlatformAuthRepository {
  failRevokeUserSessions = false;
  failDeleteUser = false;
  failDeleteGroup = false;
  failEventType: string | null = null;

  override async revokeUserSessions(
    userId: string,
    reason: string,
    exceptSessionId?: string,
    scope: PlatformTenantScope = {}
  ): Promise<number> {
    if (this.failRevokeUserSessions) throw new Error("simulated session revocation failure");
    return super.revokeUserSessions(userId, reason, exceptSessionId, scope);
  }

  override async deleteUser(userId: string, scope: PlatformTenantScope = {}): Promise<void> {
    if (this.failDeleteUser) throw new Error("simulated user delete failure");
    await super.deleteUser(userId, scope);
  }

  override async deleteGroup(groupId: string, scope: PlatformTenantScope = {}): Promise<void> {
    if (this.failDeleteGroup) throw new Error("simulated group delete failure");
    await super.deleteGroup(groupId, scope);
  }

  override async appendEvent(
    event: Parameters<MemoryPlatformAuthRepository["appendEvent"]>[0]
  ): Promise<void> {
    if (event.eventType === this.failEventType) {
      throw new Error(`simulated ${event.eventType} audit failure`);
    }
    await super.appendEvent(event);
  }
}

class FailingPasskeyAuditRepository extends MemoryPlatformAuthRepository {
  failWebAuthnLoginEvent = false;
  failWebAuthnDeleteEvent = false;
  failWebAuthnRegistrationEvent = false;

  override async appendEvent(
    event: Parameters<MemoryPlatformAuthRepository["appendEvent"]>[0]
  ): Promise<void> {
    if (this.failWebAuthnLoginEvent && event.eventType === "auth.webauthn_login") {
      throw new Error("simulated passkey audit failure");
    }
    if (this.failWebAuthnDeleteEvent && event.eventType === "auth.webauthn_deleted") {
      throw new Error("simulated passkey deletion audit failure");
    }
    if (this.failWebAuthnRegistrationEvent && event.eventType === "auth.webauthn_registered") {
      throw new Error("simulated passkey registration audit failure");
    }
    await super.appendEvent(event);
  }
}

class FailingSessionAuditRepository extends MemoryPlatformAuthRepository {
  failEventType: string | null = null;

  override async appendEvent(
    event: Parameters<MemoryPlatformAuthRepository["appendEvent"]>[0]
  ): Promise<void> {
    if (event.eventType === this.failEventType) {
      throw new Error(`simulated ${event.eventType} audit failure`);
    }
    await super.appendEvent(event);
  }
}

class FakePlatformRateLimitService implements PlatformRateLimitService {
  private readonly counts = new Map<string, number>();

  get keys(): string[] {
    return [...this.counts.keys()];
  }

  async consume(key: string, options: { limit: number; windowSeconds: number }) {
    const count = (this.counts.get(key) ?? 0) + 1;
    this.counts.set(key, count);
    return {
      allowed: count <= options.limit,
      count,
      limit: options.limit,
      retryAfterSeconds: options.windowSeconds,
      windowSeconds: options.windowSeconds
    };
  }

  async reset(key: string): Promise<void> {
    this.counts.delete(key);
  }
}

class FailingPlatformRateLimitService implements PlatformRateLimitService {
  consumeCount = 0;

  async consume(): Promise<Awaited<ReturnType<PlatformRateLimitService["consume"]>>> {
    this.consumeCount += 1;
    throw new Error("redis unavailable");
  }

  async reset(): Promise<void> {
    throw new Error("redis unavailable");
  }
}

async function seedTestPlatformAdmin(auth: ReturnType<typeof createPlatformAuthService>) {
  const repository = testAuthRepositories.get(auth);
  if (!repository || await repository.findUser("admin", DEFAULT_LOGIN_TENANT)) return;
  await repository.createUser(await createStoredPlatformAuthUser({
    username: "admin",
    displayName: "Platform Admin",
    password: "admin-password-2026"
  }, { admin: true }));
}

function requestWithSession(token: string): IncomingMessage {
  return {
    headers: {
      cookie: `platform_session=${encodeURIComponent(token)}`,
      "user-agent": "node-test"
    },
    socket: {
      remoteAddress: "127.0.0.1"
    }
  } as unknown as IncomingMessage;
}

function requestWithBearer(token: string): IncomingMessage {
  return {
    headers: {
      authorization: `Bearer ${token}`,
      "user-agent": "node-test"
    },
    socket: {
      remoteAddress: "127.0.0.1"
    }
  } as unknown as IncomingMessage;
}

function signedOidcToken(
  privateKey: KeyObject,
  claims: Record<string, unknown>,
  kid: string
): string {
  const header = base64UrlJson({ alg: "RS256", typ: "JWT", kid });
  const payload = base64UrlJson({
    exp: Math.floor(Date.now() / 1000) + 600,
    iat: Math.floor(Date.now() / 1000),
    ...claims
  });
  const data = `${header}.${payload}`;
  const signer = createSign("RSA-SHA256");
  signer.update(data);
  signer.end();
  return `${data}.${signer.sign(privateKey).toString("base64url")}`;
}

function base64UrlJson(value: Record<string, unknown>): string {
  return Buffer.from(JSON.stringify(value), "utf8").toString("base64url");
}

function jsonResponse(value: unknown, status = 200): Response {
  return new Response(JSON.stringify(value), {
    status,
    headers: {
      "content-type": "application/json"
    }
  });
}
