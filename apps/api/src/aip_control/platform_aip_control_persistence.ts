import type { AipControlSettings } from "#shared/aip-control";
import type { PlatformTenantScope } from "../platform/tenancy/platform_tenant_scope.js";

export interface StoredAipControlSettings extends AipControlSettings {
  version: 1;
}

export interface AipControlSettingsUpsertOperation extends PlatformTenantScope {
  kind: "aip-control.settings.upsert";
  namespace: string;
  settings: StoredAipControlSettings;
}

export interface PlatformAipControlPersistence {
  getSettings(
    namespace: string,
    tenant?: PlatformTenantScope
  ): Promise<StoredAipControlSettings | null>;
}
