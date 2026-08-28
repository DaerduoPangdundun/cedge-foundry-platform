import type {
  MarketplaceCatalogSeed,
  MarketplaceInstallation,
  MarketplaceInstallationResponse,
  MarketplaceInstallStatus,
  MarketplaceUninstallJob,
  MarketplaceUninstallRequest
} from "#shared/marketplace";
import {
  createOntologyResourcesDeleteDraft,
  getFoundryConfigDraft,
  type FoundryConfigValidationContext
} from "../../platform/foundry-config/foundry_config.js";
import {
  installPlatformPluginRegistryEntry
} from "../../core/plugins/platform_plugin_registry.js";
import { archiveLogicDraftRecord } from "../../platform/logic/platform_logic_project_binding_model.js";
import { resourceDeleteOperations } from "../../platform/projects/platform_projects_helpers.js";
import type { PlatformProjectService } from "../../platform/projects/platform_project_contract.js";
import { projectServiceAccessElevation } from "../../platform/projects/platform_project_access_elevation.js";
import {
  persistenceNamespace
} from "../../core/persistence/platform_persistence_helpers.js";
import type {
  PlatformPersistenceService,
  PlatformPersistenceWriteOperation
} from "../../core/persistence/platform_persistence_service.js";
import type {
  PlatformStorageOptions
} from "../../core/persistence/platform_storage.js";
import {
  platformTenantScope,
  type PlatformTenantScope
} from "../../platform/tenancy/platform_tenant_scope.js";
import {
  getMarketplaceInstallationById,
  listMarketplaceInstallations,
  marketplaceInstallationResponseFromWrite,
  MarketplaceError,
  type MarketplaceContext,
  type MarketplaceRuntimeContext
} from "../core/marketplace.js";
import { marketplaceProjectAccess } from "../core/marketplace_project_access.js";
import {
  marketplaceUninstallCleanupDraftId
} from "./marketplace_uninstall.js";
import {
  marketplaceUninstallDependencyBlockers
} from "./marketplace_uninstall_dependencies.js";
import {
  getMarketplaceUninstallJob,
  writeMarketplaceUninstallJob
} from "./marketplace_uninstall_persistence.js";
import {
  requireRecordedMarketplaceUninstallOntologyAuthorization
} from "./marketplace_uninstall_ontology_authorization.js";
import { ownsMarketplaceDataSourceProjectResource } from "../installers/marketplace_data_source_resource_installer.js";
import {
  ownsMarketplaceScenario,
  ownsMarketplaceScenarioProjectResource,
  SIMULATION_SCENARIO_RESOURCE_TYPE
} from "../installers/marketplace_scenario_resource_installer.js";
import {
  CODE_TEMPLATE_RESOURCE_TYPE,
  ownsMarketplaceCodeTemplateProjectResource,
  ownsMarketplaceCodeTemplateRepositoryForInstallation
} from "../installers/marketplace_code_template_resource_installer.js";
import {
  MARKETPLACE_PROJECT_FILE_RESOURCE_TYPE,
  ownsMarketplaceProjectFileResource
} from "../installers/marketplace_project_file_resource_installer.js";
import {
  MARKETPLACE_PIPELINE_RESOURCE_TYPE,
  ownsMarketplacePipelineResource
} from "../installers/marketplace_pipeline_resource_installer.js";
import {
  marketplaceInstallationWithRefreshedFoundryProductManagement
} from "../products/marketplace_foundry_products.js";

export async function reconcileMarketplaceUninstall(
  appRoot: string,
  uninstallId: string,
  actor: string,
  storage: PlatformStorageOptions = {},
  persistence?: PlatformPersistenceService,
  filters: MarketplaceContext = {},
  context: MarketplaceRuntimeContext = {},
  catalog?: MarketplaceCatalogSeed
): Promise<MarketplaceInstallationResponse> {
  if (!persistence) {
    throw new MarketplaceError(
      "PostgreSQL persistence is required for Marketplace uninstall",
      503
    );
  }
  if (!persistence.withAdvisoryLock) {
    throw new MarketplaceError(
      "cross-instance advisory locking is required for Marketplace uninstall",
      503
    );
  }
  const tenant = platformTenantScope(filters);
  const projectId = filters.projectId?.trim();
  if (!projectId) {
    throw new MarketplaceError("Marketplace uninstall reconciliation requires projectId");
  }
  const reconciledBy = actor.trim();
  if (!reconciledBy) {
    throw new MarketplaceError(
      "Marketplace uninstall reconciliation requires verified actor",
      401
    );
  }
  const projectAccess = projectServiceAccessElevation(
    "marketplace-uninstall",
    "reconcile governed Marketplace uninstall",
    { projectId }
  );
  const namespace = persistenceNamespace(storage.namespace);
  return persistence.withAdvisoryLock(
    JSON.stringify([
      "marketplace-uninstall",
      namespace,
      tenant,
      projectId,
      uninstallId
    ]),
    () => reconcileMarketplaceUninstallLocked({
      appRoot,
      uninstallId,
      reconciledBy,
      namespace,
      storage,
      persistence,
      tenant,
      projectId,
      context: { ...context, projectAccess },
      catalog
    }),
    { timeoutMs: 10_000 }
  );
}

interface MarketplaceUninstallReconciliationScope {
  appRoot: string;
  uninstallId: string;
  reconciledBy: string;
  namespace: string;
  storage: PlatformStorageOptions;
  persistence: PlatformPersistenceService;
  tenant: Required<PlatformTenantScope>;
  projectId: string;
  context: MarketplaceRuntimeContext;
  catalog?: MarketplaceCatalogSeed;
}

async function reconcileMarketplaceUninstallLocked(
  scope: MarketplaceUninstallReconciliationScope
): Promise<MarketplaceInstallationResponse> {
  const {
    appRoot,
    uninstallId,
    reconciledBy,
    namespace,
    storage,
    persistence,
    tenant,
    projectId,
    context,
    catalog
  } = scope;
  let job = await getMarketplaceUninstallJob(
    persistence,
    namespace,
    uninstallId,
    tenant
  );
  if (!job) {
    throw new MarketplaceError("Marketplace uninstall job was not found", 404);
  }
  const installationScope = { ...tenant, projectId };
  const installation = await getMarketplaceInstallationById(
    job!.installationId,
    storage,
    persistence,
    installationScope
  );
  if (!installation) {
    throw new MarketplaceError(
      "Marketplace uninstall installation was not found in project scope",
      404
    );
  }
  if (installation.projectId !== projectId) {
    throw new MarketplaceError("Marketplace uninstall project scope mismatch", 403);
  }
  const installations = await listMarketplaceInstallations(
    appRoot,
    storage,
    persistence,
    installationScope
  );
  if (job.status === "completed" && installation.status === "uninstalled") {
    return installationResponse(
      installation,
      job,
      "uninstalled",
      installations,
      scope,
      true
    );
  }
  if (job.status === "failed") {
    return installationResponse(
      installation,
      job,
      marketplaceInstallationStatusAfterUninstallFailure(installation),
      installations,
      scope,
      true
    );
  }

  if (catalog) {
    const targetProduct = catalog.productVersions?.find((version) => (
      version.productId === installation.productId
      && version.version === installation.version
    ))?.product ?? catalog.products.find((product) => (
      product.productId === installation.productId
      && product.version === installation.version
    )) ?? installation.productSnapshot;
    if (targetProduct) {
      const blockers = marketplaceUninstallDependencyBlockers(
        installation,
        targetProduct,
        installations,
        [
          ...(catalog.productVersions ?? []).map((version) => version.product),
          ...catalog.products
        ]
      );
      if (blockers.length) {
        const downstream = blockers
          .map((blocker) => `${blocker.downstreamProductId} ${blocker.downstreamVersion}`)
          .join(", ");
        throw new MarketplaceError(
          `Marketplace uninstall is blocked by active downstream dependencies: ${downstream}.`,
          409
        );
      }
    }
  }

  const authorization = await getFoundryConfigDraft(
    appRoot,
    job.authorizationDraftId,
    storage,
    persistence,
    installationScope
  );
  if (authorization.status === "rejected") {
    job = await persistJob(scope, {
      ...job,
      status: "failed",
      updatedAt: nowIso(),
      failureReason: "Marketplace uninstall authorization was rejected."
    });
    return installationResponse(
      installation,
      job,
      marketplaceInstallationStatusAfterUninstallFailure(installation),
      installations,
      scope
    );
  }
  if (authorization.status !== "published") {
    return installationResponse(
      installation,
      job,
      installation.status,
      installations,
      scope,
      true
    );
  }

  const authorizationRequest = authorization.payload.marketplaceUninstallRequest;
  requireRecordedMarketplaceUninstallOntologyAuthorization(
    job,
    authorizationRequest && typeof authorizationRequest === "object" && !Array.isArray(authorizationRequest)
      ? authorizationRequest as MarketplaceUninstallRequest
      : undefined
  );

  job = await ensureCleanupDraft(scope, installation, job);
  const cleanup = await cleanupDraftState(scope, job);
  if (cleanup.status === "rejected") {
    job = await persistJob(scope, failedCleanupJob(job, cleanup.draftIds));
    return installationResponse(
      installation,
      job,
      marketplaceInstallationStatusAfterUninstallFailure(installation),
      installations,
      scope
    );
  }
  if (cleanup.status === "pending") {
    return installationResponse(
      installation,
      job,
      "uninstalling",
      installations,
      scope
    );
  }

  const scenarioResources = await finalizeMarketplaceScenarioResources(scope, job);
  const codeTemplateResources = await finalizeMarketplaceCodeTemplateResources(scope, {
    ...job,
    resources: scenarioResources
  });
  const pipelineResources = await finalizeMarketplacePipelineResources(scope, {
    ...job,
    resources: codeTemplateResources
  });
  const projectFileResources = await finalizeMarketplaceProjectFileResources(scope, {
    ...job,
    resources: pipelineResources
  });
  const dataSourceResources = await finalizeMarketplaceDataSourceResources(scope, {
    ...job,
    resources: projectFileResources
  });
  const workshopResources = await finalizeMarketplaceWorkshopResources(scope, {
    ...job,
    resources: dataSourceResources
  });
  const functionResources = await finalizeMarketplaceFunctionResources(scope, {
    ...job,
    resources: workshopResources
  });
  const agentResources = await finalizeMarketplaceAgentResources(scope, {
    ...job,
    resources: functionResources
  });
  const developerApplicationResources = await finalizeMarketplaceDeveloperApplications(scope, {
    ...job,
    resources: agentResources
  });
  const folderResources = await finalizeMarketplaceFolderStructure(scope, {
    ...job,
    resources: developerApplicationResources
  });
  const resources = await finalizeRuntimePlugin(
    appRoot,
    installation,
    installations,
    { ...job, resources: folderResources }
  );
  const completedAt = nowIso();
  job = await persistJob(scope, {
    ...job,
    status: "completed",
    resources,
    updatedAt: completedAt,
    completedAt,
    failureReason: undefined
  });
  return installationResponse(
    installation,
    job,
    "uninstalled",
    installations,
    scope,
    false,
    [uninstallEvent(installation, job, storage, tenant, reconciledBy)]
  );
}

async function finalizeMarketplaceFolderStructure(
  scope: MarketplaceUninstallReconciliationScope,
  job: MarketplaceUninstallJob,
): Promise<MarketplaceUninstallJob["resources"]> {
  const folderResources = job.resources.filter((resource) => resource.kind === "folder").reverse();
  if (!folderResources.length) return job.resources;
  const projects = scope.context.projectResources;
  if (!projects?.getResource) {
    throw new MarketplaceError(
      "Marketplace Folder Structure uninstall requires the governed project resource service.",
      503,
    );
  }
  const operations: PlatformPersistenceWriteOperation[] = [];
  const resources = job.resources.map((resource) => folderResources.includes(resource)
    ? {
        ...resource,
        status: "deleted" as const,
        reason: "Marketplace-owned installation folder was removed after its packaged resources.",
      }
    : resource);
  for (const resource of folderResources) {
    const folder = await readMarketplaceProjectResource(
      projects,
      scope.projectId,
      resource.resourceId,
      scope.tenant,
      scope.context,
    );
    if (!folder) {
      replaceMarketplaceUninstallResourceReason(
        resources,
        resource,
        "Marketplace-owned installation folder was already absent.",
      );
      continue;
    }
    const metadata = folder.metadata ?? {};
    if (
      folder.kind !== "folder"
      || metadata.artifactType !== "marketplace-folder"
      || metadata.installationId !== job.installationId
    ) {
      throw new MarketplaceError(
        `Marketplace uninstall cannot prove ownership of target folder '${resource.resourceId}'.`,
        409,
      );
    }
    operations.push(...resourceDeleteOperations(
      folder,
      scope.reconciledBy,
      scope.storage,
      scope.tenant,
    ));
  }
  if (operations.length) await scope.persistence.writeBatch(operations);
  return resources;
}

async function finalizeMarketplaceDeveloperApplications(
  scope: MarketplaceUninstallReconciliationScope,
  job: MarketplaceUninstallJob
): Promise<MarketplaceUninstallJob["resources"]> {
  const targets = job.resources.filter((resource) =>
    resource.kind === "developer_application" && resource.status !== "retained"
  );
  if (!targets.length) return job.resources;
  const service = scope.context.developerApplications;
  if (!service) {
    throw new MarketplaceError(
      "Marketplace uninstall requires the Developer Application registry for packaged application outputs.",
      503
    );
  }
  const access = marketplaceProjectAccess(scope.context);
  const statuses = new Map<string, MarketplaceUninstallJob["resources"][number]>();
  for (const target of targets) {
    const application = await service.get(target.resourceId, {
      actor: access.actor!,
      actorGroups: access.actorGroups,
      actorPermissions: access.actorPermissions,
      projectId: scope.projectId,
      organizationId: scope.tenant.organizationId,
      spaceId: scope.tenant.spaceId
    });
    if (application && application.status !== "archived") {
      await service.archive(application.applicationId, {
        expectedRevision: application.revision
      }, {
        actor: access.actor!,
        actorGroups: access.actorGroups,
        actorPermissions: access.actorPermissions,
        projectId: scope.projectId,
        organizationId: scope.tenant.organizationId,
        spaceId: scope.tenant.spaceId
      });
    }
    statuses.set(`${target.kind}:${target.resourceId}`, {
      ...target,
      status: "deleted",
      reason: "Developer Application archived through its governed registry."
    });
  }
  return job.resources.map((resource) =>
    statuses.get(`${resource.kind}:${resource.resourceId}`) ?? resource
  );
}

async function finalizeMarketplaceAgentResources(
  scope: MarketplaceUninstallReconciliationScope,
  job: MarketplaceUninstallJob
): Promise<MarketplaceUninstallJob["resources"]> {
  const agentResources = job.resources.filter((resource) =>
    resource.kind === "agent" || resource.kind === "chatbot"
  );
  if (!agentResources.length) return job.resources;
  const agentPersistence = scope.persistence.agents;
  const projectService = scope.context.agentProjects;
  if (!agentPersistence?.getAgentDraft || !projectService?.getResource) {
    throw new MarketplaceError(
      "Marketplace Agent and Chatbot uninstall requires dedicated Agent persistence and project resource services.",
      503
    );
  }

  const namespace = persistenceNamespace(scope.storage.namespace);
  const operations: PlatformPersistenceWriteOperation[] = [];
  const resources = job.resources.map((resource) =>
    agentResources.includes(resource)
      ? {
          ...resource,
          status: "deleted" as const,
          reason: "Marketplace-owned target-project Agent draft and resource were removed."
        }
      : resource
  );

  for (const resource of agentResources) {
    const draft = await agentPersistence.getAgentDraft(
      namespace,
      resource.resourceId,
      {
        ...scope.tenant,
        projectId: scope.projectId,
        resourceId: resource.resourceId,
        resourceType: "runtime-agent"
      }
    );
    const projectResource = await readMarketplaceProjectResource(
      projectService,
      scope.projectId,
      resource.resourceId,
      scope.tenant,
      scope.context
    );

    if (!draft && !projectResource) {
      replaceMarketplaceUninstallResourceReason(
        resources,
        resource,
        "Marketplace-owned Agent draft and project resource were already absent."
      );
      continue;
    }
    if (draft) {
      if (
        draft.agentId !== resource.resourceId
        || draft.projectId !== scope.projectId
        || draft.resourceId !== resource.resourceId
        || draft.resourceType !== "runtime-agent"
      ) {
        throw new MarketplaceError(
          `Marketplace uninstall ownership scope mismatch for Agent '${resource.resourceId}'.`,
          409
        );
      }
      if (draft.status !== "draft") {
        throw new MarketplaceError(
          `Marketplace cannot automatically remove Agent '${resource.resourceId}' after it has been published in Agent Studio.`,
          409
        );
      }
      operations.push({
        ...scope.tenant,
        kind: "agent-draft.delete",
        namespace,
        agentId: draft.agentId,
        projectId: draft.projectId,
        resourceId: draft.resourceId,
        resourceType: draft.resourceType,
        expectedVersion: draft.version
      });
    }
    if (projectResource) {
      const metadata = projectResource.metadata ?? {};
      if (
        projectResource.projectId !== scope.projectId
        || projectResource.resourceId !== resource.resourceId
        || projectResource.resourceType !== "runtime-agent"
        || metadata.artifactType !== "agent"
        || metadata.agentId !== resource.resourceId
      ) {
        throw new MarketplaceError(
          `Marketplace uninstall cannot prove ownership of target Agent project resource '${resource.resourceId}'.`,
          409
        );
      }
      operations.push(...resourceDeleteOperations(
        projectResource,
        scope.reconciledBy,
        scope.storage,
        scope.tenant
      ));
    }
    operations.push({
      kind: "event.append",
      event: {
        ...scope.tenant,
        namespace,
        area: "agents",
        eventType: "agents.agent.marketplace_uninstalled",
        recordId: resource.resourceId,
        payload: {
          agentId: resource.resourceId,
          resourceKind: resource.kind,
          projectId: scope.projectId,
          resourceId: resource.resourceId,
          installationId: job.installationId,
          uninstallId: job.uninstallId,
          removedBy: scope.reconciledBy
        }
      }
    });
  }
  if (operations.length) await scope.persistence.writeBatch(operations);
  return resources;
}

async function finalizeMarketplaceFunctionResources(
  scope: MarketplaceUninstallReconciliationScope,
  job: MarketplaceUninstallJob
): Promise<MarketplaceUninstallJob["resources"]> {
  const functionResources = job.resources.filter((resource) => resource.kind === "function");
  if (!functionResources.length) return job.resources;
  const logic = scope.context.logic;
  const projectService = scope.context.logicProjects;
  if (!logic?.getDraft || !projectService?.getResource) {
    throw new MarketplaceError(
      "Marketplace Function uninstall requires dedicated Logic draft and project resource services.",
      503
    );
  }

  const namespace = persistenceNamespace(scope.storage.namespace);
  const operations: PlatformPersistenceWriteOperation[] = [];
  const resources = job.resources.map((resource) =>
    functionResources.includes(resource)
      ? {
          ...resource,
          status: "deleted" as const,
          reason: "Marketplace-owned Logic draft and target project resource were removed; immutable Function versions remain retained."
        }
      : resource
  );

  for (const resource of functionResources) {
    const draft = await logic.getDraft(resource.resourceId, {
      ...scope.tenant,
      projectId: scope.projectId,
      resourceId: resource.resourceId,
      resourceType: "runtime-logic"
    });
    const projectResource = await readMarketplaceProjectResource(
      projectService,
      scope.projectId,
      resource.resourceId,
      scope.tenant,
      scope.context
    );
    if (!draft && !projectResource) {
      replaceMarketplaceUninstallResourceReason(
        resources,
        resource,
        "Marketplace-owned Logic draft and project resource were already absent."
      );
      continue;
    }
    if (!projectResource || !ownsMarketplaceFunctionProjectResource(projectResource, job.installationId)) {
      throw new MarketplaceError(
        `Marketplace uninstall cannot prove ownership of target Function project resource '${resource.resourceId}'.`,
        409
      );
    }
    if (draft) {
      if (
        draft.projectId !== scope.projectId
        || draft.resourceId !== resource.resourceId
        || draft.definition.projectBinding?.projectId !== scope.projectId
        || draft.definition.projectBinding?.resourceId !== resource.resourceId
        || draft.definition.source?.artifact?.buildId === undefined
        || draft.publishedFunctionId !== projectResource.metadata?.publishedFunctionId
      ) {
        throw new MarketplaceError(
          `Marketplace uninstall ownership scope mismatch for Function '${resource.resourceId}'.`,
          409
        );
      }
      const archived = archiveLogicDraftRecord(draft, scope.reconciledBy);
      operations.push({
        ...scope.tenant,
        kind: "logic-draft.upsert",
        namespace,
        draft: archived
      });
    }
    operations.push(...resourceDeleteOperations(
      projectResource,
      scope.reconciledBy,
      scope.storage,
      scope.tenant
    ));
    operations.push({
      kind: "event.append",
      event: {
        ...scope.tenant,
        namespace,
        area: "logic",
        eventType: "logic.draft.marketplace_uninstalled",
        recordId: resource.resourceId,
        payload: {
          resourceId: resource.resourceId,
          resourceType: "runtime-logic",
          installationId: job.installationId,
          uninstallId: job.uninstallId,
          removedBy: scope.reconciledBy,
          immutableFunctionVersionRetained: true
        }
      }
    });
  }
  if (operations.length) await scope.persistence.writeBatch(operations);
  return resources;
}

async function finalizeMarketplaceScenarioResources(
  scope: MarketplaceUninstallReconciliationScope,
  job: MarketplaceUninstallJob
): Promise<MarketplaceUninstallJob["resources"]> {
  const scenarioResources = job.resources.filter((resource) => resource.kind === "scenario");
  if (!scenarioResources.length) return job.resources;
  const simulation = scope.context.simulation;
  const projectService = scope.context.scenarioProjects;
  if (!simulation?.getScenario || !simulation.listRuns || !projectService?.getResource) {
    throw new MarketplaceError(
      "Marketplace Simulation scenario uninstall requires Simulation and project resource services.",
      503
    );
  }

  const namespace = persistenceNamespace(scope.storage.namespace);
  const operations: PlatformPersistenceWriteOperation[] = [];
  const resources = job.resources.map((resource) =>
    scenarioResources.includes(resource)
      ? {
          ...resource,
          status: "deleted" as const,
          reason: "Marketplace-owned Simulation scenario and target project resource were removed."
        }
      : resource
  );

  for (const resource of scenarioResources) {
    const scenarioResponse = await simulation.getScenario(resource.resourceId, {
      ...scope.tenant,
      projectId: scope.projectId,
      resourceId: resource.resourceId,
      resourceType: SIMULATION_SCENARIO_RESOURCE_TYPE
    });
    const scenario = scenarioResponse?.scenario ?? null;
    const projectResource = await readMarketplaceProjectResource(
      projectService,
      scope.projectId,
      resource.resourceId,
      scope.tenant,
      scope.context
    );
    if (!scenario && !projectResource) {
      replaceMarketplaceUninstallResourceReason(
        resources,
        resource,
        "Marketplace-owned Simulation scenario and project resource were already absent."
      );
      continue;
    }
    if (scenario && !ownsMarketplaceScenario(
      scenario,
      job.installationId,
      scope.projectId,
      resource.resourceId
    )) {
      throw new MarketplaceError(
        `Marketplace uninstall cannot prove ownership of Simulation scenario '${resource.resourceId}'.`,
        409
      );
    }
    if (projectResource && !ownsMarketplaceScenarioProjectResource(projectResource, job.installationId)) {
      throw new MarketplaceError(
        `Marketplace uninstall cannot prove ownership of target Simulation scenario project resource '${resource.resourceId}'.`,
        409
      );
    }
    if (scenario) {
      const runs = await simulation.listRuns(
        resource.resourceId,
        1,
        {
          ...scope.tenant,
          projectId: scope.projectId,
          resourceId: resource.resourceId,
          resourceType: SIMULATION_SCENARIO_RESOURCE_TYPE
        }
      );
      if (runs.runs.length) {
        throw new MarketplaceError(
          `Marketplace cannot automatically remove Simulation scenario '${resource.resourceId}' because it has execution runs. Archive or remove the runs first.`,
          409
        );
      }
      operations.push({
        ...scope.tenant,
        kind: "simulation-scenario.delete",
        namespace,
        scenarioId: resource.resourceId,
        projectId: scope.projectId,
        resourceId: resource.resourceId,
        resourceType: SIMULATION_SCENARIO_RESOURCE_TYPE
      });
    }
    if (projectResource) {
      operations.push(...resourceDeleteOperations(
        projectResource,
        scope.reconciledBy,
        scope.storage,
        scope.tenant
      ));
    }
    operations.push({
      kind: "event.append",
      event: {
        ...scope.tenant,
        namespace,
        area: "simulation",
        eventType: "simulation.scenario.marketplace_uninstalled",
        recordId: resource.resourceId,
        payload: {
          scenarioId: resource.resourceId,
          projectId: scope.projectId,
          installationId: job.installationId,
          uninstallId: job.uninstallId,
          removedBy: scope.reconciledBy
        }
      }
    });
  }
  if (operations.length) await scope.persistence.writeBatch(operations);
  return resources;
}

async function finalizeMarketplaceCodeTemplateResources(
  scope: MarketplaceUninstallReconciliationScope,
  job: MarketplaceUninstallJob
): Promise<MarketplaceUninstallJob["resources"]> {
  const codeResources = job.resources.filter((resource) => resource.kind === "code_template");
  if (!codeResources.length) return job.resources;
  const code = scope.context.code?.forTenant(scope.tenant);
  const projectService = scope.context.codeProjects;
  if (!code || !projectService?.getResource) {
    throw new MarketplaceError(
      "Marketplace Code template uninstall requires Code and project resource services.",
      503
    );
  }

  const namespace = persistenceNamespace(scope.storage.namespace);
  const operations: PlatformPersistenceWriteOperation[] = [];
  const resources = job.resources.map((resource) =>
    codeResources.includes(resource)
      ? {
          ...resource,
          status: "deleted" as const,
          reason: "Marketplace-owned Code repository and target project resource were archived or removed."
        }
      : resource
  );
  for (const resource of codeResources) {
    let repository = null;
    try {
      repository = await code.repositories.getRepository(resource.resourceId);
    } catch (error) {
      const status = error && typeof error === "object" && "status" in error
        ? (error as { status?: unknown }).status
        : undefined;
      if (status !== 404 && status !== 410) throw error;
    }
    const projectResource = await readMarketplaceProjectResource(
      projectService,
      scope.projectId,
      resource.resourceId,
      scope.tenant,
      scope.context
    );
    if (!repository && !projectResource) {
      replaceMarketplaceUninstallResourceReason(
        resources,
        resource,
        "Marketplace-owned Code repository and project resource were already absent."
      );
      continue;
    }
    if (repository && !ownsMarketplaceCodeTemplateRepositoryForInstallation(
      repository,
      job.installationId,
      scope.projectId,
      resource.resourceId
    )) {
      throw new MarketplaceError(
        `Marketplace uninstall cannot prove ownership of Code repository '${resource.resourceId}'.`,
        409
      );
    }
    if (projectResource && !ownsMarketplaceCodeTemplateProjectResource(
      projectResource,
      job.installationId
    )) {
      throw new MarketplaceError(
        `Marketplace uninstall cannot prove ownership of Code project resource '${resource.resourceId}'.`,
        409
      );
    }
    if (repository) {
      const archivedAt = nowIso();
      operations.push({
        kind: "code.repository.upsert",
        namespace,
        repository: {
          ...repository,
          status: "archived",
          archivedAt,
          updatedAt: archivedAt
        },
        createdAt: repository.updatedAt,
        updatedAt: archivedAt,
        ...scope.tenant
      });
    }
    if (projectResource) {
      operations.push(...resourceDeleteOperations(
        projectResource,
        scope.reconciledBy,
        scope.storage,
        scope.tenant
      ));
    }
    operations.push({
      kind: "event.append",
      event: {
        ...scope.tenant,
        namespace,
        area: "code",
        eventType: "code.repository.marketplace_uninstalled",
        recordId: resource.resourceId,
        payload: {
          repoId: resource.resourceId,
          resourceId: resource.resourceId,
          resourceType: CODE_TEMPLATE_RESOURCE_TYPE,
          installationId: job.installationId,
          uninstallId: job.uninstallId,
          removedBy: scope.reconciledBy
        }
      }
    });
  }
  if (operations.length) await scope.persistence.writeBatch(operations);
  return resources;
}

async function finalizeMarketplaceDataSourceResources(
  scope: MarketplaceUninstallReconciliationScope,
  job: MarketplaceUninstallJob
): Promise<MarketplaceUninstallJob["resources"]> {
  const dataSourceResources = job.resources.filter((resource) => resource.kind === "data_source");
  if (!dataSourceResources.length) return job.resources;
  const projectService = scope.context.dataConnectionProjects;
  if (!projectService?.getResource) {
    throw new MarketplaceError(
      "Marketplace Data Source uninstall requires the project resource service.",
      503
    );
  }

  const namespace = persistenceNamespace(scope.storage.namespace);
  const operations: PlatformPersistenceWriteOperation[] = [];
  const resources = job.resources.map((resource) =>
    dataSourceResources.includes(resource)
      ? {
          ...resource,
          status: "deleted" as const,
          reason: "Marketplace-owned Data Connection source project resource was removed."
        }
      : resource
  );
  for (const resource of dataSourceResources) {
    const projectResource = await readMarketplaceProjectResource(
      projectService,
      scope.projectId,
      resource.resourceId,
      scope.tenant,
      scope.context
    );
    if (!projectResource) {
      replaceMarketplaceUninstallResourceReason(
        resources,
        resource,
        "Marketplace-owned Data Connection source project resource was already absent."
      );
      continue;
    }
    if (!ownsMarketplaceDataSourceProjectResource(projectResource, job.installationId)) {
      throw new MarketplaceError(
        `Marketplace uninstall cannot prove ownership of target Data Source project resource '${resource.resourceId}'.`,
        409
      );
    }
    operations.push(...resourceDeleteOperations(
      projectResource,
      scope.reconciledBy,
      scope.storage,
      scope.tenant
    ));
    operations.push({
      kind: "event.append",
      event: {
        ...scope.tenant,
        namespace,
        area: "data-connection",
        eventType: "data_connection.source.marketplace_uninstalled",
        recordId: resource.resourceId,
        payload: {
          resourceId: resource.resourceId,
          resourceType: "data-connection-source",
          installationId: job.installationId,
          uninstallId: job.uninstallId,
          removedBy: scope.reconciledBy
        }
      }
    });
  }
  if (operations.length) await scope.persistence.writeBatch(operations);
  return resources;
}

async function finalizeMarketplaceProjectFileResources(
  scope: MarketplaceUninstallReconciliationScope,
  job: MarketplaceUninstallJob
): Promise<MarketplaceUninstallJob["resources"]> {
  const projectFileResources = job.resources.filter((resource) =>
    resource.kind === "media" || resource.kind === "document"
  );
  if (!projectFileResources.length) return job.resources;
  const projectService = scope.context.projectResources;
  if (!projectService?.getResource) {
    throw new MarketplaceError(
      "Marketplace media and document uninstall requires the project resource file service.",
      503
    );
  }

  const namespace = persistenceNamespace(scope.storage.namespace);
  const operations: PlatformPersistenceWriteOperation[] = [];
  const resources = job.resources.map((resource) =>
    projectFileResources.includes(resource)
      ? {
          ...resource,
          status: "deleted" as const,
          reason: "Marketplace-owned media/document project resource and file were removed."
        }
      : resource
  );
  for (const resource of projectFileResources) {
    if (resource.kind !== "media" && resource.kind !== "document") continue;
    const projectResource = await readMarketplaceProjectResource(
      projectService,
      scope.projectId,
      resource.resourceId,
      scope.tenant,
      scope.context
    );
    if (!projectResource) {
      replaceMarketplaceUninstallResourceReason(
        resources,
        resource,
        "Marketplace-owned media/document project resource and file were already absent."
      );
      continue;
    }
    if (!ownsMarketplaceProjectFileResource(
      projectResource,
      job.installationId,
      resource.kind
    )) {
      throw new MarketplaceError(
        `Marketplace uninstall cannot prove ownership of target ${resource.kind} project resource '${resource.resourceId}'.`,
        409
      );
    }
    operations.push(...resourceDeleteOperations(
      projectResource,
      scope.reconciledBy,
      scope.storage,
      scope.tenant
    ));
    operations.push({
      kind: "event.append",
      event: {
        ...scope.tenant,
        namespace,
        area: "marketplace",
        eventType: "project.resource.marketplace_file_uninstalled",
        recordId: resource.resourceId,
        payload: {
          resourceId: resource.resourceId,
          resourceType: MARKETPLACE_PROJECT_FILE_RESOURCE_TYPE,
          resourceKind: resource.kind,
          installationId: job.installationId,
          uninstallId: job.uninstallId,
          removedBy: scope.reconciledBy
        }
      }
    });
  }
  if (operations.length) await scope.persistence.writeBatch(operations);
  return resources;
}

async function finalizeMarketplacePipelineResources(
  scope: MarketplaceUninstallReconciliationScope,
  job: MarketplaceUninstallJob
): Promise<MarketplaceUninstallJob["resources"]> {
  const pipelineResources = job.resources.filter((resource) => resource.kind === "data_pipeline");
  if (!pipelineResources.length) return job.resources;
  const projects = scope.context.projectResources;
  if (!projects?.getResource) {
    throw new MarketplaceError(
      "Marketplace Pipeline uninstall requires the governed project resource service.",
      503
    );
  }
  const namespace = persistenceNamespace(scope.storage.namespace);
  const operations: PlatformPersistenceWriteOperation[] = [];
  const resources = job.resources.map((resource) => pipelineResources.includes(resource)
    ? {
        ...resource,
        status: "deleted" as const,
        reason: "Marketplace-owned Pipeline Builder project resource was removed."
      }
    : resource);
  for (const resource of pipelineResources) {
    const projectResource = await readMarketplaceProjectResource(
      projects,
      scope.projectId,
      resource.resourceId,
      scope.tenant,
      scope.context
    );
    if (!projectResource) {
      replaceMarketplaceUninstallResourceReason(
        resources,
        resource,
        "Marketplace-owned Pipeline Builder project resource was already absent."
      );
      continue;
    }
    if (!ownsMarketplacePipelineResource(projectResource, job.installationId)) {
      throw new MarketplaceError(
        `Marketplace uninstall cannot prove ownership of target Pipeline '${resource.resourceId}'.`,
        409
      );
    }
    operations.push(...resourceDeleteOperations(
      projectResource,
      scope.reconciledBy,
      scope.storage,
      scope.tenant
    ));
    operations.push({
      kind: "event.append",
      event: {
        ...scope.tenant,
        namespace,
        area: "marketplace",
        eventType: "project.resource.marketplace_pipeline_uninstalled",
        recordId: resource.resourceId,
        payload: {
          resourceId: resource.resourceId,
          resourceType: MARKETPLACE_PIPELINE_RESOURCE_TYPE,
          installationId: job.installationId,
          uninstallId: job.uninstallId,
          removedBy: scope.reconciledBy
        }
      }
    });
  }
  if (operations.length) await scope.persistence.writeBatch(operations);
  return resources;
}

async function finalizeMarketplaceWorkshopResources(
  scope: MarketplaceUninstallReconciliationScope,
  job: MarketplaceUninstallJob
): Promise<MarketplaceUninstallJob["resources"]> {
  const workshopResources = job.resources.filter((resource) => resource.kind === "workshop_module");
  if (!workshopResources.length) return job.resources;
  const workshop = scope.context.workshop;
  const projectService = scope.context.workshopProjects;
  if (!workshop?.getDraft || !workshop.getPublishedApp || !projectService?.getResource) {
    throw new MarketplaceError(
      "Marketplace Workshop uninstall requires Workshop draft, published-app, and project resource services.",
      503
    );
  }

  const namespace = persistenceNamespace(scope.storage.namespace);
  const operations: PlatformPersistenceWriteOperation[] = [];
  const resources = job.resources.map((resource) =>
    workshopResources.includes(resource)
      ? {
          ...resource,
          status: "deleted" as const,
          reason: "Marketplace-owned Workshop draft and target project resource were removed."
        }
      : resource
  );

  for (const resource of workshopResources) {
    const draft = await workshop.getDraft(resource.resourceId, {
      ...scope.tenant,
      projectId: scope.projectId,
      resourceId: resource.resourceId,
      resourceType: "runtime-workshop",
      ...marketplaceProjectAccess(scope.context)
    });
    const published = await workshop.getPublishedApp(resource.resourceId, {
      ...scope.tenant,
      projectId: scope.projectId,
      resourceId: resource.resourceId,
      resourceType: "runtime-workshop",
      ...marketplaceProjectAccess(scope.context)
    });
    if (published) {
      throw new MarketplaceError(
        `Marketplace cannot automatically remove published Workshop module '${resource.resourceId}'.`,
        409
      );
    }
    const projectResource = await readMarketplaceProjectResource(
      projectService,
      scope.projectId,
      resource.resourceId,
      scope.tenant,
      scope.context
    );
    if (!draft && !projectResource) {
      replaceMarketplaceUninstallResourceReason(
        resources,
        resource,
        "Marketplace-owned Workshop draft and project resource were already absent."
      );
      continue;
    }
    if (!projectResource || !ownsMarketplaceWorkshopProjectResource(projectResource, job.installationId)) {
      throw new MarketplaceError(
        `Marketplace uninstall cannot prove ownership of target Workshop project resource '${resource.resourceId}'.`,
        409
      );
    }
    if (draft && (
      draft.projectId !== scope.projectId
      || draft.resourceId !== resource.resourceId
      || draft.resourceType !== "runtime-workshop"
      || draft.projectBinding?.projectId !== scope.projectId
      || draft.projectBinding?.resourceId !== resource.resourceId
      || draft.projectBinding?.resourceType !== "runtime-workshop"
    )) {
      throw new MarketplaceError(
        `Marketplace uninstall ownership scope mismatch for Workshop module '${resource.resourceId}'.`,
        409
      );
    }
    if (draft) {
      operations.push({
        ...scope.tenant,
        kind: "workshop-draft.delete",
        namespace,
        draftId: draft.draftId,
        projectId: draft.projectId,
        resourceId: resource.resourceId
      });
    }
    operations.push(...resourceDeleteOperations(
      projectResource,
      scope.reconciledBy,
      scope.storage,
      scope.tenant
    ));
    operations.push({
      kind: "event.append",
      event: {
        ...scope.tenant,
        namespace,
        area: "workshop",
        eventType: "workshop.draft.marketplace_uninstalled",
        recordId: resource.resourceId,
        payload: {
          draftId: draft?.draftId ?? resource.resourceId,
          resourceId: resource.resourceId,
          resourceType: "runtime-workshop",
          installationId: job.installationId,
          uninstallId: job.uninstallId,
          removedBy: scope.reconciledBy
        }
      }
    });
  }
  if (operations.length) await scope.persistence.writeBatch(operations);
  return resources;
}

function ownsMarketplaceWorkshopProjectResource(
  resource: { resourceType: string; metadata?: Record<string, unknown> },
  installationId: string
): boolean {
  const metadata = resource.metadata ?? {};
  return resource.resourceType === "runtime-workshop"
    && metadata.artifactType === "workshop"
    && metadata.marketplaceInstallationId === installationId
    && metadata.marketplaceResourceKind === "workshop_module";
}

function ownsMarketplaceFunctionProjectResource(
  resource: { projectId: string; resourceId: string; resourceType: string; metadata?: Record<string, unknown> },
  installationId: string
): boolean {
  const metadata = resource.metadata ?? {};
  return resource.resourceType === "runtime-logic"
    && metadata.artifactType === "aip-logic"
    && metadata.marketplaceInstallationId === installationId
    && metadata.marketplaceResourceKind === "function"
    && typeof metadata.publishedFunctionId === "string"
    && Boolean(metadata.publishedFunctionId.trim());
}

async function readMarketplaceProjectResource(
  projects: PlatformProjectService,
  projectId: string,
  resourceId: string,
  tenant: PlatformTenantScope,
  context: MarketplaceRuntimeContext
) {
  try {
    const response = await projects.getResource!(projectId, resourceId, {
      ...tenant,
      ...marketplaceProjectAccess(context)
    });
    return response.resource;
  } catch (error) {
    const status = error && typeof error === "object" && "status" in error
      ? (error as { status?: unknown }).status
      : undefined;
    if (status === 404 || status === 410) return null;
    throw error;
  }
}

function replaceMarketplaceUninstallResourceReason(
  resources: MarketplaceUninstallJob["resources"],
  target: MarketplaceUninstallJob["resources"][number],
  reason: string
): void {
  const match = resources.find((resource) =>
    resource.kind === target.kind && resource.resourceId === target.resourceId
  );
  if (match) match.reason = reason;
}

async function ensureCleanupDraft(
  scope: MarketplaceUninstallReconciliationScope,
  installation: MarketplaceInstallation,
  job: MarketplaceUninstallJob
): Promise<MarketplaceUninstallJob> {
  const ontologyResources = job.resources.filter((resource) =>
    resource.kind === "ontology_object_type"
    || resource.kind === "ontology_link"
    || resource.kind === "action_type"
  );
  if (!ontologyResources.length || job.cleanupDraftIds.length) return job;
  const creating = await persistJob(scope, {
    ...job,
    status: "creating_cleanup_drafts",
    updatedAt: nowIso()
  });
  const { draft } = await createOntologyResourcesDeleteDraft(
    scope.appRoot,
    {
      objectTypeIds: ontologyResources
        .filter((resource) => resource.kind === "ontology_object_type")
        .map((resource) => resource.resourceId),
      actionTypeIds: ontologyResources
        .filter((resource) => resource.kind === "action_type")
        .map((resource) => resource.resourceId),
      linkTypeIds: ontologyResources
        .filter((resource) => resource.kind === "ontology_link")
        .map((resource) => resource.resourceId),
      title: `Uninstall ${installation.productName} ${installation.version}`,
      createdBy: scope.reconciledBy,
      projectId: scope.projectId,
      notes: [
        `Marketplace uninstall ${job.uninstallId}.`,
        "Deletion is limited to resources with installation ownership evidence."
      ]
    },
    scope.storage,
    scope.persistence,
    foundryConfigContext(scope),
    {
      deterministicDraftId: marketplaceUninstallCleanupDraftId(
        installation.installationId,
        job.attempt ?? 1
      )
    }
  );
  return persistJob(scope, {
    ...creating,
    status: "awaiting_cleanup_review",
    cleanupDraftIds: [draft.draftId],
    updatedAt: nowIso()
  });
}

async function cleanupDraftState(
  scope: MarketplaceUninstallReconciliationScope,
  job: MarketplaceUninstallJob
): Promise<{ status: "published" | "pending" | "rejected"; draftIds: string[] }> {
  if (!job.cleanupDraftIds.length) {
    return { status: "published", draftIds: [] };
  }
  const drafts = await Promise.all(job.cleanupDraftIds.map((draftId) =>
    getFoundryConfigDraft(
      scope.appRoot,
      draftId,
      scope.storage,
      scope.persistence,
      { ...scope.tenant, projectId: scope.projectId }
    )
  ));
  const rejected = drafts.filter((draft) => draft.status === "rejected");
  if (rejected.length) {
    return {
      status: "rejected",
      draftIds: rejected.map((draft) => draft.draftId)
    };
  }
  return {
    status: drafts.every((draft) => draft.status === "published")
      ? "published"
      : "pending",
    draftIds: drafts.map((draft) => draft.draftId)
  };
}

function failedCleanupJob(
  job: MarketplaceUninstallJob,
  rejectedDraftIds: string[]
): MarketplaceUninstallJob {
  const reason = `Marketplace uninstall cleanup review was rejected: ${
    rejectedDraftIds.join(", ")
  }`;
  return {
    ...job,
    status: "failed",
    resources: job.resources.map((resource) =>
      resource.kind === "runtime_plugin" || resource.status === "retained"
        ? resource
        : { ...resource, status: "failed", reason }
    ),
    updatedAt: nowIso(),
    failureReason: reason
  };
}

async function finalizeRuntimePlugin(
  appRoot: string,
  installation: MarketplaceInstallation,
  installations: MarketplaceInstallation[],
  job: MarketplaceUninstallJob
): Promise<MarketplaceUninstallJob["resources"]> {
  let resources = job.resources.map((resource) =>
    resource.kind === "runtime_plugin" || resource.status === "retained"
      ? resource
      : { ...resource, status: "deleted" as const, reason: resource.reason }
  );
  const runtimePlugin = installation.activation?.runtime.plugin;
  if (!runtimePlugin) return resources;
  const shared = installations.some((candidate) =>
    candidate.installationId !== installation.installationId
    && candidate.status !== "uninstalled"
    && candidate.activation?.runtime.plugin?.pluginId === runtimePlugin.pluginId
  );
  if (shared) {
    return resources.map((resource) =>
      resource.kind === "runtime_plugin"
        ? {
            ...resource,
            status: "retained" as const,
            reason: "Runtime plugin is retained because another active installation uses it."
          }
        : resource
    );
  }
  const result = await installPlatformPluginRegistryEntry({
    appRoot,
    entry: {
      id: runtimePlugin.pluginId,
      module: runtimePlugin.module,
      ...(runtimePlugin.exportName ? { exportName: runtimePlugin.exportName } : {}),
      enabled: false
    }
  });
  if (result.registry.plugins.some((plugin) => plugin.id === runtimePlugin.pluginId)) {
    throw new MarketplaceError(
      `Marketplace uninstall could not disable runtime plugin '${runtimePlugin.pluginId}'.`,
      500
    );
  }
  resources = resources.map((resource) =>
    resource.kind === "runtime_plugin"
      ? {
          ...resource,
          status: "deleted" as const,
          reason: "Runtime plugin disabled after the final active installation was removed."
        }
      : resource
  );
  return resources;
}

function installationResponse(
  installation: MarketplaceInstallation,
  uninstall: MarketplaceUninstallJob,
  status: MarketplaceInstallStatus,
  installations: MarketplaceInstallation[],
  scope: MarketplaceUninstallReconciliationScope,
  idempotencyReplay = false,
  operations: PlatformPersistenceWriteOperation[] = []
): Promise<MarketplaceInstallationResponse> {
  const updated = marketplaceInstallationWithRefreshedFoundryProductManagement({
    ...installation,
    status,
    uninstall,
    ...(status === "uninstalled" ? { completedAt: uninstall.completedAt } : {})
  });
  return marketplaceInstallationResponseFromWrite(
    updated,
    installations,
    scope.storage,
    scope.persistence,
    scope.tenant,
    { ...scope.tenant, projectId: scope.projectId },
    idempotencyReplay,
    operations
  );
}

function marketplaceInstallationStatusAfterUninstallFailure(
  installation: MarketplaceInstallation
): MarketplaceInstallStatus {
  if (installation.status !== "uninstalling") return installation.status;
  return installation.supersededByInstallationId ? "superseded" : "installed";
}

async function persistJob(
  scope: MarketplaceUninstallReconciliationScope,
  job: MarketplaceUninstallJob
): Promise<MarketplaceUninstallJob> {
  await writeMarketplaceUninstallJob(
    scope.persistence,
    scope.namespace,
    job,
    scope.tenant
  );
  return job;
}

function foundryConfigContext(
  scope: MarketplaceUninstallReconciliationScope
): FoundryConfigValidationContext {
  return {
    ...scope.context,
    tenant: scope.tenant
  };
}

function uninstallEvent(
  installation: MarketplaceInstallation,
  uninstall: MarketplaceUninstallJob,
  storage: PlatformStorageOptions,
  tenant: PlatformTenantScope,
  actor: string
): PlatformPersistenceWriteOperation {
  return {
    kind: "event.append",
    event: {
      namespace: persistenceNamespace(storage.namespace),
      area: "marketplace",
      ...platformTenantScope(tenant),
      eventType: "marketplace.product.uninstalled",
      recordId: installation.installationId,
      payload: {
        at: uninstall.completedAt,
        uninstallId: uninstall.uninstallId,
        installationId: installation.installationId,
        productId: installation.productId,
        version: installation.version,
        projectId: installation.projectId,
        actor,
        forced: uninstall.forced === true,
        forcedAt: uninstall.forcedAt,
        forcedBy: uninstall.forcedBy,
        forceReason: uninstall.forceReason,
        resources: uninstall.resources
      }
    }
  };
}

function nowIso(): string {
  return new Date().toISOString();
}
