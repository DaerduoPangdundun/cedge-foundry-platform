import type { PlatformDatasetKernelDatasetRef } from "#shared/platform-dataset-kernel";
import type { PlatformDatasetKernelGovernedActiveViewRead } from "./platform_dataset_kernel_governed_reader.js";
import type { PlatformDatasetKernelPrimitiveRecordQuery, PlatformDatasetKernelReadPlanAction, PlatformDatasetKernelReadPlanProofStep } from "./platform_dataset_kernel_projection_model.js";
export type PlatformDatasetKernelReadPlanStrategy = "governed_active_view";

export type PlatformDatasetKernelReadPlanProofMode = "full" | "projection_head";

export interface PlatformDatasetKernelReadPlan {
  kind: "platform_dataset_kernel_read_plan";
  strategy: PlatformDatasetKernelReadPlanStrategy;
  planId: string;
  dataset: Pick<PlatformDatasetKernelDatasetRef, "datasetId" | "projectId" | "resourceId" | "resourceType" | "objectTypeId">;
  query: Omit<PlatformDatasetKernelPrimitiveRecordQuery, "datasetId">;
  proofMode: PlatformDatasetKernelReadPlanProofMode;
  proofChain: PlatformDatasetKernelReadPlanProofStep[];
}

export interface PlatformDatasetKernelReadPlanResult {
  kind: "platform_dataset_kernel_read_plan_result";
  plan: PlatformDatasetKernelReadPlan;
  read: PlatformDatasetKernelGovernedActiveViewRead;
  recommendedAction: PlatformDatasetKernelReadPlanAction;
  failedProofStep?: PlatformDatasetKernelReadPlanProofStep;
}
