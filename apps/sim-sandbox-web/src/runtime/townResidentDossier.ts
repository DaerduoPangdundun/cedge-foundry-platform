import type { TownDecisionSignal } from "./townSimulationTypes";
import type { TownResidentLedgerEntry, TownResidentLedgerLifecycleEvent } from "./townResidentLedger";

export interface TownResidentDossierSummary {
  readonly activityCount: number;
  readonly headline: string;
  readonly identityRiskCount: number;
  readonly impactCount: number;
  readonly label: string;
  readonly lastTick?: number;
  readonly lifecycleEventCount: number;
  readonly recentEvents: readonly TownResidentLedgerLifecycleEvent[];
  readonly reviewedRiskCount: number;
  readonly reviewState: "none" | "partial" | "reviewed";
  readonly state: "quiet" | "active" | "risk";
  readonly status: TownResidentLedgerEntry["status"];
  readonly unreviewedRiskCount: number;
}

export function summarizeTownResidentDossier(entry: TownResidentLedgerEntry): TownResidentDossierSummary {
  const identityRiskEvents = entry.recentLifecycleEvents.filter((event) => event.severity === "risk" || event.type === "identity_drift");
  const reviewedRiskCount = reviewedIdentityRiskCount(identityRiskEvents, entry.recentLifecycleEvents);
  const unreviewedRiskCount = Math.max(0, identityRiskEvents.length - reviewedRiskCount);
  const lastTick = latestDefinedTick(entry.lastImpactTick, entry.lastLifecycleTick);
  const state = dossierState(entry, identityRiskEvents.length);
  return {
    activityCount: entry.impactCount + entry.recentLifecycleEvents.length,
    headline: dossierHeadline(entry, state, identityRiskEvents.length, reviewedRiskCount, unreviewedRiskCount),
    identityRiskCount: identityRiskEvents.length,
    impactCount: entry.impactCount,
    label: entry.resident.name,
    lastTick,
    lifecycleEventCount: entry.recentLifecycleEvents.length,
    recentEvents: entry.recentLifecycleEvents,
    reviewedRiskCount,
    reviewState: dossierReviewState(identityRiskEvents.length, reviewedRiskCount),
    state,
    status: entry.status,
    unreviewedRiskCount
  };
}

export function townResidentDossierSignal(summary: TownResidentDossierSummary): TownDecisionSignal {
  return {
    label: "Resident dossier",
    tone: summary.state === "risk" ? "warn" : summary.state === "active" ? "neutral" : "good",
    value: `${summary.state}:${summary.activityCount} activity / ${summary.identityRiskCount} identity risk / ${summary.unreviewedRiskCount} unreviewed / ${summary.reviewedRiskCount} reviewed / ${summary.status}`
  };
}

function dossierState(entry: TownResidentLedgerEntry, identityRiskCount: number): TownResidentDossierSummary["state"] {
  if (identityRiskCount > 0 || entry.status === "critical") return "risk";
  if (entry.status === "watch" || entry.impactCount > 0 || entry.recentLifecycleEvents.length > 0) return "active";
  return "quiet";
}

function dossierHeadline(
  entry: TownResidentLedgerEntry,
  state: TownResidentDossierSummary["state"],
  identityRiskCount: number,
  reviewedRiskCount: number,
  unreviewedRiskCount: number
): string {
  if (identityRiskCount > 0 && unreviewedRiskCount > 0 && reviewedRiskCount > 0) return `${entry.resident.name} has partially reviewed identity-risk evidence.`;
  if (unreviewedRiskCount > 0) return `${entry.resident.name} has unreviewed identity-risk evidence.`;
  if (reviewedRiskCount > 0) return `${entry.resident.name} has reviewed identity-risk evidence.`;
  if (entry.status === "critical") return `${entry.resident.name} needs immediate attention.`;
  if (state === "active") return `${entry.resident.name} has recent simulated activity.`;
  return `${entry.resident.name} is stable with no recent history pressure.`;
}

function dossierReviewState(identityRiskCount: number, reviewedRiskCount: number): TownResidentDossierSummary["reviewState"] {
  if (identityRiskCount <= 0 || reviewedRiskCount <= 0) return "none";
  if (reviewedRiskCount >= identityRiskCount) return "reviewed";
  return "partial";
}

function reviewedIdentityRiskCount(
  identityRiskEvents: readonly TownResidentLedgerLifecycleEvent[],
  events: readonly TownResidentLedgerLifecycleEvent[]
): number {
  return identityRiskEvents.filter((risk) => (
    events.some((event) => event.type === "dossier_reviewed" && event.tick >= risk.tick)
  )).length;
}

function latestDefinedTick(left: number | undefined, right: number | undefined): number | undefined {
  if (left === undefined) return right;
  if (right === undefined) return left;
  return Math.max(left, right);
}
