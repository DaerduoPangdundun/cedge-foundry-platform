import assert from "node:assert/strict";
import test from "node:test";
import { PostgresPlatformAuthRepository } from "./platform_auth_postgres_repository.js";
import { PLATFORM_AUTH_SESSION_LAST_SEEN_WRITE_INTERVAL_MS } from "./platform_auth_session_model.js";

test("Postgres auth session activity writes are tenant-scoped and database-throttled", async () => {
  const calls: Array<{ sql: string; params?: unknown[] }> = [];
  const client = {
    query: async (sql: string, params?: unknown[]) => {
      calls.push({ sql, params });
      return { rows: [], rowCount: sql.includes("update platform_auth_sessions") ? 1 : 0 };
    },
    release: () => undefined
  };
  const repository = Object.create(PostgresPlatformAuthRepository.prototype) as {
    pool: { connect: () => Promise<typeof client> };
  };
  repository.pool = { connect: async () => client };

  await (repository as unknown as PostgresPlatformAuthRepository).updateSessionSeen(
    "session-one",
    "2026-08-10T00:01:00.000Z",
    { organizationId: "org-one", spaceId: "space-one" }
  );

  const update = calls.find((call) => call.sql.includes("update platform_auth_sessions"));
  assert.ok(update);
  assert.match(update.sql, /organization_id = \$3/);
  assert.match(update.sql, /space_id = \$4/);
  assert.match(update.sql, /last_seen_at <= \$2::timestamptz - \(\$5::double precision \* interval '1 millisecond'\)/);
  assert.deepEqual(update.params, [
    "session-one",
    "2026-08-10T00:01:00.000Z",
    "org-one",
    "space-one",
    PLATFORM_AUTH_SESSION_LAST_SEEN_WRITE_INTERVAL_MS
  ]);
});
