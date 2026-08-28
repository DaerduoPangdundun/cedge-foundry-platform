import assert from "node:assert/strict";
import test from "node:test";
import type { AipControlSettings } from "#shared/aip-control";
import type { PlatformAgentDraftRecord } from "#shared/agents";
import type { LogicDraftRecord } from "#shared/logic";
import type {
  MarketplaceInstallation,
  MarketplaceUninstallJob,
} from "#shared/marketplace";
import type { PlatformProjectResourceRecord } from "#shared/projects";
import {
  normalizeWorkshopDraftPayload,
  type WorkshopDraftRecord,
} from "#shared/workshop";
import { createMemoryPlatformPersistence } from "../../core/persistence/platform_persistence_memory.test_support.js";
import { foundryConfigDraftRecordOperation } from "../../platform/foundry-config/foundry_config_draft_store.js";
import { reconcileMarketplaceUninstall } from "./marketplace_uninstall_reconciliation.js";
import { writeMarketplaceUninstallJob } from "./marketplace_uninstall_persistence.js";
import {
  seedUninstallReconciliation,
  authorizationDraftId,
  uninstallId,
  uninstallScope,
} from "./marketplace_uninstall_reconciliation.test_support.js";

test("completes an authorized uninstall with no governed cleanup resources", async () => {
  const persistence = createMemoryPlatformPersistence();
  await seedUninstallReconciliation(persistence, "published");

  const response = await reconcileMarketplaceUninstall(
    "unused",
    uninstallId,
    "runtime:marketplace-reconciler",
    {},
    persistence,
    uninstallScope,
  );

  assert.equal(response.installation.status, "uninstalled");
  assert.equal(response.installation.uninstall?.status, "completed");
  assert.deepEqual(response.installation.uninstall?.cleanupDraftIds, []);
});

test("keeps a tenant-scoped Marketplace model registration retained through uninstall", async () => {
  const persistence = createMemoryPlatformPersistence();
  await seedUninstallReconciliation(persistence, "published");
  const installation: MarketplaceInstallation = {
    installationId: "installation-model",
    productId: "model-package",
    productName: "Model Package",
    version: "1.0.0",
    projectId: uninstallScope.projectId,
    projectName: "Project one",
    status: "installed",
    installedAt: "2026-08-07T00:00:00.000Z",
    installedBy: "installer",
    inputValues: {},
    generatedDraftIds: [],
    resourceStates: [
      {
        resourceKey: "model:shipment-chat",
        kind: "model",
        resourceId: "shipment-chat",
        status: "registered",
      },
    ],
  };
  const settings: AipControlSettings = {
    version: 1,
    aipEnabled: true,
    palantirModelAccess: { mode: "everyone", groupIds: [] },
    registeredModelAccess: { mode: "everyone", groupIds: [] },
    allowExperimentalModels: false,
    geoRestriction: "",
    defaultChatModelId: "shipment-chat",
    defaultEmbeddingModelId: "",
    defaultSpeechModelId: "",
    providerConnections: [],
    registeredModels: [
      {
        id: "shipment-chat",
        kind: "chat",
        displayName: "Shipment Chat",
        provider: "openai_compatible",
        model: "shipment-chat-v1",
        capabilities: ["chat"],
        status: "disabled",
        updatedAt: "2026-08-07T00:00:00.000Z",
      },
    ],
    updatedAt: "2026-08-07T00:00:00.000Z",
  };
  const job: MarketplaceUninstallJob = {
    uninstallId: "uninstall-model",
    installationId: installation.installationId,
    projectId: installation.projectId,
    status: "awaiting_authorization",
    authorizationDraftId,
    cleanupDraftIds: [],
    resources: [
      {
        kind: "model",
        resourceId: "shipment-chat",
        resourceName: "Shipment Chat",
        status: "retained",
        reason:
          "Tenant-scoped AIP model registration is retained after uninstall because it may be shared across project installations; manage it through AIP Control.",
      },
    ],
    requestedAt: "2026-08-07T01:00:00.000Z",
    requestedBy: "project-owner",
    updatedAt: "2026-08-07T01:00:00.000Z",
  };
  await persistence.writeBatch([
    {
      kind: "marketplace-installation.upsert",
      namespace: "default",
      organizationId: uninstallScope.organizationId,
      spaceId: uninstallScope.spaceId,
      installation,
    },
    {
      kind: "aip-control.settings.upsert",
      namespace: "default",
      organizationId: uninstallScope.organizationId,
      spaceId: uninstallScope.spaceId,
      settings,
    },
  ]);
  await writeMarketplaceUninstallJob(
    persistence,
    "default",
    job,
    uninstallScope,
  );

  const response = await reconcileMarketplaceUninstall(
    "unused",
    job.uninstallId,
    "runtime:marketplace-reconciler",
    {},
    persistence,
    uninstallScope,
  );

  assert.equal(response.installation.status, "uninstalled");
  assert.equal(
    response.installation.uninstall?.resources[0]?.status,
    "retained",
  );
  assert.equal(
    (
      await persistence.aipControl?.getSettings("default", uninstallScope)
    )?.registeredModels.some((model) => model.id === "shipment-chat"),
    true,
  );
});

test("removes a Marketplace-owned Agent draft and project resource atomically", async () => {
  const persistence = createMemoryPlatformPersistence();
  const agentId = "marketplace-agent-target";
  const installation: MarketplaceInstallation = {
    installationId: "installation-agent",
    productId: "agent-package",
    productName: "Agent Package",
    version: "1.0.0",
    projectId: "project-one",
    projectName: "Project one",
    status: "installed",
    installedAt: "2026-08-07T00:00:00.000Z",
    installedBy: "installer",
    inputValues: {},
    generatedDraftIds: [],
    resourceStates: [
      {
        resourceKey: "agent:shipment-agent",
        kind: "agent",
        resourceId: "shipment-agent",
        status: "materialized",
        resolvedResourceId: agentId,
      },
    ],
  };
  const draft: PlatformAgentDraftRecord = {
    agentId,
    name: "Shipment Agent",
    description: "Shipment Agent",
    agentType: "standard",
    status: "draft",
    projectId: "project-one",
    resourceId: agentId,
    resourceType: "runtime-agent",
    projectBinding: {
      projectId: "project-one",
      resourceId: agentId,
      resourceType: "runtime-agent",
    },
    locationPath: "/Foundry Platform/Marketplace/agent-package",
    createdAt: "2026-08-07T00:00:00.000Z",
    updatedAt: "2026-08-07T00:00:00.000Z",
    createdBy: "installer",
    updatedBy: "installer",
    version: 1,
    model: "gpt-shipment",
    temperature: 0,
    instructions: "Review shipments.",
    variables: [],
    toolNames: [],
    objectSetIds: [],
    governance: {
      citationsRequired: true,
      approvalRequiredForWrites: true,
      feedbackEnabled: true,
    },
    publishSettings: {
      function: { enabled: false },
    },
  };
  const resource: PlatformProjectResourceRecord = {
    projectId: "project-one",
    resourceId: agentId,
    name: "Shipment Agent",
    kind: "workspace",
    resourceType: "runtime-agent",
    status: "draft",
    icon: "chat",
    section: "agentStudio",
    createdAt: draft.createdAt,
    createdBy: draft.createdBy,
    updatedAt: draft.updatedAt,
    updatedBy: draft.createdBy!,
    tags: ["agent-studio", "runtime-agent"],
    metadata: {
      artifactType: "agent",
      agentId,
      resourceType: "runtime-agent",
      marketplaceInstallationId: installation.installationId,
    },
  };
  const authorizationDraft = {
    draftId: "authorization-agent",
    kind: "workspace" as const,
    title: "Uninstall Agent Package",
    status: "published" as const,
    createdAt: "2026-08-07T00:00:00.000Z",
    updatedAt: "2026-08-07T00:00:00.000Z",
    createdBy: "reviewer",
    projectId: "project-one",
    payload: {},
    notes: [],
    publishedAt: "2026-08-07T00:00:00.000Z",
    publishedBy: "reviewer",
    publishedVersion: "v1",
  };
  const job: MarketplaceUninstallJob = {
    uninstallId: "uninstall-agent",
    installationId: installation.installationId,
    projectId: installation.projectId,
    status: "awaiting_authorization",
    authorizationDraftId: authorizationDraft.draftId,
    cleanupDraftIds: [],
    resources: [
      {
        kind: "agent",
        resourceId: agentId,
        resourceName: draft.name,
        status: "pending",
      },
    ],
    requestedAt: "2026-08-07T00:00:00.000Z",
    requestedBy: "owner",
    updatedAt: "2026-08-07T00:00:00.000Z",
  };
  await persistence.writeBatch([
    {
      kind: "marketplace-installation.upsert",
      namespace: "default",
      organizationId: "org-one",
      spaceId: "space-one",
      installation,
    },
    {
      kind: "project-resource.upsert",
      namespace: "default",
      organizationId: "org-one",
      spaceId: "space-one",
      resource,
    },
    {
      kind: "agent-draft.upsert",
      namespace: "default",
      organizationId: "org-one",
      spaceId: "space-one",
      draft,
    },
    foundryConfigDraftRecordOperation(
      authorizationDraft,
      {},
      undefined,
      uninstallScope,
    ),
  ]);
  await writeMarketplaceUninstallJob(
    persistence,
    "default",
    job,
    uninstallScope,
  );

  const response = await reconcileMarketplaceUninstall(
    "unused",
    job.uninstallId,
    "runtime:marketplace-reconciler",
    {},
    persistence,
    uninstallScope,
    {
      agentProjects: {
        getResource: async () => ({ resource }),
      } as never,
    },
  );

  assert.equal(response.installation.status, "uninstalled");
  assert.equal(response.installation.uninstall?.status, "completed");
  assert.equal(
    await persistence.agents?.getAgentDraft("default", agentId, uninstallScope),
    null,
  );
  assert.equal(
    await persistence.projectResources?.getResource(
      "default",
      "project-one",
      agentId,
      uninstallScope,
    ),
    null,
  );
});

test("archives a Marketplace-owned Function draft and removes its project resource while retaining the immutable version", async () => {
  const persistence = createMemoryPlatformPersistence();
  const functionId = "marketplace-function-target";
  const publishedFunctionId = "logic.published.shipment.score";
  const installation: MarketplaceInstallation = {
    installationId: "installation-function",
    productId: "function-package",
    productName: "Function Package",
    version: "1.0.0",
    projectId: "project-one",
    projectName: "Project one",
    status: "installed",
    installedAt: "2026-08-07T00:00:00.000Z",
    installedBy: "installer",
    inputValues: {},
    generatedDraftIds: [],
    resourceStates: [
      {
        resourceKey: "function:shipment.score",
        kind: "function",
        resourceId: "shipment.score",
        status: "resolved",
        resolvedResourceId: functionId,
      },
    ],
  };
  const draft: LogicDraftRecord = {
    draftId: functionId,
    projectId: "project-one",
    resourceId: functionId,
    status: "publish_ready",
    title: { default: "Shipment score" },
    definition: {
      id: "shipment.score",
      title: { default: "Shipment score" },
      description: { default: "Shipment score" },
      version: "1.0.0",
      status: "stable",
      source: {
        kind: "code_repository",
        repositoryId: "repository-one",
        artifact: {
          buildId: "build-one",
          artifactSha256: "a".repeat(64),
          entrypoint: "main.js",
        },
      },
      inputs: [],
      outputs: [],
      blocks: [],
      toolBindings: [],
      actionBindings: [],
      ontologyBinding: { objectTypeIds: [], readPolicy: "current_user" },
      execution: {
        defaultMode: "read_only",
        allowedModes: ["read_only"],
        reviewPolicy: "none",
        auditLevel: "summary",
      },
      runtime: {
        kind: "typescript_v2",
        deployment: "serverless",
        language: "typescript",
        supportsConfiguration: true,
        configurableResources: ["timeout"],
        isolated: true,
      },
      evalSuiteIds: [],
      tags: ["marketplace"],
      projectBinding: {
        projectId: "project-one",
        resourceId: functionId,
        resourceType: "runtime-logic",
      },
      updatedAt: "2026-08-07T00:00:00.000Z",
    },
    validationProblems: [],
    createdBy: "installer",
    createdAt: "2026-08-07T00:00:00.000Z",
    updatedAt: "2026-08-07T00:00:00.000Z",
    publishedFunctionId,
    publishedAt: "2026-08-07T00:00:00.000Z",
    publishedBy: "installer",
  };
  const resource: PlatformProjectResourceRecord = {
    projectId: "project-one",
    resourceId: functionId,
    name: "Shipment score",
    kind: "workspace",
    resourceType: "runtime-logic",
    status: "active",
    icon: "function",
    section: "aipLogic",
    createdAt: draft.createdAt,
    createdBy: draft.createdBy!,
    updatedAt: draft.updatedAt,
    updatedBy: draft.createdBy!,
    tags: ["aip-logic", "marketplace"],
    metadata: {
      artifactType: "aip-logic",
      marketplaceInstallationId: installation.installationId,
      marketplaceResourceKind: "function",
      publishedFunctionId,
    },
  };
  const authorizationDraft = {
    draftId: "authorization-function",
    kind: "workspace" as const,
    title: "Uninstall Function Package",
    status: "published" as const,
    createdAt: "2026-08-07T00:00:00.000Z",
    updatedAt: "2026-08-07T00:00:00.000Z",
    createdBy: "reviewer",
    projectId: "project-one",
    payload: {},
    notes: [],
    publishedAt: "2026-08-07T00:00:00.000Z",
    publishedBy: "reviewer",
    publishedVersion: "v1",
  };
  const job: MarketplaceUninstallJob = {
    uninstallId: "uninstall-function",
    installationId: installation.installationId,
    projectId: installation.projectId,
    status: "awaiting_authorization",
    authorizationDraftId: authorizationDraft.draftId,
    cleanupDraftIds: [],
    resources: [
      {
        kind: "function",
        resourceId: functionId,
        resourceName: "Shipment score",
        status: "pending",
      },
    ],
    requestedAt: "2026-08-07T00:00:00.000Z",
    requestedBy: "owner",
    updatedAt: "2026-08-07T00:00:00.000Z",
  };
  await persistence.writeBatch([
    {
      kind: "marketplace-installation.upsert",
      namespace: "default",
      organizationId: "org-one",
      spaceId: "space-one",
      installation,
    },
    {
      kind: "project-resource.upsert",
      namespace: "default",
      organizationId: "org-one",
      spaceId: "space-one",
      resource,
    },
    {
      kind: "logic-draft.upsert",
      namespace: "default",
      organizationId: "org-one",
      spaceId: "space-one",
      draft,
    },
    foundryConfigDraftRecordOperation(
      authorizationDraft,
      {},
      undefined,
      uninstallScope,
    ),
  ]);
  await writeMarketplaceUninstallJob(
    persistence,
    "default",
    job,
    uninstallScope,
  );

  const response = await reconcileMarketplaceUninstall(
    "unused",
    job.uninstallId,
    "runtime:marketplace-reconciler",
    {},
    persistence,
    uninstallScope,
    {
      logic: { getDraft: async () => draft },
      logicProjects: {
        getResource: async () => ({ resource }),
      } as never,
    },
  );

  assert.equal(response.installation.status, "uninstalled");
  assert.equal(
    response.installation.uninstall?.resources[0]?.status,
    "deleted",
  );
  assert.equal(
    (
      await persistence.logicDrafts?.getDraft(
        "default",
        functionId,
        uninstallScope,
      )
    )?.status,
    "draft",
  );
  assert.equal(
    await persistence.projectResources?.getResource(
      "default",
      "project-one",
      functionId,
      uninstallScope,
    ),
    null,
  );
  assert.equal(
    response.installation.uninstall?.resources[0]?.reason?.includes(
      "immutable Function versions remain retained",
    ),
    true,
  );
});

test("removes a Marketplace-owned Workshop draft and project resource atomically", async () => {
  const persistence = createMemoryPlatformPersistence();
  const workshopId = "marketplace-workshop-target";
  const installation: MarketplaceInstallation = {
    installationId: "installation-workshop",
    productId: "workshop-package",
    productName: "Workshop Package",
    version: "1.0.0",
    projectId: "project-one",
    projectName: "Project one",
    status: "installed",
    installedAt: "2026-08-07T00:00:00.000Z",
    installedBy: "installer",
    inputValues: {},
    generatedDraftIds: [],
    resourceStates: [
      {
        resourceKey: "workshop_module:shipment-workshop",
        kind: "workshop_module",
        resourceId: "shipment-workshop",
        status: "materialized",
        resolvedResourceId: workshopId,
      },
    ],
  };
  const draft: WorkshopDraftRecord = {
    draftId: workshopId,
    appId: "shipment-workshop",
    projectId: "project-one",
    resourceId: workshopId,
    resourceType: "runtime-workshop",
    projectBinding: {
      projectId: "project-one",
      resourceId: workshopId,
      resourceType: "runtime-workshop",
    },
    title: "Shipment Workshop",
    purpose: "Review shipments",
    payload: normalizeWorkshopDraftPayload({
      schemaVersion: 1,
      id: "shipment-workshop",
      name: "Shipment Workshop",
      description: "Review shipments",
      variables: [],
      widgets: [],
      layout: {
        pages: [
          {
            id: "main",
            title: "Main",
            externalId: "main",
            root: {
              id: "main:root",
              kind: "container",
              direction: "columns",
              children: [],
            },
          },
        ],
        overlays: [],
      },
      events: [],
      settings: {
        defaultPageId: "main",
        routing: { enabled: true, preservePage: true },
        stateSaving: { enabled: false, preservePage: true },
        theme: "system",
      },
    }),
    createdAt: "2026-08-07T00:00:00.000Z",
    updatedAt: "2026-08-07T00:00:00.000Z",
    savedBy: "installer",
    version: 1,
  };
  const resource: PlatformProjectResourceRecord = {
    projectId: "project-one",
    resourceId: workshopId,
    name: "Shipment Workshop",
    kind: "workspace",
    resourceType: "runtime-workshop",
    status: "draft",
    icon: "application",
    section: "workshop",
    createdAt: draft.createdAt,
    createdBy: draft.savedBy,
    updatedAt: draft.updatedAt,
    updatedBy: draft.savedBy,
    tags: ["workshop", "runtime-workshop", "marketplace"],
    metadata: {
      artifactType: "workshop",
      appId: draft.appId,
      draftId: draft.draftId,
      resourceType: "runtime-workshop",
      marketplaceInstallationId: installation.installationId,
      marketplaceResourceKind: "workshop_module",
    },
  };
  const authorizationDraft = {
    draftId: "authorization-workshop",
    kind: "workspace" as const,
    title: "Uninstall Workshop Package",
    status: "published" as const,
    createdAt: "2026-08-07T00:00:00.000Z",
    updatedAt: "2026-08-07T00:00:00.000Z",
    createdBy: "reviewer",
    projectId: "project-one",
    payload: {},
    notes: [],
    publishedAt: "2026-08-07T00:00:00.000Z",
    publishedBy: "reviewer",
    publishedVersion: "v1",
  };
  const job: MarketplaceUninstallJob = {
    uninstallId: "uninstall-workshop",
    installationId: installation.installationId,
    projectId: installation.projectId,
    status: "awaiting_authorization",
    authorizationDraftId: authorizationDraft.draftId,
    cleanupDraftIds: [],
    resources: [
      {
        kind: "workshop_module",
        resourceId: workshopId,
        resourceName: draft.title,
        status: "pending",
      },
    ],
    requestedAt: "2026-08-07T00:00:00.000Z",
    requestedBy: "owner",
    updatedAt: "2026-08-07T00:00:00.000Z",
  };
  await persistence.writeBatch([
    {
      kind: "marketplace-installation.upsert",
      namespace: "default",
      organizationId: "org-one",
      spaceId: "space-one",
      installation,
    },
    {
      kind: "project-resource.upsert",
      namespace: "default",
      organizationId: "org-one",
      spaceId: "space-one",
      resource,
    },
    {
      kind: "workshop-draft.upsert",
      namespace: "default",
      organizationId: "org-one",
      spaceId: "space-one",
      draft,
    },
    foundryConfigDraftRecordOperation(
      authorizationDraft,
      {},
      undefined,
      uninstallScope,
    ),
  ]);
  await writeMarketplaceUninstallJob(
    persistence,
    "default",
    job,
    uninstallScope,
  );

  const response = await reconcileMarketplaceUninstall(
    "unused",
    job.uninstallId,
    "runtime:marketplace-reconciler",
    {},
    persistence,
    uninstallScope,
    {
      workshop: {
        getDraft: async () => draft,
        getPublishedApp: async () => null,
      },
      workshopProjects: {
        getResource: async () => ({ resource }),
      } as never,
    },
  );

  assert.equal(response.installation.status, "uninstalled");
  assert.equal(
    response.installation.uninstall?.resources[0]?.status,
    "deleted",
  );
  assert.equal(
    await persistence.experience?.getWorkshopDraft(
      "default",
      workshopId,
      uninstallScope,
    ),
    null,
  );
  assert.equal(
    await persistence.projectResources?.getResource(
      "default",
      "project-one",
      workshopId,
      uninstallScope,
    ),
    null,
  );
});
