import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";

import { createPlatformRedisService } from "../../core/redis/platform_redis.js";
import { platformDataConnectionConfig } from "../config/config_types.js";
import type { DataConnectionConnectorAdapter } from "./adapter.js";
import { createDataConnectionConnectorRegistryMaterializer } from "./registry_materialization_service.js";

const enabled = process.env.FOUNDRY_DATA_CONNECTION_REGISTRY_REDIS_SMOKE === "1";

test("data connection registry materialization is single-flight across Redis-coordinated replicas", { skip: !enabled }, async () => {
  const redis = createPlatformRedisService({ namespace: `registry-smoke-${randomUUID()}` });
  let catalogCalls = 0;
  const adapter: DataConnectionConnectorAdapter = {
    manifest: {
      id: "platform.registry-redis-smoke",
      sourceTypeId: "registry-redis-smoke",
      name: "Registry Redis Smoke",
      vendor: "Test",
      family: "Test",
      protocol: "test",
      version: "1.0.0",
      status: "experimental",
      capabilities: [],
      operations: [],
      auth: { mode: "none", secretRefRequired: false, fields: [] },
      runtime: { placement: "connector_service", adapterId: "platform.registry-redis-smoke" },
      tags: [],
      governance: {
        dataClassification: [],
        networkPolicy: "local test",
        writebackPolicy: "read-only",
        auditEvents: []
      }
    },
    catalog: async () => {
      catalogCalls += 1;
      await new Promise<void>((resolve) => setTimeout(resolve, 150));
      return {
        sourceTypes: [],
        sources: [],
        syncs: [],
        agents: [],
        webhooks: [],
        governance: {
          credentialStorage: "test",
          writebackPolicy: "read-only",
          audit: []
        }
      };
    }
  };
  const options = {
    appRoot: process.cwd(),
    adapters: [adapter],
    loadedConfig: platformDataConnectionConfig(),
    registryCacheTtlMs: 30_000,
    registryCoordination: redis,
    version: "registry-redis-smoke-v1"
  };

  try {
    const first = createDataConnectionConnectorRegistryMaterializer(options);
    const second = createDataConnectionConnectorRegistryMaterializer(options);
    const [left, right] = await Promise.all([
      first.loadFullRegistry(),
      second.loadFullRegistry()
    ]);

    assert.equal(catalogCalls, 1);
    assert.deepEqual(right, left);
  } finally {
    await redis.close();
  }
});
