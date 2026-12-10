import type {
  PlatformAgentDraftRecord,
  PlatformAgentRuntimeBudgetPolicy,
  PlatformAgentRuntimeBudgetPolicyRecord,
  PlatformAgentRuntimeBudgetPolicyResponse
} from "#shared/agents";
import type { PlatformPersistenceService } from "../../../core/persistence/platform_persistence_service.js";
import { projectContextMatches } from "../../projects/access/project_context_filtering.js";
import type { PlatformAgentProjectResourceFilters } from "../platform_agent_contract.js";
import type { PlatformAgentPersistence } from "../support/platform_agent_persistence.js";
import {
  type PlatformTenantScope
} from "../../tenancy/platform_tenant_scope.js";
import {
  requireAgentTenantScope as platformTenantScope
} from "../access/platform_agent_tenant_scope.js";
import {
  PlatformAgentError,
  nowIso
} from "../models/platform_agent_model.js";
import { mergeRuntimeBudgetPolicies } from "./platform_agent_runtime_budget_policy.js";

export interface PlatformAgentRuntimeBudgetStore {
  loadRuntimeBudgetPolicyRecord(
    agentId: string,
    filters?: PlatformAgentProjectResourceFilters
  ): Promise<PlatformAgentRuntimeBudgetPolicyRecord | null>;
  effectiveRuntimeBudgetPolicy(
    draft: PlatformAgentDraftRecord,
    tenant?: PlatformTenantScope
  ): Promise<PlatformAgentRuntimeBudgetPolicy | undefined>;
  runtimeBudgetPolicyResponse(
    draft: PlatformAgentDraftRecord,
    record: PlatformAgentRuntimeBudgetPolicyRecord | null
  ): PlatformAgentRuntimeBudgetPolicyResponse;
  saveRuntimeBudgetPolicyRecord(
    record: PlatformAgentRuntimeBudgetPolicyRecord,
    tenant?: PlatformTenantScope
  ): Promise<PlatformAgentRuntimeBudgetPolicyRecord>;
}

export interface PlatformAgentRuntimeBudgetStoreOptions {
  area: string;
  namespace: string;
  persistence?: PlatformPersistenceService;
  defaultPolicy?: PlatformAgentRuntimeBudgetPolicy;
}

export function createPlatformAgentRuntimeBudgetStore(
  options: PlatformAgentRuntimeBudgetStoreOptions
): PlatformAgentRuntimeBudgetStore {
  const fallbackRuntimeBudgetPolicies = new Map<string, PlatformAgentRuntimeBudgetPolicyRecord>();

  function policyKey(agentId: string, tenant: PlatformTenantScope): string {
    const resolved = platformTenantScope(tenant);
    return `${resolved.organizationId}\0${resolved.spaceId}\0${agentId}`;
  }

  function dedicatedPersistence(): PlatformAgentPersistence {
    if (!options.persistence?.agents) {
      throw new PlatformAgentError("PostgreSQL dedicated Agent persistence is required", 503);
    }
    return options.persistence.agents;
  }

  async function loadRuntimeBudgetPolicyRecord(
    agentId: string,
    filters: PlatformAgentProjectResourceFilters = {}
  ): Promise<PlatformAgentRuntimeBudgetPolicyRecord | null> {
    const scopedFilters = { ...filters, ...platformTenantScope(filters) };
    if (options.persistence) {
      return await dedicatedPersistence().getAgentRuntimeBudgetPolicy(options.namespace, agentId, scopedFilters);
    }
    const record = fallbackRuntimeBudgetPolicies.get(policyKey(agentId, scopedFilters)) ?? null;
    return record && projectContextMatches(record, scopedFilters) ? record : null;
  }

  async function effectiveRuntimeBudgetPolicy(
    draft: PlatformAgentDraftRecord,
    tenant: PlatformTenantScope = {}
  ): Promise<PlatformAgentRuntimeBudgetPolicy | undefined> {
    const persisted = await loadRuntimeBudgetPolicyRecord(draft.agentId, {
      ...platformTenantScope(tenant),
      projectId: draft.projectId,
      resourceId: draft.resourceId,
      resourceType: draft.resourceType
    });
    return mergeRuntimeBudgetPolicies(options.defaultPolicy, persisted?.policy);
  }

  function runtimeBudgetPolicyResponse(
    draft: PlatformAgentDraftRecord,
    record: PlatformAgentRuntimeBudgetPolicyRecord | null
  ): PlatformAgentRuntimeBudgetPolicyResponse {
    const policy = mergeRuntimeBudgetPolicies(options.defaultPolicy, record?.policy) ?? {};
    return {
      ok: true,
      kind: "agent_runtime_budget_policy",
      generatedAt: nowIso(),
      agentId: draft.agentId,
      projectId: draft.projectId,
      resourceId: draft.resourceId,
      resourceType: draft.resourceType,
      projectBinding: draft.projectBinding,
      policy,
      ...(record ? { record } : {})
    };
  }

  async function saveRuntimeBudgetPolicyRecord(
    record: PlatformAgentRuntimeBudgetPolicyRecord,
    tenant: PlatformTenantScope = {}
  ): Promise<PlatformAgentRuntimeBudgetPolicyRecord> {
    const resolvedTenant = platformTenantScope(tenant);
    if (options.persistence) {
      await options.persistence.writeBatch([{
        ...resolvedTenant,
        kind: "agent-runtime-budget-policy.upsert",
        namespace: options.namespace,
        policy: record,
        updatedAt: record.updatedAt
      }, {
        kind: "event.append",
        event: {
          ...resolvedTenant,
          namespace: options.namespace,
          area: options.area,
          eventType: "agents.agent.runtime_budget_policy.upserted",
          recordId: record.agentId,
          payload: {
            agentId: record.agentId,
            projectId: record.projectId,
            resourceId: record.resourceId,
            resourceType: record.resourceType,
            updatedAt: record.updatedAt,
            updatedBy: record.updatedBy,
            defaultBudgetKeys: Object.keys(record.policy.defaultBudget ?? {}),
            maximumBudgetKeys: Object.keys(record.policy.maximumBudget ?? {})
          }
        }
      }]);
    } else {
      fallbackRuntimeBudgetPolicies.set(policyKey(record.agentId, resolvedTenant), record);
    }
    return record;
  }

  return {
    loadRuntimeBudgetPolicyRecord,
    effectiveRuntimeBudgetPolicy,
    runtimeBudgetPolicyResponse,
    saveRuntimeBudgetPolicyRecord
  };
}
