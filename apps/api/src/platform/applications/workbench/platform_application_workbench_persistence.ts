import type { PlatformApplicationWorkbenchRecord } from "#shared/applications";
import type { PlatformTenantScope } from "../../tenancy/platform_tenant_scope.js";

export interface PlatformApplicationWorkbenchUpsertOperation extends PlatformTenantScope {
  kind: "application-workbench.upsert";
  namespace: string;
  record: PlatformApplicationWorkbenchRecord;
}

export interface PlatformApplicationWorkbenchListOptions extends PlatformTenantScope {
  status?: string;
}

export interface PlatformApplicationWorkbenchCursor {
  updatedAt: string;
  applicationId: string;
}

export interface PlatformApplicationWorkbenchPageOptions extends PlatformApplicationWorkbenchListOptions {
  limit?: number;
  cursor?: PlatformApplicationWorkbenchCursor;
}

export interface PlatformApplicationWorkbenchPage {
  apps: PlatformApplicationWorkbenchRecord[];
  nextCursor?: PlatformApplicationWorkbenchCursor;
}

export interface PlatformApplicationWorkbenchPersistence {
  getWorkbenchApp(
    namespace: string,
    applicationId: string,
    tenant?: PlatformTenantScope
  ): Promise<PlatformApplicationWorkbenchRecord | null>;
  getWorkbenchAppAt(
    namespace: string,
    applicationId: string,
    at: string,
    tenant?: PlatformTenantScope
  ): Promise<PlatformApplicationWorkbenchRecord | null>;
  listWorkbenchApps(
    namespace: string,
    limit?: number,
    options?: PlatformApplicationWorkbenchListOptions
  ): Promise<PlatformApplicationWorkbenchRecord[]>;
  listWorkbenchAppsPage(
    namespace: string,
    options?: PlatformApplicationWorkbenchPageOptions
  ): Promise<PlatformApplicationWorkbenchPage>;
}
