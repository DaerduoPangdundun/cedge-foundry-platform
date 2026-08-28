import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  queryPostgresTenant,
  queryPostgresTenantWithTimeout,
  setPostgresTenantContext,
  withPostgresTenantClient
} from "../platform_persistence_postgres_tenant.js";

describe("postgres tenant context", () => {
  it("sets organization and space session variables on the same client", async () => {
    const queries: Array<{ sql: string; params?: readonly unknown[] }> = [];
    const tenant = await setPostgresTenantContext({
      query: async (sql: string, params?: unknown[]) => {
        queries.push({ sql, params });
        return emptyQueryResult();
      }
    }, { organizationId: "org-a", spaceId: "space-a" });

    assert.deepEqual(tenant, { organizationId: "org-a", spaceId: "space-a" });
    assert.equal(queries.length, 1);
    assert.match(queries[0]?.sql ?? "", /set_config\('foundry\.organization_id'/);
    assert.match(queries[0]?.sql ?? "", /foundry\.object_security_plan/);
    assert.deepEqual(queries[0]?.params, ["org-a", "space-a", ""]);
  });

  it("resets tenant context before releasing a successful checked-out client", async () => {
    const clientQueries: Array<{ sql: string; params?: unknown[] }> = [];
    const releases: Array<Error | boolean | undefined> = [];
    const client = {
      query: async (sql: string, params?: unknown[]) => {
        clientQueries.push({ sql, params });
        return emptyQueryResult({ ok: true });
      },
      release: (error?: Error | boolean) => {
        releases.push(error);
      }
    };
    const pool = {
      connect: async () => client
    };

    await queryPostgresTenant(
      pool as never,
      { organizationId: "org-a", spaceId: "space-a" },
      "select * from platform_records where organization_id = $1",
      ["org-a"]
    );

    assert.deepEqual(releases, [undefined]);
    assert.equal(clientQueries.length, 3);
    assert.match(clientQueries[0]?.sql ?? "", /set_config/);
    assert.equal(clientQueries[1]?.sql, "select * from platform_records where organization_id = $1");
    assert.match(clientQueries[2]?.sql ?? "", /set_config\('foundry\.organization_id', '', false\)/);
    assert.match(clientQueries[2]?.sql ?? "", /set_config\('foundry\.object_security_plan', '', false\)/);

    const result = await withPostgresTenantClient(
      pool as never,
      { organizationId: "org-b", spaceId: "space-b" },
      async (_client, tenant) => tenant
    );
    assert.deepEqual(result, { organizationId: "org-b", spaceId: "space-b" });
    assert.deepEqual(releases, [undefined, undefined]);
    assert.equal(clientQueries.length, 5);
    assert.match(clientQueries[3]?.sql ?? "", /set_config/);
    assert.match(clientQueries[4]?.sql ?? "", /set_config\('foundry\.organization_id', '', false\)/);
  });

  it("binds one principal plan and rejects mixed authorities", async () => {
    const calls: Array<{ sql: string; params?: unknown[] }> = [];
    const security = {
      kind: "object_security" as const,
      objectTypes: [{ id: "Passenger" }] as never,
      principal: { id: "user-1", markingIds: ["VIP"] }
    };
    await setPostgresTenantContext({
      query: async (sql: string, params?: unknown[]) => {
        calls.push({ sql, params });
        return emptyQueryResult();
      }
    }, { organizationId: "org-a", spaceId: "space-a", security });
    const context = JSON.parse(String(calls[0]?.params?.[2]));
    assert.equal(context.kind, "object_security");
    assert.equal(context.principal.id, "user-1");
    assert.equal(context.objectTypes[0].id, "Passenger");

    await assert.rejects(
      setPostgresTenantContext({ query: async () => emptyQueryResult() }, {
        organizationId: "org-a",
        spaceId: "space-a",
        sourceSecurity: security,
        linkedSecurity: { ...security, principal: { id: "user-2" } }
      }),
      /must share one authoritative principal context/
    );
  });

  it("resets tenant context and safely releases the client when the task throws", async () => {
    const taskError = new Error("business query failed");
    const clientQueries: Array<{ sql: string; params?: unknown[] }> = [];
    const releases: Array<Error | boolean | undefined> = [];
    const client = {
      query: async (sql: string, params?: unknown[]) => {
        clientQueries.push({ sql, params });
        return emptyQueryResult();
      },
      release: (error?: Error | boolean) => {
        releases.push(error);
      }
    };

    await assert.rejects(
      withPostgresTenantClient(
        { connect: async () => client } as never,
        { organizationId: "org-a", spaceId: "space-a" },
        async (checkedOutClient) => {
          await checkedOutClient.query("select broken_business_query()");
          throw taskError;
        }
      ),
      (error: unknown) => error === taskError
    );

    assert.deepEqual(releases, [undefined]);
    assert.equal(clientQueries.length, 3);
    assert.equal(clientQueries[1]?.sql, "select broken_business_query()");
    assert.match(clientQueries[2]?.sql ?? "", /set_config\('foundry\.organization_id', '', false\)/);
  });

  it("destroys the checked-out client when tenant cleanup fails", async () => {
    const cleanupError = new Error("tenant cleanup failed");
    const releases: Array<Error | boolean | undefined> = [];
    const client = {
      query: async (sql: string, params?: unknown[]) => {
        if (params === undefined && sql.includes("set_config('foundry.organization_id', '', false)")) {
          throw cleanupError;
        }
        return emptyQueryResult();
      },
      release: (error?: Error | boolean) => {
        releases.push(error);
      }
    };

    await assert.rejects(
      withPostgresTenantClient(
        { connect: async () => client } as never,
        { organizationId: "org-a", spaceId: "space-a" },
        async () => "saved"
      ),
      (error: unknown) => error === cleanupError
    );

    assert.deepEqual(releases, [cleanupError]);
  });

  it("preserves the business error while destroying the client when cleanup also fails", async () => {
    const businessError = new Error("business query failed");
    const cleanupError = new Error("tenant cleanup failed");
    const releases: Array<Error | boolean | undefined> = [];
    const client = {
      query: async (sql: string, params?: unknown[]) => {
        if (params === undefined && sql.includes("set_config('foundry.organization_id', '', false)")) {
          throw cleanupError;
        }
        return emptyQueryResult();
      },
      release: (error?: Error | boolean) => {
        releases.push(error);
      }
    };

    await assert.rejects(
      withPostgresTenantClient(
        { connect: async () => client } as never,
        { organizationId: "org-a", spaceId: "space-a" },
        async () => {
          throw businessError;
        }
      ),
      (error: unknown) => error === businessError
    );

    assert.deepEqual(releases, [cleanupError]);
  });

  it("applies and restores a server-side statement timeout", async () => {
    const calls: Array<{ sql: string; params?: unknown[] }> = [];
    let released = false;
    const client = {
      query: async (sql: string, params?: unknown[]) => {
        calls.push({ sql, params });
        if (sql.includes("current_setting")) return { rows: [{ statement_timeout: "30s" }], rowCount: 1 };
        if (sql === "select payload from governed_spatial_read") return { rows: [{ payload: "ok" }], rowCount: 1 };
        return { rows: [], rowCount: 0 };
      },
      release: () => { released = true; }
    };

    const result = await queryPostgresTenantWithTimeout(
      { connect: async () => client } as never,
      { organizationId: "org-a", spaceId: "space-a" },
      1_234,
      "select payload from governed_spatial_read"
    );

    assert.equal(result.rows[0]?.payload, "ok");
    assert.equal(calls.some((call) => call.params?.[0] === "1234ms"), true);
    assert.equal(calls.some((call) => call.params?.[0] === "30s"), true);
    assert.equal(released, true);
  });

  it("restores the timeout and releases the client after query failure", async () => {
    const configured: string[] = [];
    let releasedWithError = false;
    const client = {
      query: async (sql: string, params?: unknown[]) => {
        if (sql.includes("current_setting")) return { rows: [{ statement_timeout: "30s" }], rowCount: 1 };
        if (sql.includes("set_config('statement_timeout'")) {
          configured.push(String(params?.[0]));
          return { rows: [], rowCount: 0 };
        }
        if (sql === "select fail") throw new Error("statement timeout");
        return { rows: [], rowCount: 0 };
      },
      release: (error?: Error) => { releasedWithError = Boolean(error); }
    };

    await assert.rejects(
      queryPostgresTenantWithTimeout(
        { connect: async () => client } as never,
        { organizationId: "org-a", spaceId: "space-a" },
        500,
        "select fail"
      ),
      /statement timeout/
    );
    assert.deepEqual(configured, ["500ms", "30s"]);
    assert.equal(releasedWithError, false);
  });
});

function emptyQueryResult<T extends Record<string, unknown> = Record<string, never>>(...rows: T[]) {
  return {
    command: "SELECT",
    rowCount: rows.length,
    oid: 0,
    fields: [],
    rows
  };
}
