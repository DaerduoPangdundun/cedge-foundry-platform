import type { AgentSessionRecord, ToolResultRecord } from "#shared";
import type { PlatformProjectContextFilters } from "../../platform/projects/project_context_filtering.js";
import type { PlatformTenantScope } from "../../platform/tenancy/platform_tenant_scope.js";

export interface PersistedToolResultRecord extends ToolResultRecord {
  preview: unknown;
  storageUri: string;
}

export type AgentSessionListFilters = PlatformProjectContextFilters & PlatformTenantScope;

export interface PlatformAgentSessionUpsertOperation extends PlatformTenantScope {
  kind: "agent-session.upsert";
  namespace: string;
  session: AgentSessionRecord;
}

export interface PlatformToolResultUpsertOperation extends PlatformTenantScope {
  kind: "tool-result.upsert";
  namespace: string;
  result: PersistedToolResultRecord;
}

export interface PlatformCoreAuditPersistence {
  listAgentSessions(
    namespace: string,
    limit?: number,
    filters?: AgentSessionListFilters
  ): Promise<AgentSessionRecord[]>;
  getToolResult(
    namespace: string,
    resultId: string,
    tenant?: PlatformTenantScope
  ): Promise<PersistedToolResultRecord | null>;
}
