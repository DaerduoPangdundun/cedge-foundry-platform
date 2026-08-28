import type { SimulationTickAdvanceRequest } from "#shared/simulation";

import type { ResourceMeter, TownDistrict, TownFacility, TownRecommendation, TownResidentCohort, TownResidentHousehold, TownResidentSample, TownSimulationSnapshot } from "./townSimulationTypes";

export function buildTownBoostServicesRequest(snapshot: TownSimulationSnapshot): SimulationTickAdvanceRequest {
  const facility = selectServiceFacilityTarget(snapshot.facilities);
  if (facility) {
    const serviceCapacity = Math.max(1, facility.serviceCapacity ?? 1);
    const serviceWaitingCount = Math.max(0, facility.serviceWaitingCount ?? 0);
    return {
      intents: [{
        actionTypeId: "town.policy.adjust_services",
        parameters: {
          facilityIds: [facility.id],
          focus: "service_capacity_queue",
          outputMultiplier: round(Math.max(1.35, Math.min(2.5, 1 + serviceWaitingCount / serviceCapacity * 0.35))),
          serviceCapacity,
          serviceDemandCount: facility.serviceDemandCount ?? 0,
          serviceQueueState: facility.serviceQueueState ?? "watch",
          serviceWaitingCount
        },
        targetObjectIds: [facility.id]
      }]
    };
  }

  const targets = selectServiceTargets(snapshot.districts);
  const residentCohortIds = residentCohortsForDistricts(snapshot.residentCohorts, targets).map((cohort) => cohort.id);
  const regionIds = targets.map((district) => district.id);

  return {
    intents: [{
      actionTypeId: "town.policy.adjust_services",
      parameters: {
        outputMultiplier: 1.5,
        regionIds,
        residentCohortIds
      },
      targetObjectIds: [...regionIds, ...residentCohortIds]
    }]
  };
}

export function buildTownBufferInventoryRequest(snapshot: TownSimulationSnapshot): SimulationTickAdvanceRequest {
  const resource = selectInventoryResource(snapshot.resources);
  const target = selectInventoryTarget(snapshot.districts);

  if (!resource || !target) return {};

  const amount = Math.ceil(Math.max(resource.capacity * resource.warningAt - resource.current, resource.capacity * 0.08, 1));
  const residentCohortIds = residentCohortsForDistricts(snapshot.residentCohorts, [target]).map((cohort) => cohort.id);

  return {
    intents: [{
      actionTypeId: "town.policy.adjust_inventory",
      parameters: {
        amount,
        regionIds: [target.id],
        residentCohortIds,
        resourceId: resource.kind
      },
      targetObjectIds: [target.id, ...residentCohortIds]
    }]
  };
}

export function buildTownResidentReliefRequest(
  snapshot: TownSimulationSnapshot,
  options: { readonly evidenceEventId?: string; readonly evidenceSource?: string; readonly priorityHouseholdIds?: readonly string[]; readonly priorityResidentIds?: readonly string[]; readonly reliefMultiplier?: number } = {}
): SimulationTickAdvanceRequest {
  const households = selectResidentHouseholdReliefTargets(snapshot.residentHouseholds ?? [], options.priorityHouseholdIds);
  const householdResidentIds = new Set(households.flatMap((household) => household.residentIds));
  const residents = selectResidentReliefTargets(snapshot.residentSamples, options.priorityResidentIds, householdResidentIds);
  if (!residents.length) return {};

  const residentIds = residents.map((resident) => resident.id);
  const householdIds = unique([
    ...households.map((household) => household.id),
    ...residents.map((resident) => resident.householdId).filter((id): id is string => Boolean(id))
  ]);
  const cohortIds = unique(residents.map((resident) => resident.cohortId));
  const regionIds = unique(residents.flatMap((resident) => [resident.currentDistrictId, resident.homeDistrictId, resident.workDistrictId].filter((id): id is string => Boolean(id))));

  return {
    intents: [{
      actionTypeId: "town.policy.resident_relief",
      evidenceEventId: options.evidenceEventId,
      evidenceSource: options.evidenceSource,
      parameters: {
        focus: "stressed_residents",
        householdIds,
        regionIds,
        reliefMultiplier: options.reliefMultiplier ?? 1.2,
        residentCohortIds: cohortIds,
        residentIds,
        serviceNeedThreshold: 0.55
      },
      targetObjectIds: [...residentIds, ...householdIds, ...cohortIds, ...regionIds]
    }]
  };
}

export function buildTownHouseholdIncomeSupportRequest(
  snapshot: TownSimulationSnapshot,
  options: { readonly priorityHouseholdIds?: readonly string[]; readonly supportMultiplier?: number } = {}
): SimulationTickAdvanceRequest {
  const households = selectHouseholdIncomeSupportTargets(snapshot.residentHouseholds ?? [], options.priorityHouseholdIds);
  if (!households.length) return {};

  const householdIds = households.map((household) => household.id);
  const regionIds = unique(households.map((household) => household.homeDistrictId));

  return {
    intents: [{
      actionTypeId: "town.policy.household_income_support",
      parameters: {
        budgetPressureThreshold: 0.55,
        focus: "household_income",
        householdIds,
        regionIds,
        supportMultiplier: options.supportMultiplier ?? 1.15
      },
      targetObjectIds: [...householdIds, ...regionIds]
    }]
  };
}

export function buildTownCancelPolicyEffectsRequest(snapshot: TownSimulationSnapshot): SimulationTickAdvanceRequest {
  const effectIds = unique(snapshot.policyLevers.flatMap((lever) => lever.activeEffectIds ?? []));
  if (!effectIds.length) return {};

  return {
    intents: [{
      actionTypeId: "town.policy.cancel_effects",
      parameters: {
        effectIds: [...effectIds],
        focus: "active_policy_effects"
      },
      targetObjectIds: [...effectIds]
    }]
  };
}

export function buildTownRecommendationRequest(recommendation: TownRecommendation | undefined): SimulationTickAdvanceRequest {
  if (!recommendation) return {};
  return {
    intents: [{
      actionTypeId: recommendation.actionTypeId,
      evidenceEventId: recommendation.evidenceEventId,
      evidenceSource: recommendation.evidenceSource,
      parameters: {
        ...recommendation.parameters
      },
      priorityScore: recommendation.priorityScore,
      targetObjectIds: [...recommendation.targetObjectIds]
    }]
  };
}

export function targetObjectIdsFromTickRequest(request: SimulationTickAdvanceRequest): readonly string[] {
  const targetIds = request.intents?.flatMap((intent) => intent.targetObjectIds ?? []) ?? [];
  return [...new Set(targetIds)];
}

function selectServiceTargets(districts: readonly TownDistrict[]): readonly TownDistrict[] {
  const utilityDistricts = districts.filter((district) => district.kind === "utility");
  const candidates = utilityDistricts.length ? utilityDistricts : districts;
  const selected = [...candidates].sort((left, right) => right.stress - left.stress)[0];
  return selected ? [selected] : [];
}

function selectServiceFacilityTarget(facilities: readonly TownFacility[]): TownFacility | undefined {
  return [...facilities]
    .filter((facility) => (facility.serviceWaitingCount ?? 0) > 0 || facility.serviceQueueState === "critical" || facility.serviceQueueState === "watch")
    .sort((left, right) => serviceFacilityPressure(right) - serviceFacilityPressure(left))[0];
}

function serviceFacilityPressure(facility: TownFacility): number {
  const waiting = facility.serviceWaitingCount ?? 0;
  const demand = facility.serviceDemandCount ?? 0;
  const capacity = Math.max(1, facility.serviceCapacity ?? 1);
  const queuePressure = facility.serviceQueueState === "critical" ? 1 : facility.serviceQueueState === "watch" ? 0.45 : 0;
  return waiting * 1.2 + demand / capacity + queuePressure;
}

function round(value: number): number {
  return Math.round(value * 1000) / 1000;
}

function selectInventoryResource(resources: readonly ResourceMeter[]): ResourceMeter | undefined {
  return [...resources].sort((left, right) => inventoryNeedScore(right) - inventoryNeedScore(left))[0];
}

function selectInventoryTarget(districts: readonly TownDistrict[]): TownDistrict | undefined {
  return [...districts]
    .sort((left, right) => right.stress - left.stress)[0];
}

function selectResidentReliefTargets(
  residents: readonly TownResidentSample[],
  priorityResidentIds: readonly string[] = [],
  householdResidentIds: ReadonlySet<string> = new Set()
): readonly TownResidentSample[] {
  const priority = new Map(priorityResidentIds.map((id, index) => [id, index]));
  return [...residents]
    .filter((resident) => priority.has(resident.id) || resident.stress >= 0.55 || resident.serviceNeed >= 0.55 || householdResidentIds.has(resident.id))
    .sort((left, right) => priorityResidentDelta(left, right, priority, householdResidentIds) || residentReliefNeedScore(right) - residentReliefNeedScore(left))
    .slice(0, 3);
}

function priorityResidentDelta(
  left: TownResidentSample,
  right: TownResidentSample,
  priority: ReadonlyMap<string, number>,
  householdResidentIds: ReadonlySet<string>
): number {
  const leftPriority = priority.get(left.id);
  const rightPriority = priority.get(right.id);
  if (leftPriority !== undefined || rightPriority !== undefined) {
    if (leftPriority === undefined) return 1;
    if (rightPriority === undefined) return -1;
    const explicitDelta = leftPriority - rightPriority;
    if (explicitDelta !== 0) return explicitDelta;
  }
  const leftHouseholdPriority = householdResidentIds.has(left.id);
  const rightHouseholdPriority = householdResidentIds.has(right.id);
  if (leftHouseholdPriority === rightHouseholdPriority) return 0;
  return leftHouseholdPriority ? -1 : 1;
}

function selectResidentHouseholdReliefTargets(
  households: readonly TownResidentHousehold[],
  priorityHouseholdIds: readonly string[] = []
): readonly TownResidentHousehold[] {
  const priority = new Map(priorityHouseholdIds.map((id, index) => [id, index]));
  return [...households]
    .filter((household) => priority.has(household.id) || household.stress >= 0.55 || household.careNeed >= 0.55 || household.resourceNeed >= 0.55 || household.budgetPressure >= 0.55)
    .sort((left, right) => priorityHouseholdDelta(left, right, priority) || householdReliefNeedScore(right) - householdReliefNeedScore(left))
    .slice(0, 2);
}

function selectHouseholdIncomeSupportTargets(
  households: readonly TownResidentHousehold[],
  priorityHouseholdIds: readonly string[] = []
): readonly TownResidentHousehold[] {
  const priority = new Map(priorityHouseholdIds.map((id, index) => [id, index]));
  return [...households]
    .filter((household) => priority.has(household.id) || household.budgetPressure >= 0.55 || household.incomeStability <= 0.52)
    .sort((left, right) => priorityHouseholdDelta(left, right, priority) || householdIncomeSupportNeedScore(right) - householdIncomeSupportNeedScore(left))
    .slice(0, 2);
}

function householdIncomeSupportNeedScore(household: TownResidentHousehold): number {
  return household.budgetPressure * 0.56 + (1 - household.incomeStability) * 0.32 + household.resourceNeed * 0.08 + household.stress * 0.04;
}

function priorityHouseholdDelta(
  left: TownResidentHousehold,
  right: TownResidentHousehold,
  priority: ReadonlyMap<string, number>
): number {
  const leftPriority = priority.get(left.id);
  const rightPriority = priority.get(right.id);
  if (leftPriority === undefined && rightPriority === undefined) return 0;
  if (leftPriority === undefined) return 1;
  if (rightPriority === undefined) return -1;
  return leftPriority - rightPriority;
}

function householdReliefNeedScore(household: TownResidentHousehold): number {
  const incomePressure = 1 - household.incomeStability;
  return household.stress * 0.34 + household.careNeed * 0.24 + household.resourceNeed * 0.2 + household.budgetPressure * 0.14 + incomePressure * 0.08;
}

function residentCohortsForDistricts(
  cohorts: readonly TownResidentCohort[],
  districts: readonly TownDistrict[]
): readonly TownResidentCohort[] {
  const districtIds = new Set(districts.map((district) => district.id));
  return cohorts.filter((cohort) => districtIds.has(cohort.districtId) || districtIds.has(cohort.homeDistrictId) || Boolean(cohort.workDistrictId && districtIds.has(cohort.workDistrictId)));
}

function residentReliefNeedScore(resident: TownResidentSample): number {
  const healthPressure = 1 - resident.health;
  const mobilityPressure = 1 - resident.mobility;
  const phasePressure = resident.routinePhase === "service" ? 0.15 : resident.routinePhase === "commute" ? 0.08 : 0;
  return resident.stress * 0.42 + resident.serviceNeed * 0.36 + healthPressure * 0.14 + mobilityPressure * 0.08 + phasePressure;
}

function inventoryNeedScore(resource: ResourceMeter): number {
  const capacity = Math.max(resource.capacity, 1);
  const currentRatio = resource.current / capacity;
  const warningGap = resource.warningAt - currentRatio;
  const drainPressure = resource.trendPerHour < 0 ? Math.abs(resource.trendPerHour) / capacity : 0;
  return warningGap + drainPressure;
}

function unique(values: readonly string[]): readonly string[] {
  return [...new Set(values)];
}
