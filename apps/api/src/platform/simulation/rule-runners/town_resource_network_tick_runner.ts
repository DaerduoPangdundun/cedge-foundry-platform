import type {
  SimulationActionIntent,
  SimulationEventInput,
  SimulationMetricInput,
  SimulationObjectState,
  SimulationObjectStatePatch
} from "#shared/simulation";
import type { SimulationTickRunner } from "../runtime/simulation_adapters.js";
import {
  buildTownResourceNetworkTickOutput,
  type TownResourceNetworkIntervention,
  townResourceNetworkScenarioFromParameters
} from "../scenario-factories/town_resource_network_scenario_factory.js";
import type {
  OntologyResourceNetworkInventory,
  OntologyResourceNetworkRegionalScenarioDraft
} from "../snapshot-adapters/ontology_resource_network_snapshot_adapter.js";
import {
  buildTownResidentBehaviorTickOutput,
  townResidentBehaviorResidentsFromParameters
} from "./town_resident_behavior_tick_output.js";

export const TOWN_RESOURCE_NETWORK_RULE_PACK_ID = "town-resource-network-inline";
export const TOWN_RESOURCE_NETWORK_RULE_PACK_VERSION = "2026.06.27";

export function createTownResourceNetworkTickRunner(): SimulationTickRunner {
  return {
    mode: "inline",
    async advance(input) {
      const scenario = townResourceNetworkScenarioFromParameters(input.run.parameters);
      if (!scenario) {
        return {
          diagnostics: [],
          events: [],
          metrics: [],
          statePatches: []
        };
      }

      const tickIndex = input.request.tickIndex ?? input.run.currentTick + 1;
      const currentStateScenario = scenarioWithCurrentRegionInventory(scenario, input.currentState);
      const hasCurrentRegionInventory = currentStateScenario !== scenario;
      const activePolicyIntents = activePolicyIntentsFromCurrentState(input.currentState, tickIndex);
      const effectiveIntents = [
        ...activePolicyIntents,
        ...input.intents
      ];
      const output = buildTownResourceNetworkTickOutput({
        elapsedTicks: hasCurrentRegionInventory ? 1 : tickIndex,
        includeReadyEvent: false,
        interventions: interventionsFromIntents(effectiveIntents),
        scenario: currentStateScenario,
        startTickOffset: hasCurrentRegionInventory ? Math.max(0, tickIndex - 1) : 0
      });
      const resourcePressure = resourcePressureByKind(output.metrics);
      const residentBehavior = buildTownResidentBehaviorTickOutput({
        currentState: input.currentState,
        elapsedTicks: tickIndex,
        intents: effectiveIntents,
        resourcePressure,
        residents: townResidentBehaviorResidentsFromParameters(input.run.parameters)
      });
      const facilityBottleneckEvents = buildFacilityBottleneckRecommendationEvents(input.currentState, output.events);
      const facilityStatePatches = buildFacilityStatePatches(input.currentState, resourcePressure, effectiveIntents);
      const facilityBottleneckMetrics = buildFacilityBottleneckMetrics(facilityStatePatches, resourcePressure);
      const policyEffectStatePatches = buildPolicyEffectStatePatches(input.intents, input.currentState, tickIndex);
      const recommendationEvents = [
        ...output.events,
        ...facilityBottleneckEvents,
        ...residentBehavior.events
      ].filter((event) => event.eventType === "town.policy.recommendation");
      const policyAffordabilityMetrics = buildPolicyAffordabilityMetrics(output.metrics, recommendationEvents);
      const policyEffectMetrics = buildPolicyEffectMetrics(policyEffectStatePatches);
      const runHealthMetrics = buildRunHealthMetrics([
        ...output.metrics,
        ...residentBehavior.metrics,
        ...facilityBottleneckMetrics,
        ...policyAffordabilityMetrics,
        ...policyEffectMetrics
      ]);

      return {
        diagnostics: [
          {
            code: "town.resource_network.tick",
            message: `advanced town resource network tick ${tickIndex}`,
            rulePackId: TOWN_RESOURCE_NETWORK_RULE_PACK_ID,
            rulePackVersion: TOWN_RESOURCE_NETWORK_RULE_PACK_VERSION,
            source: "rule_pack"
          },
          ...(residentBehavior.summary.residentCount > 0 ? [{
            code: "town.resident_behavior.tick",
            message: `evaluated ${residentBehavior.summary.residentCount} resident behavior intent${residentBehavior.summary.residentCount === 1 ? "" : "s"}`,
            rulePackId: TOWN_RESOURCE_NETWORK_RULE_PACK_ID,
            rulePackVersion: TOWN_RESOURCE_NETWORK_RULE_PACK_VERSION,
            source: "rule_pack" as const
          }] : [])
        ],
        events: [
          ...output.events,
          ...facilityBottleneckEvents,
          ...residentBehavior.events,
          ...buildPolicyEffectEvents(policyEffectStatePatches, tickIndex)
        ],
        metrics: [
          ...output.metrics,
          ...residentBehavior.metrics,
          ...facilityBottleneckMetrics,
          ...policyAffordabilityMetrics,
          ...policyEffectMetrics,
          ...runHealthMetrics
        ],
        statePatches: [
          ...output.statePatches,
          ...facilityStatePatches,
          ...residentBehavior.statePatches,
          ...policyEffectStatePatches
        ]
      };
    }
  };
}

function buildPolicyEffectStatePatches(
  intents: readonly SimulationActionIntent[],
  currentState: readonly SimulationObjectState[],
  tickIndex: number
): SimulationObjectStatePatch[] {
  const policyIntents = intents.filter((intent) => intent.actionTypeId.startsWith("town.policy.") && intent.actionTypeId !== "town.policy.cancel_effects");
  const cancelIntents = intents.filter((intent) => intent.actionTypeId === "town.policy.cancel_effects");
  const evolvedEffects = evolveCurrentPolicyEffects(currentState, cancelIntents, tickIndex);
  if (!policyIntents.length && !evolvedEffects.length) return [];
  const nextEffects = [
    ...evolvedEffects,
    ...policyIntents.map((intent): SimulationObjectStatePatch => buildNewPolicyEffectPatch(intent, tickIndex))
  ];
  const activeEffects = nextEffects.filter((patch) => patch.state.status === "active");

  return [
    ...nextEffects,
    {
      objectId: "town-policy-controller",
      objectTypeId: "town_policy_controller",
      state: {
        activeEffectCount: activeEffects.length,
        actionTypeIds: uniqueStrings(activeEffects.map((patch) => String(patch.state.actionTypeId))),
        cancelledEffectCount: nextEffects.filter((patch) => patch.state.status === "cancelled").length,
        expiredEffectCount: nextEffects.filter((patch) => patch.state.status === "expired").length,
        lastAppliedTick: tickIndex,
        targetObjectIds: uniqueStrings(activeEffects.flatMap((patch) => stringArrayFromState(patch.state.targetObjectIds)))
      },
      derivedMetrics: {
        activeEffectCount: activeEffects.length,
        cancelledEffectCount: nextEffects.filter((patch) => patch.state.status === "cancelled").length,
        estimatedCost: round(activeEffects.reduce((sum, patch) => sum + numberFrom(patch.derivedMetrics?.estimatedCost, 0), 0)),
        expiredEffectCount: nextEffects.filter((patch) => patch.state.status === "expired").length,
        inventoryEffectCount: activeEffects.filter((patch) => patch.state.actionTypeId === "town.policy.adjust_inventory").length,
        residentReliefCount: activeEffects.filter((patch) => patch.state.actionTypeId === "town.policy.resident_relief").length,
        serviceEffectCount: activeEffects.filter((patch) => patch.state.actionTypeId === "town.policy.adjust_services").length
      }
    }
  ];
}

function buildPolicyEffectEvents(
  patches: readonly SimulationObjectStatePatch[],
  tickIndex: number
): SimulationEventInput[] {
  return patches
    .filter((patch) => patch.objectTypeId === "town_policy_effect")
    .filter((patch) => patch.state.status === "cancelled" || patch.state.status === "expired" || patch.state.lastEvaluatedTick === undefined)
    .map((patch): SimulationEventInput => {
      const status = String(patch.state.status ?? "active");
      const actionTypeId = String(patch.state.actionTypeId ?? "town.policy");
      return {
        eventType: status === "cancelled" ? "town.policy.effect_cancelled" : status === "expired" ? "town.policy.effect_expired" : "town.policy.effect_active",
        subjectObjectId: patch.objectId,
        subjectObjectTypeId: patch.objectTypeId,
        causedByActionIntentId: stringFromState(patch.state.intentId),
        payload: {
          actionTypeId,
          ...(stringFromState(patch.state.evidenceEventId) ? { evidenceEventId: stringFromState(patch.state.evidenceEventId) } : {}),
          ...(stringFromState(patch.state.evidenceSource) ? { evidenceSource: stringFromState(patch.state.evidenceSource) } : {}),
          effectKind: patch.state.effectKind,
          effectiveIntensity: numberFrom(patch.state.effectiveIntensity, 0),
          expiresAtTick: numberFrom(patch.state.expiresAtTick, tickIndex),
          intensity: numberFrom(patch.state.intensity, 0),
          ...(ratioFromState(patch.state.priorityScore) !== undefined ? { priorityScore: ratioFromState(patch.state.priorityScore) } : {}),
          remainingTicks: numberFrom(patch.state.remainingTicks, 0),
          severity: status === "cancelled" ? "watch" : status === "expired" ? "info" : "info",
          status,
          targetObjectIds: stringArrayFromState(patch.state.targetObjectIds),
          title: policyEffectEventTitle(status, actionTypeId)
        }
      };
    });
}

function buildPolicyEffectMetrics(
  patches: readonly SimulationObjectStatePatch[]
): SimulationMetricInput[] {
  if (!patches.length) return [];
  const effectPatches = patches.filter((patch) => patch.objectTypeId === "town_policy_effect");
  if (!effectPatches.length) return [];
  const active = effectPatches.filter((patch) => patch.state.status === "active");
  const cancelled = effectPatches.filter((patch) => patch.state.status === "cancelled");
  const expired = effectPatches.filter((patch) => patch.state.status === "expired");
  const evidenceBacked = active.filter((patch) => stringFromState(patch.state.evidenceEventId));
  const missingEvidenceCount = Math.max(0, active.length - evidenceBacked.length);
  const evidenceState = active.length === 0 ? "clear" : missingEvidenceCount > 0 ? "missing" : "covered";
  const maxRemainingTicks = active.reduce((max, patch) => Math.max(max, Math.round(numberFrom(patch.state.remainingTicks, patch.derivedMetrics?.remainingTicks ?? 0))), 0);
  const priorityScores = active
    .map((patch) => ratioFromState(patch.state.priorityScore))
    .filter((score): score is number => score !== undefined);
  const averagePriorityScore = priorityScores.length
    ? round(priorityScores.reduce((sum, score) => sum + score, 0) / priorityScores.length)
    : 0;
  const lifecycleState = active.length === 0 ? "clear" : maxRemainingTicks <= 1 ? "expiring" : "active";
  return [{
    dimensions: {
      cancelledEffectCount: cancelled.length,
      expiredEffectCount: expired.length,
      evidenceBackedEffectCount: evidenceBacked.length,
      evidenceCoverageState: evidenceState,
      lifecycleState,
      missingEvidenceEffectCount: missingEvidenceCount,
      priorityScoredEffectCount: priorityScores.length,
      totalEffectiveIntensity: round(active.reduce((sum, patch) => sum + numberFrom(patch.state.effectiveIntensity, 0), 0))
    },
    metricKey: "town.policy.effects.active",
    metricValue: active.length,
    scopeType: "run"
  }, {
    dimensions: { state: evidenceState },
    metricKey: "town.policy.effects.evidence_backed_count",
    metricValue: evidenceBacked.length,
    scopeType: "run"
  }, {
    dimensions: { state: evidenceState },
    metricKey: "town.policy.effects.missing_evidence_count",
    metricValue: missingEvidenceCount,
    scopeType: "run"
  }, {
    dimensions: {
      activeEffectCount: active.length,
      evidenceBackedEffectCount: evidenceBacked.length,
      missingEvidenceEffectCount: missingEvidenceCount,
      state: evidenceState
    },
    metricKey: "town.policy.effects.evidence_coverage_state",
    metricValue: evidenceState === "covered" ? 2 : evidenceState === "missing" ? 1 : 0,
    scopeType: "run"
  }, {
    dimensions: {
      activeEffectCount: active.length,
      averagePriorityScore,
      maxRemainingTicks,
      priorityScoredEffectCount: priorityScores.length,
      state: lifecycleState
    },
    metricKey: "town.policy.lifecycle.state",
    metricValue: lifecycleState === "active" ? 2 : lifecycleState === "expiring" ? 1 : 0,
    scopeType: "run"
  }, {
    dimensions: { state: lifecycleState },
    metricKey: "town.policy.lifecycle.max_remaining_ticks",
    metricValue: maxRemainingTicks,
    scopeType: "run"
  }, {
    dimensions: { state: lifecycleState },
    metricKey: "town.policy.lifecycle.priority_scored_count",
    metricValue: priorityScores.length,
    scopeType: "run"
  }, {
    dimensions: { state: lifecycleState },
    metricKey: "town.policy.lifecycle.average_priority_score",
    metricValue: averagePriorityScore,
    scopeType: "run"
  }];
}

function buildNewPolicyEffectPatch(
  intent: SimulationActionIntent,
  tickIndex: number
): SimulationObjectStatePatch {
  const effectKind = policyEffectKind(intent.actionTypeId);
  const durationTicks = policyDurationTicks(intent);
  const intensity = policyIntensity(intent);
  const remainingTicks = Math.max(0, durationTicks - 1);
  const status = remainingTicks > 0 ? "active" : "expired";
  return {
    objectId: `policy-effect:${intent.intentId}`,
    objectTypeId: "town_policy_effect",
    state: {
      actionTypeId: intent.actionTypeId,
      actorId: intent.actorId,
      actorType: intent.actorType,
      durationTicks,
      evidenceEventId: intent.evidenceEventId,
      evidenceSource: intent.evidenceSource,
      effectKind,
      effectiveIntensity: effectivePolicyIntensity(intensity, remainingTicks, durationTicks),
      expiresAtTick: tickIndex + remainingTicks,
      intensity,
      intentId: intent.intentId,
      lastAppliedTick: tickIndex,
      parameters: { ...intent.parameters },
      priorityScore: intent.priorityScore,
      remainingTicks,
      status,
      targetCount: intent.targetObjectIds.length,
      targetObjectIds: [...intent.targetObjectIds]
    },
    derivedMetrics: {
      effectiveIntensity: effectivePolicyIntensity(intensity, remainingTicks, durationTicks),
      estimatedCost: round(policyEstimatedCost(intent)),
      intensity,
      remainingTicks,
      targetCount: intent.targetObjectIds.length
    }
  };
}

function evolveCurrentPolicyEffects(
  currentState: readonly SimulationObjectState[],
  cancelIntents: readonly SimulationActionIntent[],
  tickIndex: number
): SimulationObjectStatePatch[] {
  const cancelTargets = new Set(cancelIntents.flatMap((intent) => [
    ...intent.targetObjectIds,
    ...stringArrayFromState(intent.parameters.effectIds),
    ...stringArrayFromState(intent.parameters.intentIds).map((intentId) => `policy-effect:${intentId}`)
  ]));
  return currentState
    .filter((state) => state.objectTypeId === "town_policy_effect")
    .map((state): SimulationObjectStatePatch | null => {
      const previousStatus = String(state.state.status ?? "active");
      if (previousStatus !== "active") return null;
      const remainingTicks = Math.max(0, Math.round(numberFrom(state.state.remainingTicks, numberFrom(state.derivedMetrics.remainingTicks, 0))) - 1);
      const durationTicks = Math.max(1, Math.round(numberFrom(state.state.durationTicks, remainingTicks + 1)));
      const intensity = numberFrom(state.state.intensity, numberFrom(state.derivedMetrics.intensity, 0));
      const cancelled = cancelTargets.has(state.objectId) || cancelTargets.has(String(state.state.intentId ?? ""));
      const status = cancelled ? "cancelled" : remainingTicks > 0 ? "active" : "expired";
      const effectiveIntensity = status === "active" ? effectivePolicyIntensity(intensity, remainingTicks, durationTicks) : 0;
      return {
        objectId: state.objectId,
        objectTypeId: "town_policy_effect",
        state: {
          ...state.state,
          cancelledAtTick: cancelled ? tickIndex : state.state.cancelledAtTick,
          effectiveIntensity,
          lastEvaluatedTick: tickIndex,
          remainingTicks,
          status
        },
        derivedMetrics: {
          ...state.derivedMetrics,
          effectiveIntensity,
          remainingTicks
        }
      };
    })
    .filter((patch): patch is SimulationObjectStatePatch => patch !== null);
}

function activePolicyIntentsFromCurrentState(
  currentState: readonly SimulationObjectState[],
  tickIndex: number
): SimulationActionIntent[] {
  return currentState
    .filter((state) => state.objectTypeId === "town_policy_effect" && state.state.status === "active")
    .filter((state) => Math.round(numberFrom(state.state.remainingTicks, state.derivedMetrics.remainingTicks ?? 0)) > 0)
    .map((state): SimulationActionIntent | null => {
      const actionTypeId = stringFromState(state.state.actionTypeId);
      if (!actionTypeId || actionTypeId === "town.policy.adjust_inventory") return null;
      const effectiveIntensity = numberFrom(state.state.effectiveIntensity, numberFrom(state.derivedMetrics.effectiveIntensity, numberFrom(state.state.intensity, 0)));
      const parameters = recordFromState(state.state.parameters);
      return {
        actionTypeId,
        actorId: stringFromState(state.state.actorId),
        actorType: state.state.actorType === "system" || state.state.actorType === "user" || state.state.actorType === "agent" ? state.state.actorType : "system",
        createdAt: syntheticPolicyIntentCreatedAt(tickIndex),
        evidenceEventId: stringFromState(state.state.evidenceEventId),
        evidenceSource: stringFromState(state.state.evidenceSource),
        intentId: `${state.objectId}:active:${tickIndex}`,
        parameters: decayedPolicyParameters(actionTypeId, parameters, effectiveIntensity),
        priorityScore: ratioFromState(state.state.priorityScore),
        runId: String(state.runId),
        status: "accepted",
        targetObjectIds: stringArrayFromState(state.state.targetObjectIds),
        tickIndex
      };
    })
    .filter((intent): intent is SimulationActionIntent => intent !== null);
}

function scenarioWithCurrentRegionInventory(
  scenario: OntologyResourceNetworkRegionalScenarioDraft,
  currentState: readonly SimulationObjectState[]
): OntologyResourceNetworkRegionalScenarioDraft {
  const currentInventoryByRegion = new Map<string, OntologyResourceNetworkInventory>();
  for (const state of currentState) {
    if (state.objectTypeId !== "town_district") continue;
    const inventory = inventoryFromState(state.state.inventory);
    if (inventory) currentInventoryByRegion.set(state.objectId, inventory);
  }
  if (currentInventoryByRegion.size === 0) return scenario;

  let changed = false;
  const regions = scenario.regions.map((region) => {
    const currentInventory = currentInventoryByRegion.get(region.id);
    if (!currentInventory) return region;
    changed = true;
    return {
      ...region,
      initialInventory: {
        ...region.initialInventory,
        ...currentInventory
      }
    };
  });

  return changed ? { ...scenario, regions } : scenario;
}

function interventionsFromIntents(
  intents: readonly {
    actionTypeId: string;
    parameters: Record<string, unknown>;
    targetObjectIds: readonly string[];
  }[]
): TownResourceNetworkIntervention[] {
  return intents
    .map((intent): TownResourceNetworkIntervention | null => {
      if (intent.actionTypeId === "town.policy.adjust_services") {
        return {
          kind: "service_boost",
          outputMultiplier: numberParameter(intent.parameters, "outputMultiplier", 1.5),
          regionIds: targetRegionIds(intent)
        };
      }
      if (intent.actionTypeId === "town.policy.adjust_inventory") {
        const resourceId = stringParameter(intent.parameters, "resourceId");
        if (!resourceId) return null;
        return {
          amount: numberParameter(intent.parameters, "amount", 0),
          kind: "inventory_boost",
          regionIds: targetRegionIds(intent),
          resourceId
        };
      }
      return null;
    })
    .filter((intervention): intervention is TownResourceNetworkIntervention => intervention !== null);
}

function targetRegionIds(intent: { parameters: Record<string, unknown>; targetObjectIds: readonly string[] }): string[] {
  const parameterRegions = intent.parameters.regionIds;
  if (Array.isArray(parameterRegions)) {
    return parameterRegions.filter((value): value is string => typeof value === "string" && value.trim().length > 0);
  }
  return [...intent.targetObjectIds];
}

function buildFacilityBottleneckRecommendationEvents(
  currentState: readonly SimulationObjectState[],
  resourceEvents: readonly SimulationEventInput[]
): SimulationEventInput[] {
  const inventoryRecommendation = resourceEvents.find((event) => (
    event.eventType === "town.policy.recommendation"
    && event.payload?.actionTypeId === "town.policy.adjust_inventory"
    && typeof event.payload.parameters === "object"
    && event.payload.parameters !== null
  ));
  const parameters = recordFromState(inventoryRecommendation?.payload?.parameters);
  const resourceId = stringFromState(parameters.resourceId);
  if (!inventoryRecommendation || !resourceId) return [];

  const facilities = currentState
    .filter((state) => state.objectTypeId === "town_facility")
    .map((state) => facilityCandidateFromState(state, resourceId))
    .filter((candidate): candidate is FacilityBottleneckCandidate => candidate !== undefined)
    .sort((left, right) => right.score - left.score || left.name.localeCompare(right.name));
  const facility = facilities[0];
  if (!facility) return [];

  const regionIds = nearestRegionIdsForFacility(facility, currentState);
  const amount = Math.max(1, Math.ceil(numberFrom(parameters.amount, 0)));
  const targetObjectIds = uniqueStrings([facility.objectId, ...regionIds]);
  const confidence = round(Math.max(0.58, numberFrom(inventoryRecommendation.payload?.confidence, 0.62) + Math.min(0.12, facility.score * 0.08)));
  const estimatedCost = round(Math.max(1, numberFrom(inventoryRecommendation.payload?.estimatedCost, amount * 1.2)));
  const expectedRelief = numberFrom(inventoryRecommendation.payload?.expectedUnmetDemandReduction, 0);
  return [{
    eventType: "town.policy.recommendation",
    subjectObjectId: facility.objectId,
    subjectObjectTypeId: "town_facility",
    payload: {
      actionTypeId: "town.policy.adjust_inventory",
      confidence,
      estimatedCost,
      expectedUnmetDemandAfter: inventoryRecommendation.payload?.expectedUnmetDemandAfter,
      expectedUnmetDemandReduction: inventoryRecommendation.payload?.expectedUnmetDemandReduction,
      parameters: {
        amount,
        facilityIds: [facility.objectId],
        focus: "facility_bottleneck",
        regionIds,
        resourceId
      },
      priorityScore: recommendationPriorityScore(confidence, expectedRelief, estimatedCost),
      rationale: `${facility.name} constrained by ${resourceId}; buffer ${resourceId} before facility load degrades residents.`,
      severity: facility.score >= 0.48 ? "risk" : "watch",
      strategy: facility.score >= 0.48 ? "aggressive" : "buffer",
      targetObjectIds,
      title: `Buffer ${resourceId} for ${facility.name}`
    }
  }];
}

interface FacilityBottleneckCandidate {
  readonly kind: string;
  readonly load: number;
  readonly name: string;
  readonly objectId: string;
  readonly score: number;
  readonly x: number;
  readonly y: number;
}

function facilityCandidateFromState(
  state: SimulationObjectState,
  resourceId: string
): FacilityBottleneckCandidate | undefined {
  const kind = stringFromState(state.state.kind) ?? "facility";
  if (!requiredResourcesForFacilityKind(kind).includes(resourceId)) return undefined;
  const load = Math.max(0, Math.min(1, numberFrom(state.state.load, 0)));
  const score = round(load * 0.72 + (load > 0.66 ? 0.14 : 0));
  if (score < 0.32) return undefined;
  return {
    kind,
    load,
    name: stringFromState(state.state.name) ?? state.objectId,
    objectId: state.objectId,
    score,
    x: numberFrom(state.state.x, 0),
    y: numberFrom(state.state.y, 0)
  };
}

function nearestRegionIdsForFacility(
  facility: FacilityBottleneckCandidate,
  currentState: readonly SimulationObjectState[]
): string[] {
  return currentState
    .filter((state) => state.objectTypeId === "town_district")
    .map((state) => ({
      distance: Math.hypot(
        numberFrom(state.state.x, 0) + numberFrom(state.state.width, 0) / 2 - facility.x,
        numberFrom(state.state.y, 0) + numberFrom(state.state.height, 0) / 2 - facility.y
      ),
      objectId: state.objectId
    }))
    .sort((left, right) => left.distance - right.distance)
    .slice(0, 2)
    .map((entry) => entry.objectId);
}

function requiredResourcesForFacilityKind(kind: string): readonly string[] {
  if (kind === "power") return ["power", "labor"];
  if (kind === "water") return ["water", "power", "labor"];
  if (kind === "warehouse") return ["food", "power", "labor"];
  if (kind === "clinic") return ["water", "power", "labor", "budget"];
  return ["food", "power", "labor", "budget"];
}

function buildFacilityStatePatches(
  currentState: readonly SimulationObjectState[],
  resourcePressure: Readonly<Record<string, number>>,
  intents: readonly SimulationActionIntent[]
): SimulationObjectStatePatch[] {
  return currentState
    .filter((state) => state.objectTypeId === "town_facility")
    .map((state): SimulationObjectStatePatch => {
      const kind = stringFromState(state.state.kind) ?? "facility";
      const previousLoad = Math.max(0, Math.min(1, numberFrom(state.state.load, 0)));
      const pressure = facilityResourcePressure(kind, resourcePressure);
      const relief = facilityPolicyRelief(state, currentState, intents);
      const congestionDrift = previousLoad > 0.7 ? 0.015 : -0.006;
      const load = round(Math.max(0, Math.min(1, previousLoad + pressure * 0.08 + congestionDrift - relief)));
      return {
        objectId: state.objectId,
        objectTypeId: "town_facility",
        state: {
          ...state.state,
          load,
          resourcePressure: round(pressure)
        },
        derivedMetrics: {
          load,
          resourcePressure: round(pressure),
          policyRelief: round(relief)
        }
      };
    });
}

function resourcePressureByKind(resourceMetrics: readonly SimulationMetricInput[]): Readonly<Record<string, number>> {
  const pressure: Record<string, number> = {};
  for (const metric of resourceMetrics) {
    const resourceKind = typeof metric.dimensions?.resourceKind === "string" ? metric.dimensions.resourceKind : undefined;
    if (!resourceKind) continue;
    const capacity = numberFrom(metric.dimensions?.capacity, Math.max(1, metric.metricValue));
    const warningAt = numberFrom(metric.dimensions?.warningAt, 0.35);
    const ratio = metric.metricValue / Math.max(1, capacity);
    pressure[resourceKind] = ratio < warningAt
      ? Math.min(1, (warningAt - ratio) / Math.max(0.01, warningAt))
      : 0;
  }
  return pressure;
}

function facilityResourcePressure(kind: string, resourcePressure: Readonly<Record<string, number>>): number {
  const value = (resourceId: string) => resourcePressure[resourceId] ?? 0;
  if (kind === "power") return value("power") * 0.9 + value("labor") * 0.1;
  if (kind === "water") return value("water") * 0.78 + value("power") * 0.16 + value("labor") * 0.06;
  if (kind === "warehouse") return value("food") * 0.64 + value("power") * 0.16 + value("labor") * 0.2;
  if (kind === "clinic") return value("water") * 0.28 + value("power") * 0.16 + value("labor") * 0.24 + value("budget") * 0.32;
  return value("food") * 0.34 + value("power") * 0.18 + value("labor") * 0.22 + value("budget") * 0.26;
}

function facilityPolicyRelief(
  facility: SimulationObjectState,
  currentState: readonly SimulationObjectState[],
  intents: readonly SimulationActionIntent[]
): number {
  return intents.reduce((sum, intent) => {
    const targetIds = new Set(intent.targetObjectIds);
    const parameterFacilityIds = stringArrayFromState(intent.parameters.facilityIds);
    const directlyTargeted = targetIds.has(facility.objectId) || parameterFacilityIds.includes(facility.objectId);
    const regionTargeted = nearestRegionIdsForFacility({
      kind: stringFromState(facility.state.kind) ?? "facility",
      load: Math.max(0, Math.min(1, numberFrom(facility.state.load, 0))),
      name: stringFromState(facility.state.name) ?? facility.objectId,
      objectId: facility.objectId,
      score: 0,
      x: numberFrom(facility.state.x, 0),
      y: numberFrom(facility.state.y, 0)
    }, currentState).some((regionId) => targetIds.has(regionId));
    if (!directlyTargeted && !regionTargeted) return sum;
    if (intent.actionTypeId === "town.policy.adjust_inventory") {
      return sum + 0.1 + Math.min(0.08, Math.max(0, numberParameter(intent.parameters, "amount", 0)) / 200);
    }
    if (intent.actionTypeId === "town.policy.adjust_services") {
      return sum + Math.max(0, numberParameter(intent.parameters, "outputMultiplier", 1) - 1) * 0.08;
    }
    return sum;
  }, 0);
}

function buildFacilityBottleneckMetrics(
  facilityStatePatches: readonly SimulationObjectStatePatch[],
  resourcePressure: Readonly<Record<string, number>>
): SimulationMetricInput[] {
  const shortageResources = Object.entries(resourcePressure)
    .filter(([, pressure]) => pressure > 0)
    .map(([resourceId]) => resourceId)
    .sort();
  const items = facilityStatePatches
    .filter((patch) => patch.objectTypeId === "town_facility")
    .map((patch) => facilityBottleneckItemFromPatch(patch, resourcePressure, shortageResources))
    .filter((item): item is FacilityBottleneckMetricItem => item !== undefined)
    .sort((left, right) => right.score - left.score || left.label.localeCompare(right.label));
  const totalLoadLoss = round(items.reduce((sum, item) => sum + item.loadLoss, 0));
  const state = facilityBottleneckState(items, shortageResources, totalLoadLoss);
  const top = items[0];
  const dimensions = {
    shortageResources: shortageResources.join("|"),
    state,
    topFacilityId: top?.facilityId ?? "",
    topFacilityKind: top?.facilityKind ?? "",
    topFacilityLabel: top?.label ?? "",
    topResourceKinds: top?.resourceKinds.join("|") ?? ""
  };
  return [
    { dimensions, metricKey: "town.facility_bottleneck.count", metricValue: items.length, scopeType: "run" },
    { dimensions, metricKey: "town.facility_bottleneck.shortage_resource_count", metricValue: shortageResources.length, scopeType: "run" },
    { dimensions, metricKey: "town.facility_bottleneck.state", metricValue: facilityBottleneckStateMetric(state), scopeType: "run" },
    { dimensions, metricKey: "town.facility_bottleneck.top_load_loss", metricValue: top?.loadLoss ?? 0, scopeType: "run" },
    { dimensions, metricKey: "town.facility_bottleneck.top_score", metricValue: top?.score ?? 0, scopeType: "run" },
    { dimensions, metricKey: "town.facility_bottleneck.total_load_loss", metricValue: totalLoadLoss, scopeType: "run" }
  ];
}

interface FacilityBottleneckMetricItem {
  readonly facilityId: string;
  readonly facilityKind: string;
  readonly label: string;
  readonly loadLoss: number;
  readonly resourceKinds: readonly string[];
  readonly score: number;
}

function facilityBottleneckItemFromPatch(
  patch: SimulationObjectStatePatch,
  resourcePressure: Readonly<Record<string, number>>,
  shortageResources: readonly string[]
): FacilityBottleneckMetricItem | undefined {
  const kind = stringFromState(patch.state.kind) ?? "facility";
  const constrainedResources = requiredResourcesForFacilityKind(kind).filter((resourceId) => shortageResources.includes(resourceId));
  const pressure = facilityResourcePressure(kind, resourcePressure);
  const derivedMetrics = patch.derivedMetrics ?? {};
  const load = Math.max(0, Math.min(1, numberFrom(patch.state.load, numberFrom(derivedMetrics.load, 0))));
  const policyRelief = Math.max(0, numberFrom(derivedMetrics.policyRelief, 0));
  const loadLoss = round(Math.max(0, pressure * 0.08 - policyRelief));
  const score = round(loadLoss * 0.72 + pressure * 0.18 + (load > 0.76 ? 0.08 : 0));
  if (score < 0.08 && !loadLoss) return undefined;
  return {
    facilityId: patch.objectId,
    facilityKind: kind,
    label: `${stringFromState(patch.state.name) ?? patch.objectId} (${kind})`,
    loadLoss,
    resourceKinds: constrainedResources,
    score
  };
}

function facilityBottleneckState(
  items: readonly FacilityBottleneckMetricItem[],
  shortageResources: readonly string[],
  totalLoadLoss: number
): "clear" | "watch" | "critical" {
  if (items.some((item) => item.score >= 0.48) || totalLoadLoss >= 0.3) return "critical";
  if (items.length || shortageResources.length >= 2) return "watch";
  return "clear";
}

function facilityBottleneckStateMetric(state: "clear" | "watch" | "critical"): number {
  if (state === "critical") return 2;
  if (state === "watch") return 1;
  return 0;
}

function buildPolicyAffordabilityMetrics(
  resourceMetrics: readonly SimulationMetricInput[],
  recommendationEvents: readonly SimulationEventInput[]
): SimulationMetricInput[] {
  const budget = resourceMetrics.find((metric) => metric.metricKey === "town.resource.budget");
  const budgetCurrent = round(budget?.metricValue ?? 0);
  const budgetWarningLevel = round(numberFrom(budget?.dimensions?.capacity, 0) * numberFrom(budget?.dimensions?.warningAt, 0));
  const costs = recommendationEvents.map((event) => Math.max(0, numberFrom(event.payload?.estimatedCost, 0)));
  const recommendationCount = costs.length;
  const topCost = round(costs.reduce((max, cost) => Math.max(max, cost), 0));
  const totalCost = round(costs.reduce((sum, cost) => sum + cost, 0));
  const unaffordableCount = costs.filter((cost) => cost > budgetCurrent).length;
  const affordableCount = recommendationCount - unaffordableCount;
  const state = policyAffordabilityState({
    budgetCurrent,
    budgetWarningLevel,
    topCost,
    totalCost,
    unaffordableCount
  });
  const dimensions = { state };
  return [
    { dimensions, metricKey: "town.policy.affordability.affordable_count", metricValue: affordableCount, scopeType: "run" },
    { dimensions, metricKey: "town.policy.affordability.budget_current", metricValue: budgetCurrent, scopeType: "run" },
    { dimensions, metricKey: "town.policy.affordability.budget_warning_level", metricValue: budgetWarningLevel, scopeType: "run" },
    { dimensions, metricKey: "town.policy.affordability.recommendation_count", metricValue: recommendationCount, scopeType: "run" },
    { dimensions, metricKey: "town.policy.affordability.top_cost", metricValue: topCost, scopeType: "run" },
    { dimensions, metricKey: "town.policy.affordability.total_cost", metricValue: totalCost, scopeType: "run" },
    { dimensions, metricKey: "town.policy.affordability.unaffordable_count", metricValue: unaffordableCount, scopeType: "run" },
    {
      dimensions,
      metricKey: "town.policy.affordability.state",
      metricValue: state === "critical" ? 2 : state === "watch" ? 1 : 0,
      scopeType: "run"
    }
  ];
}

function policyAffordabilityState(input: {
  readonly budgetCurrent: number;
  readonly budgetWarningLevel: number;
  readonly topCost: number;
  readonly totalCost: number;
  readonly unaffordableCount: number;
}): "clear" | "critical" | "watch" {
  if (input.unaffordableCount > 0 || input.budgetCurrent <= 0) return "critical";
  if (input.budgetCurrent <= input.budgetWarningLevel || input.totalCost > input.budgetCurrent * 0.4 || input.topCost > input.budgetCurrent * 0.25) return "watch";
  return "clear";
}

function buildRunHealthMetrics(metrics: readonly SimulationMetricInput[]): SimulationMetricInput[] {
  const recommendationCount = metricInputValue(metrics, "town.policy.affordability.recommendation_count");
  const affordabilityState = metricInputValue(metrics, "town.policy.affordability.state");
  const missedHigh = metricInputValue(metrics, "town.resident.behavior.high_priority_missed");
  const activeEffects = metricInputValue(metrics, "town.policy.effects.active");
  const blockers = (affordabilityState >= 2 ? 1 : 0) + (missedHigh > 0 ? 1 : 0);
  const watches = (recommendationCount <= 0 ? 1 : 0) + (affordabilityState === 1 ? 1 : 0) + (activeEffects >= 4 ? 1 : 0);
  const state = blockers > 0 ? "blocked" : watches > 0 ? "watch" : "ready";
  const score = round(Math.max(0, Math.min(1, 1 - blockers * 0.35 - watches * 0.15)));
  const dimensions = { state };
  return [
    { dimensions, metricKey: "town.run.health.blockers", metricValue: blockers, scopeType: "run" },
    { dimensions, metricKey: "town.run.health.score", metricValue: score, scopeType: "run" },
    {
      dimensions,
      metricKey: "town.run.health.state",
      metricValue: state === "blocked" ? 2 : state === "watch" ? 1 : 0,
      scopeType: "run"
    },
    { dimensions, metricKey: "town.run.health.watches", metricValue: watches, scopeType: "run" }
  ];
}

function metricInputValue(metrics: readonly SimulationMetricInput[], metricKey: string): number {
  return metrics.find((metric) => metric.metricKey === metricKey)?.metricValue ?? 0;
}

function numberParameter(parameters: Record<string, unknown>, key: string, fallback: number): number {
  const value = parameters[key];
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

function stringParameter(parameters: Record<string, unknown>, key: string): string | undefined {
  const value = parameters[key];
  return typeof value === "string" && value.trim().length > 0 ? value : undefined;
}

function inventoryFromState(value: unknown): OntologyResourceNetworkInventory | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const inventory: OntologyResourceNetworkInventory = {};
  for (const [resourceId, amount] of Object.entries(value)) {
    if (typeof amount === "number" && Number.isFinite(amount)) {
      inventory[resourceId] = Math.round(Math.max(0, amount) * 1000) / 1000;
    }
  }
  return Object.keys(inventory).length > 0 ? inventory : undefined;
}

function policyEffectKind(actionTypeId: string): "household_income" | "inventory" | "resident_relief" | "service" | "other" {
  if (actionTypeId === "town.policy.adjust_inventory") return "inventory";
  if (actionTypeId === "town.policy.adjust_services") return "service";
  if (actionTypeId === "town.policy.household_income_support") return "household_income";
  if (actionTypeId === "town.policy.resident_relief") return "resident_relief";
  return "other";
}

function policyIntensity(intent: SimulationActionIntent): number {
  if (intent.actionTypeId === "town.policy.adjust_services") {
    return round(Math.max(0, numberParameter(intent.parameters, "outputMultiplier", 1) - 1));
  }
  if (intent.actionTypeId === "town.policy.adjust_inventory") {
    return round(numberParameter(intent.parameters, "amount", 0));
  }
  if (intent.actionTypeId === "town.policy.resident_relief") {
    return round(numberParameter(intent.parameters, "reliefMultiplier", 1) * Math.max(1, intent.targetObjectIds.length));
  }
  if (intent.actionTypeId === "town.policy.household_income_support") {
    return round(numberParameter(intent.parameters, "supportMultiplier", 1) * Math.max(1, intent.targetObjectIds.length));
  }
  return round(Math.max(1, intent.targetObjectIds.length));
}

function policyEstimatedCost(intent: SimulationActionIntent): number {
  if (intent.actionTypeId === "town.policy.adjust_inventory") {
    return numberParameter(intent.parameters, "amount", 0) * 1.2;
  }
  if (intent.actionTypeId === "town.policy.adjust_services") {
    return Math.max(0, numberParameter(intent.parameters, "outputMultiplier", 1) - 1) * 8 * Math.max(1, intent.targetObjectIds.length);
  }
  if (intent.actionTypeId === "town.policy.resident_relief") {
    return numberParameter(intent.parameters, "reliefMultiplier", 1) * 3 * Math.max(1, intent.targetObjectIds.length);
  }
  if (intent.actionTypeId === "town.policy.household_income_support") {
    return numberParameter(intent.parameters, "supportMultiplier", 1) * 4 * Math.max(1, intent.targetObjectIds.length);
  }
  return Math.max(1, intent.targetObjectIds.length);
}

function policyDurationTicks(intent: SimulationActionIntent): number {
  const explicit = Math.round(numberParameter(intent.parameters, "durationTicks", 0));
  if (explicit > 0) return Math.min(24, explicit);
  if (intent.actionTypeId === "town.policy.adjust_inventory") return 1;
  if (intent.actionTypeId === "town.policy.household_income_support") return 2;
  if (intent.actionTypeId === "town.policy.resident_relief") return 2;
  if (intent.actionTypeId === "town.policy.adjust_services") return 3;
  return 1;
}

function effectivePolicyIntensity(intensity: number, remainingTicks: number, durationTicks: number): number {
  if (remainingTicks <= 0) return 0;
  return round(intensity * Math.max(0.2, remainingTicks / Math.max(1, durationTicks)));
}

function decayedPolicyParameters(
  actionTypeId: string,
  parameters: Record<string, unknown>,
  effectiveIntensity: number
): Record<string, unknown> {
  if (actionTypeId === "town.policy.adjust_services") {
    return {
      ...parameters,
      outputMultiplier: round(1 + Math.max(0, effectiveIntensity))
    };
  }
  if (actionTypeId === "town.policy.resident_relief") {
    return {
      ...parameters,
      reliefMultiplier: round(Math.max(0.1, effectiveIntensity))
    };
  }
  if (actionTypeId === "town.policy.household_income_support") {
    return {
      ...parameters,
      supportMultiplier: round(Math.max(0.1, effectiveIntensity))
    };
  }
  return parameters;
}

function policyEffectEventTitle(status: string, actionTypeId: string): string {
  if (status === "cancelled") return `Cancelled ${actionTypeId} policy effect`;
  if (status === "expired") return `Expired ${actionTypeId} policy effect`;
  return `Activated ${actionTypeId} policy effect`;
}

function numberFrom(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

function ratioFromState(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : undefined;
}

function stringFromState(value: unknown): string | undefined {
  return typeof value === "string" && value.trim().length > 0 ? value : undefined;
}

function stringArrayFromState(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === "string" && item.trim().length > 0)
    : [];
}

function recordFromState(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? { ...value as Record<string, unknown> } : {};
}

function syntheticPolicyIntentCreatedAt(tickIndex: number): string {
  return new Date(Date.UTC(2026, 0, 1, 0, Math.max(0, tickIndex), 0, 0)).toISOString();
}

function uniqueStrings(values: readonly string[]): string[] {
  return [...new Set(values.filter((value) => value.trim().length > 0))];
}

function recommendationPriorityScore(confidence: number, expectedRelief: number, estimatedCost: number): number {
  const reliefScore = Math.min(1, Math.max(0, expectedRelief) / 8);
  const costPenalty = Math.min(0.28, Math.max(0, estimatedCost) / 80);
  return round(Math.max(0, Math.min(1, confidence * 0.62 + reliefScore * 0.42 - costPenalty)));
}

function round(value: number): number {
  return Math.round(value * 1000) / 1000;
}
