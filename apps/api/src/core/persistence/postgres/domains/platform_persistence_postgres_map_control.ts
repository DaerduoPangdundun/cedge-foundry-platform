import pg from "pg";
import type { ControlPanelMapSettings } from "#shared/control-panel";
import type {
  MapControlSettingsUpsertOperation,
  PlatformMapControlPersistence
} from "../../../../control_panel/map_control_persistence.js";
import type { PlatformTenantScope } from "../../../../platform/tenancy/platform_tenant_scope.js";
import {
  PostgresPlatformResourceKernelPersistence,
  registerPostgresPlatformResourceKind,
  upsertPostgresPlatformResource
} from "./platform_persistence_postgres_resource_kernel.js";

export const MAP_CONTROL_SETTINGS_RESOURCE_KIND = "platform.map-control.settings";
export const MAP_CONTROL_SETTINGS_RESOURCE_ID = "map-control/settings";

export async function upsertPostgresMapControlSettings(
  client: pg.PoolClient,
  operation: MapControlSettingsUpsertOperation
): Promise<void> {
  const settings = operation.settings;
  const changedAt = settings.updatedAt ?? new Date().toISOString();
  await registerPostgresPlatformResourceKind(client, {
    ...operation,
    kindId: MAP_CONTROL_SETTINGS_RESOURCE_KIND,
    displayName: "Map Control settings",
    description: "Organization defaults and governed data-loading limits for Map applications.",
    scope: "platform",
    lifecycle: "versioned",
    currentSchemaVersion: 1,
    jsonSchema: {
      type: "object",
      required: ["schemaVersion", "defaultViewport", "defaultTimeSelection", "defaultUnitSystem", "dataLoading", "baseMaps"],
      additionalProperties: true
    },
    metadata: { owner: "map-control" },
    updatedAt: changedAt
  });
  await upsertPostgresPlatformResource(client, {
    ...operation,
    resourceId: MAP_CONTROL_SETTINGS_RESOURCE_ID,
    kindId: MAP_CONTROL_SETTINGS_RESOURCE_KIND,
    name: "Map Control settings",
    status: "active",
    schemaVersion: 1,
    body: settings,
    metadata: {
      defaultUnitSystem: settings.defaultUnitSystem,
      maximumTimeSeriesPointCount: settings.dataLoading.maximumTimeSeriesPointCount
    },
    changedAt,
    changedBy: settings.updatedBy
  });
}

export class PostgresPlatformMapControlPersistence implements PlatformMapControlPersistence {
  private readonly resources: PostgresPlatformResourceKernelPersistence;

  constructor(pool: pg.Pool, ready: () => Promise<void>) {
    this.resources = new PostgresPlatformResourceKernelPersistence(pool, ready);
  }

  async getSettings(
    namespace: string,
    tenant: PlatformTenantScope = {}
  ): Promise<ControlPanelMapSettings | null> {
    const resource = await this.resources.getResource<ControlPanelMapSettings>(
      namespace,
      MAP_CONTROL_SETTINGS_RESOURCE_ID,
      tenant
    );
    return resource?.body ?? null;
  }
}
