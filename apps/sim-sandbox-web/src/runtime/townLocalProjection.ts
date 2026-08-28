import type { SimulationTickAdvanceRequest } from "#shared/simulation";

import type { ResourceKind, ResourceMeter, TownDistrict, TownFacility, TownResidentCohort, TownResidentCohortKind, TownResidentHousehold, TownResidentSample, TownSimulationSnapshot } from "./townSimulationTypes";
import { projectTownFacilityLoads } from "./townFacilityLoad";
import { constrainTownFacilityLoadsByResources } from "./townFacilityResourceConstraint";
import { summarizeTownResidentOccupancy } from "./townResidentOccupancy";
import { buildTownResidentSimulationProfile } from "./townResidentProfile";
import { advanceTownResidentSchedule } from "./townResidentSchedule";
import { projectTownResourcesFromFacilityLoad } from "./townResourceDemand";

export function projectTownLocalTick(
  snapshot: TownSimulationSnapshot,
  request: SimulationTickAdvanceRequest = {}
): TownSimulationSnapshot {
  const intents = request.intents ?? [];
  const targetIds = targetIdsFromRequest(request);
  const simulatedHour = (snapshot.simulatedHour + 0.25) % 24;
  const inventoryAdjustedResources = intents.reduce((current, intent) => {
    if (intent.actionTypeId !== "town.policy.adjust_inventory") return current;
    const resourceId = typeof intent.parameters?.resourceId === "string" ? intent.parameters.resourceId : undefined;
    const amount = typeof intent.parameters?.amount === "number" ? intent.parameters.amount : 0;
    return current.map((resource) => (
      resource.kind === resourceId
        ? { ...resource, current: round(clamp(resource.current + amount, 0, resource.capacity)) }
        : resource
    ));
  }, snapshot.resources.map((resource) => ({ ...resource })));

  const policyAdjustedResources = applyPolicyResourceCosts(inventoryAdjustedResources, intents);
  const scheduledResidentSamples = snapshot.residentSamples.map((resident) => advanceTownResidentSchedule(resident, simulatedHour));
  const occupancyByDistrict = summarizeTownResidentOccupancy(scheduledResidentSamples);
  const districts = snapshot.districts.map((district) => projectDistrict(district, intents, targetIds, occupancyByDistrict.get(district.id)?.pressureDelta ?? 0));
  const demandedFacilities = projectTownFacilityLoads(snapshot.facilities, scheduledResidentSamples);
  const resources = projectTownResourcesFromFacilityLoad(policyAdjustedResources, demandedFacilities);
  const constrainedFacilities = constrainTownFacilityLoadsByResources(demandedFacilities, resources);
  const facilities = projectServiceFacilities(constrainedFacilities, intents, targetIds);
  const residentCohorts = snapshot.residentCohorts.map((cohort) => projectResidentCohort(cohort, intents, targetIds));
  const residentSamples = scheduledResidentSamples.map((resident) => projectResidentSample(resident, { districts, resources }, intents, targetIds));
  const residentHouseholds = projectResidentHouseholds(snapshot.residentHouseholds, residentSamples, resources, intents, targetIds);

  return {
    ...snapshot,
    tick: snapshot.tick + 1,
    simulatedHour,
    resources,
    districts,
    facilities,
    residentCohorts,
    residentHouseholds,
    residentSamples,
    source: {
      ...snapshot.source,
      authority: "client_projection",
      mode: "draft",
      label: "Draft projection",
      detail: intents.length ? `${intents.length} local intent${intents.length === 1 ? "" : "s"} applied` : "local tick projected"
    }
  };
}

function projectServiceFacilities(
  facilities: readonly TownFacility[],
  intents: NonNullable<SimulationTickAdvanceRequest["intents"]>,
  targetIds: ReadonlySet<string>
): readonly TownFacility[] {
  return facilities.map((facility) => {
    const boost = serviceCapacityBoostForFacility(facility, intents, targetIds);
    if (boost <= 0) return facility;

    const currentCapacity = Math.max(0, facility.serviceCapacity ?? 0);
    const serviceCapacity = Math.max(1, Math.ceil(currentCapacity + boost));
    const demandCount = Math.max(0, facility.serviceDemandCount ?? facility.serviceServedCount ?? 0);
    const serviceServedCount = Math.min(demandCount, serviceCapacity);
    const serviceWaitingCount = Math.max(0, demandCount - serviceServedCount);
    const serviceQueueState = serviceWaitingCount === 0 ? "clear" : serviceWaitingCount / serviceCapacity > 0.5 ? "critical" : "watch";

    return {
      ...facility,
      load: round3(clamp01(facility.load - Math.min(0.18, boost / Math.max(8, serviceCapacity) * 0.08))),
      serviceCapacity,
      serviceQueueState,
      serviceServedCount,
      serviceWaitingCount
    };
  });
}

function serviceCapacityBoostForFacility(
  facility: TownFacility,
  intents: NonNullable<SimulationTickAdvanceRequest["intents"]>,
  targetIds: ReadonlySet<string>
): number {
  if (!targetIds.has(facility.id)) return 0;
  return intents.reduce((sum, intent) => {
    if (intent.actionTypeId !== "town.policy.adjust_services") return sum;
    const facilityIds = stringArray(intent.parameters?.facilityIds);
    if (facilityIds.length && !facilityIds.includes(facility.id)) return sum;
    const multiplier = typeof intent.parameters?.outputMultiplier === "number" ? intent.parameters.outputMultiplier : 1;
    const baseCapacity = Math.max(1, facility.serviceCapacity ?? 1);
    return sum + Math.max(0, multiplier - 1) * baseCapacity;
  }, 0);
}

function applyPolicyResourceCosts(
  resources: readonly ResourceMeter[],
  intents: NonNullable<SimulationTickAdvanceRequest["intents"]>
): readonly ResourceMeter[] {
  const budgetCost = intents.reduce((sum, intent) => {
    if (intent.actionTypeId !== "town.policy.household_income_support") return sum;
    const householdCount = Array.isArray(intent.parameters?.householdIds) ? intent.parameters.householdIds.length : 1;
    const multiplier = typeof intent.parameters?.supportMultiplier === "number" ? intent.parameters.supportMultiplier : 1.15;
    return sum + householdCount * 6 * multiplier;
  }, 0);
  if (budgetCost <= 0) return resources;
  return resources.map((resource) => (
    resource.kind === "budget"
      ? { ...resource, current: round(clamp(resource.current - budgetCost, 0, resource.capacity)) }
      : resource
  ));
}

function projectResidentHouseholds(
  households: readonly TownResidentHousehold[] | undefined,
  residents: readonly TownResidentSample[],
  resources: readonly ResourceMeter[],
  intents: NonNullable<SimulationTickAdvanceRequest["intents"]>,
  targetIds: ReadonlySet<string>
): readonly TownResidentHousehold[] | undefined {
  if (!households) return undefined;
  const residentsById = new Map(residents.map((resident) => [resident.id, resident]));
  const pressure = townResourceScarcity(resources);
  const budgetPressure = resourceScarcity(resources, "budget");
  const laborPressure = resourceScarcity(resources, "labor");
  return households.map((household) => {
    const members = household.residentIds.map((id) => residentsById.get(id)).filter((resident): resident is TownResidentSample => Boolean(resident));
    const stress = average(members.map((resident) => resident.stress));
    const careNeed = average(members.map((resident) => resident.serviceNeed * (resident.traits?.carePriority ?? 1)));
    const resourceNeed = average(members.map((resident) => resident.serviceNeed * (resident.traits?.serviceDemandWeight ?? 1)));
    const relief = householdRelief(household, intents, targetIds);
    const economicSupport = householdEconomicSupport(household, intents, targetIds);
    const workingShare = members.length ? members.filter((resident) => resident.kind === "worker" || resident.kind === "merchant" || resident.kind === "planner").length / members.length : 0;
    const incomeDelta = workingShare * 0.012 - budgetPressure * 0.018 - laborPressure * 0.012 - Math.max(0, careNeed - 0.6) * 0.01 + relief * 0.025 + economicSupport * 0.052;
    const incomeStability = clamp01(household.incomeStability + incomeDelta);
    const nextBudgetPressure = clamp01(household.budgetPressure + budgetPressure * 0.05 + resourceNeed * 0.018 + Math.max(0, 0.55 - incomeStability) * 0.04 - relief * 0.035 - economicSupport * 0.12);
    const incomeDrag = Math.max(0, 0.58 - household.incomeStability) * 0.018;
    return {
      ...household,
      budgetPressure: nextBudgetPressure,
      careNeed: clamp01(careNeed - relief * 0.5),
      incomeStability,
      resourceNeed: clamp01(resourceNeed + pressure * 0.04 - relief * 0.3 - economicSupport * 0.08),
      stress: clamp01(stress + pressure * 0.025 + incomeDrag - relief - economicSupport * 0.018)
    };
  });
}

function projectDistrict(
  district: TownDistrict,
  intents: NonNullable<SimulationTickAdvanceRequest["intents"]>,
  targetIds: ReadonlySet<string>,
  occupancyPressureDelta: number
): TownDistrict {
  const serviceRelief = intents.some((intent) => intent.actionTypeId === "town.policy.adjust_services") && targetIds.has(district.id) ? 0.08 : 0;
  const inventoryRelief = intents.some((intent) => intent.actionTypeId === "town.policy.adjust_inventory") && targetIds.has(district.id) ? 0.045 : 0;
  const residentRelief = intents.some((intent) => intent.actionTypeId === "town.policy.resident_relief") && targetIds.has(district.id) ? 0.025 : 0;
  const stress = clamp01(district.stress + occupancyPressureDelta - serviceRelief - inventoryRelief - residentRelief);
  return {
    ...district,
    health: clamp01(district.health + Math.max(0, district.stress - stress) * 0.25 - Math.max(0, stress - district.stress) * 0.16),
    stress
  };
}

function projectResidentCohort(
  cohort: TownResidentCohort,
  intents: NonNullable<SimulationTickAdvanceRequest["intents"]>,
  targetIds: ReadonlySet<string>
): TownResidentCohort {
  const relief = residentRelief(cohortTargets(cohort), intents, targetIds, cohort.serviceNeed, {
    kind: cohort.kind
  });
  if (relief <= 0) return cohort;
  return {
    ...cohort,
    health: clamp01(cohort.health + relief * 0.25),
    mobility: clamp01(cohort.mobility + relief * 0.2),
    serviceNeed: clamp01(cohort.serviceNeed - relief * 0.65),
    stress: clamp01(cohort.stress - relief)
  };
}

function projectResidentSample(
  resident: TownResidentSample,
  snapshot: Pick<TownSimulationSnapshot, "districts" | "resources">,
  intents: NonNullable<SimulationTickAdvanceRequest["intents"]>,
  targetIds: ReadonlySet<string>
): TownResidentSample {
  const scheduledResident = resident;
  const profile = buildTownResidentSimulationProfile({
    kind: scheduledResident.kind,
    ontologyTypeId: scheduledResident.ontologyTypeId,
    routinePhase: scheduledResident.routinePhase,
    traits: scheduledResident.traits
  });
  const drift = residentNaturalDrift(scheduledResident, snapshot, profile);
  const relief = residentRelief(residentTargets(scheduledResident), intents, targetIds, scheduledResident.serviceNeed, {
    kind: scheduledResident.kind,
    ontologyTypeId: scheduledResident.ontologyTypeId,
    routinePhase: scheduledResident.routinePhase,
    traits: scheduledResident.traits
  });
  if (relief <= 0 && drift.stressDelta === 0 && drift.serviceNeedDelta === 0 && drift.mobilityDelta === 0) return scheduledResident;
  return {
    ...scheduledResident,
    currentDistrictId: targetIds.has(scheduledResident.workDistrictId ?? "") ? scheduledResident.workDistrictId ?? scheduledResident.currentDistrictId : scheduledResident.currentDistrictId,
    health: clamp01(scheduledResident.health + relief * 0.24 - Math.max(0, drift.stressDelta) * 0.12 + Math.max(0, -drift.stressDelta) * 0.05),
    mobility: clamp01(scheduledResident.mobility + relief * 0.18 + drift.mobilityDelta),
    routinePhase: relief > 0.08 && scheduledResident.routinePhase === "service" ? "home" : scheduledResident.routinePhase,
    serviceOutcome: relief > 0.08 && scheduledResident.serviceOutcome === "waiting" ? "served" : scheduledResident.serviceOutcome,
    serviceNeed: clamp01(scheduledResident.serviceNeed + drift.serviceNeedDelta - relief * 0.72),
    serviceWaitPressure: scheduledResident.serviceWaitPressure === undefined ? undefined : clamp01(scheduledResident.serviceWaitPressure - relief * 1.4),
    stress: clamp01(scheduledResident.stress + drift.stressDelta - relief)
  };
}

function residentNaturalDrift(
  resident: TownResidentSample,
  snapshot: Pick<TownSimulationSnapshot, "districts" | "resources">,
  profile: ReturnType<typeof buildTownResidentSimulationProfile>
): { readonly mobilityDelta: number; readonly serviceNeedDelta: number; readonly stressDelta: number } {
  const districtStress = snapshot.districts.find((district) => district.id === resident.currentDistrictId)?.stress ?? 0.45;
  const resourcePressure = residentResourcePressure(snapshot.resources, profile.inventoryWeights);
  const routineStress = routineStressDelta(resident.routinePhase);
  const routineNeed = resident.routinePhase === "service" ? -0.012 : resident.routinePhase === "work" ? 0.008 : resident.routinePhase === "commute" ? 0.006 : -0.004;
  const stressDelta = (Math.max(0, districtStress - 0.5) * 0.035 + resourcePressure * 0.026 + routineStress) * profile.stressSensitivity;
  const serviceNeedDelta = (resourcePressure * 0.036 + routineNeed) * profile.serviceDemandWeight;
  const mobilityDelta = (-Math.max(0, resourcePressure) * 0.014 - Math.max(0, districtStress - 0.62) * 0.018 + (resident.routinePhase === "home" ? 0.004 : 0)) * profile.mobilitySensitivity;
  return {
    mobilityDelta,
    serviceNeedDelta,
    stressDelta
  };
}

function residentResourcePressure(
  resources: readonly ResourceMeter[],
  inventoryWeights: Readonly<Record<ResourceKind, number>>
): number {
  const weighted = resources.reduce((state, resource) => {
    const warningBase = Math.max(1, resource.warningAt);
    const scarcity = resource.current < resource.warningAt
      ? (resource.warningAt - resource.current) / warningBase
      : -Math.min(0.35, (resource.current - resource.warningAt) / Math.max(1, resource.capacity)) * 0.18;
    const weight = inventoryWeights[resource.kind];
    return {
      total: state.total + scarcity * weight,
      weight: state.weight + weight
    };
  }, { total: 0, weight: 0 });
  return weighted.weight > 0 ? weighted.total / weighted.weight : 0;
}

function townResourceScarcity(resources: readonly ResourceMeter[]): number {
  return resources.reduce((sum, resource) => {
    const warningBase = Math.max(1, resource.warningAt);
    return sum + Math.max(0, resource.warningAt - resource.current) / warningBase;
  }, 0) / Math.max(1, resources.length);
}

function resourceScarcity(resources: readonly ResourceMeter[], kind: ResourceKind): number {
  const resource = resources.find((candidate) => candidate.kind === kind);
  if (!resource) return 0;
  return Math.max(0, resource.warningAt - resource.current) / Math.max(1, resource.warningAt);
}

function routineStressDelta(phase: TownResidentSample["routinePhase"]): number {
  if (phase === "commute") return 0.018;
  if (phase === "service") return 0.024;
  if (phase === "work") return 0.01;
  return -0.006;
}

function residentRelief(
  objectTargets: readonly string[],
  intents: NonNullable<SimulationTickAdvanceRequest["intents"]>,
  targetIds: ReadonlySet<string>,
  serviceNeed: number,
  resident: {
    readonly kind: TownResidentCohortKind;
    readonly ontologyTypeId?: string;
    readonly routinePhase?: TownResidentSample["routinePhase"];
    readonly traits?: TownResidentSample["traits"];
  }
): number {
  const isTargeted = objectTargets.some((targetId) => targetIds.has(targetId));
  if (!isTargeted) return 0;
  return intents.reduce((sum, intent) => {
    if (intent.actionTypeId === "town.policy.adjust_services") {
      const multiplier = typeof intent.parameters?.outputMultiplier === "number" ? intent.parameters.outputMultiplier : 1;
      return sum + Math.max(0, multiplier - 1) * (0.08 + serviceNeed * 0.05) * buildTownResidentSimulationProfile(resident).serviceResponseWeight;
    }
    if (intent.actionTypeId === "town.policy.adjust_inventory") {
      const amount = typeof intent.parameters?.amount === "number" ? intent.parameters.amount : 0;
      const resourceId = resourceKind(typeof intent.parameters?.resourceId === "string" ? intent.parameters.resourceId : undefined);
      const profile = buildTownResidentSimulationProfile(resident);
      const inventoryWeight = resourceId ? profile.inventoryWeights[resourceId] : 0.75;
      return sum + (Math.min(0.1, amount / 500) + serviceNeed * 0.025) * inventoryWeight;
    }
    if (intent.actionTypeId === "town.policy.resident_relief") {
      const multiplier = typeof intent.parameters?.reliefMultiplier === "number" ? intent.parameters.reliefMultiplier : 1;
      const directWeight = targetIds.has(objectTargets[0] ?? "") ? 1 : targetIds.has(objectTargets[1] ?? "") ? 0.55 : 0.25;
      return sum + (0.11 + serviceNeed * 0.08) * multiplier * directWeight * buildTownResidentSimulationProfile(resident).reliefWeight;
    }
    return sum;
  }, 0);
}

function householdRelief(
  household: TownResidentHousehold,
  intents: NonNullable<SimulationTickAdvanceRequest["intents"]>,
  targetIds: ReadonlySet<string>
): number {
  if (!targetIds.has(household.id) && !targetIds.has(household.homeDistrictId) && !household.residentIds.some((id) => targetIds.has(id))) return 0;
  return intents.reduce((sum, intent) => {
    if (intent.actionTypeId === "town.policy.resident_relief") return sum + 0.045;
    if (intent.actionTypeId === "town.policy.adjust_services") return sum + 0.028;
    if (intent.actionTypeId === "town.policy.adjust_inventory") return sum + 0.018;
    return sum;
  }, 0);
}

function householdEconomicSupport(
  household: TownResidentHousehold,
  intents: NonNullable<SimulationTickAdvanceRequest["intents"]>,
  targetIds: ReadonlySet<string>
): number {
  if (!targetIds.has(household.id) && !targetIds.has(household.homeDistrictId)) return 0;
  return intents.reduce((sum, intent) => {
    if (intent.actionTypeId !== "town.policy.household_income_support") return sum;
    const multiplier = typeof intent.parameters?.supportMultiplier === "number" ? intent.parameters.supportMultiplier : 1;
    return sum + 0.18 * multiplier;
  }, 0);
}

function resourceKind(value: string | undefined): ResourceKind | undefined {
  if (value === "budget" || value === "food" || value === "labor" || value === "power" || value === "water") return value;
  return undefined;
}

function targetIdsFromRequest(request: SimulationTickAdvanceRequest): ReadonlySet<string> {
  const targetIds = request.intents?.flatMap((intent) => [
    ...(intent.targetObjectIds ?? []),
    ...stringArray(intent.parameters?.facilityIds),
    ...stringArray(intent.parameters?.regionIds),
    ...stringArray(intent.parameters?.householdIds),
    ...stringArray(intent.parameters?.residentCohortIds),
    ...stringArray(intent.parameters?.residentIds)
  ]) ?? [];
  return new Set(targetIds);
}

function cohortTargets(cohort: TownResidentCohort): readonly string[] {
  return [cohort.id, cohort.districtId, cohort.homeDistrictId, cohort.workDistrictId].filter((targetId): targetId is string => Boolean(targetId));
}

function residentTargets(resident: TownResidentSample): readonly string[] {
  return [resident.id, resident.householdId, resident.cohortId, resident.currentDistrictId, resident.homeDistrictId, resident.workDistrictId, resident.serviceFacilityId].filter((targetId): targetId is string => Boolean(targetId));
}

function stringArray(value: unknown): readonly string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];
}

function round(value: number): number {
  return Math.round(value * 10) / 10;
}

function round3(value: number): number {
  return Math.round(value * 1000) / 1000;
}

function average(values: readonly number[]): number {
  return values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : 0;
}

function clamp01(value: number): number {
  return clamp(value, 0, 1);
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}
