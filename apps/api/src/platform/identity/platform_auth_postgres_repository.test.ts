import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { PostgresPlatformAuthRepository } from "./platform_auth_postgres_repository.js";
import { mapPostgresPlatformAuthSession } from "./platform_auth_postgres_native_sessions.js";
import { createPlatformAuthRepository } from "./platform_auth_repository.js";
import {
  platformAuthAuthorizationModel,
  type PlatformAuthStoredApiKey,
  type PlatformAuthStoredGroup,
  type PlatformAuthStoredIdentitySource,
  type PlatformAuthStoredSession,
  type PlatformAuthStoredServiceAccount,
  type PlatformAuthStoredUser
} from "./platform_auth_model.js";

test("auth schema keeps local identifiers unique within an organization, not a space", () => {
  const schema = readFileSync(
    new URL("../../../schema/baseline/20_base_database_product_domains.sql", import.meta.url),
    "utf8"
  );

  assert.match(schema, /unique\s*\(organization_id,\s*username_normalized\)/i);
  assert.match(schema, /unique\s*\(organization_id,\s*email_normalized\)/i);
  assert.doesNotMatch(schema, /unique\s*\(organization_id,\s*default_space_id,\s*(?:username|email)_normalized\)/i);
});

test("createPlatformAuthRepository requires configured PostgreSQL", () => {
  const previousFoundry = process.env.FOUNDRY_DATABASE_URL;
  const previousDatabase = process.env.DATABASE_URL;
  delete process.env.FOUNDRY_DATABASE_URL;
  delete process.env.DATABASE_URL;
  try {
    assert.throws(
      () => createPlatformAuthRepository("D:\\foundry_platform"),
      /FOUNDRY_DATABASE_URL or DATABASE_URL is required/
    );
  } finally {
    restoreEnv("FOUNDRY_DATABASE_URL", previousFoundry);
    restoreEnv("DATABASE_URL", previousDatabase);
  }
});

test("PostgresPlatformAuthRepository readiness is read-only", async () => {
  const { repository, calls } = fakeRepository();

  await repository.ready();

  assert.deepEqual(calls, [{ sql: "select 1", params: undefined }]);
});

test("PostgresPlatformAuthRepository sets tenant context before scoped user reads", async () => {
  const { repository, calls } = fakeRepository();

  const user = await repository.findUser("Ada", {
    organizationId: "org-acme",
    spaceId: "space-lab"
  });

  assert.equal(user, null);
  assert.match(calls[0]?.sql, /set_config\('foundry\.organization_id'/);
  assert.deepEqual(calls[0]?.params, ["org-acme", "space-lab", ""]);
  assert.match(calls[1]?.sql, /from platform_auth_users/);
  assert.match(calls[1]?.sql, /organization_id = \$1/);
  assert.match(calls[1]?.sql, /users\.default_space_id = \$2/);
  assert.match(calls[1]?.sql, /users\.username_normalized = \$3 or users\.email_normalized = \$3/);
  assert.match(calls[1]?.sql, /from platform_auth_user_group_memberships membership/);
  assert.deepEqual(calls[1]?.params, ["org-acme", "space-lab", "ada"]);
});

test("PostgresPlatformAuthRepository scopes user directory reads explicitly", async () => {
  const { repository, calls } = fakeRepository();

  await repository.listUsers({
    organizationId: "org-acme",
    spaceId: "space-lab"
  });

  assert.match(calls[1]?.sql, /from platform_auth_users/);
  assert.match(calls[1]?.sql, /where users\.organization_id = \$1/);
  assert.match(calls[1]?.sql, /order by users\.username asc, users\.user_id asc/);
  assert.deepEqual(calls[1]?.params, ["org-acme"]);
});

test("PostgresPlatformAuthRepository bounds user directory pages with a stable tuple cursor", async () => {
  const { repository, calls } = fakeRepository();
  const scope = { organizationId: "org-acme", spaceId: "space-lab" };

  await repository.listUserDirectory(scope, {
    cursorUsername: "ada",
    cursorUserId: "user-ada",
    limit: 101
  });
  await repository.countUsersByStatus(scope);

  const directoryCall = findSqlCall(calls, /\(users\.username, users\.user_id\) > \(\$2, \$3\)/);
  const countCall = findSqlCall(calls, /count\(\*\) filter \(where status = 'active'\)::int as active/);
  assert.match(directoryCall.sql, /order by users\.username asc, users\.user_id asc/);
  assert.match(directoryCall.sql, /limit \$4/);
  assert.deepEqual(directoryCall.params, ["org-acme", "ada", "user-ada", 101]);
  assert.match(countCall.sql, /with_external_identity/);
});

test("PostgresPlatformAuthRepository scopes user batch reads by ids", async () => {
  const { repository, calls } = fakeRepository();

  await repository.listUsersByIds(["user-1", "user-2", "user-1"], {
    organizationId: "org-acme",
    spaceId: "space-lab"
  });

  assert.match(calls[1]?.sql, /from platform_auth_users/);
  assert.match(calls[1]?.sql, /where users\.organization_id = \$1 and users\.user_id = any\(\$2::text\[\]\)/);
  assert.doesNotMatch(calls[1]?.sql, /\n\s*order by users\./i);
  assert.deepEqual(calls[1]?.params, ["org-acme", ["user-1", "user-2"]]);
});

test("PostgresPlatformAuthRepository scopes auth management counts explicitly", async () => {
  const { repository, calls } = fakeRepository();
  const scope = {
    organizationId: "org-acme",
    spaceId: "space-lab"
  };

  await repository.countUsers(scope);
  await repository.countUsersByRealm("internal", scope);
  await repository.countUsersByGroup("group-admin", scope);
  await repository.countGroupsByRealm("internal", scope);
  await repository.countActiveApiKeys(scope);
  await repository.countActiveSessions(scope);

  const totalUsersCall = findSqlCall(calls, /select count\(\*\)::int as count from platform_auth_users where organization_id = \$1/);
  const realmUsersCall = findSqlCall(calls, /from platform_auth_users[\s\S]*organization_id = \$1 and realm_id = \$2/);
  const groupUsersCall = findSqlCall(calls, /from platform_auth_user_group_memberships/);
  const realmGroupsCall = findSqlCall(calls, /from platform_auth_groups[\s\S]*organization_id = \$1 and realm_id = \$2/);
  const activeApiKeysCall = findSqlCall(calls, /from platform_auth_api_keys[\s\S]*status = 'active'/);
  const activeSessionsCall = findSqlCall(calls, /from platform_auth_sessions[\s\S]*revoked_at is null/);
  assert.deepEqual(totalUsersCall.params, ["org-acme"]);
  assert.deepEqual(realmUsersCall.params, ["org-acme", "internal"]);
  assert.match(groupUsersCall.sql, /organization_id = \$1 and group_id = \$2/);
  assert.deepEqual(groupUsersCall.params, ["org-acme", "group-admin"]);
  assert.deepEqual(realmGroupsCall.params, ["org-acme", "internal"]);
  assert.match(activeApiKeysCall.sql, /organization_id = \$1/);
  assert.match(activeApiKeysCall.sql, /space_id = \$2/);
  assert.deepEqual(activeApiKeysCall.params, ["org-acme", "space-lab"]);
  assert.match(activeSessionsCall.sql, /organization_id = \$1/);
  assert.match(activeSessionsCall.sql, /space_id = \$2/);
  assert.deepEqual(activeSessionsCall.params, ["org-acme", "space-lab"]);
});

test("PostgresPlatformAuthRepository scopes auth support lists explicitly", async () => {
  const { repository, calls } = fakeRepository();
  const scope = {
    organizationId: "org-acme",
    spaceId: "space-lab"
  };

  await repository.listGroups(scope);
  await repository.listGroupsByIds(["group-admin", "Operators", "group-admin"], scope);
  await repository.getServiceAccountByUserId("user-service-account", scope);
  await repository.listServiceAccounts(scope);
  await repository.listApiKeys("service-account-1", scope);

  const groupsCall = findSqlCall(calls, /from platform_auth_groups/);
  const groupMembershipsCall = findSqlCall(calls, /lower\(group_id\) = any/);
  const serviceAccountsCall = findSqlCall(calls, /from platform_auth_service_accounts[\s\S]*order by name asc/);
  const serviceAccountByUserCall = findSqlCall(calls, /from platform_auth_service_accounts[\s\S]*user_id = \$3/);
  const apiKeysCall = findSqlCall(calls, /from platform_auth_api_keys/);
  assert.match(groupsCall.sql, /where organization_id = \$1/);
  assert.match(groupsCall.sql, /order by name asc, group_id asc/);
  assert.deepEqual(groupsCall.params, ["org-acme"]);
  assert.match(groupMembershipsCall.sql, /lower\(name\) = any/);
  assert.deepEqual(groupMembershipsCall.params, ["org-acme", ["group-admin", "operators"]]);
  assert.match(serviceAccountByUserCall.sql, /limit 1/);
  assert.deepEqual(serviceAccountByUserCall.params, ["org-acme", "space-lab", "user-service-account"]);
  assert.match(serviceAccountsCall.sql, /organization_id = \$1 and default_space_id = \$2/);
  assert.match(serviceAccountsCall.sql, /order by name asc, service_account_id asc/);
  assert.deepEqual(serviceAccountsCall.params, ["org-acme", "space-lab"]);
  assert.match(apiKeysCall.sql, /organization_id = \$1/);
  assert.match(apiKeysCall.sql, /space_id = \$2/);
  assert.match(apiKeysCall.sql, /service_account_id = \$3/);
  assert.doesNotMatch(apiKeysCall.sql, /status <> 'revoked'/);
  assert.deepEqual(apiKeysCall.params, ["org-acme", "space-lab", "service-account-1"]);
});

test("PostgresPlatformAuthRepository pages a unified filtered project principal directory", async () => {
  const { repository, calls } = fakeRepository();
  const scope = { organizationId: "org-acme", spaceId: "space-lab" };

  await repository.listProjectPrincipalDirectory(scope, {
    principalType: "group",
    status: "active",
    search: "Ops_Team",
    cursorStatusRank: 0,
    cursorTypeRank: 1,
    cursorDisplayName: "operations",
    cursorPrincipalId: "group-ops",
    limit: 51
  });
  await repository.countProjectPrincipals(scope, {
    principalType: "group",
    status: "active",
    search: "Ops_Team"
  });

  const pageCall = findSqlCall(calls, /order by status_rank asc, type_rank asc/);
  const countCall = findSqlCall(calls, /select count\(\*\)::int as count[\s\S]*from principals/);
  assert.match(pageCall.sql, /union all/);
  assert.match(pageCall.sql, /lower\(display_name\), principal_id\) >/);
  assert.match(pageCall.sql, /limit \$9/);
  assert.deepEqual(pageCall.params, ["org-acme", "group", "active", "%ops\\_team%", 0, 1, "operations", "group-ops", 51]);
  assert.deepEqual(countCall.params, ["org-acme", "group", "active", "%ops\\_team%"]);
});

test("PostgresPlatformAuthRepository bounds identity, service-account, and API-key administration directories", async () => {
  const { repository, calls } = fakeRepository();
  const scope = { organizationId: "org-acme", spaceId: "space-lab" };

  await repository.listIdentitySourceDirectory(scope, {
    cursorName: "corp-oidc",
    cursorSourceId: "source-corp",
    limit: 51
  });
  await repository.listServiceAccountDirectory(scope, {
    cursorName: "automation",
    cursorServiceAccountId: "svc-automation",
    limit: 51
  });
  await repository.listApiKeyDirectory("svc-automation", scope, {
    cursorCreatedAt: "2026-07-11T00:00:00.000Z",
    cursorApiKeyId: "key-2",
    limit: 51
  });

  const identitySourcesCall = findSqlCall(calls, /\(name, source_id\) > \(\$3, \$4\)/);
  const serviceAccountsCall = findSqlCall(calls, /\(name, service_account_id\) > \(\$3, \$4\)/);
  const apiKeysCall = findSqlCall(calls, /\(created_at, api_key_id\) < \(\$4::timestamptz, \$5\)/);
  assert.match(identitySourcesCall.sql, /order by name asc, source_id asc/);
  assert.match(identitySourcesCall.sql, /limit \$5/);
  assert.deepEqual(identitySourcesCall.params, ["org-acme", "space-lab", "corp-oidc", "source-corp", 51]);
  assert.match(serviceAccountsCall.sql, /order by name asc, service_account_id asc/);
  assert.deepEqual(serviceAccountsCall.params, ["org-acme", "space-lab", "automation", "svc-automation", 51]);
  assert.match(apiKeysCall.sql, /order by created_at desc, api_key_id desc/);
  assert.deepEqual(apiKeysCall.params, ["org-acme", "space-lab", "svc-automation", "2026-07-11T00:00:00.000Z", "key-2", 51]);
});

test("PostgresPlatformAuthRepository bounds group directory pages with a stable tuple cursor", async () => {
  const { repository, calls } = fakeRepository();
  const scope = { organizationId: "org-acme", spaceId: "space-lab" };

  await repository.listGroupDirectory(scope, {
    cursorName: "admins",
    cursorGroupId: "group-admins",
    limit: 101
  });
  await repository.countGroupsByStatus(scope);

  const directoryCall = findSqlCall(calls, /\(name, group_id\) > \(\$2, \$3\)/);
  const countCall = findSqlCall(calls, /count\(\*\) filter \(where status = 'disabled'\)::int as disabled/);
  assert.match(directoryCall.sql, /order by name asc, group_id asc/);
  assert.match(directoryCall.sql, /limit \$4/);
  assert.deepEqual(directoryCall.params, ["org-acme", "admins", "group-admins", 101]);
  assert.match(countCall.sql, /from platform_auth_groups/);
});

test("PostgresPlatformAuthRepository atomically revokes API keys without deleting audit records", async () => {
  const { repository, calls } = fakeRepository();
  const scope = {
    organizationId: "org-acme",
    spaceId: "space-lab"
  };

  const changed = await repository.revokeApiKey("api-key-1", "user-admin", "admin_revoked", scope);

  assert.equal(changed, true);
  assert.match(calls[1]?.sql, /update platform_auth_api_keys/);
  assert.match(calls[1]?.sql, /set status = 'revoked'/);
  assert.match(calls[1]?.sql, /where api_key_id = \$1 and status <> 'revoked'/);
  assert.doesNotMatch(calls[1]?.sql, /delete from platform_auth_api_keys/);
  assert.deepEqual(calls[1]?.params, ["api-key-1", "user-admin", "admin_revoked"]);
});

test("PostgresPlatformAuthRepository throttles API-key activity monotonically without changing its management version", async () => {
  const { repository, calls } = fakeRepository();
  const scope = { organizationId: "org-acme", spaceId: "space-lab" };

  await repository.updateApiKeyLastUsed("api-key-1", "2026-08-20T00:05:00.123Z", scope);

  const update = findSqlCall(calls, /update platform_auth_api_keys[\s\S]*set last_used_at/);
  assert.match(update.sql, /greatest\(coalesce\(last_used_at, '-infinity'::timestamptz\), \$2::timestamptz\)/);
  assert.match(update.sql, /organization_id = \$3/);
  assert.match(update.sql, /space_id = \$4/);
  assert.match(update.sql, /last_used_at <= \$2::timestamptz - interval '5 minutes'/);
  assert.doesNotMatch(update.sql, /\bupdated_at\b/);
  assert.deepEqual(update.params, [
    "api-key-1",
    "2026-08-20T00:05:00.123Z",
    "org-acme",
    "space-lab"
  ]);
});

test("PostgresPlatformAuthRepository preserves API-key timestamp milliseconds returned as Date objects", () => {
  const repository = Object.create(PostgresPlatformAuthRepository.prototype) as unknown as {
    mapApiKey(row: Record<string, unknown>): PlatformAuthStoredApiKey;
  };
  const timestamp = new Date("2026-08-20T00:05:00.123Z");

  const apiKey = repository.mapApiKey({
    api_key_id: "api-key-1",
    service_account_id: "service-account-1",
    user_id: "user-1",
    name: "automation",
    token_hash: "hash",
    token_prefix: "fpat_v2_1234",
    status: "active",
    organization_id: "org-acme",
    space_id: "space-lab",
    created_at: timestamp,
    updated_at: timestamp,
    expires_at: timestamp,
    last_used_at: timestamp,
    revoked_at: timestamp
  });

  assert.equal(apiKey.createdAt, "2026-08-20T00:05:00.123Z");
  assert.equal(apiKey.updatedAt, "2026-08-20T00:05:00.123Z");
  assert.equal(apiKey.expiresAt, "2026-08-20T00:05:00.123Z");
  assert.equal(apiKey.lastUsedAt, "2026-08-20T00:05:00.123Z");
  assert.equal(apiKey.revokedAt, "2026-08-20T00:05:00.123Z");
});

test("PostgresPlatformAuthRepository separates uncommitted key cleanup from revocation restoration", async () => {
  const { repository, calls } = fakeRepository();
  const scope = { organizationId: "org-acme", spaceId: "space-lab" };
  const apiKey: PlatformAuthStoredApiKey = {
    apiKeyId: "api-key-restore",
    serviceAccountId: "service-account-1",
    userId: "user-service-1",
    name: "automation",
    tokenHash: "hash",
    tokenPrefix: "fpat_1234",
    status: "active",
    organizationId: scope.organizationId,
    spaceId: scope.spaceId,
    createdAt: "2026-07-11T00:00:00.000Z",
    updatedAt: "2026-07-11T00:00:00.000Z"
  };

  await repository.deleteUncommittedApiKey(apiKey.apiKeyId, scope);
  await repository.restoreApiKey(apiKey);

  const deleteCall = findSqlCall(calls, /delete from platform_auth_api_keys where api_key_id = \$1/);
  const restoreCall = findSqlCall(calls, /update platform_auth_api_keys/);
  assert.deepEqual(deleteCall.params, [apiKey.apiKeyId]);
  assert.match(restoreCall.sql, /set status = \$2/);
  assert.deepEqual(restoreCall.params?.slice(0, 3), [apiKey.apiKeyId, "active", apiKey.updatedAt]);
});

test("PostgresPlatformAuthRepository commits API-key creation and revocation with audit atomically", async () => {
  for (const operation of ["create", "revoke"] as const) {
    const { repository, calls } = fakeRepository();
    const apiKey = testStoredApiKey(operation === "revoke");

    await repository.commitApiKeyLifecycle(apiKey, operation, {
      eventType: `auth.service_account_api_key_${operation}d`,
      actorUserId: "admin-1",
      payload: { apiKeyId: apiKey.apiKeyId }
    }, operation === "revoke" ? apiKey.updatedAt : undefined);

    assert.deepEqual(
      calls.filter((call) => ["begin", "commit", "rollback"].includes(call.sql)).map((call) => call.sql),
      ["begin", "commit"]
    );
    assert.ok(calls.some((call) => (operation === "create"
      ? /insert into platform_auth_api_keys/
      : /update platform_auth_api_keys/).test(call.sql)));
    assert.ok(calls.some((call) => /insert into platform_auth_events/.test(call.sql)));
    if (operation === "revoke") {
      const revokeCall = findSqlCall(calls, /update platform_auth_api_keys/);
      assert.match(revokeCall.sql, /and updated_at = \$8::timestamptz/);
      assert.equal(revokeCall.params?.[7], apiKey.updatedAt);
    }
  }
});

test("PostgresPlatformAuthRepository rolls back API-key mutations when audit fails", async () => {
  const { repository, calls } = fakeRepository([], /insert into platform_auth_events/);

  await assert.rejects(
    () => repository.commitApiKeyLifecycle(testStoredApiKey(), "create", {
      eventType: "auth.service_account_api_key_created",
      actorUserId: "admin-1"
    }),
    /simulated SQL failure/
  );
  assert.deepEqual(
    calls.filter((call) => ["begin", "commit", "rollback"].includes(call.sql)).map((call) => call.sql),
    ["begin", "rollback"]
  );
});

test("PostgresPlatformAuthRepository restores built-in role assignment metadata", async () => {
  const repository = fakeAuthorizationModelRepository();

  const model = await repository.readAuthorizationModel();
  const canonical = model?.roles.find((role) => role.id === "platform-admin");

  assert.equal(model?.roles.some((role) => role.id === "admin"), false);
  assert.equal(canonical?.assignable, true);
  assert.equal(model?.roles.find((role) => role.id === "operator")?.defaultForNewUsers, true);
});

test("PostgresPlatformAuthRepository deletes built-in roles removed from the model", async () => {
  const { repository, calls } = fakeRepository();

  await repository.upsertAuthorizationModel(platformAuthAuthorizationModel());

  const roleIds = platformAuthAuthorizationModel().roles.map((role) => role.id);
  const permissionDelete = calls.find((call) => /delete from platform_auth_role_permissions\s+where role_id in/.test(call.sql));
  const roleDelete = calls.find((call) => /delete from platform_auth_roles\s+where built_in = true/.test(call.sql));
  assert.deepEqual(permissionDelete?.params, [roleIds]);
  assert.deepEqual(roleDelete?.params, [roleIds]);
  assert.equal(roleIds.includes("admin"), false);
});

test("PostgresPlatformAuthRepository writes canonical user group memberships atomically on create", async () => {
  const { repository, calls } = fakeRepository();
  const user: PlatformAuthStoredUser = {
    userId: "user-1",
    username: "ada",
    usernameNormalized: "ada",
    displayName: "Ada",
    passwordHash: "hash",
    passwordAlgorithm: "scrypt_sha256_v1",
    passwordUpdatedAt: "2026-06-06T00:00:00.000Z",
    status: "active",
    roles: [],
    groups: ["group-admin", "group-admin", "group-ops"],
    permissions: [],
    realmId: "internal",
    organizationId: "org-acme",
    defaultSpaceId: "space-lab",
    externalIdentities: [],
    mfa: { totpEnabled: false },
    createdAt: "2026-06-06T00:00:00.000Z",
    updatedAt: "2026-06-06T00:00:00.000Z"
  };

  await repository.createUser(user);

  const createUserCall = findSqlCall(calls, /insert into platform_auth_users/);
  const deleteMembershipsCall = findSqlCall(calls, /delete from platform_auth_user_group_memberships/);
  const insertMembershipsCall = findSqlCall(calls, /insert into platform_auth_user_group_memberships/);
  assert.match(createUserCall.sql, /insert into platform_auth_users/);
  assert.doesNotMatch(createUserCall.sql, /\bgroups\b/);
  assert.deepEqual(deleteMembershipsCall.params, ["org-acme", "user-1"]);
  assert.match(insertMembershipsCall.sql, /from unnest\(\$3::text\[\]\) as group_ids\(group_id\)/);
  assert.deepEqual(insertMembershipsCall.params, ["org-acme", "user-1", ["group-admin", "group-ops"]]);
  assert.ok(calls.some((call) => call.sql === "begin"));
  assert.ok(calls.some((call) => call.sql === "commit"));
});

test("PostgresPlatformAuthRepository commits user creation and audit atomically", async () => {
  const { repository, calls } = fakeRepository();
  const user = testStoredUser();

  await repository.commitUserCreation(user, {
    eventType: "auth.user_created",
    actorUserId: "admin-1"
  });

  assert.deepEqual(
    calls.filter((call) => ["begin", "commit", "rollback"].includes(call.sql)).map((call) => call.sql),
    ["begin", "commit"]
  );
  assert.ok(calls.some((call) => /insert into platform_auth_users/.test(call.sql)));
  assert.ok(calls.some((call) => /insert into platform_auth_events/.test(call.sql)));
});

test("PostgresPlatformAuthRepository rolls back user creation when audit fails", async () => {
  const { repository, calls } = fakeRepository([], /insert into platform_auth_events/);

  await assert.rejects(
    () => repository.commitUserCreation(testStoredUser(), {
      eventType: "auth.user_created",
      actorUserId: "admin-1"
    }),
    /simulated SQL failure/
  );
  assert.deepEqual(
    calls.filter((call) => ["begin", "commit", "rollback"].includes(call.sql)).map((call) => call.sql),
    ["begin", "rollback"]
  );
});

test("PostgresPlatformAuthRepository inserts sessions under the session tenant", async () => {
  const { repository, calls } = fakeRepository();
  const session: PlatformAuthStoredSession = {
    sessionId: "session-1",
    userId: "user-1",
    organizationId: "org-acme",
    spaceId: "space-lab",
    tokenHash: "hash-1",
    issuedAt: "2026-06-06T00:00:00.000Z",
    expiresAt: "2026-06-06T12:00:00.000Z",
    lastSeenAt: "2026-06-06T00:00:00.000Z",
    credentialSource: "cookie"
  };

  await repository.createSession(session);

  assert.match(calls[0]?.sql, /set_config\('foundry\.organization_id'/);
  assert.deepEqual(calls[0]?.params, ["org-acme", "space-lab", ""]);
  assert.match(calls[1]?.sql, /insert into platform_auth_sessions/);
  assert.deepEqual(calls[1]?.params?.slice(2, 4), ["org-acme", "space-lab"]);
});

test("PostgresPlatformAuthRepository persists native refresh and device metadata", async () => {
  const { repository, calls } = fakeRepository();
  const session: PlatformAuthStoredSession = {
    sessionId: "session-native",
    userId: "user-1",
    organizationId: "org-acme",
    spaceId: "space-lab",
    tokenHash: "access-hash",
    issuedAt: "2026-08-24T00:00:00.000Z",
    expiresAt: "2026-08-24T00:15:00.000Z",
    lastSeenAt: "2026-08-24T00:00:00.000Z",
    credentialSource: "bearer",
    refreshTokenHash: "refresh-hash-1",
    refreshExpiresAt: "2026-09-23T00:00:00.000Z",
    refreshGeneration: 1,
    nativeDevice: {
      deviceId: "device-1",
      deviceName: "Operations phone",
      platform: "android",
      appId: "operations-mobile",
      appVersion: "1.0.0"
    }
  };

  await repository.createSession(session);

  const insertCall = findSqlCall(calls, /insert into platform_auth_sessions/);
  assert.equal(insertCall.params?.[10], "bearer");
  assert.deepEqual(JSON.parse(String(insertCall.params?.[13])), {
    nativeRefreshTokenHash: "refresh-hash-1",
    nativeRefreshExpiresAt: "2026-09-23T00:00:00.000Z",
    nativeRefreshGeneration: 1,
    nativeDevice: session.nativeDevice
  });
});

test("Postgres native session mapping restores refresh and device state", () => {
  const session = mapPostgresPlatformAuthSession({
    session_id: "session-native",
    user_id: "user-1",
    organization_id: "org-acme",
    space_id: "space-lab",
    token_hash: "access-hash",
    issued_at: "2026-08-24T00:00:00.000Z",
    expires_at: "2026-08-24T00:15:00.000Z",
    last_seen_at: "2026-08-24T00:00:00.000Z",
    credential_source: "bearer",
    metadata: {
      nativeRefreshTokenHash: "refresh-hash-1",
      nativeRefreshExpiresAt: "2026-09-23T00:00:00.000Z",
      nativeRefreshGeneration: 1,
      nativeDevice: {
        deviceId: "device-1",
        deviceName: "Operations phone",
        platform: "android",
        appId: "operations-mobile",
        appVersion: "1.0.0"
      }
    }
  });

  assert.equal(session.credentialSource, "bearer");
  assert.equal(session.refreshTokenHash, "refresh-hash-1");
  assert.equal(session.refreshExpiresAt, "2026-09-23T00:00:00.000Z");
  assert.equal(session.refreshGeneration, 1);
  assert.deepEqual(session.nativeDevice, {
    deviceId: "device-1",
    deviceName: "Operations phone",
    platform: "android",
    appId: "operations-mobile",
    appVersion: "1.0.0"
  });
});

test("PostgresPlatformAuthRepository rotates a native token and audit atomically", async () => {
  const { repository, calls } = fakeRepository();
  const current: PlatformAuthStoredSession = {
    ...testStoredSession(),
    sessionId: "session-native",
    credentialSource: "bearer",
    refreshTokenHash: "refresh-hash-1",
    refreshExpiresAt: "2026-09-23T00:00:00.000Z",
    refreshGeneration: 1,
    nativeDevice: { deviceId: "device-1", platform: "ios" }
  };
  const next: PlatformAuthStoredSession = {
    ...current,
    tokenHash: "access-hash-2",
    issuedAt: "2026-08-24T00:10:00.000Z",
    expiresAt: "2026-08-24T00:25:00.000Z",
    lastSeenAt: "2026-08-24T00:10:00.000Z",
    refreshTokenHash: "refresh-hash-2",
    refreshGeneration: 2
  };

  const rotated = await repository.rotateNativeSession(current, next, "refresh-hash-1", {
    eventType: "auth.native_session_refreshed"
  });

  assert.equal(rotated, true);
  assert.deepEqual(
    calls.filter((call) => ["begin", "commit", "rollback"].includes(call.sql)).map((call) => call.sql),
    ["begin", "commit"]
  );
  const updateCall = findSqlCall(calls, /metadata->>'nativeRefreshTokenHash' = \$12/);
  assert.equal(updateCall.params?.[11], "refresh-hash-1");
  assert.equal(JSON.parse(String(updateCall.params?.[8])).nativeRefreshGeneration, 2);
  assert.ok(calls.some((call) => /insert into platform_auth_events/.test(call.sql)));
});

test("PostgresPlatformAuthRepository commits login state and audit in one transaction", async () => {
  const { repository, calls } = fakeRepository();
  const session: PlatformAuthStoredSession = {
    sessionId: "session-login",
    userId: "user-1",
    organizationId: "org-acme",
    spaceId: "space-lab",
    tokenHash: "hash-login",
    issuedAt: "2026-06-06T00:00:00.000Z",
    expiresAt: "2026-06-06T12:00:00.000Z",
    lastSeenAt: "2026-06-06T00:00:00.000Z",
    credentialSource: "cookie"
  };

  await repository.commitLogin(session, {
    eventType: "auth.login"
  });

  const transactionCalls = calls.filter((call) =>
    call.sql === "begin" || call.sql === "commit" || call.sql === "rollback"
  );
  assert.deepEqual(transactionCalls.map((call) => call.sql), ["begin", "commit"]);
  const sessionCall = findSqlCall(calls, /insert into platform_auth_sessions/);
  const userCall = findSqlCall(calls, /update platform_auth_users\s+set last_login_at/);
  const eventCall = findSqlCall(calls, /insert into platform_auth_events/);
  assert.match(userCall.sql, /greatest\(coalesce\(last_login_at, \$2::timestamptz\), \$2::timestamptz\)/);
  assert.doesNotMatch(userCall.sql, /updated_at/);
  assert.deepEqual(sessionCall.params?.slice(0, 4), ["session-login", "user-1", "org-acme", "space-lab"]);
  assert.deepEqual(userCall.params, ["user-1", session.issuedAt]);
  assert.deepEqual(eventCall.params?.slice(0, 6), [
    "auth.login",
    "user-1",
    null,
    "session-login",
    "org-acme",
    "space-lab"
  ]);
});

test("PostgresPlatformAuthRepository rolls back the whole login when audit insertion fails", async () => {
  const { repository, calls } = fakeRepository([], /insert into platform_auth_events/);
  const session: PlatformAuthStoredSession = {
    sessionId: "session-login-failure",
    userId: "user-1",
    organizationId: "org-acme",
    spaceId: "space-lab",
    tokenHash: "hash-login-failure",
    issuedAt: "2026-06-06T00:00:00.000Z",
    expiresAt: "2026-06-06T12:00:00.000Z",
    lastSeenAt: "2026-06-06T00:00:00.000Z",
    credentialSource: "cookie"
  };

  await assert.rejects(
    () => repository.commitLogin(session, {
      eventType: "auth.login"
    }),
    /simulated SQL failure/
  );

  const transactionCalls = calls.filter((call) =>
    call.sql === "begin" || call.sql === "commit" || call.sql === "rollback"
  );
  assert.deepEqual(transactionCalls.map((call) => call.sql), ["begin", "rollback"]);
  assert.ok(calls.some((call) => /insert into platform_auth_sessions/.test(call.sql)));
  assert.ok(calls.some((call) => /update platform_auth_users\s+set last_login_at/.test(call.sql)));
});

test("PostgresPlatformAuthRepository commits external JIT principals, session, and audits atomically", async () => {
  const { repository, calls } = fakeRepository();
  const user = testStoredUser();
  const group = testStoredGroup();
  const session = testStoredSession();

  await repository.commitProvisionedLogin({
    user,
    userOperation: "create",
    createdGroups: [group],
    session,
    events: [
      { eventType: "auth.external_user_created", userId: user.userId },
      { eventType: "auth.external_login_completed", userId: user.userId, sessionId: session.sessionId }
    ]
  });

  assert.deepEqual(
    calls.filter((call) => ["begin", "commit", "rollback"].includes(call.sql)).map((call) => call.sql),
    ["begin", "commit"]
  );
  assert.ok(calls.some((call) => /insert into platform_auth_groups/.test(call.sql)));
  assert.ok(calls.some((call) => /insert into platform_auth_users/.test(call.sql)));
  assert.ok(calls.some((call) => /insert into platform_auth_sessions/.test(call.sql)));
  assert.equal(calls.filter((call) => /insert into platform_auth_events/.test(call.sql)).length, 2);
});

test("PostgresPlatformAuthRepository rolls back the complete external login when an audit fails", async () => {
  const { repository, calls } = fakeRepository([], /insert into platform_auth_events/);

  await assert.rejects(
    () => repository.commitProvisionedLogin({
      user: testStoredUser(),
      userOperation: "update",
      createdGroups: [testStoredGroup()],
      session: testStoredSession(),
      events: [{ eventType: "auth.external_login_completed" }]
    }),
    /simulated SQL failure/
  );
  assert.deepEqual(
    calls.filter((call) => ["begin", "commit", "rollback"].includes(call.sql)).map((call) => call.sql),
    ["begin", "rollback"]
  );
});

test("PostgresPlatformAuthRepository serializes and rejects a competing bootstrap", async () => {
  const { repository, calls } = fakeRepository([{ count: 1 }]);

  await assert.rejects(
    () => repository.commitProvisionedLogin({
      user: testStoredUser(),
      userOperation: "create",
      createdGroups: [],
      session: testStoredSession(),
      events: [{ eventType: "auth.bootstrap" }],
      requireNoExistingUsers: true
    }),
    /bootstrap is only allowed before the first user exists/
  );
  assert.ok(calls.some((call) => /pg_advisory_xact_lock/.test(call.sql)));
  assert.ok(calls.some((call) => /count\(\*\)::int as count from platform_auth_users/.test(call.sql)));
  assert.deepEqual(
    calls.filter((call) => ["begin", "commit", "rollback"].includes(call.sql)).map((call) => call.sql),
    ["begin", "rollback"]
  );
});

test("PostgresPlatformAuthRepository restores and deletes sessions under the session tenant", async () => {
  const { repository, calls } = fakeRepository();
  const session: PlatformAuthStoredSession = {
    sessionId: "session-restore",
    userId: "user-1",
    organizationId: "org-acme",
    spaceId: "space-lab",
    tokenHash: "hash-restore",
    issuedAt: "2026-06-06T00:00:00.000Z",
    expiresAt: "2026-06-06T12:00:00.000Z",
    lastSeenAt: "2026-06-06T00:30:00.000Z",
    credentialSource: "cookie"
  };

  await repository.restoreSession(session);
  await repository.deleteSession(session.sessionId, {
    organizationId: session.organizationId,
    spaceId: session.spaceId
  });

  const tenantContextCalls = findSqlCalls(calls, /set_config\('foundry\.organization_id', \$1/);
  const restoreCall = findSqlCall(calls, /update platform_auth_sessions/);
  const deleteCall = findSqlCall(calls, /delete from platform_auth_sessions where session_id = \$1/);
  assert.equal(tenantContextCalls.length, 2);
  assert.deepEqual(tenantContextCalls.map((call) => call.params), [
      ["org-acme", "space-lab", ""],
      ["org-acme", "space-lab", ""]
  ]);
  assert.match(restoreCall.sql, /revoked_at = \$9/);
  assert.deepEqual(restoreCall.params?.slice(0, 5), [
    "session-restore",
    "user-1",
    "org-acme",
    "space-lab",
    "hash-restore"
  ]);
  assert.deepEqual(deleteCall.params, ["session-restore"]);
});

test("PostgresPlatformAuthRepository commits session revocation and audit atomically", async () => {
  const { repository, calls } = fakeRepository();
  const session: PlatformAuthStoredSession = {
    sessionId: "session-revoke",
    userId: "user-1",
    organizationId: "org-acme",
    spaceId: "space-lab",
    tokenHash: "hash-revoke",
    issuedAt: "2026-06-06T00:00:00.000Z",
    expiresAt: "2026-06-06T12:00:00.000Z",
    lastSeenAt: "2026-06-06T00:00:00.000Z",
    credentialSource: "cookie"
  };

  await repository.commitSessionRevocation(session, "logout", {
    eventType: "auth.logout",
    ipAddress: "203.0.113.8"
  });

  assert.deepEqual(
    calls.filter((call) => ["begin", "commit", "rollback"].includes(call.sql)).map((call) => call.sql),
    ["begin", "commit"]
  );
  const revokeCall = findSqlCall(calls, /update platform_auth_sessions\s+set revoked_at/);
  const eventCall = findSqlCall(calls, /insert into platform_auth_events/);
  assert.deepEqual(revokeCall.params, ["session-revoke", "logout", "org-acme", "space-lab"]);
  assert.deepEqual(eventCall.params?.slice(0, 6), [
    "auth.logout",
    "user-1",
    null,
    "session-revoke",
    "org-acme",
    "space-lab"
  ]);
});

test("PostgresPlatformAuthRepository rolls back session revocation when its audit fails", async () => {
  const { repository, calls } = fakeRepository([], /insert into platform_auth_events/);
  const session: PlatformAuthStoredSession = {
    sessionId: "session-revoke-failure",
    userId: "user-1",
    organizationId: "org-acme",
    spaceId: "space-lab",
    tokenHash: "hash-revoke-failure",
    issuedAt: "2026-06-06T00:00:00.000Z",
    expiresAt: "2026-06-06T12:00:00.000Z",
    lastSeenAt: "2026-06-06T00:00:00.000Z",
    credentialSource: "cookie"
  };

  await assert.rejects(
    () => repository.commitSessionRevocation(session, "admin_revoked", {
      eventType: "auth.session_revoked",
      actorUserId: "admin-1"
    }),
    /simulated SQL failure/
  );
  assert.deepEqual(
    calls.filter((call) => ["begin", "commit", "rollback"].includes(call.sql)).map((call) => call.sql),
    ["begin", "rollback"]
  );
});

test("PostgresPlatformAuthRepository commits other-session revocations and their count atomically", async () => {
  const { repository, calls } = fakeRepository();

  const revoked = await repository.commitOtherSessionRevocations(
    "user-1",
    "user_revoked_other_sessions",
    "session-current",
    { organizationId: "org-acme", spaceId: "space-lab" },
    { eventType: "auth.other_sessions_revoked", actorUserId: "user-1" }
  );

  assert.equal(revoked, 1);
  assert.deepEqual(
    calls.filter((call) => ["begin", "commit", "rollback"].includes(call.sql)).map((call) => call.sql),
    ["begin", "commit"]
  );
  const revokeCall = findSqlCall(calls, /session_id <> \$5/);
  const eventCall = findSqlCall(calls, /insert into platform_auth_events/);
  assert.deepEqual(revokeCall.params, [
    "user-1",
    "user_revoked_other_sessions",
    "org-acme",
    "space-lab",
    "session-current"
  ]);
  assert.deepEqual(eventCall.params?.slice(0, 6), [
    "auth.other_sessions_revoked",
    "user-1",
    "user-1",
    "session-current",
    "org-acme",
    "space-lab"
  ]);
  assert.deepEqual(eventCall.params?.[8], { revokedSessions: 1 });
});

test("PostgresPlatformAuthRepository rolls back other-session revocations when audit insertion fails", async () => {
  const { repository, calls } = fakeRepository([], /insert into platform_auth_events/);

  await assert.rejects(
    () => repository.commitOtherSessionRevocations(
      "user-1",
      "user_revoked_other_sessions",
      "session-current",
      { organizationId: "org-acme", spaceId: "space-lab" },
      { eventType: "auth.other_sessions_revoked", actorUserId: "user-1" }
    ),
    /simulated SQL failure/
  );
  assert.deepEqual(
    calls.filter((call) => ["begin", "commit", "rollback"].includes(call.sql)).map((call) => call.sql),
    ["begin", "rollback"]
  );
});

test("PostgresPlatformAuthRepository commits user security mutations, session revocation, and audit atomically", async () => {
  const { repository, calls } = fakeRepository();
  const user = testStoredUser();

  const revoked = await repository.commitUserSecurityMutation(user, {
    reason: "password_changed",
    exceptSessionId: "session-current"
  }, {
    eventType: "auth.password_changed",
    sessionId: "session-current",
    payload: { method: "password" }
  }, user.updatedAt);

  assert.equal(revoked, 1);
  assert.deepEqual(
    calls.filter((call) => ["begin", "commit", "rollback"].includes(call.sql)).map((call) => call.sql),
    ["begin", "commit"]
  );
  const userUpdateCall = findSqlCall(calls, /update platform_auth_users/);
  assert.match(userUpdateCall.sql, /and updated_at = \$21::timestamptz/);
  assert.equal(userUpdateCall.params?.[20], user.updatedAt);
  assert.ok(calls.some((call) => /delete from platform_auth_user_group_memberships/.test(call.sql)));
  const revokeCall = findSqlCall(calls, /update platform_auth_sessions[\s\S]*session_id <> \$5/);
  const eventCall = findSqlCall(calls, /insert into platform_auth_events/);
  assert.deepEqual(revokeCall.params, [
    user.userId,
    "password_changed",
    user.organizationId,
    user.defaultSpaceId,
    "session-current"
  ]);
  assert.deepEqual(eventCall.params?.slice(0, 6), [
    "auth.password_changed",
    user.userId,
    null,
    "session-current",
    user.organizationId,
    user.defaultSpaceId
  ]);
  assert.deepEqual(eventCall.params?.[8], { method: "password", revokedSessions: 1 });
});

test("PostgresPlatformAuthRepository rolls back user security mutations when audit insertion fails", async () => {
  const { repository, calls } = fakeRepository([], /insert into platform_auth_events/);

  await assert.rejects(
    () => repository.commitUserSecurityMutation(testStoredUser(), {
      reason: "password_reset"
    }, {
      eventType: "auth.password_reset",
      actorUserId: "admin-1"
    }),
    /simulated SQL failure/
  );
  assert.deepEqual(
    calls.filter((call) => ["begin", "commit", "rollback"].includes(call.sql)).map((call) => call.sql),
    ["begin", "rollback"]
  );
});

test("PostgresPlatformAuthRepository commits user deletion, session count, and audit atomically", async () => {
  const { repository, calls } = fakeRepository([{ count: 2 }]);
  const user = testStoredUser();

  const revoked = await repository.commitUserDeletion(user, {
    eventType: "auth.user_deleted",
    actorUserId: "admin-1",
    payload: { username: user.username }
  }, user.updatedAt);

  assert.equal(revoked, 2);
  assert.deepEqual(
    calls.filter((call) => ["begin", "commit", "rollback"].includes(call.sql)).map((call) => call.sql),
    ["begin", "commit"]
  );
  const countCall = findSqlCall(calls, /from platform_auth_sessions[\s\S]*expires_at > now\(\)/);
  const deleteCall = findSqlCall(calls, /delete from platform_auth_users[\s\S]*updated_at = \$3/);
  const eventCall = findSqlCall(calls, /insert into platform_auth_events/);
  assert.deepEqual(countCall.params, [user.userId, user.organizationId, user.defaultSpaceId]);
  assert.deepEqual(deleteCall.params, [user.userId, user.organizationId, user.updatedAt]);
  assert.deepEqual(eventCall.params?.[8], { username: user.username, revokedSessions: 2 });
});

test("PostgresPlatformAuthRepository rolls back user deletion when audit insertion fails", async () => {
  const { repository, calls } = fakeRepository([{ count: 1 }], /insert into platform_auth_events/);

  await assert.rejects(
    () => repository.commitUserDeletion(testStoredUser(), {
      eventType: "auth.user_deleted",
      actorUserId: "admin-1"
    }),
    /simulated SQL failure/
  );
  assert.deepEqual(
    calls.filter((call) => ["begin", "commit", "rollback"].includes(call.sql)).map((call) => call.sql),
    ["begin", "rollback"]
  );
});

test("PostgresPlatformAuthRepository commits every group lifecycle mutation with its audit", async () => {
  for (const operation of ["create", "update", "delete"] as const) {
    const { repository, calls } = fakeRepository();
    const group = testStoredGroup();

    await repository.commitGroupLifecycle(group, operation, {
      eventType: `auth.group_${operation}d`,
      actorUserId: "admin-1",
      payload: { name: group.name }
    }, operation === "create" ? undefined : group.updatedAt);

    assert.deepEqual(
      calls.filter((call) => ["begin", "commit", "rollback"].includes(call.sql)).map((call) => call.sql),
      ["begin", "commit"]
    );
    const mutationPattern = operation === "create"
      ? /insert into platform_auth_groups/
      : operation === "update"
        ? /update platform_auth_groups/
        : /delete from platform_auth_groups/;
    assert.ok(calls.some((call) => mutationPattern.test(call.sql)));
    if (operation === "update") {
      const updateCall = findSqlCall(calls, /update platform_auth_groups/);
      assert.match(updateCall.sql, /and updated_at = \$13::timestamptz/);
      assert.equal(updateCall.params?.[12], group.updatedAt);
    }
    if (operation === "delete") {
      const deleteCall = findSqlCall(calls, /delete from platform_auth_groups/);
      assert.match(deleteCall.sql, /and updated_at = \$4::timestamptz/);
      assert.equal(deleteCall.params?.[3], group.updatedAt);
    }
    const eventCall = findSqlCall(calls, /insert into platform_auth_events/);
    assert.deepEqual(eventCall.params?.slice(1, 6), [
      group.groupId,
      "admin-1",
      null,
      group.organizationId,
      group.defaultSpaceId
    ]);
  }
});

test("PostgresPlatformAuthRepository persists group object-security grants in metadata", async () => {
  const { repository, calls } = fakeRepository();
  const group: PlatformAuthStoredGroup = {
    ...testStoredGroup(),
    organizationIds: ["org-shared"],
    markingIds: ["marking-export"],
    classificationIds: ["classification-secret"],
    attributes: { region: "apac", clearance: 4, desks: ["ops", "risk"] }
  };

  await repository.createGroup(group);

  const createCall = findSqlCall(calls, /insert into platform_auth_groups/);
  assert.match(createCall.sql, /metadata/);
  assert.deepEqual(JSON.parse(String(createCall.params?.[11])), {
    securityOrganizationIds: ["org-shared"],
    securityMarkingIds: ["marking-export"],
    securityClassificationIds: ["classification-secret"],
    securityAttributes: { region: "apac", clearance: 4, desks: ["ops", "risk"] }
  });
});

test("PostgresPlatformAuthRepository persists user object-security grants with existing metadata", async () => {
  const { repository, calls } = fakeRepository();
  const user: PlatformAuthStoredUser = {
    ...testStoredUser(),
    organizationIds: ["org-shared"],
    markingIds: ["marking-export"],
    classificationIds: ["classification-secret"],
    attributes: { region: "apac" }
  };

  await repository.createUser(user);

  const createCall = findSqlCall(calls, /insert into platform_auth_users/);
  const metadata = JSON.parse(String(createCall.params?.[18]));
  assert.deepEqual(metadata, {
    securityOrganizationIds: ["org-shared"],
    securityMarkingIds: ["marking-export"],
    securityClassificationIds: ["classification-secret"],
    securityAttributes: { region: "apac" }
  });
});

test("PostgresPlatformAuthRepository rolls back group mutations when audit insertion fails", async () => {
  const { repository, calls } = fakeRepository([], /insert into platform_auth_events/);

  await assert.rejects(
    () => repository.commitGroupLifecycle(testStoredGroup(), "update", {
      eventType: "auth.group_updated",
      actorUserId: "admin-1"
    }),
    /simulated SQL failure/
  );
  assert.deepEqual(
    calls.filter((call) => ["begin", "commit", "rollback"].includes(call.sql)).map((call) => call.sql),
    ["begin", "rollback"]
  );
});

test("PostgresPlatformAuthRepository commits service-account cascade deletion and audit atomically", async () => {
  const { repository, calls } = fakeRepository([{ count: 3 }]);
  const account = testStoredServiceAccount();
  const user = testStoredUser();

  const apiKeyCount = await repository.commitServiceAccountDeletion(account, user, {
    eventType: "auth.service_account_deleted",
    actorUserId: "admin-1",
    payload: { serviceAccountId: account.serviceAccountId }
  }, account.updatedAt, user.updatedAt);

  assert.equal(apiKeyCount, 3);
  assert.deepEqual(
    calls.filter((call) => ["begin", "commit", "rollback"].includes(call.sql)).map((call) => call.sql),
    ["begin", "commit"]
  );
  const countCall = findSqlCall(calls, /from platform_auth_api_keys/);
  const lockCall = findSqlCall(calls, /select 1 from platform_auth_service_accounts/);
  const deleteCall = findSqlCall(calls, /delete from platform_auth_users/);
  const eventCall = findSqlCall(calls, /insert into platform_auth_events/);
  assert.deepEqual(countCall.params, [account.organizationId, account.defaultSpaceId, account.serviceAccountId]);
  assert.deepEqual(lockCall.params, [account.serviceAccountId, account.organizationId, account.defaultSpaceId, account.updatedAt]);
  assert.match(deleteCall.sql, /and updated_at = \$3::timestamptz/);
  assert.deepEqual(deleteCall.params, [user.userId, account.organizationId, user.updatedAt]);
  assert.deepEqual(eventCall.params?.[8], { serviceAccountId: account.serviceAccountId, apiKeyCount: 3 });
});

test("PostgresPlatformAuthRepository rolls back service-account deletion when audit fails", async () => {
  const { repository, calls } = fakeRepository([{ count: 1 }], /insert into platform_auth_events/);

  await assert.rejects(
    () => repository.commitServiceAccountDeletion(testStoredServiceAccount(), testStoredUser(), {
      eventType: "auth.service_account_deleted",
      actorUserId: "admin-1"
    }),
    /simulated SQL failure/
  );
  assert.deepEqual(
    calls.filter((call) => ["begin", "commit", "rollback"].includes(call.sql)).map((call) => call.sql),
    ["begin", "rollback"]
  );
});

test("PostgresPlatformAuthRepository commits service-account create and update aggregates atomically", async () => {
  for (const operation of ["create", "update"] as const) {
    const { repository, calls } = fakeRepository();
    const account = testStoredServiceAccount();
    const user = testStoredUser();

    await repository.commitServiceAccountLifecycle(account, user, operation, {
      eventType: `auth.service_account_${operation}d`,
      actorUserId: "admin-1",
      payload: { serviceAccountId: account.serviceAccountId }
    }, operation === "update" ? account.updatedAt : undefined, operation === "update" ? user.updatedAt : undefined);

    assert.deepEqual(
      calls.filter((call) => ["begin", "commit", "rollback"].includes(call.sql)).map((call) => call.sql),
      ["begin", "commit"]
    );
    assert.ok(calls.some((call) => (operation === "create"
      ? /insert into platform_auth_users/
      : /update platform_auth_users/).test(call.sql)));
    assert.ok(calls.some((call) => (operation === "create"
      ? /insert into platform_auth_service_accounts/
      : /update platform_auth_service_accounts/).test(call.sql)));
    assert.ok(calls.some((call) => /insert into platform_auth_events/.test(call.sql)));
    if (operation === "update") {
      const userUpdate = findSqlCall(calls, /update platform_auth_users/);
      const accountUpdate = findSqlCall(calls, /update platform_auth_service_accounts/);
      assert.match(userUpdate.sql, /and updated_at = \$21::timestamptz/);
      assert.equal(userUpdate.params?.[20], user.updatedAt);
      assert.match(accountUpdate.sql, /and updated_at = \$9::timestamptz/);
      assert.equal(accountUpdate.params?.[8], account.updatedAt);
    }
  }
});

test("PostgresPlatformAuthRepository rolls back service-account create or update when audit fails", async () => {
  for (const operation of ["create", "update"] as const) {
    const { repository, calls } = fakeRepository([], /insert into platform_auth_events/);

    await assert.rejects(
      () => repository.commitServiceAccountLifecycle(
        testStoredServiceAccount(),
        testStoredUser(),
        operation,
        { eventType: `auth.service_account_${operation}d`, actorUserId: "admin-1" }
      ),
      /simulated SQL failure/
    );
    assert.deepEqual(
      calls.filter((call) => ["begin", "commit", "rollback"].includes(call.sql)).map((call) => call.sql),
      ["begin", "rollback"]
    );
  }
});

test("PostgresPlatformAuthRepository bounds session list reads in SQL", async () => {
  const { repository, calls } = fakeRepository();

  await repository.listSessions(undefined, {
    organizationId: "org-acme",
    spaceId: "space-lab"
  }, { limit: 25 });

  assert.match(calls[0]?.sql, /set_config\('foundry\.organization_id'/);
  assert.deepEqual(calls[0]?.params, ["org-acme", "space-lab", ""]);
  assert.match(calls[1]?.sql, /from platform_auth_sessions/);
  assert.match(calls[1]?.sql, /organization_id = \$1 and space_id = \$2/);
  assert.match(calls[1]?.sql, /order by issued_at desc, session_id desc/);
  assert.match(calls[1]?.sql, /limit \$3/);
  assert.deepEqual(calls[1]?.params, ["org-acme", "space-lab", 25]);
});

test("PostgresPlatformAuthRepository bounds user session list reads in SQL", async () => {
  const { repository, calls } = fakeRepository();

  await repository.listSessions("user-1", {
    organizationId: "org-acme",
    spaceId: "space-lab"
  }, { limit: 10 });

  assert.match(calls[1]?.sql, /organization_id = \$1 and space_id = \$2 and user_id = \$3/);
  assert.match(calls[1]?.sql, /limit \$4/);
  assert.deepEqual(calls[1]?.params, ["org-acme", "space-lab", "user-1", 10]);
});

test("PostgresPlatformAuthRepository pages active sessions with a stable tuple cursor", async () => {
  const { repository, calls } = fakeRepository();

  await repository.listSessions(undefined, {
    organizationId: "org-acme",
    spaceId: "space-lab"
  }, {
    activeOnly: true,
    cursorIssuedAt: "2026-07-01T00:00:00.000Z",
    cursorSessionId: "session-20",
    limit: 21
  });

  assert.match(calls[1]?.sql, /revoked_at is null and expires_at > now\(\)/);
  assert.match(calls[1]?.sql, /\(issued_at, session_id\) < \(\$3::timestamptz, \$4\)/);
  assert.match(calls[1]?.sql, /limit \$5/);
  assert.deepEqual(calls[1]?.params, [
    "org-acme",
    "space-lab",
    "2026-07-01T00:00:00.000Z",
    "session-20",
    21
  ]);
});

test("PostgresPlatformAuthRepository returns exact tenant session counts", async () => {
  const { repository, calls } = fakeRepository([{ total: 140, active: 12 }]);

  const counts = await repository.countSessions({
    organizationId: "org-acme",
    spaceId: "space-lab"
  });

  assert.deepEqual(counts, { active: 12, total: 140 });
  assert.match(calls[1]?.sql, /count\(\*\)::int as total/);
  assert.match(calls[1]?.sql, /count\(\*\) filter \(where revoked_at is null and expires_at > now\(\)\)::int as active/);
});

test("PostgresPlatformAuthRepository writes audit events under the event tenant", async () => {
  const { repository, calls } = fakeRepository();

  await repository.appendEvent({
    eventType: "auth.login",
    userId: "user-1",
    sessionId: "session-1",
    organizationId: "org-acme",
    spaceId: "space-lab"
  });

  assert.match(calls[0]?.sql, /set_config\('foundry\.organization_id'/);
  assert.deepEqual(calls[0]?.params, ["org-acme", "space-lab", ""]);
  assert.match(calls[1]?.sql, /insert into platform_auth_events/);
  assert.deepEqual(calls[1]?.params?.slice(4, 6), ["org-acme", "space-lab"]);
});

test("PostgresPlatformAuthRepository scopes audit event pages explicitly", async () => {
  const { repository, calls } = fakeRepository();

  await repository.listEvents({
    userId: "user-1",
    eventType: "auth.login",
    cursorCreatedAt: "2026-07-11T00:00:00.000Z",
    cursorEventId: "42",
    limit: 25
  }, {
    organizationId: "org-acme",
    spaceId: "space-lab"
  });

  assert.match(calls[0]?.sql, /set_config\('foundry\.organization_id'/);
  assert.deepEqual(calls[0]?.params, ["org-acme", "space-lab", ""]);
  assert.match(calls[1]?.sql, /from platform_auth_events/);
  assert.match(calls[1]?.sql, /organization_id = \$1/);
  assert.match(calls[1]?.sql, /space_id = \$2/);
  assert.match(calls[1]?.sql, /user_id = \$3/);
  assert.match(calls[1]?.sql, /event_type = \$4/);
  assert.match(calls[1]?.sql, /\(created_at, event_id\) < \(\$5::timestamptz, \$6\)/);
  assert.match(calls[1]?.sql, /order by created_at desc, event_id desc/);
  assert.match(calls[1]?.sql, /limit \$7/);
  assert.deepEqual(calls[1]?.params, ["org-acme", "space-lab", "user-1", "auth.login", "2026-07-11T00:00:00.000Z", "42", 25]);

  await repository.countEvents({ userId: "user-1", eventType: "auth.login" }, {
    organizationId: "org-acme",
    spaceId: "space-lab"
  });
  const countCall = findSqlCall(calls, /select event_type, count\(\*\)::int as count/);
  assert.match(countCall.sql, /group by event_type/);
  assert.deepEqual(countCall.params, ["org-acme", "space-lab", "user-1", "auth.login"]);
});

test("PostgresPlatformAuthRepository stores identity sources under the source tenant", async () => {
  const { repository, calls } = fakeRepository();
  const source: PlatformAuthStoredIdentitySource = {
    sourceId: "source-acme",
    realmId: "acme",
    name: "acme",
    displayName: "ACME SSO",
    organizationId: "org-acme",
    defaultSpaceId: "space-lab",
    type: "oidc",
    status: "active",
    authenticationMode: "external_sso",
    userProvisioning: "just_in_time",
    groupProvisioning: "external_managed",
    managedInPlatform: false,
    loginEnabled: true,
    issuer: "https://login.example.com",
    createdAt: "2026-06-06T00:00:00.000Z",
    updatedAt: "2026-06-06T00:00:00.000Z"
  };

  await repository.createIdentitySource(source);

  assert.match(calls[0]?.sql, /set_config\('foundry\.organization_id'/);
  assert.deepEqual(calls[0]?.params, ["org-acme", "space-lab", ""]);
  const insertCall = findSqlCall(calls, /insert into platform_auth_identity_sources/);
  assert.match(insertCall.sql, /organization_id, default_space_id/);
  assert.deepEqual(insertCall.params?.slice(14, 16), ["org-acme", "space-lab"]);
});

test("PostgresPlatformAuthRepository commits every identity-source lifecycle mutation with audit", async () => {
  for (const operation of ["create", "update", "delete"] as const) {
    const { repository, calls } = fakeRepository();
    const source = testStoredIdentitySource();

    await repository.commitIdentitySourceLifecycle(source, operation, {
      eventType: `auth.identity_source_${operation}d`,
      actorUserId: "admin-1",
      payload: { realmId: source.realmId }
    }, operation === "create" ? undefined : source.updatedAt);

    assert.deepEqual(
      calls.filter((call) => ["begin", "commit", "rollback"].includes(call.sql)).map((call) => call.sql),
      ["begin", "commit"]
    );
    const mutationPattern = operation === "create"
      ? /insert into platform_auth_identity_sources/
      : operation === "update"
        ? /update platform_auth_identity_sources/
        : /delete from platform_auth_identity_sources/;
    assert.ok(calls.some((call) => mutationPattern.test(call.sql)));
    assert.ok(calls.some((call) => /insert into platform_auth_events/.test(call.sql)));
    if (operation === "update") {
      const updateCall = findSqlCall(calls, /update platform_auth_identity_sources/);
      assert.match(updateCall.sql, /and updated_at = \$16::timestamptz/);
      assert.equal(updateCall.params?.[15], source.updatedAt);
    }
    if (operation === "delete") {
      const deleteCall = findSqlCall(calls, /delete from platform_auth_identity_sources/);
      assert.match(deleteCall.sql, /and updated_at = \$4::timestamptz/);
      assert.equal(deleteCall.params?.[3], source.updatedAt);
    }
  }
});

test("PostgresPlatformAuthRepository rolls back identity-source mutations when audit fails", async () => {
  const { repository, calls } = fakeRepository([], /insert into platform_auth_events/);

  await assert.rejects(
    () => repository.commitIdentitySourceLifecycle(testStoredIdentitySource(), "update", {
      eventType: "auth.identity_source_updated",
      actorUserId: "admin-1"
    }),
    /simulated SQL failure/
  );
  assert.deepEqual(
    calls.filter((call) => ["begin", "commit", "rollback"].includes(call.sql)).map((call) => call.sql),
    ["begin", "rollback"]
  );
});

function fakeRepository(sessionCountRows: unknown[] = [], failSql?: RegExp) {
  const calls: Array<{ sql: string; params?: unknown[] }> = [];
  const client = {
    query: async (sql: string, params?: unknown[]) => {
      calls.push({ sql, params });
      if (failSql?.test(sql)) throw new Error("simulated SQL failure");
      if (sql.includes("count(*)::int as total")) {
        return { rows: sessionCountRows, rowCount: sessionCountRows.length };
      }
      if (sql.includes("count(*)::int as count")) {
        return { rows: sessionCountRows, rowCount: sessionCountRows.length };
      }
      if (/select 1 from platform_auth_service_accounts/.test(sql)) {
        return { rows: [{ ok: 1 }], rowCount: 1 };
      }
      return {
        rows: [],
        rowCount: /(?:insert into|update|delete from) platform_auth_(?:sessions|users|groups|api_keys|service_accounts|identity_sources)/.test(sql) ? 1 : 0
      };
    },
    release: () => undefined
  };
  const repository = Object.create(PostgresPlatformAuthRepository.prototype) as {
    pool: {
      connect: () => Promise<typeof client>;
      query: (sql: string, params?: unknown[]) => Promise<{ rows: unknown[]; rowCount: number }>;
    };
  };
  repository.pool = {
    connect: async () => client,
    query: async (sql: string, params?: unknown[]) => {
      calls.push({ sql, params });
      if (sql.includes("count(*)::int as total")) {
        return { rows: sessionCountRows, rowCount: sessionCountRows.length };
      }
      if (sql.includes("count(*)::int as count")) {
        return { rows: sessionCountRows, rowCount: sessionCountRows.length };
      }
      return {
        rows: [],
        rowCount: /(?:insert into|update|delete from) platform_auth_(?:sessions|users|groups|api_keys|service_accounts|identity_sources)/.test(sql) ? 1 : 0
      };
    }
  };
  return { repository: repository as unknown as PostgresPlatformAuthRepository, calls };
}

function testStoredUser(): PlatformAuthStoredUser {
  return {
    userId: "user-1",
    username: "user-one",
    usernameNormalized: "user-one",
    displayName: "User One",
    passwordHash: "password-hash",
    passwordAlgorithm: "scrypt",
    passwordUpdatedAt: "2026-06-06T00:00:00.000Z",
    status: "active",
    roles: ["operator"],
    groups: ["group-ops"],
    permissions: [],
    realmId: "internal",
    organizationId: "org-acme",
    defaultSpaceId: "space-lab",
    externalIdentities: [],
    mfa: { totpEnabled: false },
    createdAt: "2026-06-01T00:00:00.000Z",
    updatedAt: "2026-06-06T00:00:00.000Z"
  };
}

function testStoredSession(): PlatformAuthStoredSession {
  return {
    sessionId: "session-external-1",
    userId: "user-1",
    organizationId: "org-acme",
    spaceId: "space-lab",
    tokenHash: "token-hash",
    issuedAt: "2026-06-06T00:00:00.000Z",
    expiresAt: "2026-06-07T00:00:00.000Z",
    lastSeenAt: "2026-06-06T00:00:00.000Z",
    credentialSource: "cookie"
  };
}

function testStoredGroup(): PlatformAuthStoredGroup {
  return {
    groupId: "group-ops",
    name: "operators",
    nameNormalized: "operators",
    displayName: "Operators",
    status: "active",
    roles: ["operator"],
    permissions: [],
    realmId: "internal",
    organizationId: "org-acme",
    defaultSpaceId: "space-lab",
    createdAt: "2026-06-01T00:00:00.000Z",
    updatedAt: "2026-06-06T00:00:00.000Z"
  };
}

function testStoredServiceAccount(): PlatformAuthStoredServiceAccount {
  return {
    serviceAccountId: "service-account-1",
    userId: "user-1",
    name: "pipeline-runner",
    nameNormalized: "pipeline-runner",
    displayName: "Pipeline runner",
    status: "active",
    organizationId: "org-acme",
    defaultSpaceId: "space-lab",
    createdBy: "admin-1",
    createdAt: "2026-06-01T00:00:00.000Z",
    updatedAt: "2026-06-06T00:00:00.000Z"
  };
}

function testStoredApiKey(revoked = false): PlatformAuthStoredApiKey {
  return {
    apiKeyId: "api-key-1",
    serviceAccountId: "service-account-1",
    userId: "user-1",
    name: "automation",
    tokenHash: "hash",
    tokenPrefix: "fpat_1234",
    status: revoked ? "revoked" : "active",
    organizationId: "org-acme",
    spaceId: "space-lab",
    createdBy: "admin-1",
    createdAt: "2026-06-01T00:00:00.000Z",
    updatedAt: "2026-06-06T00:00:00.000Z",
    ...(revoked ? {
      revokedAt: "2026-06-06T00:00:00.000Z",
      revokedBy: "admin-1",
      revokedReason: "admin_revoked"
    } : {})
  };
}

function testStoredIdentitySource(): PlatformAuthStoredIdentitySource {
  return {
    sourceId: "source-acme",
    realmId: "acme",
    name: "acme",
    displayName: "ACME SSO",
    organizationId: "org-acme",
    defaultSpaceId: "space-lab",
    type: "oidc",
    status: "active",
    authenticationMode: "external_sso",
    userProvisioning: "just_in_time",
    groupProvisioning: "external_managed",
    managedInPlatform: false,
    loginEnabled: true,
    issuer: "https://login.example.com",
    createdAt: "2026-06-06T00:00:00.000Z",
    updatedAt: "2026-06-06T00:00:00.000Z"
  };
}

type RecordedSqlCall = { sql: string; params?: unknown[] };

function findSqlCall(calls: RecordedSqlCall[], pattern: RegExp): RecordedSqlCall {
  const call = calls.find((candidate) => pattern.test(candidate.sql));
  assert.ok(call, `Expected a SQL call matching ${pattern}`);
  return call;
}

function findSqlCalls(calls: RecordedSqlCall[], pattern: RegExp): RecordedSqlCall[] {
  return calls.filter((candidate) => pattern.test(candidate.sql));
}

function fakeAuthorizationModelRepository(): PostgresPlatformAuthRepository {
  const results = [
    { rows: [{ permission_id: "platform.admin", label: "Platform administration", description: "", category: "Platform security", grants_all: true, built_in: true }], rowCount: 1 },
    { rows: [
      { role_id: "operator", label: "Platform operator", description: "Default role", built_in: true },
      { role_id: "platform-admin", label: "Platform administrator", description: "Full platform administration role", built_in: true }
    ], rowCount: 2 },
    { rows: [
      { role_id: "platform-admin", permission_id: "platform.admin" }
    ], rowCount: 1 },
    { rows: [], rowCount: 0 },
    { rows: [], rowCount: 0 },
    { rows: [], rowCount: 0 },
    { rows: [], rowCount: 0 }
  ];
  const repository = Object.create(PostgresPlatformAuthRepository.prototype) as {
    pool: { query: () => Promise<{ rows: unknown[]; rowCount: number }> };
  };
  repository.pool = {
    query: async () => results.shift() ?? { rows: [], rowCount: 0 }
  };
  return repository as unknown as PostgresPlatformAuthRepository;
}

function restoreEnv(key: string, value: string | undefined) {
  if (value === undefined) {
    delete process.env[key];
  } else {
    process.env[key] = value;
  }
}
