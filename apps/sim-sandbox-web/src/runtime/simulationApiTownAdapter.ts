import {
  mergeSimulationPolicySummaryMetrics,
  type SimulationEvent,
  type SimulationMetric,
  type SimulationObjectState,
  type SimulationProposalEvidenceAction,
  type SimulationTownResidentTrackingRecord,
  type SimulationTownStatusResourceMetric,
  type SimulationTownWorldDistrict,
  type SimulationTownWorldFacility
} from "#shared/simulation";

import { createDraftTownSnapshot } from "./draftTownScenario";
import type { SimulationLedgerSnapshot } from "./simulationApiClient";
import type {
  DistrictKind,
  PolicyLever,
  ResourceKind,
  ResourceMeter,
  TownDistrict,
  TownEvent,
  TownFacilityBottleneckBackendSummary,
  TownFacility,
  TownPolicyAffordability,
  TownPolicyEffectEvidenceBackendSummary,
  TownPolicyLifecycleBackendSummary,
  TownResidentBehaviorCoverageBackendSummary,
  TownResidentBehaviorIntentBackendSummary,
  TownResidentCareEffectivenessBackendSummary,
  TownResidentCareQueueBackendSummary,
  TownResidentCohort,
  TownResidentCohortKind,
  TownResidentDossierQueueBackendSummary,
  TownResidentHousehold,
  TownResidentHouseholdPressureBackendSummary,
  TownResidentIdentityContinuityBackendSummary,
  TownResidentLifecycleBackendSummary,
  TownResidentOntologyReadinessBackendSummary,
  TownResidentSample,
  TownResidentPolicyEffectsBackendSummary,
  TownResidentSelectionBackendSummary,
  TownResidentServiceOutcomeBackendSummary,
  TownResidentStateViewBackendSummary,
  TownResidentTraits,
  TownRecommendation,
  TownRunHealth,
  TownSimulationSnapshot
} from "./townSimulationTypes";
import { buildTownResidentTraits } from "./townResidentProfile";

const RESOURCE_LABELS: Record<ResourceKind, { label: string; unit: string; capacity: number; warningAt: number }> = {
  power: { label: "电力", unit: "MW", capacity: 110, warningAt: 0.25 },
  water: { label: "供水", unit: "m3/h", capacity: 260, warningAt: 0.35 },
  food: { label: "食品", unit: "t", capacity: 72, warningAt: 0.4 },
  labor: { label: "劳动力", unit: "%", capacity: 100, warningAt: 0.55 },
  budget: { label: "预算", unit: "k", capacity: 480, warningAt: 0.3 }
};

const RESOURCE_KINDS: readonly ResourceKind[] = ["power", "water", "food", "labor", "budget"];
const DISTRICT_KINDS = new Set<DistrictKind>(["residential", "civic", "industry", "market", "utility"]);
const RESIDENT_COHORT_KINDS = new Set<TownResidentCohortKind>(["child", "elder", "worker", "merchant", "planner", "patient"]);

export function mapSimulationLedgerToTownSnapshot(
  ledger: SimulationLedgerSnapshot,
  elapsedSeconds: number
): TownSimulationSnapshot {
  const fallback = createDraftTownSnapshot(elapsedSeconds);
  const metricMap = latestMetricsByKey(ledger.metrics.metrics);
  const districtRows = ledger.state.states.filter(isTownDistrictState);
  const facilityRows = ledger.state.states.filter(isTownFacilityState);
  const residentCohortRows = ledger.state.states.filter(isTownResidentCohortState);
  const residentHouseholdRows = ledger.state.states.filter(isTownResidentHouseholdState);
  const residentRows = ledger.state.states.filter(isTownResidentState);
  const townWorld = ledger.townWorld;
  const trackedResidents = townWorld?.residents.length ? townWorld.residents : ledger.townResidents?.residents ?? [];
  const policyEffectRows = ledger.state.states.filter(isTownPolicyEffectState);

  return {
    ...fallback,
    id: ledger.run.run.runId,
    label: text(ledger.run.run.parameters.name) ?? text(ledger.run.run.parameters.label) ?? ledger.run.run.scenarioId,
    tick: ledger.run.run.currentTick,
    simulatedHour: simulatedHour(ledger.run.run.currentTick, ledger.run.run.startedAt, fallback.simulatedHour),
    resources: townWorld?.resources.length ? mapWorldResources(fallback.resources, townWorld.resources) : mapResources(fallback.resources, metricMap),
    districts: townWorld?.districts.length
      ? townWorld.districts.map((district, index) => mapWorldDistrict(district, fallback.districts[index % fallback.districts.length]!))
      : districtRows.length ? districtRows.map((row, index) => mapDistrict(row, fallback.districts[index % fallback.districts.length]!)) : fallback.districts,
    facilities: townWorld?.facilities.length
      ? townWorld.facilities.map((facility, index) => mapWorldFacility(facility, fallback.facilities[index % fallback.facilities.length]!))
      : facilityRows.length ? facilityRows.map((row, index) => mapFacility(row, fallback.facilities[index % fallback.facilities.length]!)) : fallback.facilities,
    facilityBottleneck: mapFacilityBottleneck(metricMap),
    residentCohorts: residentCohortRows.length ? residentCohortRows.map((row, index) => mapResidentCohort(row, fallback.residentCohorts[index % fallback.residentCohorts.length]!)) : fallback.residentCohorts,
    residentHouseholds: residentHouseholdRows.length ? residentHouseholdRows.map((row, index) => mapResidentHousehold(row, fallback.residentHouseholds?.[index % (fallback.residentHouseholds.length || 1)])) : fallback.residentHouseholds,
    residentSamples: trackedResidents.length
      ? trackedResidents.map((resident, index) => mapTrackedResidentSample(resident, fallback.residentSamples[index % fallback.residentSamples.length]!))
      : residentRows.length ? residentRows.map((row, index) => mapResidentSample(row, fallback.residentSamples[index % fallback.residentSamples.length]!)) : fallback.residentSamples,
    events: mapEvents(ledger.events.events, ledger.run.run.currentTick, fallback.events),
    policyAffordability: mapPolicyAffordability(metricMap),
    policyEffectEvidence: mapPolicyEffectEvidence(metricMap, policyEffectRows),
    policyLifecycle: mapPolicyLifecycle(metricMap, policyEffectRows),
    policyLevers: mapPolicyLevers(fallback.policyLevers, policyEffectRows, ledger.run.run.currentTick),
    residentBehaviorCoverage: mapResidentBehaviorCoverage(metricMap),
    residentBehaviorIntent: mapResidentBehaviorIntent(metricMap),
    residentCareEffectiveness: mapResidentCareEffectiveness(metricMap),
    residentCareQueue: mapResidentCareQueue(metricMap),
    residentDossierQueue: mapResidentDossierQueue(metricMap),
    residentHouseholdPressure: mapResidentHouseholdPressure(metricMap),
    residentIdentityContinuity: mapResidentIdentityContinuity(metricMap),
    residentLifecycle: mapResidentLifecycle(metricMap),
    residentOntologyReadiness: mapResidentOntologyReadiness(metricMap),
    residentPolicyEffects: mapResidentPolicyEffects(metricMap),
    residentSelection: mapResidentSelection(metricMap, ledger.events.events),
    residentServiceOutcome: mapResidentServiceOutcome(metricMap),
    residentStateView: mapResidentStateView(metricMap),
    recommendations: mapRecommendations(ledger.events.events, ledger.proposalEvidence?.evidence.proposalActions),
    runHealth: mapRunHealth(metricMap),
    source: {
      authority: ledger.run.run.ledger?.authority ?? "backend_ledger",
      committedTicks: ledger.run.run.ledger?.committedTicks ?? ledger.run.run.currentTick,
      mode: "api",
      label: "Simulation API",
      detail: simulationLedgerSourceDetail(ledger),
      lastCommittedTick: ledger.run.run.ledger?.lastCommittedTick,
      runId: ledger.run.run.runId,
      loadedAt: ledger.loadedAt
    }
  };
}

function simulationLedgerSourceDetail(ledger: SimulationLedgerSnapshot): string {
  const readiness = ledger.townSnapshot?.readiness;
  const readinessDetail = readiness
    ? `, readiness ${readiness.status}${readiness.issues.length ? `(${readiness.issues.length})` : ""}`
    : "";
  const world = ledger.townWorld?.summary;
  const worldDetail = world
    ? `, world ${world.residentCount} residents/${world.districtCount} districts/${world.facilityCount} facilities`
    : "";
  return `${ledger.state.states.length} states, ${ledger.metrics.metrics.length} metrics, ${ledger.events.events.length} events${ledger.townResidents ? `, ${ledger.townResidents.summary.residentCount} tracked residents` : ""}${worldDetail}${readinessDetail}`;
}

function mapTrackedResidentSample(
  resident: SimulationTownResidentTrackingRecord,
  fallback: TownResidentSample
): TownResidentSample {
  const kind = residentCohortKind(resident.kind, fallback.kind);
  const phase = routinePhase(resident.routinePhase, fallback.routinePhase);
  return {
    ...fallback,
    behaviorCoverage: resident.status === "stable" ? "covered" : "open",
    behaviorIntent: behaviorIntent(resident.behaviorIntent, fallback.behaviorIntent),
    behaviorPriority: resident.status === "risk" ? "high" : resident.status === "watch" ? "medium" : fallback.behaviorPriority,
    id: resident.residentId,
    householdId: resident.householdId ?? fallback.householdId,
    identityReadiness: identityReadiness(resident.identityReadiness, fallback.identityReadiness),
    objectTypeId: "town_resident",
    ontologyTypeId: resident.ontologyTypeId ?? fallback.ontologyTypeId,
    name: resident.label ?? fallback.name,
    cohortId: resident.cohortId ?? fallback.cohortId,
    kind,
    homeDistrictId: resident.homeRegionId ?? fallback.homeDistrictId,
    currentDistrictId: resident.currentRegionId ?? fallback.currentDistrictId,
    workDistrictId: resident.workRegionId ?? fallback.workDistrictId,
    health: resident.health ?? fallback.health,
    stress: resident.stress,
    mobility: resident.mobility ?? fallback.mobility,
    serviceNeed: resident.serviceNeed,
    routinePhase: phase,
    traits: mapResidentTraits({
      traits: resident.traits,
      resourcePriority: resident.traits?.resourcePriority
    }, fallback.traits, {
      id: resident.residentId,
      kind,
      ontologyTypeId: resident.ontologyTypeId ?? fallback.ontologyTypeId,
      routinePhase: phase
    }),
    unreviewedIdentityRisk: resident.status === "risk" && resident.identityReadiness === "unlinked"
      ? Math.max(1, fallback.unreviewedIdentityRisk ?? 0)
      : fallback.unreviewedIdentityRisk
  };
}

function mapResidentSample(row: SimulationObjectState, fallback: TownResidentSample): TownResidentSample {
  const state = row.state;
  const kind = residentCohortKind(text(state.kind) ?? text(state.residentKind), fallback.kind);
  const ontologyTypeId = text(state.ontologyTypeId) ?? text(state.typeId) ?? fallback.ontologyTypeId;
  const phase = routinePhase(text(state.routinePhase), fallback.routinePhase);
  return {
    ...fallback,
    behaviorConfidence: numberOptional(state.confidence) ?? numberOptional(state.behaviorConfidence) ?? fallback.behaviorConfidence,
    behaviorCoverage: behaviorCoverage(text(state.behaviorCoverage), fallback.behaviorCoverage),
    behaviorIntent: behaviorIntent(text(state.behaviorIntent), fallback.behaviorIntent),
    behaviorPriority: behaviorPriority(text(state.behaviorPriority), fallback.behaviorPriority),
    id: row.objectId,
    householdId: text(state.householdId) ?? fallback.householdId,
    identityReadiness: identityReadiness(text(state.identityReadiness), fallback.identityReadiness),
    objectTypeId: row.objectTypeId,
    ontologyTypeId,
    name: text(state.name) ?? text(state.label) ?? fallback.name,
    cohortId: text(state.cohortId) ?? fallback.cohortId,
    kind,
    homeDistrictId: text(state.homeDistrictId) ?? text(state.homeRegionId) ?? fallback.homeDistrictId,
    currentDistrictId: text(state.currentDistrictId) ?? text(state.currentRegionId) ?? text(state.districtId) ?? fallback.currentDistrictId,
    workDistrictId: text(state.workDistrictId) ?? text(state.workRegionId) ?? fallback.workDistrictId,
    health: ratio(state.health, fallback.health),
    stress: ratio(state.stress, fallback.stress),
    mobility: ratio(state.mobility, fallback.mobility),
    serviceFacilityId: text(state.serviceFacilityId) ?? fallback.serviceFacilityId,
    serviceNeed: ratio(state.serviceNeed, fallback.serviceNeed),
    serviceOutcome: residentServiceOutcome(text(state.serviceOutcome), fallback.serviceOutcome),
    serviceWaitPressure: ratio(state.serviceWaitPressure, fallback.serviceWaitPressure ?? 0),
    routinePhase: phase,
    traits: mapResidentTraits(state, fallback.traits, {
      id: row.objectId,
      kind,
      ontologyTypeId,
      routinePhase: phase
    }),
    unreviewedIdentityRisk: Math.max(0, Math.round(numberFrom(state.unreviewedIdentityRisk, fallback.unreviewedIdentityRisk ?? 0)))
  };
}

function mapResidentHousehold(row: SimulationObjectState, fallback: TownResidentHousehold | undefined): TownResidentHousehold {
  const state = row.state;
  return {
    id: row.objectId,
    objectTypeId: row.objectTypeId,
    name: text(state.name) ?? fallback?.name ?? row.objectId,
    homeDistrictId: text(state.homeDistrictId) ?? text(state.districtId) ?? fallback?.homeDistrictId ?? "unknown",
    residentIds: stringList(state.residentIds).length ? stringList(state.residentIds) : fallback?.residentIds ?? [],
    budgetPressure: ratio(state.budgetPressure, fallback?.budgetPressure ?? 0.35),
    careNeed: ratio(state.careNeed, fallback?.careNeed ?? 0.4),
    incomeStability: ratio(state.incomeStability, fallback?.incomeStability ?? 0.6),
    resourceNeed: ratio(state.resourceNeed, fallback?.resourceNeed ?? 0.45),
    stress: ratio(state.stress, fallback?.stress ?? 0.35)
  };
}

function mapResidentCohort(row: SimulationObjectState, fallback: TownResidentCohort): TownResidentCohort {
  const state = row.state;
  const districtId = text(state.districtId) ?? text(state.currentDistrictId) ?? fallback.districtId;
  return {
    ...fallback,
    id: row.objectId,
    objectTypeId: row.objectTypeId,
    name: text(state.name) ?? fallback.name,
    kind: residentCohortKind(text(state.kind) ?? text(state.cohortKind), fallback.kind),
    districtId,
    homeDistrictId: text(state.homeDistrictId) ?? districtId,
    workDistrictId: text(state.workDistrictId) ?? fallback.workDistrictId,
    size: Math.max(1, Math.round(numberFrom(state.size, numberFrom(state.population, fallback.size)))),
    health: ratio(state.health, fallback.health),
    stress: ratio(state.stress, fallback.stress),
    mobility: ratio(state.mobility, fallback.mobility),
    serviceNeed: ratio(state.serviceNeed, fallback.serviceNeed)
  };
}

function mapRecommendations(
  events: readonly SimulationEvent[],
  proposalActions: readonly SimulationProposalEvidenceAction[] | undefined
): readonly TownRecommendation[] {
  const eventRecommendations = events
    .filter((event) => event.eventType === "town.policy.recommendation")
    .map((event): TownRecommendation => recommendationFromEvent(event));
  const eventById = new Map(events.map((event) => [event.eventId, event]));
  const evidenceRecommendations = (proposalActions ?? []).map((action) => recommendationFromProposalAction(action, eventById.get(action.eventId)));
  const evidenceIds = new Set(evidenceRecommendations.map((recommendation) => recommendation.id));
  return [
    ...evidenceRecommendations,
    ...eventRecommendations.filter((recommendation) => !evidenceIds.has(recommendation.id))
  ].slice(0, 5);
}

function recommendationFromEvent(event: SimulationEvent): TownRecommendation {
  return {
    actionTypeId: text(event.payload.actionTypeId) ?? "town.policy.adjust_services",
    confidence: ratio(event.payload.confidence, 0.5),
    evidenceEventId: event.eventId,
    evidenceSource: "policy_event",
    estimatedCost: numberOptional(event.payload.estimatedCost),
    expectedUnmetDemandAfter: numberOptional(event.payload.expectedUnmetDemandAfter),
    expectedUnmetDemandReduction: numberOptional(event.payload.expectedUnmetDemandReduction),
    id: event.eventId,
    parameters: record(event.payload.parameters),
    priorityScore: ratioOptional(event.payload.priorityScore),
    rationale: text(event.payload.rationale) ?? text(event.payload.impactSummary) ?? event.eventType,
    strategy: recommendationStrategy(text(event.payload.strategy)),
    targetObjectIds: stringList(event.payload.targetObjectIds),
    title: text(event.payload.title) ?? "Recommended action"
  };
}

function recommendationFromProposalAction(
  action: SimulationProposalEvidenceAction,
  event: SimulationEvent | undefined
): TownRecommendation {
  return {
    actionTypeId: action.actionTypeId,
    confidence: ratio(action.confidence ?? event?.payload.confidence, 0.5),
    evidenceEventId: action.eventId,
    evidenceSource: "proposal_evidence",
    estimatedCost: numberOptional(action.estimatedCost) ?? numberOptional(event?.payload.estimatedCost),
    expectedUnmetDemandAfter: numberOptional(event?.payload.expectedUnmetDemandAfter),
    expectedUnmetDemandReduction: numberOptional(event?.payload.expectedUnmetDemandReduction),
    id: action.eventId,
    parameters: { ...action.parameters },
    priorityScore: ratioOptional(action.priorityScore) ?? ratioOptional(event?.payload.priorityScore),
    rationale: text(event?.payload.rationale) ?? text(event?.payload.impactSummary) ?? `Evidence-backed ${action.actionTypeId}`,
    strategy: recommendationStrategy(action.strategy ?? text(event?.payload.strategy)),
    targetObjectIds: [...action.targetObjectIds],
    title: action.title ?? text(event?.payload.title) ?? "Recommended action"
  };
}

function mapWorldResources(
  fallback: readonly ResourceMeter[],
  resources: readonly SimulationTownStatusResourceMetric[]
): readonly ResourceMeter[] {
  const byKind = new Map<ResourceKind, SimulationTownStatusResourceMetric>();
  for (const resource of resources) {
    const kind = resourceKind(resource.resourceKind);
    if (kind) byKind.set(kind, resource);
  }
  return fallback.map((meter) => {
    const resource = byKind.get(meter.kind);
    if (!resource) return meter;
    const metadata = RESOURCE_LABELS[meter.kind];
    const capacity = numberFrom(resource.capacity, metadata.capacity);
    return {
      ...meter,
      label: metadata.label,
      unit: resource.unit ?? metadata.unit,
      current: clamp(resource.metricValue, 0, capacity),
      capacity,
      trendPerHour: numberFrom(resource.trendPerHour, meter.trendPerHour),
      warningAt: metadata.warningAt
    };
  });
}

function mapResources(fallback: readonly ResourceMeter[], metrics: Map<string, SimulationMetric>): readonly ResourceMeter[] {
  return fallback.map((meter) => {
    const metric = resourceMetric(meter.kind, metrics);
    if (!metric) return meter;
    const metadata = RESOURCE_LABELS[meter.kind];
    const capacity = numberFrom(metric.dimensions.capacity, metadata.capacity);
    return {
      ...meter,
      label: metadata.label,
      unit: metric.unit ?? metadata.unit,
      current: clamp(metric.metricValue, 0, capacity),
      capacity,
      trendPerHour: numberFrom(metric.dimensions.trendPerHour, meter.trendPerHour),
      warningAt: numberFrom(metric.dimensions.warningAt, metadata.warningAt)
    };
  });
}

function mapPolicyAffordability(metrics: Map<string, SimulationMetric>): TownPolicyAffordability | undefined {
  const recommendationCount = metricValue(metrics, "town.policy.affordability.recommendation_count");
  if (recommendationCount === undefined) return undefined;
  const stateMetric = metrics.get("town.policy.affordability.state");
  return {
    affordableCount: metricValue(metrics, "town.policy.affordability.affordable_count") ?? 0,
    budgetCurrent: metricValue(metrics, "town.policy.affordability.budget_current") ?? 0,
    budgetWarningLevel: metricValue(metrics, "town.policy.affordability.budget_warning_level") ?? 0,
    recommendationCount,
    state: policyAffordabilityState(text(stateMetric?.dimensions.state), stateMetric?.metricValue),
    topCost: metricValue(metrics, "town.policy.affordability.top_cost") ?? 0,
    totalCost: metricValue(metrics, "town.policy.affordability.total_cost") ?? 0,
    unaffordableCount: metricValue(metrics, "town.policy.affordability.unaffordable_count") ?? 0
  };
}

function mapPolicyEffectEvidence(
  metrics: Map<string, SimulationMetric>,
  rows: readonly SimulationObjectState[]
): TownPolicyEffectEvidenceBackendSummary | undefined {
  const rowSummary = policyEffectRowsSummary(rows);
  const active = Math.max(metricValue(metrics, "town.policy.effects.active") ?? 0, rowSummary.activeEffectCount);
  if (active <= 0 && metricValue(metrics, "town.policy.effects.active") === undefined) return undefined;
  const stateMetric = metrics.get("town.policy.effects.evidence_coverage_state");
  const metricEvidenceBacked = metricValue(metrics, "town.policy.effects.evidence_backed_count")
    ?? numberOptional(metrics.get("town.policy.effects.active")?.dimensions.evidenceBackedEffectCount)
    ?? 0;
  const evidenceBacked = Math.max(metricEvidenceBacked, rowSummary.evidenceBackedEffectCount);
  const metricMissing = metricValue(metrics, "town.policy.effects.missing_evidence_count")
    ?? numberOptional(metrics.get("town.policy.effects.active")?.dimensions.missingEvidenceEffectCount)
    ?? Math.max(0, active - evidenceBacked);
  const missing = rowSummary.activeEffectCount > metricEvidenceBacked
    ? Math.max(rowSummary.missingEvidenceEffectCount, Math.max(0, active - evidenceBacked))
    : metricMissing;
  return {
    activeEffectCount: active,
    evidenceBackedEffectCount: evidenceBacked,
    missingEvidenceEffectCount: missing,
    state: policyEvidenceState(text(stateMetric?.dimensions.state), stateMetric?.metricValue, active, missing)
  };
}

function mapPolicyLifecycle(
  metrics: Map<string, SimulationMetric>,
  rows: readonly SimulationObjectState[]
): TownPolicyLifecycleBackendSummary | undefined {
  const rowSummary = policyEffectRowsSummary(rows);
  const stateMetric = metrics.get("town.policy.lifecycle.state");
  const metricActive = numberOptional(stateMetric?.dimensions.activeEffectCount)
    ?? metricValue(metrics, "town.policy.effects.active")
    ?? 0;
  const active = Math.max(metricActive, rowSummary.activeEffectCount);
  if (active <= 0 && metricValue(metrics, "town.policy.effects.active") === undefined && rowSummary.activeEffectCount <= 0) return undefined;
  const metricPriorityScored = metricValue(metrics, "town.policy.lifecycle.priority_scored_count")
    ?? numberOptional(stateMetric?.dimensions.priorityScoredEffectCount)
    ?? 0;
  const priorityScored = Math.max(metricPriorityScored, rowSummary.priorityScoredEffectCount);
  const metricAveragePriorityScore = numberOptional(stateMetric?.dimensions.averagePriorityScore)
    ?? metricValue(metrics, "town.policy.lifecycle.average_priority_score");
  const averagePriorityScore = rowSummary.priorityScoredEffectCount > metricPriorityScored
    ? rowSummary.averagePriorityScore
    : metricAveragePriorityScore;
  const maxRemainingTicks = Math.max(
    metricValue(metrics, "town.policy.lifecycle.max_remaining_ticks")
      ?? numberOptional(stateMetric?.dimensions.maxRemainingTicks)
      ?? 0,
    rowSummary.maxRemainingTicks
  );
  return {
    activeEffectCount: active,
    averagePriorityScore: averagePriorityScore === undefined || priorityScored <= 0 ? undefined : clamp(averagePriorityScore, 0, 1),
    maxRemainingTicks,
    priorityScoredEffectCount: priorityScored,
    state: policyLifecycleState(text(stateMetric?.dimensions.state), stateMetric?.metricValue, active, maxRemainingTicks)
  };
}

function mapFacilityBottleneck(metrics: Map<string, SimulationMetric>): TownFacilityBottleneckBackendSummary | undefined {
  const count = metricValue(metrics, "town.facility_bottleneck.count");
  if (count === undefined) return undefined;
  const stateMetric = metrics.get("town.facility_bottleneck.state");
  const topKind = facilityKind(text(stateMetric?.dimensions.topFacilityKind), "market");
  return {
    bottleneckCount: count,
    shortageResources: resourceKindsFromPipe(text(stateMetric?.dimensions.shortageResources)),
    state: facilityBottleneckState(text(stateMetric?.dimensions.state), stateMetric?.metricValue),
    topFacilityId: text(stateMetric?.dimensions.topFacilityId),
    topFacilityKind: text(stateMetric?.dimensions.topFacilityKind) ? topKind : undefined,
    topFacilityLabel: text(stateMetric?.dimensions.topFacilityLabel),
    topLoadLoss: metricValue(metrics, "town.facility_bottleneck.top_load_loss") ?? 0,
    topResourceKinds: resourceKindsFromPipe(text(stateMetric?.dimensions.topResourceKinds)),
    topScore: metricValue(metrics, "town.facility_bottleneck.top_score") ?? 0,
    totalLoadLoss: metricValue(metrics, "town.facility_bottleneck.total_load_loss") ?? 0
  };
}

function policyEffectRowsSummary(rows: readonly SimulationObjectState[]): {
  readonly activeEffectCount: number;
  readonly averagePriorityScore?: number;
  readonly evidenceBackedEffectCount: number;
  readonly maxRemainingTicks: number;
  readonly missingEvidenceEffectCount: number;
  readonly priorityScoredEffectCount: number;
} {
  const activeRows = rows.filter((row) => text(row.state.status) === "active");
  const priorityScores = activeRows
    .map((row) => ratioOptional(row.state.priorityScore))
    .filter((score): score is number => score !== undefined);
  const evidenceBackedEffectCount = activeRows.filter((row) => text(row.state.evidenceEventId) || text(row.state.evidenceSource)).length;
  return {
    activeEffectCount: activeRows.length,
    averagePriorityScore: priorityScores.length ? Math.round(priorityScores.reduce((sum, score) => sum + score, 0) / priorityScores.length * 1000) / 1000 : undefined,
    evidenceBackedEffectCount,
    maxRemainingTicks: activeRows.reduce((max, row) => Math.max(max, Math.round(numberFrom(row.derivedMetrics.remainingTicks, numberFrom(row.state.remainingTicks, 0)))), 0),
    missingEvidenceEffectCount: Math.max(0, activeRows.length - evidenceBackedEffectCount),
    priorityScoredEffectCount: priorityScores.length
  };
}

function metricValue(metrics: Map<string, SimulationMetric>, metricKey: string): number | undefined {
  const value = metrics.get(metricKey)?.metricValue;
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

function facilityBottleneckState(value: string | undefined, metricValue: number | undefined): TownFacilityBottleneckBackendSummary["state"] {
  if (value === "clear" || value === "watch" || value === "critical") return value;
  if (metricValue === 2) return "critical";
  if (metricValue === 1) return "watch";
  return "clear";
}

function policyEvidenceState(
  value: string | undefined,
  metricValue: number | undefined,
  activeEffectCount = 0,
  missingEvidenceEffectCount = 0
): TownPolicyEffectEvidenceBackendSummary["state"] {
  if (activeEffectCount <= 0) return "clear";
  if (missingEvidenceEffectCount > 0) return "missing";
  if (value === "clear" || value === "covered" || value === "missing") return value;
  if (metricValue === 2) return "covered";
  if (metricValue === 1) return "missing";
  return "clear";
}

function policyLifecycleState(
  value: string | undefined,
  metricValue: number | undefined,
  activeEffectCount = 0,
  maxRemainingTicks = 0
): TownPolicyLifecycleBackendSummary["state"] {
  if (activeEffectCount <= 0) return "clear";
  if (maxRemainingTicks <= 1) return "expiring";
  if (value === "clear" || value === "active" || value === "expiring") return value;
  if (metricValue === 2) return "active";
  if (metricValue === 1) return "expiring";
  return "clear";
}

function policyAffordabilityState(value: string | undefined, metricValue: number | undefined): TownPolicyAffordability["state"] {
  if (value === "clear" || value === "watch" || value === "critical") return value;
  if (metricValue === 2) return "critical";
  if (metricValue === 1) return "watch";
  return "clear";
}

function mapRunHealth(metrics: Map<string, SimulationMetric>): TownRunHealth | undefined {
  const score = metricValue(metrics, "town.run.health.score");
  if (score === undefined) return undefined;
  const stateMetric = metrics.get("town.run.health.state");
  return {
    blockers: metricValue(metrics, "town.run.health.blockers") ?? 0,
    score,
    state: runHealthState(text(stateMetric?.dimensions.state), stateMetric?.metricValue),
    watches: metricValue(metrics, "town.run.health.watches") ?? 0
  };
}

function runHealthState(value: string | undefined, metricValue: number | undefined): TownRunHealth["state"] {
  if (value === "ready" || value === "watch" || value === "blocked") return value;
  if (metricValue === 2) return "blocked";
  if (metricValue === 1) return "watch";
  return "ready";
}

function mapResidentBehaviorIntent(metrics: Map<string, SimulationMetric>): TownResidentBehaviorIntentBackendSummary | undefined {
  const totalResidents = metricValue(metrics, "town.resident.behavior.intent.resident_count");
  if (totalResidents === undefined) return undefined;
  const stateMetric = metrics.get("town.resident.behavior.intent.attention_state");
  return {
    attentionState: behaviorAttentionState(text(stateMetric?.dimensions.state), stateMetric?.metricValue),
    highPriorityCount: metricValue(metrics, "town.resident.behavior.intent.high_priority_count") ?? 0,
    reviewIdentityCount: metricValue(metrics, "town.resident.behavior.intent.review_identity_count") ?? 0,
    seekCareCount: metricValue(metrics, "town.resident.behavior.intent.seek_care_count") ?? 0,
    stabilizeHouseholdCount: metricValue(metrics, "town.resident.behavior.intent.stabilize_household_count") ?? 0,
    totalResidents,
    workOrCommuteCount: metricValue(metrics, "town.resident.behavior.intent.work_or_commute_count") ?? 0
  };
}

function mapResidentBehaviorCoverage(metrics: Map<string, SimulationMetric>): TownResidentBehaviorCoverageBackendSummary | undefined {
  const totalIntentCount = metricValue(metrics, "town.resident.behavior.total_intent_count");
  if (totalIntentCount === undefined) return undefined;
  const stateMetric = metrics.get("town.resident.behavior.coverage_state");
  const highIntentCount = metricValue(metrics, "town.resident.behavior.high_priority_total") ?? 0;
  const highCoveredCount = metricValue(metrics, "town.resident.behavior.high_priority_covered") ?? 0;
  return {
    coveredCount: metricValue(metrics, "town.resident.behavior.covered_count") ?? 0,
    highCoveredCount,
    highIntentCount,
    missedHighCount: metricValue(metrics, "town.resident.behavior.high_priority_missed") ?? Math.max(0, highIntentCount - highCoveredCount),
    state: behaviorCoverageState(text(stateMetric?.dimensions.state), stateMetric?.metricValue),
    totalIntentCount
  };
}

function behaviorAttentionState(value: string | undefined, metricValue: number | undefined): TownResidentBehaviorIntentBackendSummary["attentionState"] {
  if (value === "stable" || value === "watch" || value === "risk") return value;
  if (metricValue === 2) return "risk";
  if (metricValue === 1) return "watch";
  return "stable";
}

function behaviorCoverageState(value: string | undefined, metricValue: number | undefined): TownResidentBehaviorCoverageBackendSummary["state"] {
  if (value === "idle" || value === "covered" || value === "partial" || value === "missed") return value;
  if (metricValue === 3) return "covered";
  if (metricValue === 2) return "partial";
  if (metricValue === 1) return "missed";
  return "idle";
}

function mapResidentCareQueue(metrics: Map<string, SimulationMetric>): TownResidentCareQueueBackendSummary | undefined {
  const residentCount = metricValue(metrics, "town.resident.care_queue.resident_count");
  if (residentCount === undefined) return undefined;
  const stateMetric = metrics.get("town.resident.care_queue.state");
  return {
    criticalCount: metricValue(metrics, "town.resident.care_queue.critical_count") ?? 0,
    queueState: queueState(text(stateMetric?.dimensions.state), stateMetric?.metricValue),
    residentCount,
    watchCount: metricValue(metrics, "town.resident.care_queue.watch_count") ?? 0
  };
}

function mapResidentHouseholdPressure(metrics: Map<string, SimulationMetric>): TownResidentHouseholdPressureBackendSummary | undefined {
  const householdCount = metricValue(metrics, "town.resident.household_pressure.household_count");
  if (householdCount === undefined) return undefined;
  const stateMetric = metrics.get("town.resident.household_pressure.state");
  return {
    criticalCount: metricValue(metrics, "town.resident.household_pressure.critical_count") ?? 0,
    householdCount,
    queueState: queueState(text(stateMetric?.dimensions.state), stateMetric?.metricValue),
    watchCount: metricValue(metrics, "town.resident.household_pressure.watch_count") ?? 0
  };
}

function mapResidentCareEffectiveness(metrics: Map<string, SimulationMetric>): TownResidentCareEffectivenessBackendSummary | undefined {
  const affectedTargets = metricValue(metrics, "town.resident.care_effectiveness.affected_targets");
  if (affectedTargets === undefined) return undefined;
  const stateMetric = metrics.get("town.resident.care_effectiveness.state");
  return {
    affectedTargets,
    improvedTargets: metricValue(metrics, "town.resident.care_effectiveness.improved_targets") ?? 0,
    runsWithOutcome: metricValue(metrics, "town.resident.care_effectiveness.runs_with_outcome") ?? 0,
    serviceNeedDelta: metricValue(metrics, "town.resident.care_effectiveness.service_need_delta") ?? 0,
    state: residentCareEffectivenessState(text(stateMetric?.dimensions.state), stateMetric?.metricValue),
    stressDelta: metricValue(metrics, "town.resident.care_effectiveness.stress_delta") ?? 0,
    worsenedTargets: metricValue(metrics, "town.resident.care_effectiveness.worsened_targets") ?? 0
  };
}

function residentCareEffectivenessState(value: string | undefined, metricValue: number | undefined): TownResidentCareEffectivenessBackendSummary["state"] {
  if (value === "empty" || value === "effective" || value === "mixed" || value === "worsening") return value;
  if (metricValue === 3) return "worsening";
  if (metricValue === 2) return "mixed";
  if (metricValue === 1) return "effective";
  return "empty";
}

function mapResidentDossierQueue(metrics: Map<string, SimulationMetric>): TownResidentDossierQueueBackendSummary | undefined {
  const totalResidents = metricValue(metrics, "town.resident.dossier_queue.total_residents");
  if (totalResidents === undefined) return undefined;
  const stateMetric = metrics.get("town.resident.dossier_queue.state");
  return {
    activeCount: metricValue(metrics, "town.resident.dossier_queue.active_count") ?? 0,
    queueState: dossierQueueState(text(stateMetric?.dimensions.state), stateMetric?.metricValue),
    quietCount: metricValue(metrics, "town.resident.dossier_queue.quiet_count") ?? 0,
    riskCount: metricValue(metrics, "town.resident.dossier_queue.risk_count") ?? 0,
    reviewedRiskCount: metricValue(metrics, "town.resident.dossier_queue.reviewed_risk_count") ?? 0,
    totalResidents,
    unreviewedRiskCount: metricValue(metrics, "town.resident.dossier_queue.unreviewed_risk_count") ?? 0
  };
}

function mapResidentOntologyReadiness(metrics: Map<string, SimulationMetric>): TownResidentOntologyReadinessBackendSummary | undefined {
  const totalResidents = metricValue(metrics, "town.resident.ontology.total_residents");
  if (totalResidents === undefined) return undefined;
  const stateMetric = metrics.get("town.resident.ontology.state");
  return {
    districtLinkedCount: metricValue(metrics, "town.resident.ontology.district_linked_count") ?? 0,
    householdLinkedCount: metricValue(metrics, "town.resident.ontology.household_linked_count") ?? 0,
    missingCount: metricValue(metrics, "town.resident.ontology.missing_count") ?? 0,
    ontologyLinkedCount: metricValue(metrics, "town.resident.ontology.ontology_linked_count") ?? 0,
    state: ontologyReadinessState(text(stateMetric?.dimensions.state), stateMetric?.metricValue),
    totalResidents,
    traitReadyCount: metricValue(metrics, "town.resident.ontology.trait_ready_count") ?? 0,
    uniqueOntologyTypeCount: metricValue(metrics, "town.resident.ontology.unique_type_count") ?? 0
  };
}

function mapResidentIdentityContinuity(metrics: Map<string, SimulationMetric>): TownResidentIdentityContinuityBackendSummary | undefined {
  const totalResidents = metricValue(metrics, "town.resident.identity_continuity.total_residents");
  if (totalResidents === undefined) return undefined;
  const stateMetric = metrics.get("town.resident.identity_continuity.state");
  return {
    enteredCount: metricValue(metrics, "town.resident.identity_continuity.entered_count") ?? 0,
    exitedCount: metricValue(metrics, "town.resident.identity_continuity.exited_count") ?? 0,
    householdChangedCount: metricValue(metrics, "town.resident.identity_continuity.household_changed_count") ?? 0,
    locationChangedCount: metricValue(metrics, "town.resident.identity_continuity.location_changed_count") ?? 0,
    ontologyChangedCount: metricValue(metrics, "town.resident.identity_continuity.ontology_changed_count") ?? 0,
    phaseChangedCount: metricValue(metrics, "town.resident.identity_continuity.phase_changed_count") ?? 0,
    retainedCount: metricValue(metrics, "town.resident.identity_continuity.retained_count") ?? 0,
    state: identityContinuityState(text(stateMetric?.dimensions.state), stateMetric?.metricValue),
    totalResidents,
    traitSeedChangedCount: metricValue(metrics, "town.resident.identity_continuity.trait_seed_changed_count") ?? 0
  };
}

function mapResidentLifecycle(metrics: Map<string, SimulationMetric>): TownResidentLifecycleBackendSummary | undefined {
  const eventCount = metricValue(metrics, "town.resident.lifecycle.event_count");
  if (eventCount === undefined) return undefined;
  const stateMetric = metrics.get("town.resident.lifecycle.state");
  return {
    enteredCount: metricValue(metrics, "town.resident.lifecycle.entered_count") ?? 0,
    eventCount,
    exitedCount: metricValue(metrics, "town.resident.lifecycle.exited_count") ?? 0,
    identityDriftCount: metricValue(metrics, "town.resident.lifecycle.identity_drift_count") ?? 0,
    movedCount: metricValue(metrics, "town.resident.lifecycle.moved_count") ?? 0,
    phaseChangedCount: metricValue(metrics, "town.resident.lifecycle.phase_changed_count") ?? 0,
    state: lifecycleState(text(stateMetric?.dimensions.state), stateMetric?.metricValue)
  };
}

function mapResidentServiceOutcome(metrics: Map<string, SimulationMetric>): TownResidentServiceOutcomeBackendSummary | undefined {
  const demandCount = metricValue(metrics, "town.resident.service_outcome.demand_count");
  if (demandCount === undefined) return undefined;
  const stateMetric = metrics.get("town.resident.service_outcome.state");
  const evidenceStateMetric = metrics.get("town.resident.service_outcome.evidence_state");
  return {
    capacity: metricValue(metrics, "town.resident.service_outcome.capacity") ?? 0,
    demandCount,
    evidenceEventCount: metricValue(metrics, "town.resident.service_outcome.evidence_event_count") ?? 0,
    evidenceState: serviceEvidenceState(text(evidenceStateMetric?.dimensions.state), evidenceStateMetric?.metricValue),
    missingEvidenceCount: metricValue(metrics, "town.resident.service_outcome.missing_evidence_count") ?? 0,
    servedCount: metricValue(metrics, "town.resident.service_outcome.served_count") ?? 0,
    state: serviceOutcomeState(text(stateMetric?.dimensions.state), stateMetric?.metricValue),
    utilization: metricValue(metrics, "town.resident.service_outcome.utilization") ?? 0,
    waitingCount: metricValue(metrics, "town.resident.service_outcome.waiting_count") ?? 0
  };
}

function mapResidentPolicyEffects(metrics: Map<string, SimulationMetric>): TownResidentPolicyEffectsBackendSummary | undefined {
  const activeCount = metricValue(metrics, "town.resident.policy_effects.active_count");
  if (activeCount === undefined) return undefined;
  const stateMetric = metrics.get("town.resident.policy_effects.state");
  return {
    activeCount,
    householdIncomeCount: metricValue(metrics, "town.resident.policy_effects.household_income_count") ?? 0,
    residentReliefCount: metricValue(metrics, "town.resident.policy_effects.resident_relief_count") ?? 0,
    serviceCount: metricValue(metrics, "town.resident.policy_effects.service_count") ?? 0,
    state: residentPolicyEffectsState(text(stateMetric?.dimensions.state), stateMetric?.metricValue)
  };
}

function mapResidentSelection(
  metrics: Map<string, SimulationMetric>,
  events: readonly SimulationEvent[]
): TownResidentSelectionBackendSummary | undefined {
  const focusMetric = metrics.get("town.resident.selection.focus");
  if (!focusMetric) return undefined;
  const focusEvent = latestResidentSelectionFocusEvent(events);
  return {
    attentionState: residentStateViewAttentionState(text(focusMetric.dimensions.attentionState), numberOptional(focusMetric.dimensions.attentionStateValue)),
    evidenceEventId: focusEvent?.eventId,
    evidenceSource: focusEvent ? "policy_event" : undefined,
    focusedResidentId: text(focusMetric.dimensions.residentId),
    focusedResidentLabel: text(focusMetric.dimensions.residentLabel),
    manualActionId: residentSelectionManualActionId(text(focusMetric.dimensions.manualActionId), text(focusMetric.dimensions.reason)),
    pressureScore: focusMetric.metricValue,
    reason: residentSelectionReason(text(focusMetric.dimensions.reason))
  };
}

function latestResidentSelectionFocusEvent(events: readonly SimulationEvent[]): SimulationEvent | undefined {
  return events
    .filter((event) => event.eventType === "town.resident.selection.focus")
    .sort((left, right) => right.tickIndex - left.tickIndex || right.eventIndex - left.eventIndex)[0];
}

function mapResidentStateView(metrics: Map<string, SimulationMetric>): TownResidentStateViewBackendSummary | undefined {
  const totalResidents = metricValue(metrics, "town.resident.state_view.total_residents");
  if (totalResidents === undefined) return undefined;
  const stateMetric = metrics.get("town.resident.state_view.attention_state");
  return {
    attentionState: residentStateViewAttentionState(text(stateMetric?.dimensions.state), stateMetric?.metricValue),
    linkedIdentityCount: metricValue(metrics, "town.resident.state_view.linked_identity_count") ?? 0,
    partialIdentityCount: metricValue(metrics, "town.resident.state_view.partial_identity_count") ?? 0,
    riskCount: metricValue(metrics, "town.resident.state_view.risk_count") ?? 0,
    totalResidents,
    unlinkedIdentityCount: metricValue(metrics, "town.resident.state_view.unlinked_identity_count") ?? 0,
    unreviewedRiskCount: metricValue(metrics, "town.resident.state_view.unreviewed_risk_count") ?? 0,
    watchCount: metricValue(metrics, "town.resident.state_view.watch_count") ?? 0
  };
}

function residentSelectionReason(value: string | undefined): TownResidentSelectionBackendSummary["reason"] {
  if (value === "care_pressure" || value === "default" || value === "identity_risk" || value === "watch") return value;
  return "default";
}

function residentSelectionManualActionId(
  value: string | undefined,
  reason: string | undefined
): TownResidentSelectionBackendSummary["manualActionId"] {
  if (value === "resident_dossier_review" || value === "resident_relief") return value;
  return reason === "identity_risk" ? "resident_dossier_review" : "resident_relief";
}

function identityContinuityState(value: string | undefined, metricValue: number | undefined): TownResidentIdentityContinuityBackendSummary["state"] {
  if (value === "baseline" || value === "stable" || value === "watch" || value === "broken") return value;
  if (metricValue === 3) return "broken";
  if (metricValue === 2) return "watch";
  if (metricValue === 1) return "stable";
  return "baseline";
}

function lifecycleState(value: string | undefined, metricValue: number | undefined): TownResidentLifecycleBackendSummary["state"] {
  if (value === "baseline" || value === "quiet" || value === "active" || value === "risk") return value;
  if (metricValue === 3) return "risk";
  if (metricValue === 2) return "active";
  if (metricValue === 1) return "quiet";
  return "baseline";
}

function serviceOutcomeState(value: string | undefined, metricValue: number | undefined): TownResidentServiceOutcomeBackendSummary["state"] {
  if (value === "idle" || value === "served" || value === "queued" || value === "overloaded") return value;
  if (metricValue === 3) return "overloaded";
  if (metricValue === 2) return "queued";
  if (metricValue === 1) return "served";
  return "idle";
}

function serviceEvidenceState(value: string | undefined, metricValue: number | undefined): TownResidentServiceOutcomeBackendSummary["evidenceState"] {
  if (value === "clear" || value === "covered" || value === "missing") return value;
  if (metricValue === 2) return "covered";
  if (metricValue === 1) return "missing";
  return "clear";
}

function residentPolicyEffectsState(value: string | undefined, metricValue: number | undefined): TownResidentPolicyEffectsBackendSummary["state"] {
  if (value === "idle" || value === "active" || value === "broad") return value;
  if (metricValue === 2) return "broad";
  if (metricValue === 1) return "active";
  return "idle";
}

function residentStateViewAttentionState(value: string | undefined, metricValue: number | undefined): TownResidentStateViewBackendSummary["attentionState"] {
  if (value === "stable" || value === "watch" || value === "risk") return value;
  if (metricValue === 2) return "risk";
  if (metricValue === 1) return "watch";
  return "stable";
}

function dossierQueueState(value: string | undefined, metricValue: number | undefined): TownResidentDossierQueueBackendSummary["queueState"] {
  if (value === "clear" || value === "active" || value === "risk") return value;
  if (metricValue === 2) return "risk";
  if (metricValue === 1) return "active";
  return "clear";
}

function ontologyReadinessState(value: string | undefined, metricValue: number | undefined): TownResidentOntologyReadinessBackendSummary["state"] {
  if (value === "ready" || value === "watch" || value === "blocking") return value;
  if (metricValue === 2) return "blocking";
  if (metricValue === 1) return "watch";
  return "ready";
}

function queueState(value: string | undefined, metricValue: number | undefined): "clear" | "watch" | "critical" {
  if (value === "clear" || value === "watch" || value === "critical") return value;
  if (metricValue === 2) return "critical";
  if (metricValue === 1) return "watch";
  return "clear";
}

function serviceQueueState(value: string | undefined, fallback: "clear" | "watch" | "critical" | undefined): "clear" | "watch" | "critical" | undefined {
  if (value === "clear" || value === "watch" || value === "critical") return value;
  return fallback;
}

function resourceMetric(kind: ResourceKind, metrics: Map<string, SimulationMetric>): SimulationMetric | undefined {
  return (
    metrics.get(`town.resource.${kind}`) ??
    metrics.get(`resource.${kind}`) ??
    metrics.get(`resource.${kind}.current`) ??
    [...metrics.values()].find((metric) => metric.dimensions.resourceKind === kind)
  );
}

function mapWorldDistrict(district: SimulationTownWorldDistrict, fallback: TownDistrict): TownDistrict {
  return {
    ...fallback,
    id: district.districtId,
    name: district.label ?? text(district.state.name) ?? fallback.name,
    kind: districtKind(district.kind ?? text(district.state.kind) ?? text(district.state.districtKind), fallback.kind),
    x: numberFrom(district.position?.x, numberFrom(district.state.x, fallback.x)),
    y: numberFrom(district.position?.y, numberFrom(district.state.y, fallback.y)),
    width: numberFrom(district.size?.width, numberFrom(district.state.width, fallback.width)),
    height: numberFrom(district.size?.height, numberFrom(district.state.height, fallback.height)),
    population: numberFrom(district.population, numberFrom(district.state.population, fallback.population)),
    employment: ratio(district.employment ?? district.state.employment, fallback.employment),
    health: ratio(district.health ?? district.state.health, fallback.health),
    stress: ratio(district.stress ?? district.state.stress, fallback.stress)
  };
}

function mapDistrict(row: SimulationObjectState, fallback: TownDistrict): TownDistrict {
  const state = row.state;
  const kind = districtKind(text(state.kind) ?? text(state.districtKind), fallback.kind);
  return {
    ...fallback,
    id: row.objectId,
    name: text(state.name) ?? fallback.name,
    kind,
    x: numberFrom(state.x, fallback.x),
    y: numberFrom(state.y, fallback.y),
    width: numberFrom(state.width, fallback.width),
    height: numberFrom(state.height, fallback.height),
    population: numberFrom(state.population, fallback.population),
    employment: ratio(state.employment, fallback.employment),
    health: ratio(state.health, fallback.health),
    stress: ratio(state.stress, fallback.stress)
  };
}

function mapWorldFacility(facility: SimulationTownWorldFacility, fallback: TownFacility): TownFacility {
  return {
    ...fallback,
    id: facility.facilityId,
    name: facility.label ?? text(facility.state.name) ?? fallback.name,
    kind: facilityKind(facility.kind ?? text(facility.state.kind) ?? text(facility.state.facilityKind), fallback.kind),
    x: numberFrom(facility.position?.x, numberFrom(facility.state.x, fallback.x)),
    y: numberFrom(facility.position?.y, numberFrom(facility.state.y, fallback.y)),
    load: ratio(facility.load ?? facility.state.load, fallback.load),
    serviceCapacity: numberOptional(facility.state.serviceCapacity) ?? fallback.serviceCapacity,
    serviceDemandCount: numberOptional(facility.state.serviceDemandCount) ?? fallback.serviceDemandCount,
    serviceQueueState: serviceQueueState(text(facility.state.serviceQueueState), fallback.serviceQueueState),
    serviceServedCount: numberOptional(facility.state.serviceServedCount) ?? fallback.serviceServedCount,
    serviceWaitingCount: numberOptional(facility.state.serviceWaitingCount) ?? fallback.serviceWaitingCount
  };
}

function mapFacility(row: SimulationObjectState, fallback: TownFacility): TownFacility {
  const state = row.state;
  return {
    ...fallback,
    id: row.objectId,
    name: text(state.name) ?? fallback.name,
    kind: facilityKind(text(state.kind) ?? text(state.facilityKind), fallback.kind),
    x: numberFrom(state.x, fallback.x),
    y: numberFrom(state.y, fallback.y),
    load: ratio(state.load, fallback.load),
    serviceCapacity: numberOptional(state.serviceCapacity) ?? fallback.serviceCapacity,
    serviceDemandCount: numberOptional(state.serviceDemandCount) ?? fallback.serviceDemandCount,
    serviceQueueState: serviceQueueState(text(state.serviceQueueState), fallback.serviceQueueState),
    serviceServedCount: numberOptional(state.serviceServedCount) ?? fallback.serviceServedCount,
    serviceWaitingCount: numberOptional(state.serviceWaitingCount) ?? fallback.serviceWaitingCount
  };
}

function mapEvents(events: readonly SimulationEvent[], tick: number, fallback: readonly TownEvent[]): readonly TownEvent[] {
  if (!events.length) return fallback;
  return visibleSimulationEvents(events).map((event): TownEvent => mapEvent(event, tick));
}

function mapEvent(event: SimulationEvent, tick: number): TownEvent {
  if (event.eventType === "town.resident.selection.focus") {
    return {
      id: event.eventId,
      severity: eventSeverity(event),
      title: eventTitle(event),
      detail: residentSelectionEventDetail(event),
      impactValue: numberOptional(event.payload.pressureScore),
      districtId: text(event.payload.residentId) ?? event.subjectObjectId,
      tick: event.tickIndex || tick
    };
  }
  if (event.eventType === "town.resident.service_outcome") {
    return {
      id: event.eventId,
      severity: eventSeverity(event),
      title: eventTitle(event),
      detail: residentServiceEventDetail(event),
      impactValue: numberOptional(event.payload.waitPressure),
      districtId: text(event.payload.facilityId) ?? event.subjectObjectId,
      tick: event.tickIndex || tick
    };
  }
  return {
    id: event.eventId,
    severity: eventSeverity(event),
    title: eventTitle(event),
    detail: text(event.payload.impactSummary) ?? text(event.payload.message),
    impactValue: numberOptional(event.payload.totalUnmetDemand) ?? numberOptional(event.payload.totalProduced),
    districtId: text(event.payload.districtId) ?? event.subjectObjectId,
    tick: event.tickIndex || tick
  };
}

function residentSelectionEventDetail(event: SimulationEvent): string | undefined {
  const residentLabel = text(event.payload.residentLabel);
  const manualActionId = text(event.payload.manualActionId);
  const reason = text(event.payload.reason);
  const pressureScore = numberOptional(event.payload.pressureScore);
  if (residentLabel && manualActionId && reason) {
    return `${residentLabel} -> ${manualActionId} / ${reason}${pressureScore !== undefined ? ` / score ${Math.round(pressureScore * 100)}` : ""}`;
  }
  return text(event.payload.impactSummary) ?? text(event.payload.message);
}

function residentServiceEventDetail(event: SimulationEvent): string | undefined {
  const residentLabel = text(event.payload.residentLabel);
  const type = text(event.payload.type);
  const facilityId = text(event.payload.facilityId);
  const waitPressure = numberOptional(event.payload.waitPressure);
  if (residentLabel && type && facilityId) {
    return `${residentLabel} ${type} at ${facilityId}${waitPressure !== undefined && waitPressure > 0 ? ` / wait ${Math.round(waitPressure * 100)}%` : ""}`;
  }
  return text(event.payload.impactSummary) ?? text(event.payload.message);
}

function visibleSimulationEvents(events: readonly SimulationEvent[]): readonly SimulationEvent[] {
  const pinned = uniqueEvents([
    events.find((event) => event.eventType === "town.resident.selection.focus"),
    events.find((event) => event.eventType === "town.resident.service_outcome" && text(event.payload.type) === "waiting"),
    events.find((event) => event.eventType === "town.policy.effect_cancelled" || event.eventType === "town.policy.effect_expired")
  ]);
  if (!pinned.length) return events.slice(0, 6);
  const pinnedIds = new Set(pinned.map((event) => event.eventId));
  return [
    ...events.filter((event) => !pinnedIds.has(event.eventId)).slice(0, Math.max(0, 6 - pinned.length)),
    ...pinned
  ];
}

function uniqueEvents(events: readonly (SimulationEvent | undefined)[]): SimulationEvent[] {
  const seen = new Set<string>();
  return events.filter((event): event is SimulationEvent => {
    if (!event || seen.has(event.eventId)) return false;
    seen.add(event.eventId);
    return true;
  });
}

function mapPolicyLevers(
  fallback: readonly PolicyLever[],
  rows: readonly SimulationObjectState[],
  currentTick: number
): readonly PolicyLever[] {
  if (!rows.length) return fallback;
  const groups = new Map<string, SimulationObjectState[]>();
  for (const row of rows) {
    if (text(row.state.status) !== "active") continue;
    const effectKind = text(row.state.effectKind) ?? "other";
    groups.set(effectKind, [...groups.get(effectKind) ?? [], row]);
  }
  if (!groups.size) return fallback;

  const mapped = fallback.map((lever): PolicyLever => {
    if (lever.id === "public-services") return policyLeverFromEffects(lever, groups.get("service"), currentTick, "");
    if (lever.id === "inventory-buffer") return policyLeverFromEffects(lever, groups.get("inventory"), currentTick, "h");
    return lever;
  });
  const residentRelief = groups.get("resident_relief");
  const householdIncome = groups.get("household_income");
  const effectLevers: PolicyLever[] = [];
  if (residentRelief?.length) {
    effectLevers.push(policyLeverFromEffects({
      id: "resident-relief",
      label: "Resident relief",
      value: 0,
      unit: ""
    }, residentRelief, currentTick, ""));
  }
  if (householdIncome?.length) {
    effectLevers.push(policyLeverFromEffects({
      id: "household-income",
      label: "Household income",
      value: 0,
      unit: ""
    }, householdIncome, currentTick, ""));
  }
  return effectLevers.length ? [...mapped, ...effectLevers] : mapped;
}

function policyLeverFromEffects(
  fallback: PolicyLever,
  rows: readonly SimulationObjectState[] | undefined,
  currentTick: number,
  unit: string
): PolicyLever {
  if (!rows?.length) return fallback;
  const intensity = rows.reduce((sum, row) => sum + numberFrom(row.derivedMetrics.effectiveIntensity, numberFrom(row.state.effectiveIntensity, numberFrom(row.derivedMetrics.intensity, numberFrom(row.state.intensity, 0)))), 0);
  const lastAppliedTick = Math.max(...rows.map((row) => Math.max(row.tickIndex, Math.round(numberFrom(row.state.lastAppliedTick, 0)))));
  const remainingTicks = Math.max(0, Math.round(rows.reduce((sum, row) => sum + numberFrom(row.derivedMetrics.remainingTicks, numberFrom(row.state.remainingTicks, 0)), 0)));
  return {
    ...fallback,
    activeEffectCount: rows.length,
    activeEffectEvidenceEventIds: uniqueStrings(rows.map((row) => text(row.state.evidenceEventId) ?? "")),
    activeEffectEvidenceSources: uniqueStrings(rows.map((row) => text(row.state.evidenceSource) ?? "")),
    activeEffectIds: rows.map((row) => row.objectId),
    activeEffectPriorityScores: rows.map((row) => ratioOptional(row.state.priorityScore)).filter((score): score is number => score !== undefined),
    effectStatus: "active",
    lastAppliedTick,
    remainingTicks,
    source: "api",
    unit: unit || fallback.unit,
    value: Math.max(0, Math.round(intensity * 1000) / 1000 || (lastAppliedTick === currentTick ? 1 : fallback.value))
  };
}

function latestMetricsByKey(metrics: readonly SimulationMetric[]): Map<string, SimulationMetric> {
  const latest = new Map<string, SimulationMetric>();
  for (const metric of mergeSimulationPolicySummaryMetrics(metrics)) {
    const existing = latest.get(metric.metricKey);
    if (!existing || existing.tickIndex <= metric.tickIndex) {
      latest.set(metric.metricKey, metric);
    }
  }
  return latest;
}

function isTownDistrictState(row: SimulationObjectState): boolean {
  const type = row.objectTypeId.toLowerCase();
  return type === "town_district" || type === "city_district" || type.endsWith("_district");
}

function isTownFacilityState(row: SimulationObjectState): boolean {
  const type = row.objectTypeId.toLowerCase();
  return type === "town_facility" || type === "city_facility" || type.endsWith("_facility");
}

function isTownResidentCohortState(row: SimulationObjectState): boolean {
  const type = row.objectTypeId.toLowerCase();
  return type === "town_resident_cohort" || type === "city_resident_cohort" || type.endsWith("_resident_cohort") || type.endsWith("_residentcohort");
}

function isTownResidentHouseholdState(row: SimulationObjectState): boolean {
  const type = row.objectTypeId.toLowerCase();
  return type === "town_resident_household" || type === "city_resident_household" || type.endsWith("_resident_household") || type.endsWith("_household");
}

function isTownResidentState(row: SimulationObjectState): boolean {
  const type = row.objectTypeId.toLowerCase();
  return type === "town_resident" || type === "town_resident_sample" || type === "city_resident" || type.endsWith("_resident") || type.endsWith("_resident_sample");
}

function isTownPolicyEffectState(row: SimulationObjectState): boolean {
  const type = row.objectTypeId.toLowerCase();
  return type === "town_policy_effect" || type === "city_policy_effect" || type.endsWith("_policy_effect") || type.endsWith("_policyeffect");
}

function simulatedHour(tick: number, startedAt: string | undefined, fallback: number): number {
  if (!startedAt) return fallback;
  const parsed = Date.parse(startedAt);
  if (!Number.isFinite(parsed)) return fallback;
  return ((new Date(parsed).getUTCHours() + tick * 0.25) % 24 + 24) % 24;
}

function eventSeverity(event: SimulationEvent): TownEvent["severity"] {
  const severity = text(event.payload.severity)?.toLowerCase();
  if (severity === "risk" || severity === "error" || severity === "critical") return "risk";
  if (severity === "watch" || severity === "warning") return "watch";
  return event.eventType.includes("risk") || event.eventType.includes("failed") ? "risk" : "info";
}

function eventTitle(event: SimulationEvent): string {
  return text(event.payload.title) ?? text(event.payload.message) ?? event.eventType;
}

function districtKind(value: string | undefined, fallback: DistrictKind): DistrictKind {
  return value && DISTRICT_KINDS.has(value as DistrictKind) ? value as DistrictKind : fallback;
}

function facilityKind(value: string | undefined, fallback: TownFacility["kind"]): TownFacility["kind"] {
  if (value === "power" || value === "water" || value === "warehouse" || value === "clinic" || value === "market") return value;
  return fallback;
}

function residentCohortKind(value: string | undefined, fallback: TownResidentCohortKind): TownResidentCohortKind {
  return value && RESIDENT_COHORT_KINDS.has(value as TownResidentCohortKind) ? value as TownResidentCohortKind : fallback;
}

function routinePhase(value: string | undefined, fallback: TownResidentSample["routinePhase"]): TownResidentSample["routinePhase"] {
  if (value === "home" || value === "commute" || value === "work" || value === "service") return value;
  return fallback;
}

function behaviorCoverage(value: string | undefined, fallback: TownResidentSample["behaviorCoverage"]): TownResidentSample["behaviorCoverage"] {
  if (value === "covered" || value === "open") return value;
  return fallback;
}

function behaviorIntent(value: string | undefined, fallback: TownResidentSample["behaviorIntent"]): TownResidentSample["behaviorIntent"] {
  if (value === "commute" || value === "recover" || value === "review_identity" || value === "seek_care" || value === "stabilize_household" || value === "work") return value;
  return fallback;
}

function behaviorPriority(value: string | undefined, fallback: TownResidentSample["behaviorPriority"]): TownResidentSample["behaviorPriority"] {
  if (value === "low" || value === "medium" || value === "high") return value;
  return fallback;
}

function residentServiceOutcome(value: string | undefined, fallback: TownResidentSample["serviceOutcome"]): TownResidentSample["serviceOutcome"] {
  if (value === "none" || value === "served" || value === "waiting") return value;
  return fallback;
}

function identityReadiness(value: string | undefined, fallback: TownResidentSample["identityReadiness"]): TownResidentSample["identityReadiness"] {
  if (value === "linked" || value === "partial" || value === "unlinked") return value;
  return fallback;
}

function mapResidentTraits(
  state: Record<string, unknown>,
  fallback: TownResidentTraits | undefined,
  resident: Parameters<typeof buildTownResidentTraits>[0]
): TownResidentTraits {
  const traits = record(state.traits);
  const resourcePriority = resourceKind(text(traits.resourcePriority) ?? text(state.resourcePriority))
    ?? fallback?.resourcePriority
    ?? buildTownResidentTraits(resident).resourcePriority;
  return {
    behaviorSeed: Math.round(numberFrom(traits.behaviorSeed, numberFrom(state.behaviorSeed, fallback?.behaviorSeed ?? buildTownResidentTraits(resident).behaviorSeed))),
    carePriority: ratioLike(traits.carePriority, ratioLike(state.carePriority, fallback?.carePriority ?? buildTownResidentTraits(resident).carePriority)),
    mobilityPreference: ratioLike(traits.mobilityPreference, ratioLike(state.mobilityPreference, fallback?.mobilityPreference ?? buildTownResidentTraits(resident).mobilityPreference)),
    resourcePriority,
    serviceDemandWeight: ratioLike(traits.serviceDemandWeight, ratioLike(state.serviceDemandWeight, fallback?.serviceDemandWeight ?? buildTownResidentTraits(resident).serviceDemandWeight)),
    stressSensitivity: ratioLike(traits.stressSensitivity, ratioLike(state.stressSensitivity, fallback?.stressSensitivity ?? buildTownResidentTraits(resident).stressSensitivity)),
    tags: stringList(traits.tags).length ? stringList(traits.tags) : stringList(state.tags).length ? stringList(state.tags) : fallback?.tags ?? buildTownResidentTraits(resident).tags
  };
}

function resourceKind(value: string | undefined): ResourceKind | undefined {
  if (value === "budget" || value === "food" || value === "labor" || value === "power" || value === "water") return value;
  return undefined;
}

function ratio(value: unknown, fallback: number): number {
  return clamp(numberFrom(value, fallback), 0, 1);
}

function ratioOptional(value: unknown): number | undefined {
  const numeric = numberOptional(value);
  return numeric === undefined ? undefined : clamp(numeric, 0, 1);
}

function ratioLike(value: unknown, fallback: number): number {
  return clamp(numberFrom(value, fallback), 0.2, 2);
}

function numberFrom(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

function numberOptional(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

function record(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value) ? { ...(value as Record<string, unknown>) } : {};
}

function stringList(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string" && item.trim().length > 0) : [];
}

function resourceKindsFromPipe(value: string | undefined): ResourceKind[] {
  if (!value) return [];
  return value
    .split("|")
    .filter((item): item is ResourceKind => item === "budget" || item === "food" || item === "labor" || item === "power" || item === "water");
}

function uniqueStrings(values: readonly string[]): string[] {
  return [...new Set(values.filter((value) => value.trim().length > 0))];
}

function recommendationStrategy(value: string | undefined): TownRecommendation["strategy"] {
  if (value === "conservative" || value === "aggressive" || value === "buffer") return value;
  return undefined;
}

function text(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}
