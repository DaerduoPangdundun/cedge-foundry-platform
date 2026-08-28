import type { PlatformPersistenceService } from "../../core/persistence/platform_persistence_service.js";
import {
  executePlatformDatasetKernelReadPlan,
  planPlatformDatasetKernelGovernedActiveViewRead,
} from "../../core/persistence/platform_dataset_kernel_read_planner.js";
import { readPlatformDatasetKernelActiveView } from "../../core/persistence/platform_dataset_kernel_active_view_reader.js";
import type { PlatformTenantScope } from "../tenancy/platform_tenant_scope.js";
import { objectIndexDatasetKernelReadDiagnostic } from "./platform_object_index_helpers.js";
import type { PlatformObjectIndexDatasetKernelRead } from "./platform_object_index_model.js";

export async function readObjectIndexDatasetKernelSnapshot(
  persistence: PlatformPersistenceService,
  namespace: string,
  snapshotId: string,
  tenant: PlatformTenantScope,
): Promise<PlatformObjectIndexDatasetKernelRead> {
  const projectionHead = await persistence.datasetKernelProjectionHeads?.getLatest?.({
    namespace,
    ...tenant,
    datasetId: "object-index",
  });
  if (
    projectionHead?.projectionStatus === "ready"
    && projectionHead.datasetTransactionId === snapshotId
  ) {
    const activeView = await readPlatformDatasetKernelActiveView(persistence, {
      namespace,
      ...tenant,
      datasetId: "object-index",
      transactionId: snapshotId,
      limit: 1,
    });
    if (activeView?.dataset.datasetId === "object-index" && activeView.transactionId === snapshotId) {
      return {
        activeView,
        kernelRead: {
          kind: "object_index_dataset_kernel_read_diagnostic",
          datasetId: "object-index",
          planId: `dataset-kernel:read:object-index:${snapshotId}`,
          status: "ready",
          recommendedAction: "serve_current_view",
          activeViewTransactionId: activeView.transactionId,
          ledgerTransactionId: projectionHead.ledgerTransactionId,
          proofSource: "projection_head",
        },
      };
    }
  }
  const readPlan = planPlatformDatasetKernelGovernedActiveViewRead(
    { datasetId: "object-index" },
    { namespace, ...tenant, transactionId: snapshotId, limit: 1 },
  );
  const readResult = await executePlatformDatasetKernelReadPlan(persistence, readPlan);
  return {
    ...(readResult.read.activeView ? { activeView: readResult.read.activeView } : {}),
    kernelRead: objectIndexDatasetKernelReadDiagnostic(readResult),
  };
}
