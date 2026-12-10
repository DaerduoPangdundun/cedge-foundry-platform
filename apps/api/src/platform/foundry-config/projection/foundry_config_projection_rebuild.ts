import { foundryConfigContextTenant } from "../access/foundry_config_tenant.js";
import { platformDatasetKernelWriteProjectionFromOntologyProjectionRebuild } from "#shared/platform-dataset-kernel";
import type { PlatformPersistenceService } from "../../../core/persistence/platform_persistence_service.js";
import { type PlatformDatasetKernelProjectionPublishResult } from "../../../core/persistence/platform_dataset_kernel_projection_writer.js";
import { commitPlatformDatasetKernelProjectionWriteBatch } from "../../../core/persistence/platform_dataset_kernel_commit_gateway.js";
import { nowIso } from "../drafts/foundry_config_draft_model.js";
import { FoundryConfigError, type FoundryConfigOntologyProjectionRebuildResult, type FoundryConfigValidationContext } from "../contracts/foundry_config_types.js";
import { foundryConfigAuditEventOperation } from "../history/foundry_config_audit.js";
import { listPublishedFoundryConfigOntologyDrafts } from "../drafts/foundry_config_draft_store.js";
import { foundryConfigOntologyDefinitionProjectionRebuildOperations } from "./foundry_config_ontology_projection.js";
import type { PlatformStorageOptions } from "../../../core/persistence/platform_storage.js";
import { configPersistenceNamespace, withFoundryConfigMutationLock } from "../persistence/foundry_config_mutation.js";
import { foundryConfigErrorMessage, logFoundryConfigPostCommitFailure } from "../history/foundry_config_post_commit.js";

export async function rebuildFoundryConfigOntologyDefinitionProjections(
  appRoot: string,
  storage: PlatformStorageOptions = {},
  persistence?: PlatformPersistenceService,
  context: FoundryConfigValidationContext = {},
): Promise<FoundryConfigOntologyProjectionRebuildResult> {
  const generatedAt = nowIso();
  const namespace = configPersistenceNamespace(storage);
  const tenant = foundryConfigContextTenant(context);
  if (!persistence) {
    throw new FoundryConfigError(
      "PostgreSQL persistence is required for Foundry Config ontology projections",
      503,
    );
  }

  const result = await withFoundryConfigMutationLock(
    storage,
    persistence,
    tenant,
    async () => {
      const overlays = await listPublishedFoundryConfigOntologyDrafts(
        appRoot,
        storage,
        persistence,
        tenant,
      );
      const projectionOperations =
        foundryConfigOntologyDefinitionProjectionRebuildOperations(
          overlays,
          storage,
          tenant,
        );
      const projectedDefinitions = projectionOperations.reduce(
        (total, operation) =>
          operation.kind === "ontology-definition.projections.replace"
            ? total + operation.definitions.length
            : total,
        0,
      );
      const replaceOperations = projectionOperations.filter(
        (
          operation,
        ): operation is Extract<
          typeof operation,
          { kind: "ontology-definition.projections.replace" }
        > => operation.kind === "ontology-definition.projections.replace",
      );
      const writeProjection =
        platformDatasetKernelWriteProjectionFromOntologyProjectionRebuild({
          generatedAt,
          snapshotId: `ontology-projection:${generatedAt}`,
          operations: replaceOperations,
        });
      const operations = [
        ...projectionOperations,
        foundryConfigAuditEventOperation(
          {
            event: "ontology.projections.rebuilt",
            namespace,
            overlays: overlays.length,
            projectedDefinitions,
          },
          storage,
          tenant,
        ),
      ];
      const projectionLedger: PlatformDatasetKernelProjectionPublishResult =
        await commitPlatformDatasetKernelProjectionWriteBatch(
          persistence,
          operations,
          writeProjection,
          {
            namespace,
            ...tenant,
          },
        );
      if (!projectionLedger.receipt) {
        throw new FoundryConfigError(
          "DatasetKernel ontology projection rebuild did not publish a receipt",
          500,
        );
      }
      if (!projectionLedger.activeView) {
        throw new FoundryConfigError(
          "DatasetKernel ontology projection rebuild did not publish an active view",
          500,
        );
      }
      return {
        ok: true as const,
        kind: "foundry_config_ontology_projection_rebuild" as const,
        generatedAt,
        namespace,
        persistence: "postgres" as const,
        writeProjection,
        publishReceipt: projectionLedger.receipt,
        activeView: projectionLedger.activeView,
        overlays: overlays.length,
        projectedDefinitions,
        warnings: [] as string[],
      };
    },
  );

  const refreshOverlays = context.ontologyOverlays?.refresh;
  if (!refreshOverlays) return result;
  try {
    return {
      ...result,
      refresh: await refreshOverlays.call(context.ontologyOverlays, tenant),
    };
  } catch (error) {
    const warning = `Published ontology overlay refresh failed after projection rebuild: ${foundryConfigErrorMessage(error)}`;
    logFoundryConfigPostCommitFailure(
      "Published ontology overlay refresh failed after projection rebuild",
      error,
    );
    return {
      ...result,
      warnings: [...result.warnings, warning],
    };
  }
}
