import type {
  PlatformDatasetKernelContractPrimitive,
  PlatformDatasetKernelDatasetRef,
  PlatformDatasetKernelProvider
} from "#shared/platform-dataset-kernel";
import type { PlatformTenantScope } from "../../platform/tenancy/platform_tenant_scope.js";
import type { PlatformDatasetKernelActiveViewInventoryItem } from "./platform_dataset_kernel_projection_model.js";

export interface PlatformDatasetKernelProjectionHead {
  dataset: PlatformDatasetKernelDatasetRef;
  datasetTransactionId: string;
  ledgerTransactionId: string;
  transactionSeq: number;
  provider: PlatformDatasetKernelProvider;
  rowEventCount: number;
  projectionStatus: "ready" | "blocked";
  createdAt: string;
  createdBy?: string;
}

export interface PlatformDatasetKernelProjectionHeadPage {
  items: PlatformDatasetKernelProjectionHead[];
  nextCursor?: string;
}

export interface PlatformDatasetKernelProjectionHeadPageQuery extends PlatformTenantScope {
  namespace: string;
  cursorDatasetId?: string;
  limit?: number;
}

export interface PlatformDatasetKernelProjectionHeadReadQuery extends PlatformTenantScope {
  namespace: string;
  datasetId: string;
}

export interface PlatformDatasetKernelProjectionHeadPersistence {
  listLatestPage(query: PlatformDatasetKernelProjectionHeadPageQuery): Promise<PlatformDatasetKernelProjectionHeadPage>;
  getLatest?(query: PlatformDatasetKernelProjectionHeadReadQuery): Promise<PlatformDatasetKernelProjectionHead | null>;
  readPrimitiveCounts?(query: PlatformDatasetKernelProjectionHeadPageQuery): Promise<Record<PlatformDatasetKernelContractPrimitive, number>>;
  listActiveViewInventory?(query: PlatformDatasetKernelProjectionHeadPageQuery): Promise<PlatformDatasetKernelActiveViewInventoryItem[]>;
}
