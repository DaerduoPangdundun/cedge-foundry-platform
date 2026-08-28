import type { TownDecisionSignal, TownResidentHousehold, TownResidentStateViewBackendSummary } from "./townSimulationTypes";
import { summarizeTownResidentDossier, type TownResidentDossierSummary } from "./townResidentDossier";
import type { TownResidentLedgerEntry } from "./townResidentLedger";

export interface TownResidentStateView {
  readonly attentionState: "stable" | "watch" | "risk";
  readonly behaviorConfidence?: number;
  readonly behaviorCoverage?: "covered" | "open";
  readonly behaviorIntent?: "commute" | "recover" | "review_identity" | "seek_care" | "stabilize_household" | "work";
  readonly behaviorPriority?: "low" | "medium" | "high";
  readonly carePriority?: number;
  readonly currentDistrictId: string;
  readonly dossierState: TownResidentDossierSummary["state"];
  readonly health: number;
  readonly homeDistrictId: string;
  readonly householdBudgetPressure?: number;
  readonly householdCareNeed?: number;
  readonly householdId?: string;
  readonly householdLinked: boolean;
  readonly id: string;
  readonly identityReadiness: "linked" | "partial" | "unlinked";
  readonly identityRiskCount: number;
  readonly kind: TownResidentLedgerEntry["resident"]["kind"];
  readonly label: string;
  readonly lastActivityTick?: number;
  readonly mobility: number;
  readonly ontologyLinked: boolean;
  readonly ontologyTypeId?: string;
  readonly pressureScore: number;
  readonly resourcePriority?: string;
  readonly reviewState: TownResidentDossierSummary["reviewState"];
  readonly routinePhase: TownResidentLedgerEntry["resident"]["routinePhase"];
  readonly serviceNeed: number;
  readonly status: TownResidentLedgerEntry["status"];
  readonly stress: number;
  readonly tags: readonly string[];
  readonly traitSeed?: number;
  readonly traitsLinked: boolean;
  readonly traitSignature: string;
  readonly unreviewedRiskCount: number;
  readonly workDistrictId?: string;
}

export interface TownResidentStateViewSummary {
  readonly attentionState: "stable" | "watch" | "risk";
  readonly linkedIdentityCount: number;
  readonly partialIdentityCount: number;
  readonly riskCount: number;
  readonly topViews: readonly TownResidentStateView[];
  readonly totalResidents: number;
  readonly unlinkedIdentityCount: number;
  readonly unreviewedRiskCount: number;
  readonly watchCount: number;
}

export function buildTownResidentStateViews(
  ledger: readonly TownResidentLedgerEntry[],
  households: readonly TownResidentHousehold[] = []
): readonly TownResidentStateView[] {
  const householdsById = new Map(households.map((household) => [household.id, household]));
  return ledger.map((entry) => buildTownResidentStateView(entry, householdsById));
}

export function summarizeTownResidentStateViews(
  views: readonly TownResidentStateView[],
  backendSummary?: TownResidentStateViewBackendSummary,
  limit = 4
): TownResidentStateViewSummary {
  const riskCount = views.filter((view) => view.attentionState === "risk").length;
  const watchCount = views.filter((view) => view.attentionState === "watch").length;
  const linkedIdentityCount = views.filter((view) => view.identityReadiness === "linked").length;
  const partialIdentityCount = views.filter((view) => view.identityReadiness === "partial").length;
  const unlinkedIdentityCount = views.filter((view) => view.identityReadiness === "unlinked").length;
  const unreviewedRiskCount = views.reduce((sum, view) => sum + view.unreviewedRiskCount, 0);
  const topViews = views
    .slice()
    .sort(compareResidentStateViews)
    .slice(0, limit);
  if (backendSummary) {
    return {
      ...backendSummary,
      topViews
    };
  }

  return {
    attentionState: riskCount > 0 ? "risk" : watchCount > 0 || partialIdentityCount > 0 || unlinkedIdentityCount > 0 ? "watch" : "stable",
    linkedIdentityCount,
    partialIdentityCount,
    riskCount,
    topViews,
    totalResidents: views.length,
    unlinkedIdentityCount,
    unreviewedRiskCount,
    watchCount
  };
}

export function townResidentStateViewSignal(summary: TownResidentStateViewSummary): TownDecisionSignal {
  return {
    label: "Resident state views",
    tone: summary.attentionState === "risk" ? "warn" : summary.attentionState === "watch" ? "neutral" : "good",
    value: `${summary.attentionState}:${summary.linkedIdentityCount}/${summary.totalResidents} linked / ${summary.unreviewedRiskCount} unreviewed risk / ${summary.watchCount} watch`
  };
}

function buildTownResidentStateView(
  entry: TownResidentLedgerEntry,
  householdsById: ReadonlyMap<string, TownResidentHousehold>
): TownResidentStateView {
  const resident = entry.resident;
  const dossier = summarizeTownResidentDossier(entry);
  const household = resident.householdId ? householdsById.get(resident.householdId) : undefined;
  const ontologyLinked = Boolean(resident.ontologyTypeId);
  const householdLinked = Boolean(resident.householdId && household);
  const traitsLinked = Boolean(resident.traits);
  const unreviewedRiskCount = Math.max(dossier.unreviewedRiskCount, Math.round(resident.unreviewedIdentityRisk ?? 0));

  return {
    attentionState: residentAttentionState(entry, dossier, unreviewedRiskCount),
    behaviorConfidence: resident.behaviorConfidence,
    behaviorCoverage: resident.behaviorCoverage,
    behaviorIntent: resident.behaviorIntent,
    behaviorPriority: resident.behaviorPriority,
    carePriority: resident.traits?.carePriority,
    currentDistrictId: resident.currentDistrictId,
    dossierState: dossier.state,
    health: resident.health,
    homeDistrictId: resident.homeDistrictId,
    householdBudgetPressure: household?.budgetPressure,
    householdCareNeed: household?.careNeed,
    householdId: resident.householdId,
    householdLinked,
    id: resident.id,
    identityReadiness: resident.identityReadiness ?? residentIdentityReadiness(ontologyLinked, householdLinked, traitsLinked),
    identityRiskCount: dossier.identityRiskCount,
    kind: resident.kind,
    label: resident.name,
    lastActivityTick: latestDefinedTick(entry.lastImpactTick, entry.lastLifecycleTick),
    mobility: resident.mobility,
    ontologyLinked,
    ontologyTypeId: resident.ontologyTypeId,
    pressureScore: entry.pressureScore,
    resourcePriority: resident.traits?.resourcePriority,
    reviewState: dossier.reviewState,
    routinePhase: resident.routinePhase,
    serviceNeed: resident.serviceNeed,
    status: entry.status,
    stress: resident.stress,
    tags: resident.traits?.tags ?? [],
    traitSeed: resident.traits?.behaviorSeed,
    traitsLinked,
    traitSignature: resident.traits ? `${resident.traits.resourcePriority}:${resident.traits.behaviorSeed}:${resident.traits.tags.join("+")}` : "traits pending",
    unreviewedRiskCount,
    workDistrictId: resident.workDistrictId
  };
}

function residentAttentionState(
  entry: TownResidentLedgerEntry,
  dossier: TownResidentDossierSummary,
  unreviewedRiskCount: number
): TownResidentStateView["attentionState"] {
  if (unreviewedRiskCount > 0 || dossier.state === "risk" || entry.status === "critical") return "risk";
  if (dossier.state === "active" || entry.status === "watch") return "watch";
  return "stable";
}

function residentIdentityReadiness(
  ontologyLinked: boolean,
  householdLinked: boolean,
  traitsLinked: boolean
): TownResidentStateView["identityReadiness"] {
  const linkedCount = [ontologyLinked, householdLinked, traitsLinked].filter(Boolean).length;
  if (linkedCount === 3) return "linked";
  if (linkedCount > 0) return "partial";
  return "unlinked";
}

function compareResidentStateViews(left: TownResidentStateView, right: TownResidentStateView): number {
  return attentionRank(right.attentionState) - attentionRank(left.attentionState)
    || right.unreviewedRiskCount - left.unreviewedRiskCount
    || readinessRank(left.identityReadiness) - readinessRank(right.identityReadiness)
    || right.pressureScore - left.pressureScore
    || left.label.localeCompare(right.label);
}

function attentionRank(state: TownResidentStateView["attentionState"]): number {
  if (state === "risk") return 3;
  if (state === "watch") return 2;
  return 1;
}

function readinessRank(state: TownResidentStateView["identityReadiness"]): number {
  if (state === "unlinked") return 3;
  if (state === "partial") return 2;
  return 1;
}

function latestDefinedTick(left: number | undefined, right: number | undefined): number | undefined {
  if (left === undefined) return right;
  if (right === undefined) return left;
  return Math.max(left, right);
}
