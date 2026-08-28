import type { TownDecisionSignal, TownResidentCareQueueBackendSummary } from "./townSimulationTypes";
import type { TownResidentLedgerEntry } from "./townResidentLedger";

export interface TownResidentCareQueueItem {
  readonly id: string;
  readonly impactCount: number;
  readonly label: string;
  readonly ontologyTypeId?: string;
  readonly pressureScore: number;
  readonly reason: string;
  readonly status: TownResidentLedgerEntry["status"];
}

export interface TownResidentCareQueueSummary {
  readonly criticalCount: number;
  readonly queueState: "clear" | "watch" | "critical";
  readonly topItems: readonly TownResidentCareQueueItem[];
  readonly watchCount: number;
}

export function summarizeTownResidentCareQueue(
  ledger: readonly TownResidentLedgerEntry[],
  backendSummary?: TownResidentCareQueueBackendSummary,
  limit = 3
): TownResidentCareQueueSummary {
  const localCriticalCount = ledger.filter((entry) => entry.status === "critical").length;
  const localWatchCount = ledger.filter((entry) => entry.status === "watch").length;
  const topItems = ledger
    .filter((entry) => entry.status !== "stable" || entry.impactCount > 0)
    .slice(0, limit)
    .map((entry) => ({
      id: entry.resident.id,
      impactCount: entry.impactCount,
      label: entry.resident.name,
      ontologyTypeId: entry.resident.ontologyTypeId,
      pressureScore: entry.pressureScore,
      reason: careReason(entry),
      status: entry.status
    }));

  return {
    criticalCount: backendSummary?.criticalCount ?? localCriticalCount,
    queueState: backendSummary?.queueState ?? (localCriticalCount > 0 ? "critical" : localWatchCount > 0 || topItems.length > 0 ? "watch" : "clear"),
    topItems,
    watchCount: backendSummary?.watchCount ?? localWatchCount
  };
}

export function townResidentCareQueueSignal(summary: TownResidentCareQueueSummary): TownDecisionSignal {
  const top = summary.topItems[0];
  return {
    label: "Resident care",
    tone: summary.queueState === "clear" ? "good" : "warn",
    value: summary.queueState === "clear"
      ? "clear:0 critical / 0 watch"
      : `${summary.queueState}:${summary.criticalCount} critical / ${summary.watchCount} watch / next ${top?.label ?? "pending"}`
  };
}

function careReason(entry: TownResidentLedgerEntry): string {
  if (entry.status === "critical") return "critical pressure";
  if (entry.status === "watch") return "watch threshold";
  if (entry.impactCount > 0) return "recently impacted";
  return "stable";
}
