import type { SimulationKernelReceiptDiff } from "./simulationKernelReceipt";

export type SimulationKernelReceiptDiffPrimaryAction =
  | "accept_kernel_replay"
  | "inspect_kernel_replay_issues"
  | "review_kernel_replay_changes";

export interface SimulationKernelReceiptDiffViewModel {
  counterChangeCount: number;
  eventKindChangeCount: number;
  hasChanges: boolean;
  messages: string[];
  metricKeyChangeCount: number;
  primaryAction: SimulationKernelReceiptDiffPrimaryAction;
  severity: SimulationKernelReceiptDiff["severity"];
  totalChangeCount: number;
}

export function viewModelForSimulationKernelReceiptDiff(
  diff: SimulationKernelReceiptDiff
): SimulationKernelReceiptDiffViewModel {
  return {
    counterChangeCount: diff.counterChanges.length,
    eventKindChangeCount: diff.eventKindChanges.length,
    hasChanges: diff.hasChanges,
    messages: diff.summaries,
    metricKeyChangeCount: diff.metricKeyChanges.length,
    primaryAction: primaryActionForDiff(diff),
    severity: diff.severity,
    totalChangeCount: diff.totalChangeCount
  };
}

function primaryActionForDiff(diff: SimulationKernelReceiptDiff): SimulationKernelReceiptDiffPrimaryAction {
  if (diff.severity === "critical") return "inspect_kernel_replay_issues";
  if (diff.hasChanges) return "review_kernel_replay_changes";
  return "accept_kernel_replay";
}
