import { getMarketplaceProduct, installMarketplaceProduct, listMarketplaceActiveInstallationsForProduct, listMarketplaceInstallationPlanningState, listMarketplaceInstallationValidationStateForRequest, listMarketplaceInstallations, MarketplaceError, preflightMarketplaceProductInstallation } from "../core/marketplace.js";
import { marketplaceProjectAccess, requireMarketplaceProjectOperationAccess } from "../core/marketplace_project_access.js";
import { marketplaceInstallationBatchIdentity, marketplaceInstallationBatchItemIdempotencyKey, planMarketplaceInstallationBatch } from "../installation/marketplace_installation_batch.js";
import { assertMarketplaceInstallationOntologyEntityLimits, marketplaceInstallationOntologyEntityAssessment } from "../installation/marketplace_installation_entity_limits.js";
import { getMarketplaceInstallationBatchCommand, listRunningMarketplaceInstallationBatchCommands, writeMarketplaceInstallationBatchCommand, type MarketplaceInstallationBatchCommand } from "../installation/marketplace_installation_batch_persistence.js";
import { listRunningMarketplaceInstallationCommands } from "../installation/marketplace_installation_command_persistence.js";
import type { MarketplaceProduct, MarketplaceInstallationBatchRequest, MarketplaceInstallationBatchResponse } from "#shared/marketplace";
import type { PlatformMarketplaceInstallationBatchAccess, PlatformMarketplaceService } from "../../core/runtime/platform_runtime_services.js";
import type { PlatformProjectAccessOptions } from "../../platform/projects/platform_project_contract.js";
import { marketplaceInstallationAccessElevation, marketplaceRecoveryAccessElevation } from "./marketplace_service_authority.js";
import { persistenceNamespace } from "../../core/persistence/platform_persistence_helpers.js";

import type { MarketplaceServiceDependencies } from "./marketplace_service_dependencies.js";

function marketplaceBatchAccessForProject(
  access: PlatformProjectAccessOptions | PlatformMarketplaceInstallationBatchAccess | undefined,
  projectId: string,
): PlatformProjectAccessOptions {
  const candidate = access && "byProjectId" in access
    ? access.byProjectId[projectId]
    : access;
  return marketplaceProjectAccess({ projectAccess: candidate });
}

function marketplaceBatchProjectIds(
  request: MarketplaceInstallationBatchRequest,
  defaultProjectId?: string,
): string[] {
  return [...new Set(request.items.flatMap((item) => [
    item.projectId?.trim() || request.projectId?.trim() || defaultProjectId?.trim() || "",
    ...(item.linkedProductReferences ?? []).map((reference) => reference.projectId?.trim() || ""),
  ]).filter(Boolean))];
}

export function createMarketplaceBatchOperations(dependencies: Pick<MarketplaceServiceDependencies, "appRoot" | "catalog" | "storage" | "persistence" | "context" | "scopedFilters" | "effectiveCatalog" | "service">): Pick<PlatformMarketplaceService, "preflightInstall" | "preflightBatch" | "installBatch" | "resumeInstallationBatches" | "resumeInstallations"> {
 const { appRoot, catalog, storage, persistence, context, scopedFilters, effectiveCatalog, service } = dependencies;
 return {
preflightInstall: async (body, filters = {}, projectAccess) => {
      const verifiedProjectAccess = marketplaceProjectAccess({ projectAccess });
      const scope = scopedFilters(filters);
      const catalog = await effectiveCatalog(filters);
      const installationModeScope = {
        ...(scope.organizationId ? { organizationId: scope.organizationId } : {}),
        ...(scope.spaceId ? { spaceId: scope.spaceId } : {})
      };
      const product = getMarketplaceProduct(
        body.productId?.trim() || "",
        catalog,
        body.version
      );
      const projectInstallations = await listMarketplaceInstallationValidationStateForRequest(
        product,
        body,
        storage,
        persistence,
        scope
      );
      const installationMode = body.installationMode ?? product.installationMode ?? "production";
      const singletonInstallations = installationMode === "singleton"
        ? await listMarketplaceActiveInstallationsForProduct(
            product.productId,
            storage,
            persistence,
            installationModeScope
          )
        : [];
      const existingInstallations = [...new Map(
        [...projectInstallations, ...singletonInstallations]
          .map((installation) => [installation.installationId, installation] as const)
      ).values()];
      return preflightMarketplaceProductInstallation(
        catalog,
        body,
        scope,
        { ...context, projectAccess: verifiedProjectAccess },
        existingInstallations
      );
    },
preflightBatch: async (body, filters = {}, projectAccess) => {
      const scope = scopedFilters(filters);
      const catalog = await effectiveCatalog(filters);
      const installationModeScope = {
        ...(scope.organizationId ? { organizationId: scope.organizationId } : {}),
        ...(scope.spaceId ? { spaceId: scope.spaceId } : {})
      };
      const existingInstallations = await listMarketplaceInstallationPlanningState(
        storage,
        persistence,
        installationModeScope
      );
      const plan = planMarketplaceInstallationBatch(
        catalog,
        body,
        filters.projectId,
        existingInstallations
      );
      const ontologyEntityAssessment = marketplaceInstallationOntologyEntityAssessment(
        plan.items.map((item) => item.product),
      );
      if (ontologyEntityAssessment.issues.length) {
        return {
          ok: false,
          status: "blocked",
          projectId: plan.projectId,
          projectIds: plan.projectIds,
          productIds: plan.productIds,
          items: [],
          issues: ontologyEntityAssessment.issues,
          ontologyEntityBudget: ontologyEntityAssessment.budget,
          dependencyGraph: plan.dependencyGraph,
        };
      }
      for (const referenceProjectId of plan.referenceProjectIds) {
        const referenceAccess = marketplaceBatchAccessForProject(projectAccess, referenceProjectId);
        requireMarketplaceProjectOperationAccess(
          referenceAccess.actor ?? "",
          referenceAccess,
          "linked installation reference",
          referenceProjectId
        );
      }
      const plannedOntologyObjects = [];
      const plannedUpstreamProducts: MarketplaceProduct[] = [];
      const items = [];
      for (const item of plan.items) {
        const itemProjectId = item.request.projectId!;
        const verifiedProjectAccess = marketplaceBatchAccessForProject(projectAccess, itemProjectId);
        const response = await preflightMarketplaceProductInstallation(
          catalog,
          item.request,
          { ...scope, projectId: itemProjectId },
          { ...context, projectAccess: verifiedProjectAccess },
          existingInstallations,
          plannedOntologyObjects,
          plannedUpstreamProducts
        );
        items.push(response);
        if (response.ok) {
          plannedOntologyObjects.push(...item.product.content.ontologyObjects);
          plannedUpstreamProducts.push(item.product);
        }
      }
      const ready = items.every((item) => item.ok);
      return {
        ok: ready,
        status: ready ? "ready" : "blocked",
        projectId: plan.projectId,
        projectIds: plan.projectIds,
        productIds: plan.productIds,
        items,
        issues: ontologyEntityAssessment.issues,
        ontologyEntityBudget: ontologyEntityAssessment.budget,
        dependencyGraph: plan.dependencyGraph
      };
    },
installBatch: async (
      body: MarketplaceInstallationBatchRequest,
      filters = {},
      projectAccess
    ): Promise<MarketplaceInstallationBatchResponse> => {
      const scope = scopedFilters(filters);
      const projectId = filters.projectId?.trim() || body.projectId?.trim() || "";
      if (!projectId) {
        throw new MarketplaceError("Marketplace installation batch requires projectId.");
      }
      for (const item of body.items) {
        const itemProjectId = item.projectId?.trim() || projectId;
        requireMarketplaceProjectOperationAccess(
          item.installedBy?.trim() ?? "",
          marketplaceBatchAccessForProject(projectAccess, itemProjectId),
          "installation batch",
          itemProjectId
        );
      }
      for (const referenceProjectId of marketplaceBatchProjectIds(body, projectId).filter((candidate) =>
        !body.items.some((item) => (item.projectId?.trim() || projectId) === candidate)
      )) {
        const referenceAccess = marketplaceBatchAccessForProject(projectAccess, referenceProjectId);
        requireMarketplaceProjectOperationAccess(
          referenceAccess.actor ?? "",
          referenceAccess,
          "linked installation reference",
          referenceProjectId
        );
      }
      if (!persistence?.withAdvisoryLock) {
        throw new MarketplaceError(
          "Cross-instance advisory locking is required for Marketplace installation batches.",
          503
        );
      }
      const batchIdentity = marketplaceInstallationBatchIdentity(body, {
        namespace: persistenceNamespace(storage.namespace),
        organizationId: scope.organizationId,
        spaceId: scope.spaceId,
        projectIds: marketplaceBatchProjectIds(body, projectId)
      });
      return persistence.withAdvisoryLock(batchIdentity.lockKey, async () => {
      const catalog = await effectiveCatalog(filters);
      const commandNamespace = persistenceNamespace(storage.namespace);
      const existingCommand = await getMarketplaceInstallationBatchCommand(
        persistence,
        commandNamespace,
        batchIdentity.batchId,
        scope
      );
      if (
        existingCommand
        && existingCommand.requestFingerprint !== batchIdentity.requestFingerprint
      ) {
        throw new MarketplaceError(
          "Marketplace installation batch idempotencyKey was already used for a different request.",
          409
        );
      }
      const installationModeScope = {
        ...(scope.organizationId ? { organizationId: scope.organizationId } : {}),
        ...(scope.spaceId ? { spaceId: scope.spaceId } : {})
      };
      const existingInstallations = await listMarketplaceInstallations(
        appRoot,
        storage,
        persistence,
        installationModeScope
      );
      const planningRequest = existingCommand?.request ?? body;
      const plan = planMarketplaceInstallationBatch(
        catalog,
        planningRequest,
        filters.projectId,
        existingInstallations
      );
      assertMarketplaceInstallationOntologyEntityLimits(
        plan.items.map((item) => item.product),
      );
      for (const referenceProjectId of plan.referenceProjectIds) {
        const referenceAccess = marketplaceBatchAccessForProject(projectAccess, referenceProjectId);
        requireMarketplaceProjectOperationAccess(
          referenceAccess.actor ?? "",
          referenceAccess,
          "linked installation reference",
          referenceProjectId
        );
      }
      const existingBatchInstallations = existingInstallations.filter((installation) =>
        installation.batch?.batchId === batchIdentity.batchId
      );
      if (existingBatchInstallations.some((installation) =>
        JSON.stringify(installation.batch?.productIds) !== JSON.stringify(plan.productIds)
      )) {
        throw new MarketplaceError(
          "Marketplace installation batch idempotencyKey was already used for a different product set.",
          409
        );
      }
      const plannedOntologyObjects = [];
      const plannedUpstreamProducts: MarketplaceProduct[] = [];
      for (const item of plan.items) {
        const itemProjectId = item.request.projectId!;
        const verifiedProjectAccess = marketplaceInstallationAccessElevation("execute governed Marketplace installation", { projectId: itemProjectId });
        const response = await preflightMarketplaceProductInstallation(
          catalog,
          item.request,
          { ...scope, projectId: itemProjectId },
          { ...context, projectAccess: verifiedProjectAccess },
          existingInstallations,
          plannedOntologyObjects,
          plannedUpstreamProducts
        );
        if (!response.ok) {
          throw new MarketplaceError(
            `Marketplace installation batch preflight failed for '${item.product.productId}': ${
              response.issues.map((issue) => issue.message).join("; ")
            }`,
            422
          );
        }
        plannedOntologyObjects.push(...item.product.content.ontologyObjects);
        plannedUpstreamProducts.push(item.product);
      }

      const batchId = batchIdentity.batchId;
      const startedAt = existingCommand?.startedAt ?? existingBatchInstallations
        .map((installation) => installation.job?.startedAt ?? installation.installedAt)
        .sort()[0] ?? new Date().toISOString();
      let batchCommand: MarketplaceInstallationBatchCommand = {
        schemaVersion: "marketplace-installation-batch-command/v1",
        batchId,
        idempotencyKey: batchIdentity.idempotencyKey,
        requestFingerprint: batchIdentity.requestFingerprint,
        request: {
          ...planningRequest,
          projectId: plan.projectId,
          projectName: plan.projectName,
          items: plan.items.map((item) => item.request)
        },
        status: "running",
        startedAt,
        updatedAt: new Date().toISOString(),
        completedProductIds: existingCommand?.completedProductIds ?? []
      };
      await writeMarketplaceInstallationBatchCommand(
        persistence,
        commandNamespace,
        batchCommand,
        scope
      );
      const checkpointBatchCommand = async (
        updates: Partial<MarketplaceInstallationBatchCommand>
      ) => {
        batchCommand = {
          ...batchCommand,
          ...updates,
          updatedAt: new Date().toISOString()
        };
        await writeMarketplaceInstallationBatchCommand(
          persistence,
          commandNamespace,
          batchCommand,
          scope
        );
      };
      const installations = [];
      let storageMetadata;
      const executionPlannedOntologyObjects = [];
      const executionPlannedUpstreamProducts: MarketplaceProduct[] = [];
      for (const [index, item] of plan.items.entries()) {
        try {
          const itemProjectId = item.request.projectId!;
          const verifiedProjectAccess = marketplaceInstallationAccessElevation("execute governed Marketplace installation", { projectId: itemProjectId });
          const result = await installMarketplaceProduct(
            appRoot,
            catalog,
            {
              ...item.request,
              idempotencyKey: marketplaceInstallationBatchItemIdempotencyKey(
                batchIdentity.idempotencyKey,
                item.product.productId
              )
            },
            storage,
            persistence,
            { ...scope, projectId: itemProjectId },
            context,
            {
              plannedOntologyObjects: executionPlannedOntologyObjects,
              plannedUpstreamProducts: executionPlannedUpstreamProducts,
              linkedInstallations: existingInstallations.filter((installation) =>
                item.request.linkedProductReferences?.some((reference) =>
                  reference.installationId === installation.installationId
                  && reference.projectId === installation.projectId
                )
              ),
              batch: {
                batchId,
                position: index + 1,
                total: plan.items.length,
                productIds: plan.productIds
              },
              projectAccess: verifiedProjectAccess
            }
          );
          installations.push(result.installation);
          await checkpointBatchCommand({
            completedProductIds: [...new Set([
              ...batchCommand.completedProductIds,
              item.product.productId
            ])]
          });
          storageMetadata = result.storage ?? storageMetadata;
          if (result.installation.status === "failed") {
            await checkpointBatchCommand({
              status: "failed",
              failedProductId: item.product.productId,
              failureReason: result.installation.failureReason
            });
            return {
              batch: {
                batchId,
                idempotencyKey: batchIdentity.idempotencyKey,
                projectId: plan.projectId,
                projectName: plan.projectName,
                projectIds: plan.projectIds,
                productIds: plan.productIds,
                dependencyGraph: plan.dependencyGraph,
                status: "failed",
                startedAt,
                updatedAt: new Date().toISOString(),
                installations,
                failedProductId: item.product.productId,
                failureReason: result.installation.failureReason
              },
              ...(storageMetadata ? { storage: storageMetadata } : {})
            };
          }
          executionPlannedOntologyObjects.push(...item.product.content.ontologyObjects);
          executionPlannedUpstreamProducts.push(item.product);
        } catch (error) {
          const persisted = await listMarketplaceInstallations(
            appRoot,
            storage,
            persistence,
            scope
          );
          const batchInstallations = persisted
            .filter((installation) => installation.batch?.batchId === batchId)
            .sort((left, right) =>
              (left.batch?.position ?? 0) - (right.batch?.position ?? 0)
            );
          const updatedAt = new Date().toISOString();
          await checkpointBatchCommand({
            status: "failed",
            failedProductId: item.product.productId,
            failureReason: error instanceof Error ? error.message : String(error)
          });
          return {
            batch: {
              batchId,
              idempotencyKey: batchIdentity.idempotencyKey,
              projectId: plan.projectId,
              projectName: plan.projectName,
              projectIds: plan.projectIds,
              productIds: plan.productIds,
              dependencyGraph: plan.dependencyGraph,
              status: "failed",
              startedAt,
              updatedAt,
              installations: batchInstallations,
              failedProductId: item.product.productId,
              failureReason: error instanceof Error ? error.message : String(error)
            },
            ...(storageMetadata ? { storage: storageMetadata } : {})
          };
        }
      }
      const updatedAt = new Date().toISOString();
      const batchStatus = installations.every((installation) =>
        installation.status === "installed"
      )
        ? "completed"
        : "awaiting_review";
      await checkpointBatchCommand({
        status: batchStatus,
        failedProductId: undefined,
        failureReason: undefined
      });
      return {
        batch: {
          batchId,
          idempotencyKey: batchIdentity.idempotencyKey,
          projectId: plan.projectId,
          projectName: plan.projectName,
          projectIds: plan.projectIds,
          productIds: plan.productIds,
          dependencyGraph: plan.dependencyGraph,
          status: batchStatus,
          startedAt,
          updatedAt,
          installations
        },
        ...(storageMetadata ? { storage: storageMetadata } : {})
      };
      }, { timeoutMs: 10_000 });
    },
resumeInstallationBatches: async (filters = {}, limit = 50) => {
      if (!persistence) {
        throw new MarketplaceError(
          "PostgreSQL persistence is required for Marketplace batch recovery.",
          503
        );
      }
      const scope = scopedFilters(filters);
      const commands = await listRunningMarketplaceInstallationBatchCommands(
        persistence,
        persistenceNamespace(storage.namespace),
        scope,
        limit
      );
      const results: MarketplaceInstallationBatchResponse[] = [];
      for (const command of commands) {
        const projectIds = marketplaceBatchProjectIds(command.request, command.request.projectId);
        results.push(await service.installBatch!(
          command.request,
          { ...scope, projectId: command.request.projectId },
          {
            byProjectId: Object.fromEntries(projectIds.map((projectId) => [
              projectId,
              marketplaceRecoveryAccessElevation("resume Marketplace installation batch", { projectId })
            ]))
          }
        ));
      }
      return results;
    },
resumeInstallations: async (filters = {}, limit = 50) => {
      if (!persistence) {
        throw new MarketplaceError(
          "PostgreSQL persistence is required for Marketplace installation recovery.",
          503
        );
      }
      const scope = scopedFilters(filters);
      const commands = await listRunningMarketplaceInstallationCommands(
        persistence,
        persistenceNamespace(storage.namespace),
        scope,
        limit
      );
      const results = [];
      for (const command of commands) {
        results.push(await service.install(
          command.request,
          { ...scope, projectId: command.request.projectId },
          marketplaceRecoveryAccessElevation("resume Marketplace installation", { projectId: command.request.projectId })
        ));
      }
      return results;
    }
 };
}
