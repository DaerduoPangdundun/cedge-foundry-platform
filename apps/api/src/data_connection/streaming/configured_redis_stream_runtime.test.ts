import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type {
  DataConnectionNetworkEgressPolicy,
  DataConnectionStreamDefinitionRecord
} from "#shared/data-connection";
import type { PlatformPersistenceService } from "../../core/persistence/platform_persistence_service.js";
import type { PlatformSecretStore } from "../../platform/secrets/platform_secret_store.js";
import type { PlatformTenantScope } from "../../platform/tenancy/platform_tenant_scope.js";
import { createConfiguredRedisStreamUrlResolver } from "./configured_redis_stream_runtime.js";

const POLICY: DataConnectionNetworkEgressPolicy = {
  kind: "data_connection_network_egress_policy",
  policyId: "redis-prod",
  name: "Redis production",
  mode: "direct_egress",
  status: "active",
  address: { type: "dns", value: "redis.internal" },
  ports: { from: 6379, to: 6379 },
  protocols: ["redis"],
  agentIds: [],
  tcpLevelAllowlisting: true,
  markings: [],
  importers: { actors: [], groups: [] },
  createdAt: "2026-07-28T00:00:00.000Z"
};

describe("configured Redis Stream runtime", () => {
  it("resolves the exact project source and tenant-scoped secret behind its active egress policy", async () => {
    let resourceTenant: unknown;
    let secretTenant: unknown;
    let secretRef = "";
    const resolver = createConfiguredRedisStreamUrlResolver({
      namespace: "runtime-one",
      persistence: {
        projectResources: {
          getResource: async (
            _namespace: string,
            projectId: string,
            resourceId: string,
            tenant?: PlatformTenantScope
          ) => {
            resourceTenant = tenant;
            assert.equal(projectId, "project-one");
            assert.equal(resourceId, "source-project-redis");
            return configuredRedisResource();
          }
        }
      } as unknown as PlatformPersistenceService,
      secrets: {
        getSecret: async (ref: { ref: string }, tenant?: PlatformTenantScope) => {
          secretRef = ref.ref;
          secretTenant = tenant;
          return JSON.stringify({ username: "stream-user", password: "stream-secret" });
        }
      } as unknown as PlatformSecretStore,
      egressPolicyResolver: (policyId) => policyId === POLICY.policyId ? POLICY : undefined
    });

    const url = await resolver(definition(), scope());

    assert.equal(url, "redis://stream-user:stream-secret@redis.internal:6379/2");
    assert.deepEqual(resourceTenant, { organizationId: "org-one", spaceId: "space-one" });
    assert.deepEqual(secretTenant, { organizationId: "org-one", spaceId: "space-one" });
    assert.equal(
      secretRef,
      "data-connection:project:project-one:source:source-project-redis:credential"
    );
  });

  it("fails closed for missing credentials and destinations outside the exact policy", async () => {
    const resolver = createConfiguredRedisStreamUrlResolver({
      namespace: "runtime-one",
      persistence: persistenceWith(configuredRedisResource()),
      secrets: { getSecret: async () => null } as unknown as PlatformSecretStore,
      egressPolicyResolver: () => POLICY
    });
    await assert.rejects(
      resolver(definition(), scope()),
      /credential is unavailable/
    );

    const mismatched = createConfiguredRedisStreamUrlResolver({
      namespace: "runtime-one",
      persistence: persistenceWith(configuredRedisResource("redis://other.internal:6379/2")),
      secrets: {
        getSecret: async () => JSON.stringify({ username: "user", password: "secret" })
      } as unknown as PlatformSecretStore,
      egressPolicyResolver: () => POLICY
    });
    await assert.rejects(
      mismatched(definition(), scope()),
      /egress blocked/i
    );
  });
});

function persistenceWith(resource: ReturnType<typeof configuredRedisResource>): PlatformPersistenceService {
  return {
    projectResources: {
      getResource: async () => resource
    }
  } as unknown as PlatformPersistenceService;
}

function configuredRedisResource(endpoint = "redis://redis.internal:6379/2") {
  return {
    projectId: "project-one",
    resourceId: "source-project-redis",
    resourceType: "data-connection-source",
    name: "Project Redis",
    kind: "link",
    status: "active",
    icon: "database",
    tags: [],
    createdAt: "2026-07-28T00:00:00.000Z",
    updatedAt: "2026-07-28T00:00:00.000Z",
    createdBy: "owner",
    updatedBy: "owner",
    metadata: {
      dataConnection: {
        kind: "data_connection.configured_source",
        sourceTypeId: "redis",
        connectionMode: "direct",
        egressPolicyId: "redis-prod",
        credentialMode: "basic",
        configuration: { endpoint },
        locationPath: "/Data Connections/Redis",
        savedAt: "2026-07-28T00:00:00.000Z"
      }
    }
  };
}

function definition(): DataConnectionStreamDefinitionRecord {
  return {
    streamId: "stream-one",
    projectId: "project-one",
    resourceId: "stream-resource",
    sourceId: "source-project-redis",
    syncId: "sync-one",
    sourceBinding: {
      kind: "redis_stream",
      streamKey: "orders",
      consumerGroup: "foundry"
    },
    name: "Orders",
    status: "configured",
    partitionCount: 1,
    compression: "none",
    schemaMode: "explicit",
    schemaDigest: "digest",
    schema: [{ name: "id", type: "string", nullable: false }],
    hotRetentionSeconds: 300,
    createdAt: "2026-07-28T00:00:00.000Z",
    updatedAt: "2026-07-28T00:00:00.000Z"
  };
}

function scope() {
  return {
    organizationId: "org-one",
    spaceId: "space-one",
    projectId: "project-one"
  };
}
