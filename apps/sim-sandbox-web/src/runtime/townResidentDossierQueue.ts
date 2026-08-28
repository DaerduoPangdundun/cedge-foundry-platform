import type { TownDecisionSignal, TownResidentDossierQueueBackendSummary } from "./townSimulationTypes";
import { summarizeTownResidentDossier, type TownResidentDossierSummary } from "./townResidentDossier";
import type { TownResidentLedgerEntry } from "./townResidentLedger";

export interface TownResidentDossierQueueItem {
  readonly activityCount: number;
  readonly id: string;
  readonly identityRiskCount: number;
  readonly label: string;
  readonly lastTick?: number;
  readonly reason: string;
  readonly reviewedRiskCount: number;
  readonly state: TownResidentDossierSummary["state"];
  readonly unreviewedRiskCount: number;
}

export interface TownResidentDossierQueueSummary {
  readonly activeCount: number;
  readonly queueState: "clear" | "active" | "risk";
  readonly quietCount: number;
  readonly riskCount: number;
  readonly reviewedRiskCount: number;
  readonly topItems: readonly TownResidentDossierQueueItem[];
  readonly totalResidents: number;
  readonly unreviewedRiskCount: number;
}

export function summarizeTownResidentDossierQueue(
  ledger: readonly TownResidentLedgerEntry[],
  backendSummary?: TownResidentDossierQueueBackendSummary,
  limit = 4
): TownResidentDossierQueueSummary {
  const dossiers = ledger.map((entry) => ({ entry, dossier: summarizeTownResidentDossier(entry) }));
  const riskCount = dossiers.filter(({ dossier }) => dossier.state === "risk").length;
  const activeCount = dossiers.filter(({ dossier }) => dossier.state === "active").length;
  const quietCount = dossiers.filter(({ dossier }) => dossier.state === "quiet").length;
  const reviewedRiskCount = dossiers.reduce((sum, { dossier }) => sum + dossier.reviewedRiskCount, 0);
  const unreviewedRiskCount = dossiers.reduce((sum, { dossier }) => sum + dossier.unreviewedRiskCount, 0);
  const topItems = dossiers
    .filter(({ dossier }) => dossier.state !== "quiet")
    .sort((left, right) => compareDossierQueueItems(left.dossier, right.dossier))
    .slice(0, limit)
    .map(({ entry, dossier }) => ({
      activityCount: dossier.activityCount,
      id: entry.resident.id,
      identityRiskCount: dossier.identityRiskCount,
      label: dossier.label,
      lastTick: dossier.lastTick,
      reason: dossierReason(dossier),
      reviewedRiskCount: dossier.reviewedRiskCount,
      state: dossier.state,
      unreviewedRiskCount: dossier.unreviewedRiskCount
    }));

  return {
    activeCount: backendSummary?.activeCount ?? activeCount,
    queueState: backendSummary?.queueState ?? (riskCount > 0 ? "risk" : activeCount > 0 ? "active" : "clear"),
    quietCount: backendSummary?.quietCount ?? quietCount,
    riskCount: backendSummary?.riskCount ?? riskCount,
    reviewedRiskCount: backendSummary?.reviewedRiskCount ?? reviewedRiskCount,
    topItems,
    totalResidents: backendSummary?.totalResidents ?? ledger.length,
    unreviewedRiskCount: backendSummary?.unreviewedRiskCount ?? unreviewedRiskCount
  };
}

export function townResidentDossierQueueSignal(summary: TownResidentDossierQueueSummary): TownDecisionSignal {
  const top = summary.topItems[0];
  return {
    label: "Resident dossier queue",
    tone: summary.queueState === "risk" ? "warn" : summary.queueState === "active" ? "neutral" : "good",
    value: summary.queueState === "clear"
      ? `clear:${summary.totalResidents} quiet`
      : `${summary.queueState}:${summary.riskCount} risk / ${summary.unreviewedRiskCount} unreviewed / ${summary.reviewedRiskCount} reviewed / ${summary.activeCount} active / next ${top?.label ?? "pending"}`
  };
}

function compareDossierQueueItems(left: TownResidentDossierSummary, right: TownResidentDossierSummary): number {
  return stateRank(right.state) - stateRank(left.state)
    || right.unreviewedRiskCount - left.unreviewedRiskCount
    || right.identityRiskCount - left.identityRiskCount
    || right.activityCount - left.activityCount
    || (right.lastTick ?? -1) - (left.lastTick ?? -1)
    || left.label.localeCompare(right.label);
}

function stateRank(state: TownResidentDossierSummary["state"]): number {
  if (state === "risk") return 3;
  if (state === "active") return 2;
  return 1;
}

function dossierReason(dossier: TownResidentDossierSummary): string {
  if (dossier.unreviewedRiskCount > 0 && dossier.reviewedRiskCount > 0) return "identity risk partially reviewed";
  if (dossier.unreviewedRiskCount > 0) return "identity risk unreviewed";
  if (dossier.reviewedRiskCount > 0) return "identity risk reviewed";
  if (dossier.state === "risk") return "critical dossier";
  if (dossier.activityCount > 0) return "recent activity";
  return "quiet";
}
