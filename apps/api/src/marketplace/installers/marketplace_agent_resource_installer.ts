import { createHash } from "node:crypto";
import type {
  PlatformAgentDraftRecord,
  PlatformAgentGovernanceSettings,
  PlatformAgentToolBinding,
  PlatformAgentApplicationVariable
} from "#shared/agents";
import type {
  MarketplaceAgentResourceDefinition,
  MarketplaceInstallationPreflightIssue,
  MarketplaceProduct,
  MarketplaceProductResource
} from "#shared/marketplace";
import type {
  PlatformPersistenceService,
  PlatformPersistenceWriteOperation
} from "../../core/persistence/platform_persistence_service.js";
import { persistenceNamespace } from "../../core/persistence/platform_persistence_helpers.js";
import type { PlatformStorageOptions } from "../../core/persistence/platform_storage.js";
import type { PlatformTenantScope } from "../../platform/tenancy/platform_tenant_scope.js";
import type { PlatformProjectService } from "../../platform/projects/platform_project_contract.js";
import {
  marketplaceProjectAccess,
  type MarketplaceProjectAccessRuntimeContext
} from "../core/marketplace_project_access.js";
import {
  prepareAgentProjectResourceCreate,
  projectBindingFromResource
} from "../../platform/agents/access/platform_agent_service_scope.js";
import type { PlatformAgentStudioService } from "../../platform/agents/platform_agent_contract.js";
import { defaultGovernance, defaultPublishSettings, normalizeAgentOutputContract } from "../../platform/agents/models/platform_agent_model.js";
import {
  marketplaceProductResourceManifest,
  marketplaceResourceKey
} from "../packages/marketplace_resource_manifest.js";

export interface MarketplaceAgentResourceRuntimeContext extends MarketplaceProjectAccessRuntimeContext {
  agents?: Pick<PlatformAgentStudioService, "get">;
  agentProjects?: PlatformProjectService;
}

export interface MarketplaceAgentResourceInstallationPlan {
  operations: PlatformPersistenceWriteOperation[];
  resourceStates: ReadonlyMap<string, {
    status: "materialized" | "failed" | "pending";
    resolvedResourceId?: string;
    reason?: string;
  }>;
}

export function marketplaceAgentResources(product: MarketplaceProduct): MarketplaceProductResource[] {
  return marketplaceProductResourceManifest(product).resources.filter((resource) =>
    (resource.kind === "agent" || resource.kind === "chatbot")
    && resource.strategy === "agent_draft_registry"
  );
}

export async function preflightMarketplaceAgentResources(
  product: MarketplaceProduct,
  projectId: string,
  installationId: string | undefined,
  context: MarketplaceAgentResourceRuntimeContext,
  tenant: PlatformTenantScope
): Promise<MarketplaceInstallationPreflightIssue[]> {
  const resources = marketplaceAgentResources(product);
  if (!resources.length) return [];
  if (!context.agents || !context.agentProjects?.getResourceCreateOperations) {
    return [{
      code: "agent_registry_unavailable",
      message: "Marketplace Agent and Chatbot resources require the tenant-scoped Agent Studio and project resource services."
    }];
  }
  try {
    const projectAccess = marketplaceProjectAccess(context);
    await context.agentProjects.getProject(projectId, { ...tenant, ...projectAccess });
    if (installationId) {
      for (const resource of resources) {
        const target = targetAgentIdentity(installationId, projectId, resource, tenant);
        const existing = await context.agents.get(target.agentId, {
          ...tenant,
          ...projectAccess,
          projectId,
          resourceId: target.resourceId,
          resourceType: "runtime-agent"
        });
        const definition = requireAgentDefinition(resource);
        if (existing && !sameAgentIdentity(existing, definition)) {
          return [{
            code: "agent_resource_conflict",
            message: `Marketplace ${resource.kind === "chatbot" ? "Chatbot" : "Agent"} '${resource.resourceId}' already materialized in the target project with a different model or type.`
          }];
        }
      }
    }
  } catch (error) {
    return [{
      code: "agent_registry_unavailable",
      message: `The target project Agent Studio or project resource service could not be read: ${errorMessage(error)}`
    }];
  }
  return [];
}

export async function prepareMarketplaceAgentResourceInstallation(
  product: MarketplaceProduct,
  installationId: string,
  projectId: string,
  actor: string,
  storage: PlatformStorageOptions,
  persistence: PlatformPersistenceService,
  tenant: PlatformTenantScope,
  context: MarketplaceAgentResourceRuntimeContext
): Promise<MarketplaceAgentResourceInstallationPlan> {
  const resources = marketplaceAgentResources(product);
  if (!resources.length) {
    return {
      operations: [],
      resourceStates: new Map()
    };
  }
  if (!context.agents || !context.agentProjects) {
    throw new Error(
      "Marketplace Agent and Chatbot resources require the tenant-scoped Agent Studio and project resource services."
    );
  }

  const operations: PlatformPersistenceWriteOperation[] = [];
  const resourceStates = new Map<string, {
    status: "materialized" | "failed" | "pending";
    resolvedResourceId?: string;
    reason?: string;
  }>();
  for (const resource of resources) {
    const definition = requireAgentDefinition(resource);
    const target = targetAgentIdentity(installationId, projectId, resource, tenant);
    const existing = await context.agents.get(target.agentId, {
      ...tenant,
      ...marketplaceProjectAccess(context),
      projectId,
      resourceId: target.resourceId,
      resourceType: "runtime-agent"
    });
    if (existing && !sameAgentIdentity(existing, definition)) {
      throw new Error(
        `Marketplace ${resource.kind === "chatbot" ? "Chatbot" : "Agent"} '${resource.resourceId}' already materialized in the target project with a different model or type.`
      );
    }

    const existingResource = context.agentProjects.getResource
      ? await readProjectResource(context.agentProjects, projectId, target.resourceId, tenant, context, actor)
      : null;
    if (existingResource && existingResource.resourceType !== "runtime-agent") {
      throw new Error(
        `Marketplace target project resource '${target.resourceId}' is not a runtime-agent resource.`
      );
    }
    if (existingResource?.status === "archived") {
      throw new Error(`Marketplace target Agent project resource '${target.resourceId}' is archived.`);
    }

    let projectBinding = existing
      ? existing.projectBinding
      : existingResource
        ? projectBindingFromResource(existingResource)
        : undefined;
    if (!projectBinding) {
      const plannedResource = await prepareAgentProjectResourceCreate(
        context.agentProjects,
        projectId,
        definition.displayName,
        target.agentId,
        actor,
        tenant,
        target.resourceId,
        {
          marketplaceInstallationId: installationId,
          marketplaceProductId: product.productId,
          marketplaceProductVersion: product.version,
          marketplaceResourceKind: resource.kind,
          marketplaceSourceResourceId: resource.resourceId
        },
        marketplaceProjectAccess(context)
      );
      operations.push(...plannedResource.operations);
      projectBinding = projectBindingFromResource(plannedResource.resource);
    }

    const draft = agentDraftFromDefinition(
      definition,
      target.agentId,
      projectBinding,
      actor,
      product,
      existing ?? undefined
    );
    operations.push({
      ...tenant,
      kind: "agent-draft.upsert",
      namespace: persistenceNamespace(storage.namespace),
      draft
    });
    operations.push({
      kind: "event.append",
      event: {
        ...tenant,
        namespace: persistenceNamespace(storage.namespace),
        area: "agents",
        eventType: existing ? "agents.agent.marketplace_reused" : "agents.agent.marketplace_created",
        recordId: draft.agentId,
        payload: {
          agentId: draft.agentId,
          sourceResourceId: resource.resourceId,
          resourceKind: resource.kind,
          projectId: draft.projectId,
          resourceId: draft.resourceId,
          resourceType: draft.resourceType,
          status: draft.status,
          version: draft.version,
          updatedBy: draft.updatedBy,
          updatedAt: draft.updatedAt,
          installationId,
          productId: product.productId,
          productVersion: product.version
        }
      }
    });
    resourceStates.set(marketplaceResourceKey(resource.kind, resource.resourceId), {
      status: "materialized",
      resolvedResourceId: draft.agentId,
      reason: existing
        ? "The target-project Agent draft was already materialized and was reconciled idempotently."
        : "The target-project Agent draft was materialized; publish remains governed in Agent Studio."
    });
  }
  return { operations, resourceStates };
}

export function marketplaceAgentResourceLockKey(
  storage: PlatformStorageOptions,
  tenant: PlatformTenantScope,
  projectId: string
): string {
  return [
    "marketplace-agent-draft-registry",
    persistenceNamespace(storage.namespace),
    tenant.organizationId ?? "default-organization",
    tenant.spaceId ?? "default-space",
    projectId
  ].join("\u0000");
}

function requireAgentDefinition(resource: MarketplaceProductResource): MarketplaceAgentResourceDefinition {
  if (!resource.agent) {
    throw new Error(`Marketplace Agent resource '${resource.resourceId}' is missing its portable definition.`);
  }
  return resource.agent;
}

function targetAgentIdentity(
  installationId: string,
  projectId: string,
  resource: MarketplaceProductResource,
  tenant: PlatformTenantScope
): { agentId: string; resourceId: string } {
  const digest = createHash("sha256")
    .update(JSON.stringify([
      "marketplace-agent-target",
      tenant.organizationId ?? "",
      tenant.spaceId ?? "",
      projectId,
      installationId,
      resource.kind,
      resource.resourceId
    ]))
    .digest("hex")
    .slice(0, 40);
  const id = `marketplace-agent-${digest}`;
  return { agentId: id, resourceId: id };
}

function sameAgentIdentity(
  existing: Pick<PlatformAgentDraftRecord, "agentType" | "model">,
  definition: MarketplaceAgentResourceDefinition
): boolean {
  return existing.agentType === definition.agentType && existing.model === definition.model;
}

function agentDraftFromDefinition(
  definition: MarketplaceAgentResourceDefinition,
  agentId: string,
  projectBinding: PlatformAgentDraftRecord["projectBinding"],
  actor: string,
  product: MarketplaceProduct,
  existing?: PlatformAgentDraftRecord
): PlatformAgentDraftRecord {
  const createdAt = new Date().toISOString();
  const variables: PlatformAgentApplicationVariable[] = (definition.variables ?? []).map((variable) => ({
    variableId: variable.variableId,
    kind: "string",
    name: variable.name,
    ...(variable.description ? { description: variable.description } : {}),
    ...(variable.defaultValue !== undefined ? { defaultValue: variable.defaultValue } : {}),
    ...(variable.llmVisible !== undefined ? { llmVisible: variable.llmVisible } : {}),
    accessMode: variable.accessMode ?? "READ_ONLY"
  }));
  const toolBindings: PlatformAgentToolBinding[] = (definition.tools ?? []).map((tool) => ({
    toolName: tool.toolName,
    ...(tool.mode ? { mode: tool.mode } : {}),
    ...(tool.description ? { description: tool.description } : {})
  }));
  const governance: PlatformAgentGovernanceSettings = {
    ...defaultGovernance(),
    ...(definition.governance ?? {})
  };
  const publishSettings = {
    ...defaultPublishSettings(),
    ...(definition.conversation ? {
      conversation: structuredClone(definition.conversation)
    } : {})
  };
  return {
    agentId,
    name: definition.displayName,
    description: definition.description,
    agentType: definition.agentType,
    status: "draft",
    projectId: projectBinding.projectId,
    resourceId: projectBinding.resourceId,
    resourceType: projectBinding.resourceType,
    projectBinding,
    locationPath: `/Foundry Platform/Marketplace/${product.productId}`,
    createdAt: existing?.createdAt ?? createdAt,
    updatedAt: createdAt,
    createdBy: existing?.createdBy ?? actor,
    updatedBy: actor,
    version: existing ? existing.version + 1 : 1,
    model: definition.model,
    ...(definition.speechModel ? { speechModel: definition.speechModel } : {}),
    temperature: definition.temperature ?? 0,
    instructions: definition.instructions,
    ...(definition.outputContract ? { outputContract: normalizeAgentOutputContract(definition.outputContract) } : {}),
    variables,
    toolNames: toolBindings.map((binding) => binding.toolName),
    toolBindings,
    objectSetIds: [],
    governance,
    publishSettings
  };
}

async function readProjectResource(
  projects: PlatformProjectService,
  projectId: string,
  resourceId: string,
  tenant: PlatformTenantScope,
  context: MarketplaceAgentResourceRuntimeContext,
  actor: string
) {
  try {
    const result = await projects.getResource!(projectId, resourceId, {
      ...tenant,
      ...marketplaceProjectAccess(context),
      actor: context.projectAccess?.actor ?? actor,
    });
    return result.resource;
  } catch (error) {
    if (statusOf(error) === 404) return null;
    throw error;
  }
}

function statusOf(error: unknown): number | undefined {
  return error && typeof error === "object" && "status" in error
    && typeof (error as { status?: unknown }).status === "number"
    ? (error as { status: number }).status
    : undefined;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
