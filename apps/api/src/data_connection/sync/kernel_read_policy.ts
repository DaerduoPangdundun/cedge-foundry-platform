import type {
  DataConnectionDatasetKernelReadPlanDiagnostic,
  DataConnectionSyncScheduleDrainResult,
  DataConnectionSyncScheduleStatus
} from "#shared/data-connection";

export interface DataConnectionSyncScheduleKernelReadDecision {
  status: DataConnectionSyncScheduleStatus | "ready";
  resultStatus?: DataConnectionSyncScheduleDrainResult["status"];
  diagnostics: string[];
}

export function dataConnectionSyncScheduleKernelReadDecision(
  kernelRead: DataConnectionDatasetKernelReadPlanDiagnostic | undefined
): DataConnectionSyncScheduleKernelReadDecision {
  if (!kernelRead || kernelRead.recommendedAction === "serve_current_view") {
    return { status: "ready", diagnostics: [] };
  }
  return {
    status: "blocked",
    resultStatus: "blocked",
    diagnostics: [dataConnectionSyncScheduleKernelReadDiagnostic(kernelRead)]
  };
}

function dataConnectionSyncScheduleKernelReadDiagnostic(
  kernelRead: DataConnectionDatasetKernelReadPlanDiagnostic
): string {
  const prefix = `DatasetKernel read plan ${kernelRead.status} recommends ${kernelRead.recommendedAction}`;
  if (kernelRead.recommendedAction === "refresh_materialization") {
    return `${prefix}: refresh the Data Connection mirror before the schedule is considered healthy.`;
  }
  if (kernelRead.recommendedAction === "repair_governance") {
    return `${prefix}: route schema or lineage governance review before the schedule is considered healthy.`;
  }
  if (kernelRead.recommendedAction === "inspect_ledger") {
    return `${prefix}: inspect the projection ledger before the schedule is considered healthy.`;
  }
  return `${prefix}: repair the Data Connection projection before the schedule is considered healthy.`;
}
