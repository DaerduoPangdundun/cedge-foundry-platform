import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { agentRecord } from "../../../../data_connection/connectors/service.test_support.js";
import {
  PostgresDataConnectionConnectorAgentPersistence,
  upsertPostgresDataConnectionConnectorAgent
} from "../domains/platform_persistence_postgres_connector_agents.js";

const TENANT = { organizationId: "org-one", spaceId: "space-one" } as const;

describe("PostgreSQL connector agent persistence", () => {
  it("stores normalized dispatch columns beside the governed payload", async () => {
    const queries: Array<{ sql: string; params?: unknown[] }> = [];
    const client = postgresClient(async (sql, params) => {
      queries.push({ sql, params });
      return { rows: [], rowCount: 0 };
    });
    const agent = dispatchableAgent("agent-upsert");

    await upsertPostgresDataConnectionConnectorAgent(client as never, {
      kind: "data-connection.connector-agent.upsert",
      namespace: "runtime-one",
      ...TENANT,
      agent
    });

    const insert = queries.find((query) => query.sql.includes("insert into platform_data_connection_connector_agents"));
    assert.ok(insert);
    assert.match(insert.sql, /connector_ids/);
    assert.match(insert.sql, /lease_expires_at/);
    assert.match(insert.sql, /dispatch_egress_decision/);
    assert.equal(insert.params?.length, 17);
    assert.equal(insert.params?.[6], "platform_calls_agent");
    assert.deepEqual(insert.params?.[8], ["test.connector"]);
    assert.equal(insert.params?.[13], "allowed");
  });

  it("selects one indexed lease-valid agent for a connector without listing the registry", async () => {
    const queries: Array<{ sql: string; params?: unknown[] }> = [];
    const agent = dispatchableAgent("agent-selected");
    const pool = {
      connect: async () => postgresClient(async (sql, params) => {
        queries.push({ sql, params });
        if (sql.includes("from platform_data_connection_connector_agents")) {
          return { rows: [{ payload: agent }], rowCount: 1 };
        }
        return { rows: [], rowCount: 0 };
      })
    };
    const persistence = new PostgresDataConnectionConnectorAgentPersistence(pool as never, async () => undefined);

    const selected = await persistence.findDispatchableConnectorAgent(
      "runtime-one",
      "test.connector",
      "2026-06-13T00:00:00.000Z",
      TENANT
    );

    assert.equal(selected?.agentId, "agent-selected");
    const query = queries.find((entry) => entry.sql.includes("from platform_data_connection_connector_agents"));
    assert.ok(query);
    assert.match(query.sql, /connector_ids @> array\[\$4\]::text\[\]/);
    assert.match(query.sql, /lease_expires_at > \$5::timestamptz/);
    assert.match(query.sql, /limit 1/);
    assert.deepEqual(query.params, [
      "org-one",
      "space-one",
      "runtime-one",
      "test.connector",
      "2026-06-13T00:00:00.000Z"
    ]);
  });
});

function dispatchableAgent(agentId: string) {
  return agentRecord({
    agentId,
    connectorIds: ["test.connector"],
    dispatchEgress: {
      kind: "data_connection_connector_agent_dispatch_egress",
      decision: "allowed",
      rule: "allowlisted_host",
      evaluatedAt: "2026-06-13T00:00:00.000Z",
      endpoint: "http://agent.example:62100",
      protocol: "http",
      hostname: "agent.example",
      diagnostics: []
    }
  });
}

function postgresClient(
  query: (sql: string, params?: unknown[]) => Promise<{ rows: unknown[]; rowCount: number }>
) {
  return {
    query,
    release: () => undefined
  };
}
