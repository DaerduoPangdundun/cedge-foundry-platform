import { randomUUID } from "node:crypto";
import type {
  PlatformPersistenceService,
  PlatformPersistenceWriteOperation
} from "../../../core/persistence/platform_persistence_service.js";
import {
  commitPlatformDatasetKernelProjectionWriteBatch
} from "../../../core/persistence/platform_dataset_kernel_commit_gateway.js";
import type { PlatformDatasetKernelProjectionPublishResult } from "../../../core/persistence/platform_dataset_kernel_projection_writer.js";
import {
  platformDatasetKernelWriteProjectionFromOntologyProjectionRebuild,
  type PlatformDatasetKernelTransactionProjectionReadModel
} from "#shared/platform-dataset-kernel";
import type { PlatformStorageOptions } from "../../../core/persistence/platform_storage.js";
import type {
  FoundryConfigDraftRecord,
  FoundryConfigOntologyOverlayApprovalRecord
} from "../contracts/foundry_config_types.js";
import type { FoundryConfigOntologyOverlayImportPlanItem } from "./foundry_config_overlay_imports.js";
import {
  foundryConfigDraftRecordOperation,
  foundryConfigPublishedDraftRecordOperation
} from "../drafts/foundry_config_draft_store.js";
import { foundryConfigOntologyDefinitionProjectionOperation } from "../projection/foundry_config_ontology_projection.js";
import { foundryConfigWorkspaceLatestPublishedOperation } from "../workspace/foundry_config_workspace.js";
import {
  foundryConfigOntologyOverlayApprovalOperation
} from "./foundry_config_overlay_approvals.js";
import { foundryConfigAuditEventOperation } from "../history/foundry_config_audit.js";

export interface FoundryConfigOntologyOverlayImportWriteRequest {
  appRoot: string;
  approval?: FoundryConfigOntologyOverlayApprovalRecord;
  importedAt: string;
  importedBy: string;
  items: FoundryConfigOntologyOverlayImportPlanItem[];
  lifecycleEvent: Record<string, unknown>;
  latest?: FoundryConfigDraftRecord;
  persistence?: PlatformPersistenceService;
  storage: PlatformStorageOptions;
  tenant?: {
    organizationId?: string;
    spaceId?: string;
  };
}

export interface FoundryConfigOntologyOverlayImportWriteResult {
  approval?: FoundryConfigOntologyOverlayApprovalRecord;
  writeProjection: PlatformDatasetKernelTransactionProjectionReadModel;
  publishReceipt: NonNullable<PlatformDatasetKernelProjectionPublishResult["receipt"]>;
  activeView: NonNullable<PlatformDatasetKernelProjectionPublishResult["activeView"]>;
}

export async function writeFoundryConfigOntologyOverlayImportPlan({
  approval,
  importedAt,
  importedBy,
  items,
  lifecycleEvent,
  latest,
  persistence,
  storage,
  tenant
}: FoundryConfigOntologyOverlayImportWriteRequest): Promise<FoundryConfigOntologyOverlayImportWriteResult> {
  if (!persistence) {
    throw new Error("PostgreSQL persistence is required for Foundry Config ontology overlay import writes");
  }
  if (items.length === 0) {
    throw new Error("Ontology overlay import writes require at least one planned change");
  }
  const persistenceService = persistence;
  const importOperations: PlatformPersistenceWriteOperation[] = [];
  const projectionOperations: Array<ReturnType<typeof foundryConfigOntologyDefinitionProjectionOperation> & {
    kind: "ontology-definition.projections.replace";
  }> = [];
  for (const item of items) {
    const projectionOperation = foundryConfigOntologyDefinitionProjectionOperation(item.overlay, storage, tenant);
    if (item.writeDraft) {
      importOperations.push(foundryConfigDraftRecordOperation(item.overlay, storage, undefined, tenant));
    }
    if (item.writePublished) {
      importOperations.push(
        foundryConfigPublishedDraftRecordOperation(item.overlay, item.publishedRecordId, importedAt, storage, tenant,
          projectionOperation?.kind === "ontology-definition.projections.replace" ? true : undefined)
      );
    }
    if (projectionOperation) {
      importOperations.push(projectionOperation);
      if (projectionOperation.kind === "ontology-definition.projections.replace") {
        projectionOperations.push(projectionOperation);
      }
    }
  }

  if (latest) {
    const latestPublished = {
      latestPublishedDraftId: latest.draftId,
      latestPublishedVersion: latest.publishedVersion,
      latestPublishedAt: latest.publishedAt,
      importedAt,
      importedBy
    };
    importOperations.push(foundryConfigWorkspaceLatestPublishedOperation(latestPublished, storage, tenant));
  }

  const importedApproval = approval
    ? {
        ...approval,
        status: "imported" as const,
        updatedAt: importedAt,
        importedAt,
        importedBy,
        imported: items.length
      }
    : undefined;
  if (importedApproval) {
    importOperations.push({
      ...foundryConfigOntologyOverlayApprovalOperation(importedApproval, storage, tenant),
      expectedStatus: "approved"
    });
  }
  importOperations.push(foundryConfigAuditEventOperation(lifecycleEvent, storage, tenant));
  const writeProjection = platformDatasetKernelWriteProjectionFromOntologyProjectionRebuild({
    coverage: "change_batch",
    generatedAt: importedAt,
    snapshotId: `ontology-projection-import:${importedAt}:${randomUUID()}`,
    operations: projectionOperations
  });
  const projectionLedger = await commitPlatformDatasetKernelProjectionWriteBatch(
    persistenceService,
    importOperations,
    writeProjection,
    {
      namespace: storage.namespace,
      actor: importedBy,
      ...(tenant?.organizationId ? { organizationId: tenant.organizationId } : {}),
      ...(tenant?.spaceId ? { spaceId: tenant.spaceId } : {})
    }
  );

  if (!projectionLedger.receipt || !projectionLedger.activeView) {
    throw new Error("DatasetKernel ontology overlay import projection did not publish an active view");
  }
  return {
    ...(importedApproval ? { approval: importedApproval } : {}),
    writeProjection,
    publishReceipt: projectionLedger.receipt,
    activeView: projectionLedger.activeView
  };
}
