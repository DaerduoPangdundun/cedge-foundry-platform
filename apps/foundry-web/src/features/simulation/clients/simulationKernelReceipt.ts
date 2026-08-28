import type { SimulationKernelRunResult } from "./simulationKernel";

export interface SimulationKernelReceipt {
  eventCount: number;
  eventKinds: string[];
  finalTickIndex: number;
  kind: "simulation_kernel_receipt";
  metricCount: number;
  metricKeys: string[];
  tickCount: number;
  version: 1;
}

export interface SimulationKernelReceiptValidationResult {
  issueCount: number;
  issues: string[];
  receipt?: SimulationKernelReceipt;
  status: "accepted" | "rejected";
}

export type SimulationKernelReceiptDiffSeverity = "none" | "info" | "warning" | "critical";

export interface SimulationKernelReceiptDiff {
  counterChanges: SimulationKernelReceiptDiffCounterChange[];
  eventKindChanges: SimulationKernelReceiptDiffStringSetChange[];
  hasChanges: boolean;
  metricKeyChanges: SimulationKernelReceiptDiffStringSetChange[];
  severity: SimulationKernelReceiptDiffSeverity;
  summaries: string[];
  totalChangeCount: number;
}

export interface SimulationKernelReceiptDiffCounterChange {
  after: number;
  before: number;
  key: string;
}

export interface SimulationKernelReceiptDiffStringSetChange {
  kind: "added" | "removed";
  value: string;
}

export function buildSimulationKernelReceipt<TData extends object>(
  run: SimulationKernelRunResult<TData>
): SimulationKernelReceipt {
  return {
    eventCount: run.events.length,
    eventKinds: uniqueSorted(run.events.map((event) => event.kind)),
    finalTickIndex: run.finalState.tickIndex,
    kind: "simulation_kernel_receipt",
    metricCount: run.metrics.length,
    metricKeys: uniqueSorted(run.metrics.map((metric) => metric.key)),
    tickCount: run.tickCount,
    version: 1
  };
}

export function parseSimulationKernelReceipt(receiptJson: string): SimulationKernelReceiptValidationResult {
  try {
    return validateSimulationKernelReceipt(JSON.parse(receiptJson));
  } catch {
    return {
      issueCount: 1,
      issues: ["simulation kernel receipt is not valid JSON"],
      status: "rejected"
    };
  }
}

export function validateSimulationKernelReceipt(value: unknown): SimulationKernelReceiptValidationResult {
  const issues = receiptIssues(value);
  return issues.length > 0
    ? { issueCount: issues.length, issues, status: "rejected" }
    : {
      issueCount: 0,
      issues,
      receipt: value as SimulationKernelReceipt,
      status: "accepted"
    };
}

export function diffSimulationKernelReceipts(
  before: SimulationKernelReceipt,
  after: SimulationKernelReceipt
): SimulationKernelReceiptDiff {
  const counterChanges = diffCounters(before, after);
  const eventKindChanges = diffStringSet(before.eventKinds, after.eventKinds);
  const metricKeyChanges = diffStringSet(before.metricKeys, after.metricKeys);
  const totalChangeCount = counterChanges.length + eventKindChanges.length + metricKeyChanges.length;
  return {
    counterChanges,
    eventKindChanges,
    hasChanges: totalChangeCount > 0,
    metricKeyChanges,
    severity: diffSeverity(counterChanges, eventKindChanges, metricKeyChanges),
    summaries: diffSummaries(counterChanges, eventKindChanges, metricKeyChanges),
    totalChangeCount
  };
}

function receiptIssues(value: unknown): string[] {
  if (!isRecord(value)) return ["simulation kernel receipt must be an object"];
  const issues: string[] = [];
  if (value.kind !== "simulation_kernel_receipt") issues.push("simulation kernel receipt kind is invalid");
  if (value.version !== 1) issues.push("simulation kernel receipt version must be 1");
  for (const key of ["eventCount", "finalTickIndex", "metricCount", "tickCount"]) {
    if (!isNonNegativeInteger(value[key])) issues.push(`${key} must be a non-negative integer`);
  }
  if (!isStringArray(value.eventKinds)) issues.push("eventKinds must be a string array");
  if (!isStringArray(value.metricKeys)) issues.push("metricKeys must be a string array");
  return issues;
}

function diffCounters(before: SimulationKernelReceipt, after: SimulationKernelReceipt): SimulationKernelReceiptDiffCounterChange[] {
  return counterKeys().flatMap((key) => {
    const beforeValue = before[key];
    const afterValue = after[key];
    return beforeValue === afterValue ? [] : [{ after: afterValue, before: beforeValue, key }];
  });
}

function diffStringSet(before: string[], after: string[]): SimulationKernelReceiptDiffStringSetChange[] {
  const beforeSet = new Set(before);
  const afterSet = new Set(after);
  return [
    ...after.filter((value) => !beforeSet.has(value)).map((value) => ({ kind: "added" as const, value })),
    ...before.filter((value) => !afterSet.has(value)).map((value) => ({ kind: "removed" as const, value }))
  ].sort((left, right) => left.value.localeCompare(right.value));
}

function counterKeys(): Array<"eventCount" | "finalTickIndex" | "metricCount" | "tickCount"> {
  return ["eventCount", "finalTickIndex", "metricCount", "tickCount"];
}

function diffSeverity(
  counterChanges: SimulationKernelReceiptDiffCounterChange[],
  eventKindChanges: SimulationKernelReceiptDiffStringSetChange[],
  metricKeyChanges: SimulationKernelReceiptDiffStringSetChange[]
): SimulationKernelReceiptDiffSeverity {
  if (
    counterChanges.some((change) => (change.key === "tickCount" || change.key === "finalTickIndex") && change.after < change.before)
    || eventKindChanges.some((change) => change.kind === "removed")
    || metricKeyChanges.some((change) => change.kind === "removed")
  ) {
    return "critical";
  }
  if (counterChanges.length > 0) return "warning";
  return eventKindChanges.length > 0 || metricKeyChanges.length > 0 ? "info" : "none";
}

function diffSummaries(
  counterChanges: SimulationKernelReceiptDiffCounterChange[],
  eventKindChanges: SimulationKernelReceiptDiffStringSetChange[],
  metricKeyChanges: SimulationKernelReceiptDiffStringSetChange[]
): string[] {
  return [
    ...counterChanges.map((change) => `${change.key} changed: ${change.before} -> ${change.after}`),
    ...eventKindChanges.map((change) => `event kind ${change.kind}: ${change.value}`),
    ...metricKeyChanges.map((change) => `metric key ${change.kind}: ${change.value}`)
  ];
}

function uniqueSorted(values: string[]): string[] {
  return [...new Set(values)].sort((left, right) => left.localeCompare(right));
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isNonNegativeInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0;
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === "string" && item.length > 0);
}
