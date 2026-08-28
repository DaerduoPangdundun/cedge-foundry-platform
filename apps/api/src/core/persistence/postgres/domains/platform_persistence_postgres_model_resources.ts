import pg from "pg";
import type {
  ModelResourceRegistryUpsertOperation,
  PlatformModelResourceRegistryPersistence,
  StoredModelResourceRegistry
} from "../../../../platform/model-resources/platform_model_resource_registry_persistence.js";
import type { PlatformTenantScope } from "../../../../platform/tenancy/platform_tenant_scope.js";
import {
  PostgresPlatformResourceKernelPersistence,
  registerPostgresPlatformResourceKind,
  upsertPostgresPlatformResource
} from "./platform_persistence_postgres_resource_kernel.js";

export const MODEL_RESOURCE_REGISTRY_RESOURCE_KIND = "platform.model-resource.registry";
export const MODEL_RESOURCE_REGISTRY_RESOURCE_ID = "model-resources/registry";

export async function upsertPostgresModelResourceRegistry(
  client: pg.PoolClient,
  operation: ModelResourceRegistryUpsertOperation
): Promise<void> {
  const registry = operation.registry;
  await registerPostgresPlatformResourceKind(client, {
    ...operation,
    kindId: MODEL_RESOURCE_REGISTRY_RESOURCE_KIND,
    displayName: "Model resource registry",
    description: "Governed model assets, endpoints, bindings, and vector indexes.",
    scope: "platform",
    lifecycle: "versioned",
    currentSchemaVersion: 1,
    jsonSchema: {
      type: "object",
      required: ["version", "generatedAt", "assets", "endpoints", "bindings", "vectorIndexes"],
      additionalProperties: false
    },
    metadata: { owner: "model-resources" },
    updatedAt: registry.generatedAt
  });
  await upsertPostgresPlatformResource(client, {
    ...operation,
    resourceId: MODEL_RESOURCE_REGISTRY_RESOURCE_ID,
    kindId: MODEL_RESOURCE_REGISTRY_RESOURCE_KIND,
    name: "Model resource registry",
    status: "active",
    schemaVersion: 1,
    body: registry,
    metadata: {
      assetCount: registry.assets.length,
      endpointCount: registry.endpoints.length,
      bindingCount: registry.bindings.length,
      vectorIndexCount: registry.vectorIndexes.length
    },
    changedAt: registry.generatedAt
  });
}

export class PostgresPlatformModelResourceRegistryPersistence implements PlatformModelResourceRegistryPersistence {
  private readonly resources: PostgresPlatformResourceKernelPersistence;

  constructor(
    pool: pg.Pool,
    ready: () => Promise<void>
  ) {
    this.resources = new PostgresPlatformResourceKernelPersistence(pool, ready);
  }

  async getRegistry(
    namespace: string,
    tenantScope: PlatformTenantScope = {}
  ): Promise<StoredModelResourceRegistry | null> {
    const resource = await this.resources.getResource<StoredModelResourceRegistry>(
      namespace,
      MODEL_RESOURCE_REGISTRY_RESOURCE_ID,
      tenantScope
    );
    return resource?.body ?? null;
  }
}
