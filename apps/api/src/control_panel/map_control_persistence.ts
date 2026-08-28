import type { ControlPanelMapSettings } from "#shared/control-panel";
import type { PlatformTenantScope } from "../platform/tenancy/platform_tenant_scope.js";

export interface MapControlSettingsUpsertOperation extends PlatformTenantScope {
  kind: "map-control.settings.upsert";
  namespace: string;
  settings: ControlPanelMapSettings;
}

export interface PlatformMapControlPersistence {
  getSettings(
    namespace: string,
    tenant?: PlatformTenantScope
  ): Promise<ControlPanelMapSettings | null>;
}
