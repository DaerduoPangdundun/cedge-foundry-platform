import type {
  DataConnectionConnectorAgentCursor,
  DataConnectionConnectorAgentRecord
} from "#shared/data-connection";
import type { PlatformTenantScope } from "../../platform/tenancy/platform_tenant_scope.js";

export interface DataConnectionConnectorAgentUpsertOperation extends PlatformTenantScope {
  kind: "data-connection.connector-agent.upsert";
  namespace: string;
  agent: DataConnectionConnectorAgentRecord;
}

export interface DataConnectionConnectorAgentPageOptions extends PlatformTenantScope {
  limit?: number;
  cursor?: DataConnectionConnectorAgentCursor;
}

export interface DataConnectionConnectorAgentPage {
  agents: DataConnectionConnectorAgentRecord[];
  nextCursor?: DataConnectionConnectorAgentCursor;
}

export interface DataConnectionConnectorAgentPersistence {
  getConnectorAgent(
    namespace: string,
    agentId: string,
    tenant?: PlatformTenantScope
  ): Promise<DataConnectionConnectorAgentRecord | null>;
  listConnectorAgentsPage(
    namespace: string,
    options?: DataConnectionConnectorAgentPageOptions
  ): Promise<DataConnectionConnectorAgentPage>;
  findDispatchableConnectorAgent(
    namespace: string,
    connectorId: string,
    generatedAt: string,
    tenant?: PlatformTenantScope
  ): Promise<DataConnectionConnectorAgentRecord | null>;
}

export type { DataConnectionConnectorAgentCursor } from "#shared/data-connection";
