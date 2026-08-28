import pg from "pg";
import type {
  AipControlSettingsUpsertOperation,
  PlatformAipControlPersistence,
  StoredAipControlSettings
} from "../../../../aip_control/platform_aip_control_persistence.js";
import type { PlatformTenantScope } from "../../../../platform/tenancy/platform_tenant_scope.js";
import {
  registerPostgresPlatformResourceKind,
  upsertPostgresPlatformResource
} from "./platform_persistence_postgres_resource_kernel.js";
import { PostgresPlatformResourceKernelPersistence } from "./platform_persistence_postgres_resource_kernel.js";

export const AIP_CONTROL_SETTINGS_RESOURCE_KIND = "platform.aip-control.settings";
export const AIP_CONTROL_SETTINGS_RESOURCE_ID = "aip-control/settings";

export async function upsertPostgresAipControlSettings(
  client: pg.PoolClient,
  operation: AipControlSettingsUpsertOperation
): Promise<void> {
  const settings = operation.settings;
  await registerPostgresPlatformResourceKind(client, {
    ...operation,
    kindId: AIP_CONTROL_SETTINGS_RESOURCE_KIND,
    displayName: "AIP Control settings",
    description: "Governed platform model, endpoint, credential-reference, and default-model configuration.",
    scope: "platform",
    lifecycle: "versioned",
    currentSchemaVersion: 1,
    jsonSchema: {
      type: "object",
      required: ["version", "registeredModels", "defaultChatModelId", "defaultEmbeddingModelId", "updatedAt"],
      additionalProperties: true
    },
    metadata: { owner: "aip-control" },
    updatedAt: settings.updatedAt
  });
  await upsertPostgresPlatformResource(client, {
    ...operation,
    resourceId: AIP_CONTROL_SETTINGS_RESOURCE_ID,
    kindId: AIP_CONTROL_SETTINGS_RESOURCE_KIND,
    name: "AIP Control settings",
    status: "active",
    schemaVersion: 1,
    body: settings,
    metadata: {
      modelCount: settings.registeredModels.length,
      defaultChatModelId: settings.defaultChatModelId,
      defaultEmbeddingModelId: settings.defaultEmbeddingModelId
    },
    changedAt: settings.updatedAt,
    changedBy: settings.updatedBy
  });
}

export class PostgresPlatformAipControlPersistence implements PlatformAipControlPersistence {
  private readonly resources: PostgresPlatformResourceKernelPersistence;

  constructor(
    pool: pg.Pool,
    ready: () => Promise<void>
  ) {
    this.resources = new PostgresPlatformResourceKernelPersistence(pool, ready);
  }

  async getSettings(
    namespace: string,
    tenantScope: PlatformTenantScope = {}
  ): Promise<StoredAipControlSettings | null> {
    const resource = await this.resources.getResource<StoredAipControlSettings>(
      namespace,
      AIP_CONTROL_SETTINGS_RESOURCE_ID,
      tenantScope
    );
    return resource?.body ?? null;
  }
}
