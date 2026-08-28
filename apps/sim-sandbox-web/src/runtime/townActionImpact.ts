import type { TownActionImpact, TownResidentHouseholdImpactTrace, TownResidentImpactTrace, TownResidentLifecycleEvent, TownSimulationSnapshot } from "./townSimulationTypes";
import { summarizeTownResidentLifecycleEvents } from "./townResidentLifecycleEvents";

export interface TownActionImpactOptions {
  readonly backendResidentCareEffectiveness?: TownActionImpact["residentCareEffectiveness"];
  readonly dossierReviewResidentIds?: readonly string[];
}

export function summarizeTownActionImpact(
  before: TownSimulationSnapshot,
  after: TownSimulationSnapshot,
  actionTitle: string,
  options: TownActionImpactOptions = {}
): TownActionImpact {
  const stressDelta = round(totalStress(after) - totalStress(before));
  const residentStressDelta = round(totalResidentStress(after) - totalResidentStress(before));
  const residentServiceNeedDelta = round(totalResidentServiceNeed(after) - totalResidentServiceNeed(before));
  const householdStressDelta = round(totalHouseholdStress(after) - totalHouseholdStress(before));
  const householdCareNeedDelta = round(totalHouseholdCareNeed(after) - totalHouseholdCareNeed(before));
  const householdResourceNeedDelta = round(totalHouseholdResourceNeed(after) - totalHouseholdResourceNeed(before));
  const householdBudgetPressureDelta = round(totalHouseholdBudgetPressure(after) - totalHouseholdBudgetPressure(before));
  const householdIncomeStabilityDelta = round(totalHouseholdIncomeStability(after) - totalHouseholdIncomeStability(before));
  const resourceDelta = round(totalResources(after) - totalResources(before));
  const strainedDistrictDelta = strainedDistricts(after) - strainedDistricts(before);
  const strainedResidentDelta = strainedResidents(after) - strainedResidents(before);
  const strainedHouseholdDelta = strainedHouseholds(after) - strainedHouseholds(before);
  return {
    actionTitle,
    householdBudgetPressureDelta,
    householdCareNeedDelta,
    householdImpactTraces: householdImpactTraces(before, after),
    householdIncomeStabilityDelta,
    householdResourceNeedDelta,
    householdStressDelta,
    id: `${after.id}-${after.tick}-${actionTitle}`,
    residentCareEffectiveness: options.backendResidentCareEffectiveness,
    residentLifecycleEvents: residentLifecycleEvents(before, after, actionTitle, options),
    residentImpactTraces: residentImpactTraces(before, after),
    residentServiceNeedDelta,
    residentStressDelta,
    resourceDelta,
    stressDelta,
    strainedHouseholdDelta,
    strainedResidentDelta,
    strainedDistrictDelta,
    tickFrom: before.tick,
    tickTo: after.tick,
    verdict: actionVerdict(stressDelta, residentStressDelta, householdStressDelta, resourceDelta, strainedDistrictDelta, strainedResidentDelta, strainedHouseholdDelta)
  };
}

function residentLifecycleEvents(
  before: TownSimulationSnapshot,
  after: TownSimulationSnapshot,
  actionTitle: string,
  options: TownActionImpactOptions
): readonly TownResidentLifecycleEvent[] {
  const observedEvents = summarizeTownResidentLifecycleEvents(after, before).events;
  if (!options.dossierReviewResidentIds?.length) return observedEvents;
  const residentsById = new Map(after.residentSamples.map((resident) => [resident.id, resident]));
  const reviewEvents = options.dossierReviewResidentIds
    .map((residentId) => residentsById.get(residentId))
    .filter((resident): resident is NonNullable<typeof resident> => Boolean(resident))
    .map((resident): TownResidentLifecycleEvent => ({
      detail: `${actionTitle} reviewed resident dossier`,
      id: `${after.tick}:${resident.id}:dossier_reviewed`,
      residentId: resident.id,
      residentLabel: resident.name,
      severity: "info",
      tick: after.tick,
      type: "dossier_reviewed"
    }));
  return [...reviewEvents, ...observedEvents].slice(0, 10);
}

function householdImpactTraces(
  before: TownSimulationSnapshot,
  after: TownSimulationSnapshot
): readonly TownResidentHouseholdImpactTrace[] {
  const beforeById = new Map((before.residentHouseholds ?? []).map((household) => [household.id, household]));
  return (after.residentHouseholds ?? [])
    .map((household): TownResidentHouseholdImpactTrace | undefined => {
      const previous = beforeById.get(household.id);
      if (!previous) return undefined;
      const stressDelta = round(household.stress - previous.stress);
      const careNeedDelta = round(household.careNeed - previous.careNeed);
      const resourceNeedDelta = round(household.resourceNeed - previous.resourceNeed);
      const budgetPressureDelta = round(household.budgetPressure - previous.budgetPressure);
      const incomeStabilityDelta = round(household.incomeStability - previous.incomeStability);
      if (Math.abs(stressDelta) < 0.001 && Math.abs(careNeedDelta) < 0.001 && Math.abs(resourceNeedDelta) < 0.001 && Math.abs(budgetPressureDelta) < 0.001 && Math.abs(incomeStabilityDelta) < 0.001) return undefined;
      return {
        id: household.id,
        name: household.name,
        budgetPressureDelta,
        careNeedDelta,
        incomeStabilityDelta,
        resourceNeedDelta,
        stressDelta
      };
    })
    .filter((trace): trace is TownResidentHouseholdImpactTrace => Boolean(trace))
    .sort((left, right) => householdImpactMagnitude(right) - householdImpactMagnitude(left))
    .slice(0, 3);
}

function residentImpactTraces(
  before: TownSimulationSnapshot,
  after: TownSimulationSnapshot
): readonly TownResidentImpactTrace[] {
  const beforeById = new Map(before.residentSamples.map((resident) => [resident.id, resident]));
  return after.residentSamples
    .map((resident): TownResidentImpactTrace | undefined => {
      const previous = beforeById.get(resident.id);
      if (!previous) return undefined;
      const stressDelta = round(resident.stress - previous.stress);
      const serviceNeedDelta = round(resident.serviceNeed - previous.serviceNeed);
      if (Math.abs(stressDelta) < 0.001 && Math.abs(serviceNeedDelta) < 0.001) return undefined;
      return {
        id: resident.id,
        kind: resident.kind,
        name: resident.name,
        ontologyTypeId: resident.ontologyTypeId,
        routinePhase: resident.routinePhase,
        serviceNeedDelta,
        stressDelta
      };
    })
    .filter((trace): trace is TownResidentImpactTrace => Boolean(trace))
    .sort((left, right) => impactMagnitude(right) - impactMagnitude(left))
    .slice(0, 3);
}

function impactMagnitude(trace: TownResidentImpactTrace): number {
  return Math.abs(trace.stressDelta) + Math.abs(trace.serviceNeedDelta);
}

function householdImpactMagnitude(trace: TownResidentHouseholdImpactTrace): number {
  return Math.abs(trace.stressDelta) + Math.abs(trace.careNeedDelta) + Math.abs(trace.resourceNeedDelta) + Math.abs(trace.budgetPressureDelta ?? 0) + Math.abs(trace.incomeStabilityDelta ?? 0);
}

function actionVerdict(
  stressDelta: number,
  residentStressDelta: number,
  householdStressDelta: number,
  resourceDelta: number,
  strainedDistrictDelta: number,
  strainedResidentDelta: number,
  strainedHouseholdDelta: number
): TownActionImpact["verdict"] {
  const stressImproved = stressDelta < -0.001 || residentStressDelta < -0.001 || householdStressDelta < -0.001 || strainedDistrictDelta < 0 || strainedResidentDelta < 0 || strainedHouseholdDelta < 0;
  const resourcesImproved = resourceDelta > 0.001;
  const stressWorse = stressDelta > 0.001 || residentStressDelta > 0.001 || householdStressDelta > 0.001 || strainedDistrictDelta > 0 || strainedResidentDelta > 0 || strainedHouseholdDelta > 0;
  const resourcesWorse = resourceDelta < -0.001;
  if ((stressImproved || resourcesImproved) && !stressWorse) return "improved";
  if (stressWorse && resourcesWorse) return "worse";
  if (stressImproved || resourcesImproved || stressWorse || resourcesWorse) return "mixed";
  return "neutral";
}

function totalStress(snapshot: TownSimulationSnapshot): number {
  return snapshot.districts.reduce((sum, district) => sum + district.stress, 0);
}

function totalResidentStress(snapshot: TownSimulationSnapshot): number {
  return snapshot.residentSamples.reduce((sum, resident) => sum + resident.stress, 0);
}

function totalResidentServiceNeed(snapshot: TownSimulationSnapshot): number {
  return snapshot.residentSamples.reduce((sum, resident) => sum + resident.serviceNeed, 0);
}

function totalHouseholdStress(snapshot: TownSimulationSnapshot): number {
  return (snapshot.residentHouseholds ?? []).reduce((sum, household) => sum + household.stress, 0);
}

function totalHouseholdCareNeed(snapshot: TownSimulationSnapshot): number {
  return (snapshot.residentHouseholds ?? []).reduce((sum, household) => sum + household.careNeed, 0);
}

function totalHouseholdResourceNeed(snapshot: TownSimulationSnapshot): number {
  return (snapshot.residentHouseholds ?? []).reduce((sum, household) => sum + household.resourceNeed, 0);
}

function totalHouseholdBudgetPressure(snapshot: TownSimulationSnapshot): number {
  return (snapshot.residentHouseholds ?? []).reduce((sum, household) => sum + household.budgetPressure, 0);
}

function totalHouseholdIncomeStability(snapshot: TownSimulationSnapshot): number {
  return (snapshot.residentHouseholds ?? []).reduce((sum, household) => sum + household.incomeStability, 0);
}

function totalResources(snapshot: TownSimulationSnapshot): number {
  return snapshot.resources.reduce((sum, resource) => sum + resource.current, 0);
}

function strainedDistricts(snapshot: TownSimulationSnapshot): number {
  return snapshot.districts.filter((district) => district.stress > 0.55).length;
}

function strainedResidents(snapshot: TownSimulationSnapshot): number {
  return snapshot.residentSamples.filter((resident) => resident.stress > 0.66 || resident.serviceNeed > 0.72).length;
}

function strainedHouseholds(snapshot: TownSimulationSnapshot): number {
  return (snapshot.residentHouseholds ?? []).filter((household) => household.stress > 0.55 || household.careNeed > 0.55 || household.resourceNeed > 0.55 || household.budgetPressure > 0.55).length;
}

function round(value: number): number {
  return Math.round(value * 1000) / 1000;
}
