import { buildTownHouseholdIncomeSupportRequest, buildTownResidentReliefRequest } from "./townPolicyIntent";
import { buildTownFacilityBottleneckRecommendations } from "./townFacilityBottleneckRecommendation";
import { residentReliefPriorityIdsFromBehaviorIntents, type TownResidentBehaviorIntent } from "./townResidentBehaviorIntent";
import type { TownRecommendation, TownSimulationSnapshot } from "./townSimulationTypes";

export interface TownResidentRecommendationOptions {
  readonly behaviorIntents?: readonly TownResidentBehaviorIntent[];
  readonly priorityResidentIds?: readonly string[];
}

export function buildTownResidentReliefRecommendation(
  snapshot: TownSimulationSnapshot,
  options: TownResidentRecommendationOptions = {}
): TownRecommendation | undefined {
  const behaviorPriorityResidentIds = options.behaviorIntents ? residentReliefPriorityIdsFromBehaviorIntents(options.behaviorIntents) : [];
  const priorityResidentIds = unique([...(options.priorityResidentIds ?? []), ...behaviorPriorityResidentIds]);
  const request = buildTownResidentReliefRequest(snapshot, { priorityResidentIds });
  const intent = request.intents?.[0];
  if (!intent) return undefined;

  const residentIds = stringArray(intent.parameters?.residentIds);
  const householdIds = stringArray(intent.parameters?.householdIds);
  const stressWatch = snapshot.residentSamples.filter((resident) => resident.stress > 0.66).length;
  const needWatch = snapshot.residentSamples.filter((resident) => resident.serviceNeed > 0.72).length;
  const householdWatch = (snapshot.residentHouseholds ?? []).filter((household) => household.stress > 0.55 || household.careNeed > 0.55 || household.resourceNeed > 0.55 || household.budgetPressure > 0.55).length;
  const expectedRelief = Math.max(1, residentIds.length * 0.55 + householdIds.length * 0.45 + stressWatch * 0.35 + needWatch * 0.4 + householdWatch * 0.3);

  return {
    actionTypeId: intent.actionTypeId,
    confidence: 0.74,
    estimatedCost: Math.max(1, residentIds.length * 1.2 + householdIds.length * 0.8),
    expectedUnmetDemandAfter: Math.max(0, stressWatch + needWatch + householdWatch - expectedRelief),
    expectedUnmetDemandReduction: expectedRelief,
    id: "rec-resident-relief",
    parameters: intent.parameters ?? {},
    rationale: `${stressWatch} stress watch / ${needWatch} need watch residents / ${householdWatch} household watch / ${behaviorPriorityResidentIds.length} behavior-priority residents; target direct relief before automation resumes.`,
    strategy: "conservative",
    targetObjectIds: intent.targetObjectIds ?? [],
    title: "Resident relief"
  };
}

export function buildTownHouseholdIncomeSupportRecommendation(snapshot: TownSimulationSnapshot): TownRecommendation | undefined {
  const request = buildTownHouseholdIncomeSupportRequest(snapshot);
  const intent = request.intents?.[0];
  if (!intent) return undefined;

  const householdIds = stringArray(intent.parameters?.householdIds);
  const budgetWatch = (snapshot.residentHouseholds ?? []).filter((household) => household.budgetPressure > 0.55).length;
  const incomeWatch = (snapshot.residentHouseholds ?? []).filter((household) => household.incomeStability < 0.52).length;
  const expectedRelief = Math.max(1, householdIds.length * 0.65 + budgetWatch * 0.45 + incomeWatch * 0.35);

  return {
    actionTypeId: intent.actionTypeId,
    confidence: 0.7,
    estimatedCost: Math.max(1, householdIds.length * 1.6),
    expectedUnmetDemandAfter: Math.max(0, budgetWatch + incomeWatch - expectedRelief),
    expectedUnmetDemandReduction: expectedRelief,
    id: "rec-household-income-support",
    parameters: intent.parameters ?? {},
    rationale: `${budgetWatch} budget watch / ${incomeWatch} income watch households; stabilize household economy before resident pressure escalates.`,
    strategy: "conservative",
    targetObjectIds: intent.targetObjectIds ?? [],
    title: "Household income support"
  };
}

export function buildTownResidentRecommendations(
  snapshot: TownSimulationSnapshot,
  options: TownResidentRecommendationOptions = {}
): readonly TownRecommendation[] {
  const residentRelief = buildTownResidentReliefRecommendation(snapshot, options);
  const householdIncomeSupport = buildTownHouseholdIncomeSupportRecommendation(snapshot);
  return [
    ...buildTownFacilityBottleneckRecommendations(snapshot),
    ...(householdIncomeSupport ? [householdIncomeSupport] : []),
    ...(residentRelief ? [residentRelief] : [])
  ];
}

function stringArray(value: unknown): readonly string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];
}

function unique(values: readonly string[]): readonly string[] {
  return [...new Set(values)];
}
