import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createRedisConnectorAdapter } from "../built_in.js";
import { createDataConnectionConnectorRegistry } from "../registry.js";
import { redisDataConnectionConnectorCatalog } from "./redis_connector_catalog.js";

const REDIS_ENV_KEYS = [
  "PLATFORM_REDIS_SOURCE_URL",
  "REDIS_URL",
  "PLATFORM_REDIS_SOURCE_KEY_PATTERN",
  "PLATFORM_REDIS_SOURCE_PREVIEW_LIMIT",
  "PLATFORM_REDIS_SOURCE_TIMEOUT_MS"
];

async function withRedisEnv<T>(overrides: Record<string, string>, run: () => Promise<T>): Promise<T> {
  const original = new Map(REDIS_ENV_KEYS.map((key) => [key, process.env[key]]));
  try {
    for (const key of REDIS_ENV_KEYS) delete process.env[key];
    for (const [key, value] of Object.entries(overrides)) process.env[key] = value;
    return await run();
  } finally {
    for (const key of REDIS_ENV_KEYS) {
      const value = original.get(key);
      if (value === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = value;
      }
    }
  }
}

describe("redis data connection connector", () => {
  it("keeps catalog and schema snapshots available without Redis credentials", async () => {
    await withRedisEnv({}, async () => {
      const connector = createRedisConnectorAdapter();
      const registry = createDataConnectionConnectorRegistry({ adapters: [connector] });
      const catalog = await connector.catalog("2026-06-04T00:00:00.000Z");

      assert.deepEqual(registry.gaps, []);
      assert.equal(connector.manifest.sourceTypeId, "redis");
      assert.deepEqual(connector.manifest.operations, ["testConnection", "discoverSources", "inspectSchema", "previewRecords", "planSync"]);
      assert.equal(connector.manifest.capabilities.includes("plan_sync"), true);
      assert.equal(catalog.sources[0]?.id, "source-redis-local");
      assert.equal(catalog.sources[0]?.status, "blocked");
      assert.equal(catalog.sources[0]?.authMode, "none");
      assert.match(catalog.sources[0]?.health.summary ?? "", /not configured/);
      assert.deepEqual(catalog.syncs[0]?.blockers, [
        "Set PLATFORM_REDIS_SOURCE_URL or REDIS_URL to enable the Redis connector."
      ]);

      const schema = await connector.sourceSchema?.("source-redis-local");
      assert.equal(schema?.sourceName, "Redis");
      assert.deepEqual(schema?.fields.map((field) => field.name), [
        "Key",
        "Type",
        "TTL Seconds",
        "Size",
        "Sample",
        "Database"
      ]);
      assert.equal(schema?.provenance.provider, "connector_snapshot");
      const plan = await connector.sync?.plan?.({
        operation: "planSync",
        connectorId: connector.manifest.id,
        sourceTypeId: connector.manifest.sourceTypeId,
        objectRefs: ["sync-redis-keyspace-preview"]
      });
      assert.equal(plan?.operation, "planSync");
      assert.equal(plan?.plans[0]?.syncId, "sync-redis-keyspace-preview");
      assert.deepEqual(plan?.plans[0]?.blockers, [
        "Set PLATFORM_REDIS_SOURCE_URL or REDIS_URL to enable the Redis connector."
      ]);
    });
  });

  it("masks credentials in catalog endpoint metadata", async () => {
    await withRedisEnv({
      REDIS_URL: "redis://user:secret@example.internal:6379/2",
      PLATFORM_REDIS_SOURCE_TIMEOUT_MS: "1"
    }, async () => {
      const connector = createRedisConnectorAdapter();
      const catalog = await connector.catalog("2026-06-04T00:00:00.000Z");

      assert.equal(catalog.sources[0]?.authMode, "basic");
      assert.equal(catalog.sources[0]?.endpoint, "redis://example.internal:6379/2");
      assert.equal(catalog.agents[0]?.host, "redis://example.internal:6379/2");
    });
  });

  it("does not expose local Redis endpoints in catalog metadata", () => {
    const catalog = redisDataConnectionConnectorCatalog("2026-06-04T00:00:00.000Z", {
      url: "redis://127.0.0.1:6379/0",
      publicEndpoint: "redis://127.0.0.1:6379/0",
      keyPattern: "*",
      previewLimit: 25,
      timeoutMs: 1,
      authMode: "none",
      database: "0"
    }, {
      status: "ready",
      configured: true,
      summary: "Connector runtime is reachable; keyspace preview is available.",
      diagnostics: [],
      rowCount: 5
    });

    assert.equal(catalog.sources[0]?.endpoint, "Configured at runtime");
    assert.equal(catalog.agents[0]?.host, "Configured at runtime");
  });
});
