import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { evaluateDataConnectionNetworkEgress, type DataConnectionNetworkEgressPolicy } from "#shared/data-connection";
import { createPostgresConnectorAdapter } from "../built_in.js";
import { createDataConnectionConnectorRegistry } from "../registry.js";
import { postgresDataConnectionConnectorCatalog } from "./postgres_connector_catalog.js";
import {
  postgresProjectCredential,
  postgresSourceConfig,
  postgresSourceConfigFromProject
} from "./postgres_connector_config.js";
import {
  createPostgresInstanceConnectorAdapter,
  postgresTableFromObjectRef,
  postgresTableRef
} from "./postgres_instance_adapter.js";
import { estimateRows, postgresHealth } from "./postgres_connector_client.js";
import {
  inspectPostgresCdcCapability,
  parseTestDecodingChange,
  postgresCdcBatch
} from "./postgres_cdc.js";

const POSTGRES_ENV_KEYS = [
  "PLATFORM_POSTGRES_SOURCE_URL",
  "POSTGRES_SOURCE_URL",
  "FOUNDRY_DATABASE_URL",
  "DATABASE_URL",
  "PLATFORM_POSTGRES_SOURCE_SCHEMA",
  "PLATFORM_POSTGRES_SOURCE_TABLE",
  "PLATFORM_POSTGRES_SOURCE_PREVIEW_LIMIT",
  "PLATFORM_POSTGRES_SOURCE_TIMEOUT_MS",
  "PLATFORM_POSTGRES_SOURCE_CDC_SLOT",
  "PLATFORM_POSTGRES_SOURCE_CDC_BATCH_SIZE"
];

async function withPostgresEnv<T>(overrides: Record<string, string>, run: () => Promise<T>): Promise<T> {
  const original = new Map(POSTGRES_ENV_KEYS.map((key) => [key, process.env[key]]));
  try {
    for (const key of POSTGRES_ENV_KEYS) delete process.env[key];
    for (const [key, value] of Object.entries(overrides)) process.env[key] = value;
    return await run();
  } finally {
    for (const key of POSTGRES_ENV_KEYS) {
      const value = original.get(key);
      if (value === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = value;
      }
    }
  }
}

describe("postgres data connection connector", () => {
  it("publishes no PostgreSQL runtime resources without explicit source configuration", async () => {
    await withPostgresEnv({}, async () => {
      const connector = createPostgresConnectorAdapter();
      const registry = createDataConnectionConnectorRegistry({ adapters: [connector] });
      const catalog = await connector.catalog("2026-06-04T00:00:00.000Z");

      assert.deepEqual(registry.gaps, []);
      assert.equal(connector.manifest.sourceTypeId, "postgresql");
      assert.deepEqual(connector.manifest.operations, ["testConnection", "discoverSources", "inspectSchema", "previewRecords", "planSync"]);
      assert.equal(connector.manifest.capabilities.includes("plan_sync"), true);
      assert.deepEqual(catalog.sources, []);
      assert.deepEqual(catalog.syncs, []);
      assert.deepEqual(catalog.agents, []);
      assert.equal(await connector.sourceSchema?.("unknown-source"), null);
      const plan = await connector.sync?.plan?.({
        operation: "planSync",
        connectorId: connector.manifest.id,
        sourceTypeId: connector.manifest.sourceTypeId,
        objectRefs: ["sync-postgresql-table-preview"]
      });
      assert.equal(plan?.operation, "planSync");
      assert.deepEqual(plan?.plans, []);
    });
  });

  it("normalizes and masks PostgreSQL endpoint configuration", async () => {
    await withPostgresEnv({
      PLATFORM_POSTGRES_SOURCE_URL: "postgres://user:secret@example.internal:5432/demo",
      PLATFORM_POSTGRES_SOURCE_SCHEMA: "not-safe.schema",
      PLATFORM_POSTGRES_SOURCE_TABLE: "valid_table",
      PLATFORM_POSTGRES_SOURCE_PREVIEW_LIMIT: "75",
      PLATFORM_POSTGRES_SOURCE_TIMEOUT_MS: "1",
      PLATFORM_POSTGRES_SOURCE_CDC_SLOT: "foundry_cdc",
      PLATFORM_POSTGRES_SOURCE_CDC_BATCH_SIZE: "750"
    }, async () => {
      const config = postgresSourceConfig();

      assert.equal(config.publicEndpoint, "postgres://example.internal:5432/demo");
      assert.equal(config.authMode, "basic");
      assert.equal(config.schema, undefined);
      assert.equal(config.table, "valid_table");
      assert.equal(config.previewLimit, 75);
      assert.equal(config.timeoutMs, 1);
      assert.equal(config.cdcSlot, "foundry_cdc");
      assert.equal(config.cdcBatchSize, 750);
    });
  });

  it("publishes the credential-masked configured PostgreSQL endpoint without generic replacement text", () => {
    const catalog = postgresDataConnectionConnectorCatalog("2026-06-04T00:00:00.000Z", {
      url: "postgres://user:secret@127.0.0.1:5432/foundry_platform",
      publicEndpoint: "postgres://127.0.0.1:5432/foundry_platform",
      schema: "public",
      table: "orders",
      previewLimit: 25,
      timeoutMs: 1,
      authMode: "basic"
    }, {
      status: "ready",
      configured: true,
      summary: "Connector runtime is reachable; scoped table preview is available.",
      diagnostics: [],
      rowCount: 3
    });

    assert.equal(catalog.sources[0]?.endpoint, "postgres://127.0.0.1:5432/foundry_platform");
    assert.equal(catalog.agents[0]?.host, "postgres://127.0.0.1:5432/foundry_platform");
  });

  it("materializes a project source config without exposing credentials in public endpoint metadata", () => {
    const credential = postgresProjectCredential(JSON.stringify({
      username: "project_user",
      password: "project_password"
    }));
    const policy: DataConnectionNetworkEgressPolicy = {
      kind: "data_connection_network_egress_policy",
      policyId: "policy-project-postgres",
      name: "Project PostgreSQL",
      mode: "direct_egress",
      status: "active",
      address: { type: "dns", value: "db.internal" },
      ports: { from: 5432, to: 5432 },
      protocols: ["postgresql"],
      agentIds: [],
      tcpLevelAllowlisting: true,
      markings: [],
      importers: { actors: ["member_user"], groups: [] },
      createdAt: "2026-06-04T00:00:00.000Z"
    };
    const config = postgresSourceConfigFromProject({
      endpoint: "db.internal:5432",
      database: "operations",
      schema: "manufacturing",
      cdcSlot: "manufacturing_cdc",
      cdcBatchSize: "1000"
    }, credential, { sourceId: "source-project-postgres", policy, attachedBy: "member_user" });

    assert.equal(config.url, "postgresql://project_user:project_password@db.internal:5432/operations");
    assert.equal(config.publicEndpoint, "postgresql://db.internal:5432/operations");
    assert.equal(config.schema, "manufacturing");
    assert.equal(config.table, undefined);
    assert.equal(config.cdcSlot, "manufacturing_cdc");
    assert.equal(config.cdcBatchSize, 1000);
    assert.equal(config.authMode, "basic");
    assert.equal(config.publicEndpoint?.includes("project_password"), false);
    assert.equal(config.networkRoute?.policy.policyId, "policy-project-postgres");
    assert.deepEqual(config.networkRoute?.destination, { protocol: "postgresql", hostname: "db.internal", port: 5432 });
    assert.equal(evaluateDataConnectionNetworkEgress({
      policy,
      binding: config.networkRoute!.binding,
      destination: { protocol: "postgresql", hostname: "replica.internal", port: 5432 }
    }).rule, "policy_binding_mismatch");
  });

  it("uses canonical schema-qualified object refs for instance table operations", () => {
    assert.equal(postgresTableRef({ schema: "public", table: "orders" }), "table:public.orders");
    assert.deepEqual(postgresTableFromObjectRef("table:public.orders"), { schema: "public", table: "orders" });
    assert.equal(postgresTableFromObjectRef("table:public.orders;drop table users"), null);
  });

  it("reports a missing network route separately from an unreachable PostgreSQL endpoint", async () => {
    const config = postgresSourceConfigFromProject({
      endpoint: "db.internal:5432",
      database: "operations"
    }, null, { sourceId: "source-project-postgres", policy: undefined });

    const health = await postgresHealth(config);

    assert.equal(health.status, "blocked");
    assert.equal(health.summary, "No active network route is configured for this PostgreSQL source.");
  });

  it("uses bounded partition-aware planner estimates instead of full-table counts", async () => {
    const statements: string[] = [];
    const client = {
      query: async (sql: string, params: unknown[]) => {
        statements.push(sql);
        assert.deepEqual(params, ["public", "orders"]);
        return { rows: [{ row_estimate: "1250000" }] };
      }
    };

    const estimate = await estimateRows(client as never, { schema: "public", table: "orders" });

    assert.equal(estimate, 1_250_000);
    assert.equal(statements[0]?.includes("pg_inherits"), true);
    assert.equal(statements[0]?.includes("n_live_tup"), true);
    assert.equal(statements[0]?.toLowerCase().includes("count(*)"), false);
  });

  it("blocks incremental instance plans and runs before reading a full table snapshot", async () => {
    const connector = createPostgresInstanceConnectorAdapter({
      sourceId: "source-project-postgres",
      sourceName: "Project PostgreSQL",
      config: {
        previewLimit: 25,
        timeoutMs: 100,
        authMode: "none"
      }
    });
    const plan = await connector.sync?.plan?.({
      operation: "planSync",
      connectorId: connector.manifest.id,
      sourceTypeId: connector.manifest.sourceTypeId,
      objectRefs: ["table:public.orders"],
      transactionType: "append"
    });
    const run = await connector.sync?.run?.({
      operation: "runSync",
      connectorId: connector.manifest.id,
      sourceTypeId: connector.manifest.sourceTypeId,
      syncIds: ["source-project-postgres:sync-postgresql-tables"],
      objectRefs: ["table:public.orders"],
      transactionType: "append",
      sourceCursor: "cursor-before",
      checkpointBefore: "cursor-before",
      dryRun: false
    });

    assert.equal(plan?.ok, false);
    assert.match(plan?.plans[0]?.blockers[0] ?? "", /dedicated immutable append log/i);
    assert.equal(run?.ok, false);
    assert.equal(run?.runs[0]?.status, "blocked");
    assert.equal(run?.runs[0]?.transactionType, "append");
    assert.equal(run?.runs[0]?.checkpointBefore, "cursor-before");
    assert.equal(run?.runs[0]?.rows, 0);
    assert.deepEqual(run?.runs[0]?.artifacts, []);
  });

  it("parses PostgreSQL logical decoding insert, update, and delete records", () => {
    const insert = parseTestDecodingChange({
      lsn: "0/16B6A10",
      data: "table public.orders: INSERT: id[integer]:1 status[text]:'new order'"
    });
    const update = parseTestDecodingChange({
      lsn: "0/16B6A40",
      data: "table public.orders: UPDATE: old-key: id[integer]:1 new-tuple: id[integer]:1 status[text]:'packed'"
    });
    const deleted = parseTestDecodingChange({
      lsn: "0/16B6A80",
      data: "table public.orders: DELETE: id[integer]:1"
    });

    assert.deepEqual(insert, {
      changeOperation: "insert",
      lsn: "0/16B6A10",
      table: { schema: "public", table: "orders" },
      values: { id: "1", status: "new order" }
    });
    assert.equal(update?.changeOperation, "update");
    assert.deepEqual(update?.values, { id: "1", status: "packed" });
    assert.equal(deleted?.changeOperation, "delete");
    assert.deepEqual(deleted?.values, { id: "1" });
  });

  it("rejects PostgreSQL snapshot sync when governed streaming artifact storage is absent", async () => {
    const connector = createPostgresInstanceConnectorAdapter({
      sourceId: "source-project-postgres",
      sourceName: "Project PostgreSQL",
      config: {
        previewLimit: 25,
        timeoutMs: 100,
        authMode: "none"
      },
      snapshotLoader: async (generatedAt, _config, _table, sourceId) => ({
        ok: true,
        kind: "data_connection_source_preview",
        generatedAt,
        sourceId,
        sourceName: "Project PostgreSQL",
        sampledAt: generatedAt,
        fields: [{ name: "id", type: "INTEGER", origin: "public.orders", linked: 1 }],
        rows: [["1"], ["2"]],
        rowCount: 3,
        masked: true,
        provenance: {
          provider: "connector_snapshot",
          actionable: true,
          actionability: "actionable_snapshot",
          syncIds: ["source-project-postgres:sync-postgresql-tables"],
          ontologyDataSources: ["local-platform"]
        }
      })
    });

    await assert.rejects(
      async () => await connector.sync!.run!({
        operation: "runSync",
        connectorId: connector.manifest.id,
        sourceTypeId: "postgresql",
        syncIds: ["source-project-postgres:sync-postgresql-tables"],
        objectRefs: ["table:public.orders"],
        transactionType: "snapshot",
        dryRun: false
      }),
      /requires the governed streaming connector artifact store/
    );
  });

  it("peeks logical changes after a governed checkpoint and preserves stable row keys", async () => {
    const statements: string[] = [];
    const client = {
      query: async (sql: string) => {
        statements.push(sql);
        if (sql.includes("current_setting('wal_level')")) return { rows: [{ wal_level: "logical" }] };
        if (sql.includes("from pg_replication_slots") && sql.includes("database_matches")) {
          return { rows: [{
            active: false,
            confirmed_flush_lsn: "0/16B6A00",
            database_matches: true,
            plugin: "test_decoding"
          }] };
        }
        if (sql.includes("should_advance")) return { rows: [{ should_advance: true }] };
        if (sql.includes("pg_replication_slot_advance")) return { rows: [{ end_lsn: "0/16B6A10" }] };
        if (sql.includes("pg_logical_slot_peek_changes")) {
          return { rows: [
            { lsn: "0/16B6A20", data: "table public.orders: INSERT: id[integer]:1 status[text]:'new'" },
            { lsn: "0/16B6A40", data: "table public.orders: UPDATE: old-key: id[integer]:1 new-tuple: id[integer]:1 status[text]:'packed'" },
            { lsn: "0/16B6A80", data: "table public.orders: DELETE: id[integer]:1" }
          ] };
        }
        if (sql.includes("information_schema.columns")) {
          return { rows: [
            { column_name: "id", data_type: "integer", is_nullable: "NO", ordinal_position: 1 },
            { column_name: "status", data_type: "text", is_nullable: "YES", ordinal_position: 2 }
          ] };
        }
        if (sql.includes("index_definition.indisprimary")) return { rows: [{ column_name: "id" }] };
        throw new Error(`Unexpected query: ${sql}`);
      }
    };

    const result = await postgresCdcBatch(client as never, {
      batchSize: 100,
      checkpointBefore: "0/16B6A10",
      generatedAt: "2026-07-14T06:00:00.000Z",
      slot: "foundry_cdc",
      tables: [{ schema: "public", table: "orders" }]
    });

    assert.equal(statements.some((sql) => sql.includes("pg_replication_slot_advance")), true);
    assert.equal(statements.some((sql) => sql.includes("pg_logical_slot_peek_changes")), true);
    assert.equal(result.checkpointAfter, "0/16B6A80");
    assert.deepEqual(result.artifacts[0]?.changeOperations, ["insert", "update", "delete"]);
    assert.deepEqual(result.artifacts[0]?.rowKeys, [
      "public.orders:id=1",
      "public.orders:id=1",
      "public.orders:id=1"
    ]);
  });

  it("blocks CDC capability when the dedicated table has no stable primary key", async () => {
    const client = {
      query: async (sql: string) => {
        if (sql.includes("current_setting('wal_level')")) return { rows: [{ wal_level: "logical" }] };
        if (sql.includes("from pg_replication_slots")) {
          return { rows: [{
            active: false,
            confirmed_flush_lsn: "0/16B6A00",
            database_matches: true,
            plugin: "test_decoding"
          }] };
        }
        if (sql.includes("has_primary_key")) {
          return { rows: [{ has_primary_key: false, replica_identity: "d" }] };
        }
        throw new Error(`Unexpected query: ${sql}`);
      }
    };

    const capability = await inspectPostgresCdcCapability(
      client as never,
      "foundry_cdc",
      { schema: "public", table: "orders" }
    );

    assert.equal(capability.available, false);
    assert.match(capability.blockers.join(" "), /requires a primary key/);
  });
});
