import type { SimulationTickAdvanceRequest } from "#shared/simulation";

import { buildTownFacilityBottleneckRecommendation } from "./townFacilityBottleneckRecommendation";
import {
  buildTownBoostServicesRequest,
  buildTownBufferInventoryRequest,
  buildTownCancelPolicyEffectsRequest,
  buildTownHouseholdIncomeSupportRequest,
  buildTownRecommendationRequest,
  buildTownResidentReliefRequest,
  targetObjectIdsFromTickRequest
} from "./townPolicyIntent";
import type { TownResidentBehaviorCoverageIntensity } from "./townResidentBehaviorCoverageIntensity";
import type { TownActionImpact, TownRecommendation, TownRecommendationPreview, TownResidentSelectionBackendSummary, TownSimulationSnapshot } from "./townSimulationTypes";

export type TownManualActionId = "boost_services" | "buffer_bottleneck" | "buffer_inventory" | "cancel_policy_effects" | "household_income_support" | "resident_dossier_review" | "resident_relief";

export interface TownManualAction {
  readonly id: TownManualActionId;
  readonly label: string;
  readonly meta: string;
  readonly request: SimulationTickAdvanceRequest;
  readonly targetLabels: readonly string[];
  readonly title: string;
}

export interface TownManualActionOptions {
  readonly priorityDossierResidentIds?: readonly string[];
  readonly priorityResidentIds?: readonly string[];
  readonly residentDossierReviewMultiplier?: number;
  readonly residentReliefMultiplier?: number;
  readonly residentSelection?: Pick<TownResidentSelectionBackendSummary, "evidenceEventId" | "evidenceSource" | "focusedResidentId" | "manualActionId">;
}

export interface TownManualActionOptionsInput {
  readonly behaviorDossierResidentIds?: readonly string[];
  readonly behaviorReliefResidentIds?: readonly string[];
  readonly residentBehaviorCoverageIntensity: Pick<TownResidentBehaviorCoverageIntensity, "dossierReviewMultiplier">;
  readonly residentCareQueue: {
    readonly topItems: readonly { readonly id: string }[];
  };
  readonly residentDossierQueue: {
    readonly queueState: "clear" | "active" | "risk";
    readonly topItems: readonly { readonly id: string }[];
  };
  readonly residentReliefMultiplier: number;
  readonly residentSelection?: Pick<TownResidentSelectionBackendSummary, "evidenceEventId" | "evidenceSource" | "focusedResidentId" | "manualActionId">;
}

export function buildTownManualActionOptions(input: TownManualActionOptionsInput): TownManualActionOptions {
  return {
    priorityDossierResidentIds: uniqueIds([
      ...residentSelectionPriorityIds(input.residentSelection, "resident_dossier_review"),
      ...(input.behaviorDossierResidentIds ?? []),
      ...input.residentDossierQueue.topItems.map((item) => item.id)
    ]),
    priorityResidentIds: uniqueIds([
      ...residentSelectionPriorityIds(input.residentSelection, "resident_relief"),
      ...(input.behaviorReliefResidentIds ?? []),
      ...input.residentCareQueue.topItems.map((item) => item.id)
    ]),
    residentDossierReviewMultiplier: Math.max(
      input.residentDossierQueue.queueState === "risk" ? 1.18 : 1.08,
      input.residentBehaviorCoverageIntensity.dossierReviewMultiplier
    ),
    residentReliefMultiplier: input.residentReliefMultiplier,
    ...(input.residentSelection ? { residentSelection: input.residentSelection } : {})
  };
}

function residentSelectionPriorityIds(
  selection: Pick<TownResidentSelectionBackendSummary, "focusedResidentId" | "manualActionId"> | undefined,
  manualActionId: "resident_dossier_review" | "resident_relief"
): readonly string[] {
  return selection?.manualActionId === manualActionId && selection.focusedResidentId ? [selection.focusedResidentId] : [];
}

export function listTownManualActions(
  snapshot: TownSimulationSnapshot,
  options: TownManualActionOptions = {}
): readonly TownManualAction[] {
  return [
    manualAction("boost_services", "Boost services", "Service output", recommendationRequest(snapshot, "town.policy.adjust_services", serviceRecommendation) || buildTownBoostServicesRequest(snapshot), snapshot),
    manualAction("buffer_bottleneck", "Buffer bottleneck", "Bottleneck buffer", townFacilityBottleneckRequest(snapshot), snapshot),
    manualAction("buffer_inventory", "Buffer inventory", "Inventory buffer", recommendationRequest(snapshot, "town.policy.adjust_inventory", inventoryRecommendation) || buildTownBufferInventoryRequest(snapshot), snapshot),
    manualAction("cancel_policy_effects", "Cancel policies", "Cancel active policy effects", buildTownCancelPolicyEffectsRequest(snapshot), snapshot),
    manualAction("household_income_support", "Household income", "Household income support", recommendationRequest(snapshot, "town.policy.household_income_support") || buildTownHouseholdIncomeSupportRequest(snapshot), snapshot),
    manualAction("resident_dossier_review", "Dossier review", "Resident dossier review", townResidentDossierReviewRequest(snapshot, options), snapshot),
    manualAction("resident_relief", "Resident relief", "Resident relief", residentSelectionRequest(snapshot, options, "resident_relief") || recommendationRequest(snapshot, "town.policy.resident_relief") || buildTownResidentReliefRequest(snapshot, {
      priorityResidentIds: options.priorityResidentIds,
      reliefMultiplier: options.residentReliefMultiplier
    }), snapshot)
  ];
}

export function recommendedTownManualActionIdForNextAction(nextAction: string): TownManualActionId | undefined {
  const normalized = nextAction.toLowerCase();
  if (normalized.includes("dossier") || normalized.includes("identity risk") || normalized.includes("identity-risk")) {
    return "resident_dossier_review";
  }
  if (normalized.includes("resident-focused") || normalized.includes("resident relief") || normalized.includes("resident pressure")) {
    return "resident_relief";
  }
  if (normalized.includes("household income") || normalized.includes("household econom") || normalized.includes("budget pressure") || normalized.includes("income stabil")) {
    return "household_income_support";
  }
  if (normalized.includes("policy budget")) {
    return "buffer_inventory";
  }
  if (normalized.includes("bottleneck") || normalized.includes("constrained facilit")) {
    return "buffer_bottleneck";
  }
  if (normalized.includes("buffer") || normalized.includes("resource cost") || normalized.includes("resource")) {
    return "buffer_inventory";
  }
  if (normalized.includes("service")) return "boost_services";
  if (normalized.includes("cancel polic") || normalized.includes("policy effect") || normalized.includes("active polic")) {
    return "cancel_policy_effects";
  }
  return undefined;
}

export function previewTownManualAction(
  action: TownManualAction,
  impact: TownActionImpact,
  source: TownRecommendationPreview["source"] = "dry_run"
): TownRecommendationPreview {
  const score = impact.verdict === "improved" ? 0.76 : impact.verdict === "mixed" ? 0.54 : impact.verdict === "neutral" ? 0.42 : 0.28;
  return {
    confidence: 0.65,
    cost: 0,
    label: `${action.label} dry-run`,
    projectedRelief: Math.max(0, -impact.stressDelta),
    score,
    source,
    stressDelta: impact.stressDelta,
    tickTo: impact.tickTo,
    verdict: score >= 0.72 ? "strong" : score >= 0.42 ? "balanced" : "weak"
  };
}

function manualAction(
  id: TownManualActionId,
  label: string,
  title: string,
  request: SimulationTickAdvanceRequest,
  snapshot: TownSimulationSnapshot
): TownManualAction {
  return {
    id,
    label,
    meta: metaForRequest(request),
    request,
    targetLabels: targetLabelsFromRequest(request, snapshot),
    title
  };
}

function targetLabelsFromRequest(
  request: SimulationTickAdvanceRequest,
  snapshot: TownSimulationSnapshot
): readonly string[] {
  const districtLabels = new Map(snapshot.districts.map((district) => [district.id, district.name]));
  const facilityLabels = new Map(snapshot.facilities.map((facility) => [facility.id, facility.name]));
  const residentCohortLabels = new Map(snapshot.residentCohorts.map((cohort) => [cohort.id, cohort.name]));
  const householdLabels = new Map((snapshot.residentHouseholds ?? []).map((household) => [household.id, household.name]));
  const residentLabels = new Map(snapshot.residentSamples.map((resident) => [resident.id, resident.name]));

  return targetObjectIdsFromTickRequest(request).map((targetId) => (
    districtLabels.get(targetId) ?? facilityLabels.get(targetId) ?? residentCohortLabels.get(targetId) ?? householdLabels.get(targetId) ?? residentLabels.get(targetId) ?? targetId
  ));
}

function metaForRequest(request: SimulationTickAdvanceRequest): string {
  const intent = request.intents?.[0];
  if (!intent) return "No-op";
  const parameters = intent.parameters ?? {};

  if (intent.actionTypeId === "town.policy.adjust_services") {
    const multiplier = typeof parameters.outputMultiplier === "number" ? parameters.outputMultiplier : 1;
    return `x${multiplier} output`;
  }

  if (intent.actionTypeId === "town.policy.adjust_inventory") {
    const resourceId = typeof parameters.resourceId === "string" ? parameters.resourceId : "resource";
    const amount = typeof parameters.amount === "number" ? parameters.amount : 0;
    return `+${amount} ${resourceId}`;
  }

  if (intent.actionTypeId === "town.policy.resident_relief") {
    const residentCount = Array.isArray(parameters.residentIds) ? parameters.residentIds.length : 0;
    const multiplier = typeof parameters.reliefMultiplier === "number" ? parameters.reliefMultiplier : 1.2;
    return multiplier === 1.2 ? `${residentCount} residents` : `${residentCount} residents / x${multiplier}`;
  }

  if (intent.actionTypeId === "town.policy.household_income_support") {
    const householdCount = Array.isArray(parameters.householdIds) ? parameters.householdIds.length : 0;
    const multiplier = typeof parameters.supportMultiplier === "number" ? parameters.supportMultiplier : 1.15;
    return multiplier === 1.15 ? `${householdCount} households` : `${householdCount} households / x${multiplier}`;
  }

  if (intent.actionTypeId === "town.policy.cancel_effects") {
    const effectCount = Array.isArray(parameters.effectIds) ? parameters.effectIds.length : intent.targetObjectIds?.length ?? 0;
    return `${effectCount} effects`;
  }

  return intent.actionTypeId;
}

function townFacilityBottleneckRequest(snapshot: TownSimulationSnapshot): SimulationTickAdvanceRequest {
  return recommendationRequest(snapshot, "town.policy.adjust_inventory", facilityBottleneckRecommendation)
    || buildTownRecommendationRequest(buildTownFacilityBottleneckRecommendation(snapshot));
}

function townResidentDossierReviewRequest(
  snapshot: TownSimulationSnapshot,
  options: TownManualActionOptions
): SimulationTickAdvanceRequest {
  if (!options.priorityDossierResidentIds?.length) return {};
  return buildTownResidentReliefRequest(snapshot, {
    ...residentSelectionEvidence(options, "resident_dossier_review"),
    priorityResidentIds: options.priorityDossierResidentIds,
    reliefMultiplier: options.residentDossierReviewMultiplier ?? 1.08
  });
}

function residentSelectionRequest(
  snapshot: TownSimulationSnapshot,
  options: TownManualActionOptions,
  manualActionId: "resident_relief"
): SimulationTickAdvanceRequest | undefined {
  if (options.residentSelection?.manualActionId !== manualActionId || !options.residentSelection.focusedResidentId) return undefined;
  return buildTownResidentReliefRequest(snapshot, {
    ...residentSelectionEvidence(options, manualActionId),
    priorityResidentIds: options.priorityResidentIds,
    reliefMultiplier: options.residentReliefMultiplier
  });
}

function residentSelectionEvidence(
  options: TownManualActionOptions,
  manualActionId: "resident_dossier_review" | "resident_relief"
): { readonly evidenceEventId?: string; readonly evidenceSource?: string } {
  return options.residentSelection?.manualActionId === manualActionId
    ? {
      evidenceEventId: options.residentSelection.evidenceEventId,
      evidenceSource: options.residentSelection.evidenceSource
    }
    : {};
}

function recommendationRequest(
  snapshot: TownSimulationSnapshot,
  actionTypeId: string,
  predicate: (recommendation: TownRecommendation) => boolean = () => true
): SimulationTickAdvanceRequest | undefined {
  if (snapshot.source.mode !== "api") return undefined;
  const recommendation = snapshot.recommendations.find((candidate) => (
    candidate.actionTypeId === actionTypeId
    && predicate(candidate)
  ));
  if (!recommendation) return undefined;
  const request = buildTownRecommendationRequest(recommendation);
  return request.intents?.length ? request : undefined;
}

function serviceRecommendation(recommendation: TownRecommendation): boolean {
  const focus = recommendation.parameters.focus;
  return focus === undefined || focus === "service_capacity_queue" || focus === "service_output";
}

function facilityBottleneckRecommendation(recommendation: TownRecommendation): boolean {
  return recommendation.parameters.focus === "facility_bottleneck";
}

function inventoryRecommendation(recommendation: TownRecommendation): boolean {
  return recommendation.parameters.focus !== "facility_bottleneck";
}

function uniqueIds(ids: readonly string[]): readonly string[] {
  return [...new Set(ids)];
}
