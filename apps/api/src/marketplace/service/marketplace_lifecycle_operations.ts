import { createFoundryConfigDraft } from "../../platform/foundry-config/foundry_config.js";
import { getMarketplaceInstallationById, getMarketplaceProduct, installMarketplaceProduct, MarketplaceError, reconcileMarketplaceInstallation, reconcileMarketplaceInstallationIfChanged } from "../core/marketplace.js";
import { requireMarketplaceInteractiveProjectAccess, requireMarketplaceProjectOperationAccess } from "../core/marketplace_project_access.js";
import { marketplaceUninstallAuthorizationDraftId, marketplaceUninstallId } from "../uninstall/marketplace_uninstall.js";
import { getMarketplaceUninstallJob, writeMarketplaceUninstallJob } from "../uninstall/marketplace_uninstall_persistence.js";
import { requireMarketplaceUninstallOntologyAuthorization } from "../uninstall/marketplace_uninstall_ontology_authorization.js";
import type { MarketplacePlaceholderInputsRequest, MarketplacePlaceholderInputsResponse, MarketplaceProjectLockResponse, MarketplaceProjectUnlockRequest, MarketplaceProjectUnlockResponse, MarketplaceUninstallDraftResponse } from "#shared/marketplace";
import { marketplaceInstallationSupportsProjectLock, marketplaceProjectLockMetadata, marketplaceProjectUnlockMetadata } from "../../platform/projects/resources/platform_project_marketplace_lock.js";
import { generateMarketplacePlaceholderInputs } from "../installation/marketplace_placeholder_inputs.js";
import type { PlatformMarketplaceService } from "../../core/runtime/platform_runtime_services.js";
import { marketplaceInstallationAccessElevation } from "./marketplace_service_authority.js";
import { persistenceNamespace } from "../../core/persistence/platform_persistence_helpers.js";

import type { MarketplaceServiceDependencies } from "./marketplace_service_dependencies.js";

export function createMarketplaceLifecycleOperations(dependencies: Pick<MarketplaceServiceDependencies, "appRoot" | "storage" | "persistence" | "context" | "scopedFilters" | "effectiveCatalog" | "uninstallPreview">): Pick<PlatformMarketplaceService, "createUninstallDraft" | "retryInstallation" | "unlockInstallationProject" | "lockInstallationProject" | "generatePlaceholderInputs" | "reconcileInstallation" | "reconcileInstallationIfChanged"> {
 const { appRoot, storage, persistence, context, scopedFilters, effectiveCatalog, uninstallPreview } = dependencies;
 return {
createUninstallDraft: async (
      installationId,
      body,
      filters = {},
      ontologyAuthorization,
      projectAccess
    ) => {
      if (!context.foundryConfig) {
        throw new MarketplaceError("Foundry Config is required for Marketplace uninstall", 503);
      }
      if (!persistence) {
        throw new MarketplaceError("PostgreSQL persistence is required for Marketplace uninstall", 503);
      }
      const projectId = filters.projectId;
      if (!projectId) throw new MarketplaceError("Marketplace uninstall requires projectId");
      const actor = body.createdBy?.trim();
      if (!actor) throw new MarketplaceError("Marketplace uninstall requires verified actor", 401);
      requireMarketplaceInteractiveProjectAccess(actor, projectAccess, "uninstall");
      const reason = body.reason?.trim();
      if (!reason) throw new MarketplaceError("Marketplace uninstall requires a reason");
      if (body.confirmation?.trim().toLowerCase() !== "delete installation") {
        throw new MarketplaceError(
          "Marketplace uninstall confirmation must be 'delete installation'",
          400
        );
      }
      const scope = scopedFilters(filters);
      const installation = await getMarketplaceInstallationById(
        installationId,
        storage,
        persistence,
        scope
      );
      if (!installation) {
        throw new MarketplaceError("Marketplace installation was not found in project scope", 404);
      }
      if (installation.projectId !== projectId) {
        throw new MarketplaceError("Marketplace uninstall project scope mismatch", 403);
      }
      if (installation.status !== "installed" && installation.status !== "superseded") {
        throw new MarketplaceError("Only an installed Marketplace product or a superseded Marketplace product can be uninstalled", 409);
      }
      const preview = await uninstallPreview(installationId, filters, projectAccess);
      if (preview.dependencyBlockers?.length) {
        const downstream = preview.dependencyBlockers
          .map((blocker) => `${blocker.downstreamProductId} ${blocker.downstreamVersion}`)
          .join(", ");
        throw new MarketplaceError(
          `Marketplace uninstall is blocked by active downstream dependencies: ${downstream}.`,
          409
        );
      }
      const resources = preview.resources;
      const authorizationCheckedAt = new Date().toISOString();
      const ontologyEditAuthorization = requireMarketplaceUninstallOntologyAuthorization(
        actor,
        resources,
        ontologyAuthorization,
        authorizationCheckedAt
      );
      const uninstallId = marketplaceUninstallId(installation.installationId);
      const namespace = persistenceNamespace(storage.namespace);
      const existingJob = await getMarketplaceUninstallJob(
        persistence,
        namespace,
        uninstallId,
        scope
      );
      if (existingJob) {
        const draft = await context.foundryConfig.getDraft(
          existingJob.authorizationDraftId,
          scope
        );
        const uninstall = draft.payload.marketplaceUninstallRequest;
        if (!uninstall || typeof uninstall !== "object" || Array.isArray(uninstall)) {
          throw new MarketplaceError(
            "Marketplace uninstall authorization draft is malformed",
            409
          );
        }
        return {
          uninstall: uninstall as MarketplaceUninstallDraftResponse["uninstall"],
          job: existingJob,
          draft
        };
      }
      const requestedAt = authorizationCheckedAt;
      const uninstall = {
        uninstallId,
        installationId,
        productId: installation.productId,
        productName: installation.productName,
        version: installation.version,
        projectId,
        generatedDraftIds: [...installation.generatedDraftIds],
        resources,
        reason,
        requestedAt,
        requestedBy: actor,
        ...(ontologyEditAuthorization ? { ontologyEditAuthorization } : {}),
        status: "requested" as const
      };
      const result = await createFoundryConfigDraft(appRoot, {
        kind: "workspace",
        title: `Uninstall Marketplace product ${installation.productName} ${installation.version}`,
        createdBy: actor,
        projectId,
        payload: { marketplaceUninstallRequest: uninstall },
        notes: [
          "Governed Marketplace uninstall request.",
          "Publishing this draft authorizes cleanup of resources owned by this installation only."
        ]
      }, storage, persistence, {
        ...context,
        tenant: scope
      }, {
        deterministicDraftId: marketplaceUninstallAuthorizationDraftId(
          installation.installationId
        )
      });
      const job = {
        uninstallId,
        installationId,
        projectId,
        status: "awaiting_authorization" as const,
        attempt: 1,
        authorizationDraftId: result.draft.draftId,
        cleanupDraftIds: [],
        resources,
        requestedAt,
        requestedBy: actor,
        ...(ontologyEditAuthorization ? { ontologyEditAuthorization } : {}),
        updatedAt: requestedAt
      };
      await writeMarketplaceUninstallJob(
        persistence,
        namespace,
        job,
        scope
      );
      return { uninstall, job, draft: result.draft };
    },
retryInstallation: async (installationId, actor, filters = {}, projectAccess, ontologyAuthorization) => {
      const scope = scopedFilters(filters);
      const projectId = filters.projectId;
      if (!projectId) throw new MarketplaceError("Marketplace retry requires projectId");
      const installedBy = actor.trim();
      if (!installedBy) throw new MarketplaceError("Marketplace retry requires verified actor", 401);
      const verifiedProjectAccess = requireMarketplaceProjectOperationAccess(
        installedBy,
        projectAccess,
        "installation retry",
        projectId
      );
      const source = await getMarketplaceInstallationById(
        installationId,
        storage,
        persistence,
        scope
      );
      if (!source) {
        throw new MarketplaceError("Marketplace failed installation was not found in project scope", 404);
      }
      if (source.projectId !== projectId) {
        throw new MarketplaceError("Marketplace retry project scope mismatch", 403);
      }
      if (source.status !== "failed") {
        throw new MarketplaceError("Only a failed Marketplace installation can be retried", 409);
      }
      return installMarketplaceProduct(
        appRoot,
        await effectiveCatalog(filters),
        {
          idempotencyKey: `marketplace-retry:${source.installationId}`,
          productId: source.productId,
          version: source.version,
          installationMode: source.installationMode,
          operation: "retry",
          sourceInstallationId: source.installationId,
          projectId,
          projectName: source.projectName,
          target: source.target,
          installedBy,
          inputValues: { ...source.inputValues },
          dataSourceBindings: source.dataSourceBindings,
          activationMode: source.activation?.mode
        },
        storage,
        persistence,
        scope,
        { ...context, ...(ontologyAuthorization ? { pipelineOntologyAuthorization: ontologyAuthorization } : {}) },
        { projectAccess: verifiedProjectAccess }
      );
    },
unlockInstallationProject: async (
      installationId: string,
      body: MarketplaceProjectUnlockRequest,
      actor: string,
      filters = {},
      projectAccess
    ): Promise<MarketplaceProjectUnlockResponse> => {
      const scope = scopedFilters(filters);
      const projectId = filters.projectId;
      if (!projectId) throw new MarketplaceError("Marketplace project unlock requires projectId");
      const unlockedBy = actor.trim();
      if (!unlockedBy) throw new MarketplaceError("Marketplace project unlock requires verified actor", 401);
      const reason = body.reason?.trim();
      if (!reason) throw new MarketplaceError("Marketplace project unlock requires a reason");
      if (body.confirmation?.trim().toLowerCase() !== "unlock project") {
        throw new MarketplaceError("Marketplace project unlock confirmation must be 'unlock project'");
      }
      const verifiedProjectAccess = requireMarketplaceProjectOperationAccess(
        unlockedBy,
        projectAccess,
        "project unlock",
        projectId
      );
      const installation = await getMarketplaceInstallationById(
        installationId,
        storage,
        persistence,
        scope
      );
      if (!installation) throw new MarketplaceError("Marketplace installation was not found", 404);
      if (installation.projectId !== projectId) {
        throw new MarketplaceError("Marketplace project unlock scope mismatch", 403);
      }
      if (!context.projectResources?.updateProject) {
        throw new MarketplaceError("Marketplace project unlock requires project update infrastructure", 503);
      }
      const project = (await context.projectResources.getProject(projectId, verifiedProjectAccess)).project;
      if (!project) throw new MarketplaceError("Marketplace project unlock target was not found", 404);
      const unlockedAt = new Date().toISOString();
      const marketplaceUnlockAccess = marketplaceInstallationAccessElevation("unlock governed Marketplace installation project", { projectId });
      await context.projectResources.updateProject(projectId, {
        expectedUpdatedAt: project.updatedAt,
        metadata: marketplaceProjectUnlockMetadata(
          project,
          installationId,
          unlockedBy,
          reason,
          unlockedAt
        ),
        ...marketplaceUnlockAccess
      });
      return { installationId, projectId, reason, unlockedAt, unlockedBy };
    },
lockInstallationProject: async (
      installationId: string,
      actor: string,
      filters = {},
      projectAccess
    ): Promise<MarketplaceProjectLockResponse> => {
      const scope = scopedFilters(filters);
      const projectId = filters.projectId;
      if (!projectId) throw new MarketplaceError("Marketplace project lock requires projectId");
      const lockedBy = actor.trim();
      if (!lockedBy) throw new MarketplaceError("Marketplace project lock requires verified actor", 401);
      const verifiedProjectAccess = requireMarketplaceProjectOperationAccess(
        lockedBy,
        projectAccess,
        "project lock",
        projectId
      );
      const installation = await getMarketplaceInstallationById(
        installationId,
        storage,
        persistence,
        scope
      );
      if (!installation) throw new MarketplaceError("Marketplace installation was not found", 404);
      if (installation.projectId !== projectId) {
        throw new MarketplaceError("Marketplace project lock scope mismatch", 403);
      }
      if (installation.status !== "installed") {
        throw new MarketplaceError("Only a completed Marketplace installation can lock its project", 409);
      }
      if (!marketplaceInstallationSupportsProjectLock(installation)) {
        throw new MarketplaceError("Only Production or Singleton Marketplace installations can lock a project", 409);
      }
      if (!context.projectResources?.updateProject) {
        throw new MarketplaceError("Marketplace project lock requires project update infrastructure", 503);
      }
      const project = (await context.projectResources.getProject(projectId, verifiedProjectAccess)).project;
      if (!project) throw new MarketplaceError("Marketplace project lock target was not found", 404);
      const lockedAt = new Date().toISOString();
      const marketplaceLockAccess = marketplaceInstallationAccessElevation("lock governed Marketplace installation project", { projectId });
      await context.projectResources.updateProject(projectId, {
        expectedUpdatedAt: project.updatedAt,
        metadata: marketplaceProjectLockMetadata(
          project,
          installation,
          lockedBy,
          lockedAt
        ),
        ...marketplaceLockAccess
      });
      return { installationId, projectId, lockedAt, lockedBy };
    },
generatePlaceholderInputs: async (
      body: MarketplacePlaceholderInputsRequest,
      actor: string,
      filters = {},
      projectAccess
    ): Promise<MarketplacePlaceholderInputsResponse> => {
      const scope = scopedFilters(filters);
      const projectId = filters.projectId;
      if (!projectId || body.projectId !== projectId) {
        throw new MarketplaceError("Marketplace placeholder project scope mismatch", 403);
      }
      const requestedBy = actor.trim();
      const interactiveAccess = requireMarketplaceProjectOperationAccess(
        requestedBy,
        projectAccess,
        "placeholder generation",
        projectId
      );
      if (!context.projectResources) {
        throw new MarketplaceError("Marketplace placeholder project infrastructure is unavailable", 503);
      }
      await context.projectResources.getProject(projectId, interactiveAccess);
      const product = getMarketplaceProduct(body.productId, await effectiveCatalog(filters), body.version);
      const marketplaceWriteAccess = marketplaceInstallationAccessElevation("execute governed Marketplace installation", { projectId });
      return generateMarketplacePlaceholderInputs({
        request: body,
        product,
        actor: requestedBy,
        projects: context.projectResources,
        projectAccess: marketplaceWriteAccess,
        tenant: scope
      });
    },
reconcileInstallation: async (installationId, actor, filters = {}, projectAccess, ontologyAuthorization) => {
      const verifiedProjectAccess = requireMarketplaceProjectOperationAccess(
        actor,
        projectAccess,
        "installation reconciliation",
        filters.projectId ?? ""
      );
      return reconcileMarketplaceInstallation(
        appRoot,
        await effectiveCatalog(filters),
        installationId,
        actor,
        storage,
        persistence,
        scopedFilters(filters),
        { ...context, ...(ontologyAuthorization ? { pipelineOntologyAuthorization: ontologyAuthorization } : {}) },
        verifiedProjectAccess
      );
    },
reconcileInstallationIfChanged: async (installationId, actor, filters = {}, projectAccess) => {
      const verifiedProjectAccess = requireMarketplaceProjectOperationAccess(
        actor,
        projectAccess,
        "installation reconciliation",
        filters.projectId ?? ""
      );
      return reconcileMarketplaceInstallationIfChanged(
        appRoot,
        await effectiveCatalog(filters),
        installationId,
        actor,
        storage,
        persistence,
        scopedFilters(filters),
        context,
        verifiedProjectAccess
      );
    }
 };
}
