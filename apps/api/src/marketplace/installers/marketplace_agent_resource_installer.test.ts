import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import type {
  MarketplaceProduct,
  MarketplaceProductResourceManifest
} from "#shared/marketplace";
import type {
  PlatformProjectAccessOptions,
  PlatformProjectResourceCreateRequest,
  PlatformProjectResourceRecord,
  PlatformProjectService
} from "../../platform/projects/platform_project_contract.js";
import { createMemoryPlatformPersistence } from "../../core/persistence/platform_persistence_memory.test_support.js";
import { createPlatformAgentStudioService } from "../../platform/agents/platform_agents.js";
import { getFoundryConfigDraft } from "../../platform/foundry-config/foundry_config.js";
import { foundryConfigDraftRecordOperation } from "../../platform/foundry-config/foundry_config_draft_store.js";
import {
  installMarketplaceProduct,
  reconcileMarketplaceInstallation
} from "../core/marketplace.js";
import {
  marketplaceProductResourceManifestIssues
} from "../packages/marketplace_resource_manifest.js";
import {
  preflightMarketplaceAgentResources,
  prepareMarketplaceAgentResourceInstallation
} from "./marketplace_agent_resource_installer.js";
import { marketplaceTestRuntimeProjectAccess } from "../core/marketplace_project_access.test_support.js";

const tenant = { organizationId: "org-agent-marketplace", spaceId: "space-agent-marketplace" };
const projectScope = { ...tenant, projectId: "project-agent-marketplace" };

test("rejects project-bound Agent metadata from a Marketplace package", () => {
  const manifest = agentProduct().resourceManifest!;
  const withBinding = structuredClone(manifest);
  const agent = withBinding.resources[0]!.agent as unknown as Record<string, unknown>;
  agent.projectId = "source-project";
  const issues = marketplaceProductResourceManifestIssues(withBinding);
  assert.equal(issues.some((issue) => issue.code === "agent_resource_bindings_forbidden"), true);

  const withToolConfig = structuredClone(manifest);
  const tool = (withToolConfig.resources[0]!.agent as unknown as Record<string, unknown>).tools as Array<Record<string, unknown>>;
  tool[0]!.config = { actionTypeId: "source-action" };
  assert.equal(
    marketplaceProductResourceManifestIssues(withToolConfig)
      .some((issue) => issue.code === "agent_resource_bindings_forbidden"),
    true
  );
});

test("fails closed when the target Agent Studio or project service is unavailable", async () => {
  const issues = await preflightMarketplaceAgentResources(
    agentProduct(),
    projectScope.projectId,
    "marketplace-agent-installation",
    {},
    tenant
  );
  assert.deepEqual(issues, [{
    code: "agent_registry_unavailable",
    message: "Marketplace Agent and Chatbot resources require the tenant-scoped Agent Studio and project resource services."
  }]);
});

test("materializes an Agent draft and project resource atomically after governed review", async () => {
  const appRoot = await mkdtemp(join(tmpdir(), "marketplace-agent-resource-"));
  const persistence = createMemoryPlatformPersistence();
  const projects = projectService(persistence);
  const agents = createPlatformAgentStudioService(
    { namespace: "default" },
    persistence,
    {
      runtimeId: "marketplace-agent-test",
      defaultModel: "runtime-default",
      projects,
      toolNames: []
    }
  );
  try {
    const context = { agents, agentProjects: projects, ...marketplaceTestRuntimeProjectAccess() };
    const installed = await installMarketplaceProduct(
      appRoot,
      { stores: [], products: [agentProduct()] },
      {
        idempotencyKey: "marketplace-agent-install-0001",
        productId: "shipment-agent-package",
        version: "1.0.0",
        ...projectScope,
        projectName: "Agent target",
        installedBy: "installer"
      },
      {},
      persistence,
      projectScope,
      context
    );
    assert.equal(installed.installation.status, "installing");
    assert.equal(
      installed.installation.resourceStates?.find((state) => state.resourceId === "shipment-agent")?.status,
      "pending"
    );

    const draftId = installed.installation.generatedDraftIds[0]!;
    const draft = await getFoundryConfigDraft(appRoot, draftId, {}, persistence, projectScope);
    const publishedAt = "2026-08-07T00:00:00.000Z";
    await persistence.writeBatch([foundryConfigDraftRecordOperation({
      ...draft,
      status: "published",
      revision: (draft.revision ?? 1) + 1,
      publishedAt,
      publishedBy: "reviewer",
      publishedVersion: "v1",
      updatedAt: publishedAt
    }, {}, undefined, tenant)]);

    const reconciled = await reconcileMarketplaceInstallation(
      appRoot,
      { stores: [], products: [agentProduct()] },
      installed.installation.installationId,
      "reviewer",
      {},
      persistence,
      projectScope,
      context
    );
    const state = reconciled.installation.resourceStates?.find((item) => item.resourceId === "shipment-agent");
    assert.equal(reconciled.installation.status, "installed");
    assert.equal(state?.status, "materialized");
    assert.ok(state?.resolvedResourceId);

    const materialized = await agents.get(state!.resolvedResourceId!, {
      ...projectScope,
      ...context.projectAccess,
      resourceId: state!.resolvedResourceId!,
      resourceType: "runtime-agent"
    });
    assert.equal(materialized?.status, "draft");
    assert.equal(materialized?.projectId, projectScope.projectId);
    assert.equal(materialized?.resourceId, state!.resolvedResourceId);
    assert.equal(materialized?.agentType, "standard");
    assert.equal(materialized?.model, "shipment-model");
    assert.equal(materialized?.projectBinding.projectId, projectScope.projectId);
    assert.equal(materialized?.publishSettings?.function.enabled, false);

    const projectResource = await persistence.projectResources!.getResource(
      "default",
      projectScope.projectId,
      state!.resolvedResourceId!,
      tenant
    );
    assert.equal(projectResource?.resourceType, "runtime-agent");
    assert.equal(projectResource?.status, "draft");
    assert.equal(
      projectResource?.metadata?.marketplaceInstallationId,
      installed.installation.installationId
    );
    assert.equal(projectResource?.metadata?.marketplaceProductId, "shipment-agent-package");
    assert.equal(JSON.stringify(materialized).includes("source-project"), false);
    assert.equal(JSON.stringify(reconciled).includes("source-project"), false);
  } finally {
    await rm(appRoot, { recursive: true, force: true });
  }
});

test("keeps Agent materialization tenant-scoped and idempotent", async () => {
  const persistence = createMemoryPlatformPersistence();
  const projects = projectService(persistence);
  const agents = createPlatformAgentStudioService(
    { namespace: "default" },
    persistence,
    { runtimeId: "marketplace-agent-test", defaultModel: "runtime-default", projects, toolNames: [] }
  );
  const context = { agents, agentProjects: projects, ...marketplaceTestRuntimeProjectAccess() };
  const first = await prepareMarketplaceAgentResourceInstallation(
    agentProduct(),
    "installation-a",
    projectScope.projectId,
    "installer",
    {},
    persistence,
    tenant,
    context
  );
  await persistence.writeBatch(first.operations);
  const second = await prepareMarketplaceAgentResourceInstallation(
    agentProduct(),
    "installation-a",
    projectScope.projectId,
    "installer",
    {},
    persistence,
    tenant,
    context
  );
  assert.equal(second.resourceStates.size, 1);
  const state = second.resourceStates.values().next().value as { resolvedResourceId: string };
  const firstState = first.resourceStates.values().next().value as { resolvedResourceId: string };
  assert.equal(firstState.resolvedResourceId, state.resolvedResourceId);
  assert.equal(
    (await agents.get(state.resolvedResourceId, {
      organizationId: "org-other",
      spaceId: "space-other",
      projectId: projectScope.projectId,
      resourceId: state.resolvedResourceId,
      resourceType: "runtime-agent"
    })),
    null
  );
});

test("materializes a Chatbot as an assist draft", async () => {
  const persistence = createMemoryPlatformPersistence();
  const projects = projectService(persistence);
  const agents = createPlatformAgentStudioService(
    { namespace: "default" },
    persistence,
    { runtimeId: "marketplace-chatbot-test", defaultModel: "runtime-default", projects, toolNames: [] }
  );
  const context = { agents, agentProjects: projects, ...marketplaceTestRuntimeProjectAccess() };
  const plan = await prepareMarketplaceAgentResourceInstallation(
    agentProduct("chatbot"),
    "chatbot-installation",
    projectScope.projectId,
    "installer",
    {},
    persistence,
    tenant,
    context
  );
  await persistence.writeBatch(plan.operations);
  const state = plan.resourceStates.values().next().value as { resolvedResourceId: string };
  const draft = await agents.get(state.resolvedResourceId, {
    ...projectScope,
    ...context.projectAccess,
    resourceId: state.resolvedResourceId,
    resourceType: "runtime-agent"
  });
  assert.equal(draft?.agentType, "assist");
  assert.equal(draft?.status, "draft");
});

function agentProduct(resourceKind: "agent" | "chatbot" = "agent"): MarketplaceProduct {
  const resourceId = resourceKind === "chatbot" ? "shipment-chatbot" : "shipment-agent";
  const agentType = resourceKind === "chatbot" ? "assist" : "standard";
  const resourceManifest: MarketplaceProductResourceManifest = {
    schemaVersion: 1,
    resources: [{
      kind: resourceKind,
      resourceId,
      label: resourceKind === "chatbot" ? "Shipment chatbot" : "Shipment agent",
      required: true,
      strategy: "agent_draft_registry",
      dependencies: [],
      agent: {
        id: resourceId,
        agentType,
        displayName: resourceKind === "chatbot" ? "Shipment chatbot" : "Shipment agent",
        description: "Reviews shipment status.",
        model: "shipment-model",
        instructions: "Review shipment status and summarize the result.",
        variables: [{
          variableId: "shipment-id",
          kind: "string",
          name: "shipmentId",
          defaultValue: ""
        }],
        tools: [{
          toolName: "agent.search_platform_context",
          mode: "native"
        }]
      }
    }]
  };
  return {
    productId: resourceKind === "chatbot" ? "shipment-chatbot-package" : "shipment-agent-package",
    storeId: "local",
    name: "Shipment Agent package",
    summary: "Shipment Agent package",
    description: "Portable Agent draft metadata.",
    category: "AI",
    version: "1.0.0",
    releaseChannel: "stable",
    icon: "chat",
    tags: ["agent"],
    updatedAt: "2026-08-07T00:00:00.000Z",
    builder: "tester",
    content: {
      ontologyObjects: [],
      actionTypes: [],
      toolboxes: [],
      scenarios: [],
      codeTemplates: [],
      dataSources: []
    },
    resourceManifest,
    inputs: [],
    changelog: []
  };
}

function projectService(
  persistence: ReturnType<typeof createMemoryPlatformPersistence>
): PlatformProjectService {
  return {
    getProject: async (projectId: string) => ({
      project: { projectId, name: "Agent project" }
    }),
    getResource: async (
      projectId: string,
      resourceId: string,
      options?: PlatformProjectAccessOptions
    ) => {
      const resource = await persistence.projectResources!.getResource(
        "default",
        projectId,
        resourceId,
        options
      );
      if (!resource) {
        const error = new Error("project resource not found") as Error & { status?: number };
        error.status = 404;
        throw error;
      }
      return { resource };
    },
    getResourceCreateOperations: async (projectId: string, request: PlatformProjectResourceCreateRequest) => {
      const now = "2026-08-07T00:00:00.000Z";
      const resource: PlatformProjectResourceRecord = {
        projectId,
        resourceId: request.resourceId ?? "missing-resource-id",
        name: request.name ?? "Agent",
        kind: "workspace",
        resourceType: "runtime-agent",
        icon: request.icon ?? "chat",
        status: "draft",
        section: request.section ?? "agentStudio",
        createdAt: now,
        createdBy: request.actor ?? "installer",
        updatedAt: now,
        updatedBy: request.actor ?? "installer",
        tags: Array.isArray(request.tags) ? request.tags.filter((item): item is string => typeof item === "string") : [],
        metadata: request.metadata && typeof request.metadata === "object" && !Array.isArray(request.metadata)
          ? request.metadata as Record<string, unknown>
          : {}
      };
      return {
        resource,
        operations: [{
          ...tenant,
          kind: "project-resource.upsert",
          namespace: "default",
          resource,
          expectedUpdatedAt: null
        }]
      };
    }
  } as unknown as PlatformProjectService;
}
