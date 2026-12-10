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
  cursor?: string;
  cursorDatasetId?: string;
  limit?: number;
}

export const platformDatasetKernelDatasetScopeFields = ["projectId", "resourceId", "resourceType", "objectTypeId"] as const;

export function encodeProjectionHeadCursor(datasetId: string, datasetScope: string[]): string {
  return Buffer.from(JSON.stringify([datasetId, datasetScope]), "utf8").toString("base64url");
}

export function decodeProjectionHeadCursor(token: string): [string, string[]] {
  if (!/^[A-Za-z0-9_-]+$/u.test(token)) throw new Error("Invalid Dataset Kernel projection head cursor");
  const cursor: unknown = JSON.parse(Buffer.from(token, "base64url").toString("utf8"));
  if (!Array.isArray(cursor) || cursor.length !== 2 || typeof cursor[0] !== "string"
    || !Array.isArray(cursor[1]) || cursor[1].length !== platformDatasetKernelDatasetScopeFields.length
    || cursor[1].some((value: unknown) => typeof value !== "string")) {
    throw new Error("Invalid Dataset Kernel projection head cursor");
  }
  return [cursor[0], cursor[1]];
}

export interface PlatformDatasetKernelProjectionHeadReadQuery extends PlatformTenantScope, PlatformDatasetKernelDatasetRef {
  namespace: string;
  datasetTransactionId?: string;
}

export interface PlatformDatasetKernelProjectionHeadPersistence {
  listLatestPage(query: PlatformDatasetKernelProjectionHeadPageQuery): Promise<PlatformDatasetKernelProjectionHeadPage>;
  getLatest?(query: PlatformDatasetKernelProjectionHeadReadQuery): Promise<PlatformDatasetKernelProjectionHead | null>;
  readPrimitiveCounts?(query: PlatformDatasetKernelProjectionHeadPageQuery): Promise<Record<PlatformDatasetKernelContractPrimitive, number>>;
  listActiveViewInventory?(query: PlatformDatasetKernelProjectionHeadPageQuery): Promise<PlatformDatasetKernelActiveViewInventoryItem[]>;
}
