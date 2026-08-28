import assert from "node:assert/strict";
import test from "node:test";
import { seedPlatformAdminRecord } from "./platform_admin_seed_service.mjs";

const input = {
  displayName: "Platform Admin",
  email: null,
  emailNormalized: null,
  now: "2026-07-11T00:00:00.000Z",
  organizationId: "platform",
  passwordAlgorithm: "scrypt_sha256_v1",
  passwordHash: "scrypt_sha256_v1$salt$hash",
  realmId: "internal",
  spaceId: "platform-default",
  userId: "user_admin",
  username: "admin",
  usernameNormalized: "admin"
};

test("reseeding an existing administrator revokes sessions and records a password reset", async () => {
  const calls = [];
  const client = fakeClient(calls, { existingUserId: "persisted_admin", revokedSessions: 3 });

  const result = await seedPlatformAdminRecord(client, input);

  assert.deepEqual(result, {
    created: false,
    persistedUserId: "persisted_admin",
    revokedSessions: 3
  });
  const revoke = calls.find((call) => call.sql.includes("update platform_auth_sessions"));
  assert.deepEqual(revoke?.values, ["persisted_admin"]);
  const userWrite = calls.find((call) => call.sql.includes("insert into platform_auth_users"));
  assert.match(userWrite?.sql ?? "", /array\['platform-admin'\]::text\[\]/);
  assert.doesNotMatch(userWrite?.sql ?? "", /\bgroups\b/);
  assert.match(userWrite?.sql ?? "", /array_remove\(array_remove\(platform_auth_users\.roles, 'admin'\), 'operator'\)/);
  const event = calls.find((call) => call.sql.includes("insert into platform_auth_events"));
  assert.equal(event?.values[0], "auth.password_reset");
  assert.equal(event?.values[1], "persisted_admin");
  assert.deepEqual(JSON.parse(event?.values[4]), {
    source: "seed_platform_admin",
    username: "admin",
    displayName: "Platform Admin",
    emailConfigured: false,
    revokedSessions: 3
  });
  assert.equal(calls.at(-1)?.sql, "commit");
});

test("initial administrator seeding does not run a redundant session update", async () => {
  const calls = [];
  const client = fakeClient(calls, { existingUserId: null });

  const result = await seedPlatformAdminRecord(client, input);

  assert.deepEqual(result, {
    created: true,
    persistedUserId: "user_admin",
    revokedSessions: 0
  });
  assert.equal(calls.some((call) => call.sql.includes("update platform_auth_sessions")), false);
  const event = calls.find((call) => call.sql.includes("insert into platform_auth_events"));
  assert.equal(event?.values[0], "auth.platform_admin_seeded");
});

test("audit failure rolls back the password and session changes together", async () => {
  const calls = [];
  const client = fakeClient(calls, { existingUserId: "persisted_admin", failAudit: true });

  await assert.rejects(
    () => seedPlatformAdminRecord(client, input),
    /simulated audit failure/
  );

  assert.equal(calls.some((call) => call.sql === "commit"), false);
  assert.equal(calls.at(-1)?.sql, "rollback");
});

function fakeClient(calls, options) {
  return {
    async query(sql, values = []) {
      const normalizedSql = String(sql).trim();
      calls.push({ sql: normalizedSql, values });
      if (normalizedSql.startsWith("select user_id")) {
        return options.existingUserId
          ? { rowCount: 1, rows: [{ user_id: options.existingUserId }] }
          : { rowCount: 0, rows: [] };
      }
      if (normalizedSql.startsWith("insert into platform_auth_users")) {
        return { rowCount: 1, rows: [{ user_id: options.existingUserId ?? input.userId }] };
      }
      if (normalizedSql.startsWith("update platform_auth_sessions")) {
        return { rowCount: options.revokedSessions ?? 0, rows: [] };
      }
      if (normalizedSql.startsWith("insert into platform_auth_events") && options.failAudit) {
        throw new Error("simulated audit failure");
      }
      return { rowCount: 0, rows: [] };
    }
  };
}
