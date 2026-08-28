import {
  persistenceNamespace,
  rethrowConfiguredPersistenceError
} from "../../core/persistence/platform_persistence_helpers.js";
import type { PlatformPersistenceService } from "../../core/persistence/platform_persistence_service.js";
import type { PlatformStorageOptions } from "../../core/persistence/platform_storage.js";
import { platformTenantScope } from "../../platform/tenancy/platform_tenant_scope.js";
import type { ConnectorAgentRegistryStore } from "../agents/connector_agent_registry.js";

export interface PersistentConnectorAgentRegistryStoreOptions {
  storage?: PlatformStorageOptions;
  persistence: PlatformPersistenceService;
}

export function createPersistentConnectorAgentRegistryStore({
  storage = {},
  persistence
}: PersistentConnectorAgentRegistryStoreOptions): ConnectorAgentRegistryStore {
  const namespace = persistenceNamespace(storage.namespace);
  const connectorAgents = requireConnectorAgentPersistence(persistence);
  return {
    async listPage(options = {}) {
      try {
        return await connectorAgents.listConnectorAgentsPage(namespace, {
          ...platformTenantScope(options),
          limit: options.limit,
          ...(options.cursor ? { cursor: options.cursor } : {})
        });
      } catch (error) {
        rethrowConfiguredPersistenceError(persistence, error, "Page Data Connection connector agents");
        throw error;
      }
    },
    async findDispatchable(connectorId, generatedAt, scope) {
      try {
        return await connectorAgents.findDispatchableConnectorAgent(
          namespace,
          connectorId,
          generatedAt,
          platformTenantScope(scope)
        );
      } catch (error) {
        rethrowConfiguredPersistenceError(persistence, error, "Find dispatchable Data Connection connector agent");
        throw error;
      }
    },
    async get(agentId, scope) {
      try {
        return await connectorAgents.getConnectorAgent(namespace, agentId, platformTenantScope(scope));
      } catch (error) {
        rethrowConfiguredPersistenceError(persistence, error, "Read Data Connection connector agent");
        throw error;
      }
    },
    async upsert(agent, scope) {
      try {
        await persistence.writeBatch([{
          kind: "data-connection.connector-agent.upsert",
          namespace,
          ...platformTenantScope(scope),
          agent
        }]);
      } catch (error) {
        rethrowConfiguredPersistenceError(persistence, error, "Persist Data Connection connector agent");
        throw error;
      }
    }
  };
}

function requireConnectorAgentPersistence(
  persistence: PlatformPersistenceService
): NonNullable<PlatformPersistenceService["connectorAgents"]> {
  if (!persistence.connectorAgents) {
    throw new Error("PostgreSQL dedicated Data Connection connector agent persistence is required");
  }
  return persistence.connectorAgents;
}
