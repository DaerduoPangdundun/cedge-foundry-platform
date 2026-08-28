import type {
  DataConnectionNetworkEgressPolicy,
  DataConnectionStreamDefinitionRecord
} from "#shared/data-connection";
import type { PlatformPersistenceService } from "../../core/persistence/platform_persistence_service.js";
import type { PlatformSecretStore } from "../../platform/secrets/platform_secret_store.js";
import { platformTenantScope } from "../../platform/tenancy/platform_tenant_scope.js";
import {
  redisProjectCredential,
  redisSourceConfigFromProject
} from "../connectors/redis/redis_connector_config.js";
import { dataConnectionNetworkEgressPolicyById } from "../egress/network_egress_policy_registry.js";
import { sourceCredentialRef } from "../credentials/source_credentials.js";
import {
  dataConnectionConfiguredSourceResourceMetadata
} from "../resources/project_source_resources.js";
import type { DataConnectionStreamWorkerControlRequest } from "./stream_worker_registry.js";

export interface ConfiguredRedisStreamRuntimeOptions {
  persistence: PlatformPersistenceService;
  secrets: PlatformSecretStore;
  namespace: string;
  egressPolicyResolver?: (policyId: string) => DataConnectionNetworkEgressPolicy | undefined;
}

export function createConfiguredRedisStreamUrlResolver(
  options: ConfiguredRedisStreamRuntimeOptions
): (
  definition: DataConnectionStreamDefinitionRecord,
  scope: Required<Pick<DataConnectionStreamWorkerControlRequest, "organizationId" | "spaceId">>
    & Pick<DataConnectionStreamWorkerControlRequest, "projectId">
) => Promise<string | undefined> {
  return async (definition, scope) => {
    if (definition.projectId !== scope.projectId) {
      throw new Error("Stream project identity does not match credential scope");
    }
    const resource = await options.persistence.projectResources?.getResource(
      options.namespace,
      scope.projectId,
      definition.sourceId,
      platformTenantScope(scope)
    );
    if (!resource) return undefined;
    const metadata = dataConnectionConfiguredSourceResourceMetadata(resource);
    if (!metadata || metadata.sourceTypeId !== "redis") return undefined;
    if (metadata.connectionMode !== "direct") {
      throw new Error("Redis Stream currently requires a Foundry worker direct-egress source");
    }
    const policy = (options.egressPolicyResolver ?? dataConnectionNetworkEgressPolicyById)(
      metadata.egressPolicyId
    );
    if (!policy) {
      throw new Error(`Redis source egress policy is unavailable: ${metadata.egressPolicyId}`);
    }
    if (policy.mode !== "direct_egress") {
      throw new Error(`Redis Stream transport cannot execute agent-proxy policy: ${policy.policyId}`);
    }
    const secret = metadata.credentialMode === "none"
      ? null
      : await options.secrets.getSecret(
          sourceCredentialRef(
            { id: definition.sourceId, name: resource.name },
            { projectId: scope.projectId }
          ),
          platformTenantScope(scope)
        );
    const credential = redisProjectCredential(secret);
    if (metadata.credentialMode !== "none" && !credential) {
      throw new Error(`Redis source credential is unavailable: ${definition.sourceId}`);
    }
    const config = redisSourceConfigFromProject(metadata.configuration, credential, {
      sourceId: definition.sourceId,
      policy,
      attachedBy: "project_stream_worker"
    });
    if (!config.url || !config.networkRoute) {
      throw new Error(`Redis source runtime configuration is unavailable: ${definition.sourceId}`);
    }
    return config.url;
  };
}
