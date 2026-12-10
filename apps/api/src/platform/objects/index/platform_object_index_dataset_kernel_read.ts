import type { PlatformPersistenceService } from "../../../core/persistence/platform_persistence_service.js";
import {
  executePlatformDatasetKernelReadPlan,
  planPlatformDatasetKernelGovernedActiveViewRead,
} from "../../../core/persistence/platform_dataset_kernel_read_planner.js";
import type { PlatformTenantScope } from "../../tenancy/platform_tenant_scope.js";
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
  const readPlan = planPlatformDatasetKernelGovernedActiveViewRead(
    { datasetId: "object-index" },
    { namespace, ...tenant, transactionId: snapshotId, limit: 1 },
    projectionHead?.projectionStatus === "ready" && projectionHead.datasetTransactionId === snapshotId
      ? { proofMode: "projection_head" } : undefined,
  );
  const readResult = await executePlatformDatasetKernelReadPlan(persistence, readPlan);
  return {
    ...(readResult.read.activeView ? { activeView: readResult.read.activeView } : {}),
    kernelRead: objectIndexDatasetKernelReadDiagnostic(readResult),
  };
}
