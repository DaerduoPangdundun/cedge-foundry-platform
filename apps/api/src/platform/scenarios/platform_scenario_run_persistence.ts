import type { AiScenarioRunRecord } from "#shared/ai";
import type { PlatformProjectContextFilters } from "../projects/access/project_context_filtering.js";
import type { PlatformTenantScope } from "../tenancy/platform_tenant_scope.js";

export type PlatformScenarioRunListFilters = PlatformProjectContextFilters & PlatformTenantScope;

export interface PlatformScenarioRunUpsertOperation extends PlatformTenantScope {
  kind: "scenario-run.upsert";
  namespace: string;
  run: AiScenarioRunRecord;
}

export interface PlatformScenarioRunPersistence {
  getRun(namespace: string, runId: string, tenant?: PlatformTenantScope): Promise<AiScenarioRunRecord | null>;
  listRuns(namespace: string, limit?: number, filters?: PlatformScenarioRunListFilters): Promise<AiScenarioRunRecord[]>;
}
