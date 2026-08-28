import type { TownDecisionSignal, TownResidentHousehold, TownResidentHouseholdPressureBackendSummary, TownResidentSample, TownSimulationSnapshot } from "./townSimulationTypes";

export interface TownResidentHouseholdPressureItem {
  readonly id: string;
  readonly label: string;
  readonly memberCount: number;
  readonly pressureScore: number;
  readonly reason: string;
  readonly residentIds: readonly string[];
  readonly status: "stable" | "watch" | "critical";
}

export interface TownResidentHouseholdPressureSummary {
  readonly criticalCount: number;
  readonly householdCount: number;
  readonly queueState: "clear" | "watch" | "critical";
  readonly topItems: readonly TownResidentHouseholdPressureItem[];
  readonly watchCount: number;
}

export function summarizeTownResidentHouseholdPressure(
  snapshot: Pick<TownSimulationSnapshot, "residentHouseholds" | "residentSamples">,
  backendSummary?: TownResidentHouseholdPressureBackendSummary,
  limit = 3
): TownResidentHouseholdPressureSummary {
  const residentsById = new Map(snapshot.residentSamples.map((resident) => [resident.id, resident]));
  const items = (snapshot.residentHouseholds ?? [])
    .map((household) => householdPressureItem(household, residentsById))
    .sort((left, right) => right.pressureScore - left.pressureScore);
  const criticalCount = items.filter((item) => item.status === "critical").length;
  const watchCount = items.filter((item) => item.status === "watch").length;

  return {
    criticalCount: backendSummary?.criticalCount ?? criticalCount,
    householdCount: backendSummary?.householdCount ?? items.length,
    queueState: backendSummary?.queueState ?? (criticalCount > 0 ? "critical" : watchCount > 0 ? "watch" : "clear"),
    topItems: items.filter((item) => item.status !== "stable").slice(0, limit),
    watchCount: backendSummary?.watchCount ?? watchCount
  };
}

export function townResidentHouseholdPressureSignal(summary: TownResidentHouseholdPressureSummary): TownDecisionSignal {
  const top = summary.topItems[0];
  return {
    label: "Households",
    tone: summary.queueState === "clear" ? "good" : "warn",
    value: summary.queueState === "clear"
      ? `clear:${summary.householdCount} tracked`
      : `${summary.queueState}:${summary.criticalCount} critical / ${summary.watchCount} watch / next ${top?.label ?? "pending"}`
  };
}

function householdPressureItem(
  household: TownResidentHousehold,
  residentsById: ReadonlyMap<string, TownResidentSample>
): TownResidentHouseholdPressureItem {
  const members = household.residentIds.map((id) => residentsById.get(id)).filter((resident): resident is TownResidentSample => Boolean(resident));
  const memberStress = average(members.map((resident) => resident.stress));
  const memberNeed = average(members.map((resident) => resident.serviceNeed));
  const incomePressure = 1 - household.incomeStability;
  const pressureScore = clamp01(
    household.stress * 0.28
    + household.careNeed * 0.22
    + household.resourceNeed * 0.18
    + household.budgetPressure * 0.14
    + memberStress * 0.14
    + memberNeed * 0.08
    + incomePressure * 0.04
  );

  return {
    id: household.id,
    label: household.name,
    memberCount: members.length,
    pressureScore,
    reason: householdReason(household, memberStress, memberNeed),
    residentIds: household.residentIds,
    status: householdStatus(household, pressureScore)
  };
}

function householdStatus(
  household: TownResidentHousehold,
  pressureScore: number
): TownResidentHouseholdPressureItem["status"] {
  if (pressureScore >= 0.7 || household.budgetPressure >= 0.9) return "critical";
  if (pressureScore >= 0.52 || household.budgetPressure >= 0.55 || household.careNeed >= 0.55 || household.resourceNeed >= 0.55 || household.stress >= 0.55) return "watch";
  return "stable";
}

function householdReason(household: TownResidentHousehold, memberStress: number, memberNeed: number): string {
  const pressures = [
    household.stress >= 0.6 ? "household stress" : undefined,
    household.budgetPressure >= 0.6 ? "budget pressure" : undefined,
    household.careNeed >= 0.6 ? "care need" : undefined,
    household.resourceNeed >= 0.6 ? "resource need" : undefined,
    memberStress >= 0.62 ? "member stress" : undefined,
    memberNeed >= 0.62 ? "member need" : undefined
  ].filter((value): value is string => Boolean(value));
  return pressures[0] ?? "stable";
}

function average(values: readonly number[]): number {
  return values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : 0;
}

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}
