import type { TownDecisionSignal, TownResidentHousehold, TownResidentOntologyReadinessBackendSummary, TownResidentSample, TownSimulationSnapshot } from "./townSimulationTypes";

export interface TownResidentOntologyReadinessSummary {
  readonly districtLinkedCount: number;
  readonly householdLinkedCount: number;
  readonly missingCount: number;
  readonly missingSamples: readonly TownResidentOntologyMissingSample[];
  readonly ontologyLinkedCount: number;
  readonly state: "ready" | "watch" | "blocking";
  readonly totalResidents: number;
  readonly traitReadyCount: number;
  readonly uniqueOntologyTypeCount: number;
}

export interface TownResidentOntologyMissingSample {
  readonly id: string;
  readonly label: string;
  readonly missing: readonly string[];
}

export function summarizeTownResidentOntologyReadiness(
  snapshot: Pick<TownSimulationSnapshot, "districts" | "facilities" | "residentCohorts" | "residentHouseholds" | "residentSamples">,
  backendSummary?: TownResidentOntologyReadinessBackendSummary
): TownResidentOntologyReadinessSummary {
  const locationIds = new Set([
    ...snapshot.districts.map((district) => district.id),
    ...snapshot.facilities.map((facility) => facility.id)
  ]);
  const cohortIds = new Set(snapshot.residentCohorts.map((cohort) => cohort.id));
  const householdIds = new Set((snapshot.residentHouseholds ?? []).map((household) => household.id));
  const ontologyTypes = new Set<string>();
  let districtLinkedCount = 0;
  let householdLinkedCount = 0;
  let ontologyLinkedCount = 0;
  let traitReadyCount = 0;
  const missingSamples: TownResidentOntologyMissingSample[] = [];

  for (const resident of snapshot.residentSamples) {
    const missing = missingResidentReadinessFields(resident, { cohortIds, householdIds, locationIds });
    if (resident.ontologyTypeId) {
      ontologyLinkedCount += 1;
      ontologyTypes.add(resident.ontologyTypeId);
    }
    if (resident.householdId && householdIds.has(resident.householdId)) householdLinkedCount += 1;
    if (hasResidentLocationLinks(resident, locationIds)) districtLinkedCount += 1;
    if (hasResidentTraits(resident)) traitReadyCount += 1;
    if (missing.length) {
      missingSamples.push({
        id: resident.id,
        label: resident.name,
        missing
      });
    }
  }

  return {
    districtLinkedCount: backendSummary?.districtLinkedCount ?? districtLinkedCount,
    householdLinkedCount: backendSummary?.householdLinkedCount ?? householdLinkedCount,
    missingCount: backendSummary?.missingCount ?? missingSamples.length,
    missingSamples: missingSamples.slice(0, 5),
    ontologyLinkedCount: backendSummary?.ontologyLinkedCount ?? ontologyLinkedCount,
    state: backendSummary?.state ?? readinessState(snapshot.residentSamples.length, missingSamples.length, ontologyTypes.size),
    totalResidents: backendSummary?.totalResidents ?? snapshot.residentSamples.length,
    traitReadyCount: backendSummary?.traitReadyCount ?? traitReadyCount,
    uniqueOntologyTypeCount: backendSummary?.uniqueOntologyTypeCount ?? ontologyTypes.size
  };
}

export function townResidentOntologyReadinessSignal(summary: TownResidentOntologyReadinessSummary): TownDecisionSignal {
  return {
    label: "Resident ontology",
    tone: summary.state === "ready" ? "good" : summary.state === "watch" ? "neutral" : "warn",
    value: `${summary.state}:${summary.ontologyLinkedCount}/${summary.totalResidents} typed / ${summary.householdLinkedCount} households / ${summary.uniqueOntologyTypeCount} types`
  };
}

function missingResidentReadinessFields(
  resident: TownResidentSample,
  lookup: {
    readonly cohortIds: ReadonlySet<string>;
    readonly householdIds: ReadonlySet<string>;
    readonly locationIds: ReadonlySet<string>;
  }
): readonly string[] {
  const missing: string[] = [];
  if (!resident.id) missing.push("id");
  if (!resident.ontologyTypeId) missing.push("ontologyTypeId");
  if (!lookup.cohortIds.has(resident.cohortId)) missing.push("cohort");
  if (!resident.householdId || !lookup.householdIds.has(resident.householdId)) missing.push("household");
  if (!hasResidentLocationLinks(resident, lookup.locationIds)) missing.push("location links");
  if (!hasResidentTraits(resident)) missing.push("traits");
  return missing;
}

function hasResidentLocationLinks(resident: TownResidentSample, locationIds: ReadonlySet<string>): boolean {
  return locationIds.has(resident.homeDistrictId)
    && locationIds.has(resident.currentDistrictId)
    && (!resident.workDistrictId || locationIds.has(resident.workDistrictId));
}

function hasResidentTraits(resident: TownResidentSample): boolean {
  return Boolean(
    resident.traits
      && resident.traits.behaviorSeed
      && resident.traits.tags.length
      && resident.traits.carePriority > 0
      && resident.traits.serviceDemandWeight > 0
      && resident.traits.stressSensitivity > 0
  );
}

function readinessState(totalResidents: number, missingCount: number, uniqueOntologyTypeCount: number): TownResidentOntologyReadinessSummary["state"] {
  if (totalResidents <= 0 || missingCount > Math.max(2, totalResidents * 0.25)) return "blocking";
  if (missingCount > 0 || uniqueOntologyTypeCount <= 1) return "watch";
  return "ready";
}
