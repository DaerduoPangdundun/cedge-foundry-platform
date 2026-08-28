import type {
  SimulationActionIntent,
  SimulationEventInput,
  SimulationMetricInput,
  SimulationObjectState,
  SimulationObjectStatePatch
} from "#shared/simulation";

export const TOWN_RESIDENT_BEHAVIOR_PARAMETER = "townResidentBehavior";
export const TOWN_RESIDENT_BEHAVIOR_VERSION_PARAMETER = "townResidentBehaviorVersion";
export const TOWN_RESIDENT_BEHAVIOR_PARAMETER_VERSION = 1;

export interface TownResidentBehaviorRunParameters extends Record<string, unknown> {
  readonly [TOWN_RESIDENT_BEHAVIOR_PARAMETER]: {
    readonly residents: readonly TownResidentBehaviorResident[];
  };
  readonly [TOWN_RESIDENT_BEHAVIOR_VERSION_PARAMETER]: typeof TOWN_RESIDENT_BEHAVIOR_PARAMETER_VERSION;
}

export interface TownResidentBehaviorResident {
  readonly careNeed?: number;
  readonly cohortId?: string;
  readonly currentRegionId?: string;
  readonly health?: number;
  readonly homeRegionId?: string;
  readonly householdBudgetPressure?: number;
  readonly householdCareNeed?: number;
  readonly householdId?: string;
  readonly id: string;
  readonly identityReadiness?: "linked" | "partial" | "unlinked";
  readonly kind?: string;
  readonly label?: string;
  readonly mobility?: number;
  readonly ontologyTypeId?: string;
  readonly routinePhase?: "home" | "commute" | "work" | "service";
  readonly serviceNeed?: number;
  readonly stress?: number;
  readonly traits?: {
    readonly behaviorSeed?: number;
    readonly resourcePriority?: string;
    readonly tags?: readonly string[];
  };
  readonly unreviewedIdentityRisk?: number;
  readonly workRegionId?: string;
}

export interface TownResidentBehaviorTickBuildInput {
  readonly currentState?: readonly SimulationObjectState[];
  readonly elapsedTicks: number;
  readonly intents: readonly SimulationActionIntent[];
  readonly resourcePressure?: Readonly<Record<string, number>>;
  readonly residents: readonly TownResidentBehaviorResident[];
}

export interface TownResidentBehaviorTickBuildResult {
  readonly events: SimulationEventInput[];
  readonly metrics: SimulationMetricInput[];
  readonly statePatches: SimulationObjectStatePatch[];
  readonly summary: TownResidentBehaviorTickSummary;
}

export interface TownResidentBehaviorTickSummary {
  readonly coveredHighPriorityIntents: number;
  readonly coverageRate: number;
  readonly highPriorityIntents: number;
  readonly intensity: "baseline" | "boosted" | "intensified";
  readonly missedHighPriorityIntents: number;
  readonly residentCount: number;
}

interface ResidentBehaviorIntent {
  readonly confidence: number;
  readonly covered: boolean;
  readonly priority: "low" | "medium" | "high";
  readonly resident: TownResidentBehaviorResident;
  readonly targetObjectIds: readonly string[];
  readonly type: "commute" | "recover" | "review_identity" | "seek_care" | "stabilize_household" | "work";
}

interface EvolvedResident {
  readonly evolved: {
    readonly currentRegionId?: string;
    readonly health: number;
    readonly mobility: number;
    readonly routinePhase: TownResidentBehaviorResident["routinePhase"];
    readonly serviceNeed: number;
    readonly stress: number;
  };
  readonly intent: ResidentBehaviorIntent;
  readonly serviceOutcome?: ResidentServiceOutcome;
}

interface ResidentServiceOutcome {
  readonly facilityId?: string;
  readonly state: "none" | "served" | "waiting";
  readonly waitPressure: number;
}

export function createTownResidentBehaviorRunParameters(
  residents: readonly TownResidentBehaviorResident[]
): TownResidentBehaviorRunParameters {
  return {
    [TOWN_RESIDENT_BEHAVIOR_PARAMETER]: {
      residents: residents.map((resident) => ({
        ...resident,
        ...(resident.traits ? { traits: { ...resident.traits, tags: [...(resident.traits.tags ?? [])] } } : {})
      }))
    },
    [TOWN_RESIDENT_BEHAVIOR_VERSION_PARAMETER]: TOWN_RESIDENT_BEHAVIOR_PARAMETER_VERSION
  };
}

export function townResidentBehaviorResidentsFromParameters(
  parameters: Record<string, unknown>
): readonly TownResidentBehaviorResident[] {
  const value = parameters[TOWN_RESIDENT_BEHAVIOR_PARAMETER];
  if (!isRecord(value) || !Array.isArray(value.residents)) return [];
  return value.residents.filter(isResident);
}

export function buildTownResidentBehaviorTickOutput(
  input: TownResidentBehaviorTickBuildInput
): TownResidentBehaviorTickBuildResult {
  if (input.residents.length <= 0) {
    return {
      events: [],
      metrics: [],
      statePatches: [],
      summary: {
        coveredHighPriorityIntents: 0,
        coverageRate: 1,
        highPriorityIntents: 0,
        intensity: "baseline",
        missedHighPriorityIntents: 0,
        residentCount: 0
      }
    };
  }

  const residents = mergeResidentsWithCurrentState(input.residents, input.currentState ?? []);
  const targetIds = new Set(input.intents.flatMap((intent) => intent.targetObjectIds));
  const behaviorIntents = residents.map((resident) => behaviorIntentForResident(resident, targetIds));
  const highPriority = behaviorIntents.filter((intent) => intent.priority === "high");
  const coveredHighPriority = highPriority.filter((intent) => intent.covered);
  const missedHighPriority = highPriority.length - coveredHighPriority.length;
  const coverageRate = rate(coveredHighPriority.length, highPriority.length);
  const intensity = behaviorIntensity(missedHighPriority, coverageRate);
  const serviceDestinationId = serviceDestinationFromCurrentState(input.currentState ?? []);
  const policyIntents = [
    ...activeResidentPolicyIntentsFromCurrentState(input.currentState ?? [], input.elapsedTicks),
    ...input.intents
  ];
  const baseEvolvedResidents = behaviorIntents.map((intent): EvolvedResident => ({
    evolved: evolveResidentForTick(intent, policyIntents, input.resourcePressure ?? {}, input.elapsedTicks, serviceDestinationId),
    intent
  }));
  const serviceOutput = buildResidentServiceOutput(baseEvolvedResidents, input.currentState ?? [], policyIntents);
  const evolvedResidents = serviceOutput.evolvedResidents;
  const householdStatePatches = buildHouseholdStatePatches(evolvedResidents, input.currentState ?? [], policyIntents, input.resourcePressure ?? {});
  const cohortStatePatches = buildCohortStatePatches(evolvedResidents, input.currentState ?? []);
  const residentPolicyEffectStatePatches = buildResidentPolicyEffectStatePatches(input.intents, input.elapsedTicks);
  const residentLifecycle = buildResidentLifecycleOutput(evolvedResidents, input.currentState ?? [], input.elapsedTicks);

  return {
    events: [
      ...buildBehaviorEvents(behaviorIntents, input.elapsedTicks, {
        coverageRate,
        intensity,
        missedHighPriority
      }),
      buildResidentSelectionFocusEvent(residents, evolvedResidents),
      ...residentLifecycle.events,
      ...buildResidentPolicyEffectEvents(residentPolicyEffectStatePatches, input.elapsedTicks),
      ...serviceOutput.events,
      ...buildResidentServiceRecommendationEvents(serviceOutput.facilityStatePatches),
      ...buildResidentReliefPolicyRecommendationEvents(evolvedResidents, householdStatePatches),
      ...buildHouseholdPolicyRecommendationEvents(householdStatePatches)
    ],
    metrics: [
      ...buildBehaviorMetrics(behaviorIntents, {
        coverageRate,
        intensity,
        missedHighPriority
      }),
      ...residentLifecycle.metrics,
      ...serviceOutput.metrics,
      ...buildResidentPolicyEffectMetrics(policyIntents),
      ...buildResidentGlobalPolicyEffectMetrics(residentPolicyEffectStatePatches),
      ...buildResidentCareEffectivenessMetrics(evolvedResidents, policyIntents),
      ...buildResidentIdentityMetrics(residents, evolvedResidents),
      ...buildResidentQueueMetrics(evolvedResidents, householdStatePatches)
    ],
    statePatches: [
      ...evolvedResidents.map(buildResidentStatePatch),
      ...serviceOutput.facilityStatePatches,
      ...householdStatePatches,
      ...cohortStatePatches,
      ...residentPolicyEffectStatePatches
    ],
    summary: {
      coveredHighPriorityIntents: coveredHighPriority.length,
      coverageRate,
      highPriorityIntents: highPriority.length,
      intensity,
      missedHighPriorityIntents: missedHighPriority,
      residentCount: residents.length
    }
  };
}

function buildResidentPolicyEffectStatePatches(
  intents: readonly SimulationActionIntent[],
  tickIndex: number
): SimulationObjectStatePatch[] {
  return intents
    .filter(isResidentPolicyEffectIntent)
    .map((intent) => {
      const durationTicks = residentPolicyDurationTicks(intent);
      const intensity = residentPolicyIntensity(intent);
      const remainingTicks = Math.max(0, durationTicks - 1);
      const effectiveIntensity = effectiveResidentPolicyIntensity(intensity, remainingTicks, durationTicks);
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
          effectKind: residentPolicyEffectKind(intent.actionTypeId),
          effectiveIntensity,
          expiresAtTick: tickIndex + remainingTicks,
          intensity,
          intentId: intent.intentId,
          lastAppliedTick: tickIndex,
          parameters: { ...intent.parameters },
          priorityScore: intent.priorityScore,
          remainingTicks,
          status: remainingTicks > 0 ? "active" : "expired",
          targetCount: intent.targetObjectIds.length,
          targetObjectIds: [...intent.targetObjectIds]
        },
        derivedMetrics: {
          effectiveIntensity,
          estimatedCost: round(residentPolicyEstimatedCost(intent)),
          intensity,
          remainingTicks,
          targetCount: intent.targetObjectIds.length
        }
      };
    });
}

function isResidentPolicyEffectIntent(intent: SimulationActionIntent): boolean {
  return (
    intent.actionTypeId === "town.policy.adjust_services"
    || intent.actionTypeId === "town.policy.resident_relief"
    || intent.actionTypeId === "town.policy.household_income_support"
  );
}

function buildResidentPolicyEffectEvents(
  patches: readonly SimulationObjectStatePatch[],
  tickIndex: number
): SimulationEventInput[] {
  return patches
    .filter((patch) => patch.objectTypeId === "town_policy_effect")
    .map((patch): SimulationEventInput => {
      const status = textValue(patch.state.status) ?? "active";
      const actionTypeId = textValue(patch.state.actionTypeId) ?? "town.policy";
      return {
        eventType: status === "expired" ? "town.policy.effect_expired" : "town.policy.effect_active",
        subjectObjectId: patch.objectId,
        subjectObjectTypeId: patch.objectTypeId,
        causedByActionIntentId: textValue(patch.state.intentId),
        payload: {
          actionTypeId,
          ...(textValue(patch.state.evidenceEventId) ? { evidenceEventId: textValue(patch.state.evidenceEventId) } : {}),
          ...(textValue(patch.state.evidenceSource) ? { evidenceSource: textValue(patch.state.evidenceSource) } : {}),
          effectKind: patch.state.effectKind,
          effectiveIntensity: numberValue(patch.state.effectiveIntensity) ?? 0,
          expiresAtTick: numberValue(patch.state.expiresAtTick) ?? tickIndex,
          intensity: numberValue(patch.state.intensity) ?? 0,
          ...(ratioValue(patch.state.priorityScore) !== undefined ? { priorityScore: ratioValue(patch.state.priorityScore) } : {}),
          remainingTicks: numberValue(patch.state.remainingTicks) ?? 0,
          severity: "info",
          status,
          targetObjectIds: stringList(patch.state.targetObjectIds),
          title: residentPolicyEffectEventTitle(status, actionTypeId)
        }
      };
    });
}

function buildResidentGlobalPolicyEffectMetrics(
  patches: readonly SimulationObjectStatePatch[]
): SimulationMetricInput[] {
  const effectPatches = patches.filter((patch) => patch.objectTypeId === "town_policy_effect");
  if (!effectPatches.length) return [];
  const active = effectPatches.filter((patch) => patch.state.status === "active");
  const expired = effectPatches.filter((patch) => patch.state.status === "expired");
  const evidenceBacked = active.filter((patch) => textValue(patch.state.evidenceEventId));
  const missingEvidenceCount = Math.max(0, active.length - evidenceBacked.length);
  const evidenceState = active.length === 0 ? "clear" : missingEvidenceCount > 0 ? "missing" : "covered";
  const maxRemainingTicks = active.reduce((max, patch) => Math.max(max, Math.round(numberValue(patch.state.remainingTicks) ?? numberValue(patch.derivedMetrics?.remainingTicks) ?? 0)), 0);
  const priorityScores = active
    .map((patch) => ratioValue(patch.state.priorityScore))
    .filter((score): score is number => score !== undefined);
  const averagePriorityScore = priorityScores.length
    ? round(priorityScores.reduce((sum, score) => sum + score, 0) / priorityScores.length)
    : 0;
  const lifecycleState = active.length === 0 ? "clear" : maxRemainingTicks <= 1 ? "expiring" : "active";
  return [{
    dimensions: {
      cancelledEffectCount: 0,
      expiredEffectCount: expired.length,
      evidenceBackedEffectCount: evidenceBacked.length,
      evidenceCoverageState: evidenceState,
      lifecycleState,
      missingEvidenceEffectCount: missingEvidenceCount,
      priorityScoredEffectCount: priorityScores.length,
      totalEffectiveIntensity: round(active.reduce((sum, patch) => sum + (numberValue(patch.state.effectiveIntensity) ?? 0), 0))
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

function mergeResidentsWithCurrentState(
  residents: readonly TownResidentBehaviorResident[],
  currentState: readonly SimulationObjectState[]
): readonly TownResidentBehaviorResident[] {
  const statesByResidentId = new Map(
    currentState
      .filter((state) => state.objectTypeId === "town_resident")
      .map((state) => [state.objectId, state])
  );
  return residents.map((resident) => {
    const state = statesByResidentId.get(resident.id)?.state;
    if (!state) return resident;
    return {
      ...resident,
      cohortId: textValue(state.cohortId) ?? resident.cohortId,
      currentRegionId: textValue(state.currentRegionId) ?? textValue(state.currentDistrictId) ?? resident.currentRegionId,
      health: numberValue(state.health) ?? resident.health,
      homeRegionId: textValue(state.homeRegionId) ?? textValue(state.homeDistrictId) ?? resident.homeRegionId,
      householdId: textValue(state.householdId) ?? resident.householdId,
      identityReadiness: identityReadinessValue(state.identityReadiness) ?? resident.identityReadiness,
      kind: textValue(state.kind) ?? resident.kind,
      label: textValue(state.label) ?? textValue(state.name) ?? resident.label,
      mobility: numberValue(state.mobility) ?? resident.mobility,
      ontologyTypeId: textValue(state.ontologyTypeId) ?? resident.ontologyTypeId,
      routinePhase: routinePhaseValue(state.routinePhase) ?? resident.routinePhase,
      serviceNeed: numberValue(state.serviceNeed) ?? resident.serviceNeed,
      stress: numberValue(state.stress) ?? resident.stress,
      unreviewedIdentityRisk: numberValue(state.unreviewedIdentityRisk) ?? resident.unreviewedIdentityRisk,
      workRegionId: textValue(state.workRegionId) ?? textValue(state.workDistrictId) ?? resident.workRegionId
    };
  });
}

function behaviorIntentForResident(
  resident: TownResidentBehaviorResident,
  targetIds: ReadonlySet<string>
): ResidentBehaviorIntent {
  const readiness = resident.identityReadiness ?? identityReadiness(resident);
  const unreviewedIdentityRisk = Math.max(0, Math.round(resident.unreviewedIdentityRisk ?? 0));
  const stress = ratio(resident.stress);
  const serviceNeed = ratio(resident.serviceNeed);
  const householdBudgetPressure = ratio(resident.householdBudgetPressure);
  const householdCareNeed = ratio(resident.householdCareNeed);
  const targetObjectIds = residentTargets(resident);

  if (unreviewedIdentityRisk > 0 || readiness !== "linked") {
    return {
      confidence: round(0.72 + Math.min(0.18, unreviewedIdentityRisk * 0.06)),
      covered: intentCovered(resident.id, targetObjectIds, targetIds),
      priority: unreviewedIdentityRisk > 0 ? "high" : "medium",
      resident,
      targetObjectIds,
      type: "review_identity"
    };
  }
  if (stress >= 0.72 || serviceNeed >= 0.72) {
    return {
      confidence: round(0.68 + Math.min(0.2, Math.max(stress, serviceNeed) * 0.12)),
      covered: intentCovered(resident.id, targetObjectIds, targetIds),
      priority: stress >= 0.82 || serviceNeed >= 0.82 ? "high" : "medium",
      resident,
      targetObjectIds,
      type: "seek_care"
    };
  }
  if (householdBudgetPressure >= 0.58 || householdCareNeed >= 0.58) {
    return {
      confidence: 0.66,
      covered: intentCovered(resident.id, targetObjectIds, targetIds),
      priority: "medium",
      resident,
      targetObjectIds,
      type: "stabilize_household"
    };
  }
  if (resident.routinePhase === "commute") return routineIntent(resident, targetObjectIds, targetIds, "commute", "medium");
  if (resident.routinePhase === "work") return routineIntent(resident, targetObjectIds, targetIds, "work", "low");
  return routineIntent(resident, targetObjectIds, targetIds, "recover", stress > 0.58 ? "medium" : "low");
}

function routineIntent(
  resident: TownResidentBehaviorResident,
  targetObjectIds: readonly string[],
  targetIds: ReadonlySet<string>,
  type: ResidentBehaviorIntent["type"],
  priority: ResidentBehaviorIntent["priority"]
): ResidentBehaviorIntent {
  return {
    confidence: type === "recover" ? 0.58 : 0.62,
    covered: intentCovered(resident.id, targetObjectIds, targetIds),
    priority,
    resident,
    targetObjectIds,
    type
  };
}

function evolveResidentForTick(
  intent: ResidentBehaviorIntent,
  intents: readonly SimulationActionIntent[],
  resourcePressure: Readonly<Record<string, number>>,
  elapsedTicks: number,
  serviceDestinationId: string | undefined
): {
  readonly currentRegionId?: string;
  readonly health: number;
  readonly mobility: number;
  readonly routinePhase: TownResidentBehaviorResident["routinePhase"];
  readonly serviceNeed: number;
  readonly stress: number;
} {
  const relief = residentReliefAmount(intent, intents);
  const incomeSupport = householdIncomeSupportAmount(intent, intents);
  const pressure = resourcePressureForResident(intent.resident, resourcePressure);
  const serviceNeed = ratio(intent.resident.serviceNeed);
  const stress = ratio(intent.resident.stress);
  const routine = nextResidentRoutine(intent, inputScheduleHour(elapsedTicks, intents, resourcePressure), serviceDestinationId);
  return {
    currentRegionId: routine.currentRegionId,
    health: round(Math.max(0, Math.min(1, ratio(intent.resident.health) + relief * 0.24 + incomeSupport * 0.08 - pressure * 0.012))),
    mobility: round(Math.max(0, Math.min(1, ratio(intent.resident.mobility) + relief * 0.18 + incomeSupport * 0.05 - pressure * 0.014))),
    routinePhase: routine.routinePhase,
    serviceNeed: round(Math.max(0, Math.min(1, serviceNeed + pressure * 0.036 - relief * 0.72 - incomeSupport * 0.18))),
    stress: round(Math.max(0, Math.min(1, stress + pressure * 0.026 - relief - incomeSupport * 0.42)))
  };
}

function nextResidentRoutine(intent: ResidentBehaviorIntent, scheduleHour: number, serviceDestinationId: string | undefined): {
  readonly currentRegionId?: string;
  readonly routinePhase: TownResidentBehaviorResident["routinePhase"];
} {
  const resident = intent.resident;
  const servicePressure = Math.max(ratio(resident.serviceNeed), ratio(resident.stress));
  if (intent.type === "seek_care" || servicePressure >= 0.78) {
    return {
      currentRegionId: serviceDestinationId ?? resident.currentRegionId ?? resident.homeRegionId,
      routinePhase: "service"
    };
  }
  if (scheduleHour < 6 || scheduleHour >= 19) {
    return {
      currentRegionId: resident.homeRegionId ?? resident.currentRegionId,
      routinePhase: "home"
    };
  }
  if (intent.type === "work" || intent.type === "commute" || (scheduleHour >= 8 && scheduleHour < 17 && resident.workRegionId)) {
    return {
      currentRegionId: resident.workRegionId ?? resident.currentRegionId ?? resident.homeRegionId,
      routinePhase: resident.workRegionId ? "work" : "commute"
    };
  }
  if (intent.type === "recover" || intent.type === "stabilize_household") {
    return {
      currentRegionId: resident.homeRegionId ?? resident.currentRegionId,
      routinePhase: "home"
    };
  }
  return {
    currentRegionId: resident.currentRegionId ?? resident.homeRegionId,
    routinePhase: resident.routinePhase ?? "home"
  };
}

function inputScheduleHour(
  elapsedTicks: number,
  intents: readonly SimulationActionIntent[],
  resourcePressure: Readonly<Record<string, number>>
): number {
  const explicitHour = intents
    .map((action) => numberParameter(action.parameters, "scheduleHour", Number.NaN))
    .find((value) => Number.isFinite(value));
  if (explicitHour !== undefined) return Math.max(0, Math.min(23, Math.floor(explicitHour)));
  const pressureDelay = averageResourcePressure(resourcePressure) > 0.55 ? 1 : 0;
  return Math.abs(Math.floor(elapsedTicks) + pressureDelay) % 24;
}

function serviceDestinationFromCurrentState(currentState: readonly SimulationObjectState[]): string | undefined {
  const clinic = currentState.find((state) => (
    state.objectTypeId === "town_facility"
    && (textValue(state.state.kind) === "clinic" || textValue(state.state.facilityKind) === "clinic" || textValue(state.state.name)?.toLowerCase().includes("clinic"))
  ));
  if (clinic) return clinic.objectId;
  const civic = currentState.find((state) => (
    state.objectTypeId === "town_district"
    && (textValue(state.state.kind) === "civic" || textValue(state.state.districtKind) === "civic")
  ));
  return civic?.objectId;
}

function activeResidentPolicyIntentsFromCurrentState(
  currentState: readonly SimulationObjectState[],
  elapsedTicks: number
): SimulationActionIntent[] {
  return currentState
    .filter((state) => state.objectTypeId === "town_policy_effect")
    .filter((state) => textValue(state.state.status) === "active")
    .filter((state) => Math.round(numberValue(state.state.remainingTicks) ?? numberValue(state.derivedMetrics.remainingTicks) ?? 0) > 0)
    .map((state): SimulationActionIntent | null => {
      const actionTypeId = textValue(state.state.actionTypeId);
      if (
        actionTypeId !== "town.policy.adjust_services"
        && actionTypeId !== "town.policy.resident_relief"
        && actionTypeId !== "town.policy.household_income_support"
      ) return null;
      const parameters = recordValue(state.state.parameters) ?? {};
      const effectiveIntensity = numberValue(state.state.effectiveIntensity) ?? numberValue(state.derivedMetrics.effectiveIntensity) ?? numberValue(state.state.intensity) ?? 0;
      return {
        actionTypeId,
        actorId: textValue(state.state.actorId),
        actorType: actorTypeValue(state.state.actorType) ?? "system",
        createdAt: textValue(state.state.createdAt) ?? "2026-06-28T00:00:00.000Z",
        evidenceEventId: textValue(state.state.evidenceEventId),
        evidenceSource: textValue(state.state.evidenceSource),
        intentId: `${state.objectId}:resident-policy:${Math.floor(elapsedTicks)}`,
        parameters: decayedResidentPolicyParameters(actionTypeId, parameters, effectiveIntensity),
        priorityScore: ratioValue(state.state.priorityScore),
        runId: String(state.runId),
        status: "accepted",
        targetObjectIds: stringList(state.state.targetObjectIds),
        tickIndex: Math.floor(elapsedTicks)
      };
    })
    .filter((intent): intent is SimulationActionIntent => intent !== null);
}

function decayedResidentPolicyParameters(
  actionTypeId: SimulationActionIntent["actionTypeId"],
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

function buildResidentServiceOutput(
  evolvedResidents: readonly EvolvedResident[],
  currentState: readonly SimulationObjectState[],
  intents: readonly SimulationActionIntent[]
): {
  readonly events: readonly SimulationEventInput[];
  readonly evolvedResidents: readonly EvolvedResident[];
  readonly facilityStatePatches: readonly SimulationObjectStatePatch[];
  readonly metrics: readonly SimulationMetricInput[];
} {
  const facilitiesById = new Map(
    currentState
      .filter((state) => state.objectTypeId === "town_facility")
      .map((state) => [state.objectId, state])
  );
  const serviceResidents = evolvedResidents
    .filter(({ evolved }) => evolved.routinePhase === "service")
    .sort((left, right) => residentServicePriority(right) - residentServicePriority(left));
  const serviceResidentsByFacility = new Map<string, EvolvedResident[]>();
  for (const item of serviceResidents) {
    const facilityId = item.evolved.currentRegionId;
    if (!facilityId || !facilitiesById.has(facilityId)) continue;
    serviceResidentsByFacility.set(facilityId, [...(serviceResidentsByFacility.get(facilityId) ?? []), item]);
  }

  const outcomes = new Map<string, ResidentServiceOutcome>();
  const facilityStatePatches: SimulationObjectStatePatch[] = [];
  let totalCapacity = 0;
  let servedCount = 0;
  let waitingCount = 0;

  for (const [facilityId, residents] of serviceResidentsByFacility) {
    const facility = facilitiesById.get(facilityId);
    if (!facility) continue;
    const capacity = serviceCapacityForFacility(facility, intents);
    totalCapacity += capacity;
    const served = residents.slice(0, capacity);
    const waiting = residents.slice(capacity);
    servedCount += served.length;
    waitingCount += waiting.length;
    for (const resident of served) {
      outcomes.set(resident.intent.resident.id, {
        facilityId,
        state: "served",
        waitPressure: 0
      });
    }
    waiting.forEach((resident, index) => {
      outcomes.set(resident.intent.resident.id, {
        facilityId,
        state: "waiting",
        waitPressure: round(Math.min(1, (index + 1) / Math.max(1, capacity)))
      });
    });

    const demandCount = residents.length;
    const utilization = round(Math.min(1, demandCount / Math.max(1, capacity)));
    const queueState = serviceQueueState(waiting.length, demandCount, capacity);
    facilityStatePatches.push({
      objectId: facilityId,
      objectTypeId: "town_facility",
      state: {
        kind: textValue(facility.state.kind) ?? textValue(facility.state.facilityKind),
        load: utilization,
        name: textValue(facility.state.name),
        serviceCapacity: capacity,
        serviceDemandCount: demandCount,
        serviceQueueState: queueState,
        serviceServedCount: served.length,
        serviceWaitingCount: waiting.length
      },
      derivedMetrics: {
        load: utilization,
        serviceDemandCount: demandCount,
        serviceServedCount: served.length,
        serviceWaitingCount: waiting.length
      }
    });
  }

  const adjustedResidents = evolvedResidents.map((item): EvolvedResident => {
    const serviceOutcome = outcomes.get(item.intent.resident.id) ?? (
      { state: "none", waitPressure: 0 }
    );
    return {
      ...item,
      evolved: applyServiceOutcome(item.evolved, serviceOutcome),
      serviceOutcome
    };
  });
  const demandCount = serviceResidents.length;
  const serviceState = residentServiceState(demandCount, servedCount, waitingCount);
  const events = buildResidentServiceOutcomeEvents(adjustedResidents);
  const evidenceState = residentServiceEvidenceState(demandCount, events.length);
  const missingEvidenceCount = Math.max(0, demandCount - events.length);
  return {
    events,
    evolvedResidents: adjustedResidents,
    facilityStatePatches,
    metrics: [
      { metricKey: "town.resident.service_outcome.capacity", metricValue: totalCapacity, scopeType: "run" },
      { metricKey: "town.resident.service_outcome.demand_count", metricValue: demandCount, scopeType: "run" },
      { dimensions: { state: evidenceState }, metricKey: "town.resident.service_outcome.evidence_event_count", metricValue: events.length, scopeType: "run" },
      { dimensions: { demandCount, evidenceEventCount: events.length, missingEvidenceCount, state: evidenceState }, metricKey: "town.resident.service_outcome.evidence_state", metricValue: residentServiceEvidenceStateMetric(evidenceState), scopeType: "run" },
      { dimensions: { state: evidenceState }, metricKey: "town.resident.service_outcome.missing_evidence_count", metricValue: missingEvidenceCount, scopeType: "run" },
      { metricKey: "town.resident.service_outcome.served_count", metricValue: servedCount, scopeType: "run" },
      { dimensions: { state: serviceState }, metricKey: "town.resident.service_outcome.state", metricValue: residentServiceStateMetric(serviceState), scopeType: "run" },
      { metricKey: "town.resident.service_outcome.utilization", metricValue: round(demandCount / Math.max(1, totalCapacity)), scopeType: "run" },
      { metricKey: "town.resident.service_outcome.waiting_count", metricValue: waitingCount, scopeType: "run" }
    ]
  };
}

function buildResidentServiceOutcomeEvents(
  evolvedResidents: readonly EvolvedResident[]
): SimulationEventInput[] {
  return evolvedResidents
    .filter(({ serviceOutcome }) => serviceOutcome && serviceOutcome.state !== "none")
    .map(({ evolved, intent, serviceOutcome }): SimulationEventInput => {
      const outcome = serviceOutcome ?? { state: "none", waitPressure: 0 };
      const severity = outcome.state === "waiting" ? "watch" : "info";
      return {
        eventType: "town.resident.service_outcome",
        subjectObjectId: intent.resident.id,
        subjectObjectTypeId: "town_resident",
        payload: {
          facilityId: outcome.facilityId,
          impactSummary: `${residentLabel(intent.resident)} ${outcome.state} at ${outcome.facilityId ?? "service"}`,
          residentId: intent.resident.id,
          residentLabel: residentLabel(intent.resident),
          serviceNeed: evolved.serviceNeed,
          severity,
          stress: evolved.stress,
          title: `Resident service: ${outcome.state}`,
          type: outcome.state,
          waitPressure: outcome.waitPressure
        }
      };
    });
}

function applyServiceOutcome(
  evolved: EvolvedResident["evolved"],
  outcome: ResidentServiceOutcome
): EvolvedResident["evolved"] {
  if (outcome.state === "served") {
    return {
      ...evolved,
      health: round(Math.min(1, evolved.health + 0.035)),
      serviceNeed: round(Math.max(0, evolved.serviceNeed - 0.09)),
      stress: round(Math.max(0, evolved.stress - 0.07))
    };
  }
  if (outcome.state === "waiting") {
    return {
      ...evolved,
      serviceNeed: round(Math.min(1, evolved.serviceNeed + outcome.waitPressure * 0.025)),
      stress: round(Math.min(1, evolved.stress + outcome.waitPressure * 0.04))
    };
  }
  return evolved;
}

function residentServicePriority(item: EvolvedResident): number {
  return round(
    item.evolved.serviceNeed * 0.42
    + item.evolved.stress * 0.32
    + (1 - item.evolved.health) * 0.14
    + (item.intent.priority === "high" ? 0.16 : item.intent.priority === "medium" ? 0.06 : 0)
  );
}

function serviceCapacityForFacility(
  facility: SimulationObjectState,
  intents: readonly SimulationActionIntent[]
): number {
  const explicit = numberValue(facility.state.serviceCapacity) ?? numberValue(facility.state.capacity);
  const baseCapacity = explicit !== undefined
    ? Math.max(1, Math.floor(explicit))
    : Math.max(1, Math.floor(3 - ratio(numberValue(facility.state.load)) * 1.5));
  const boost = serviceCapacityBoostForFacility(facility.objectId, intents);
  return Math.max(1, Math.floor(baseCapacity * boost));
}

function serviceCapacityBoostForFacility(
  facilityId: string,
  intents: readonly SimulationActionIntent[]
): number {
  return intents.reduce((boost, intent) => {
    if (intent.actionTypeId !== "town.policy.adjust_services") return boost;
    const targets = new Set([
      ...intent.targetObjectIds,
      ...stringList(intent.parameters.facilityIds)
    ]);
    if (targets.size > 0 && !targets.has(facilityId)) return boost;
    return Math.max(boost, numberParameter(intent.parameters, "outputMultiplier", 1));
  }, 1);
}

function serviceQueueState(
  waitingCount: number,
  demandCount: number,
  capacity: number
): "clear" | "watch" | "critical" {
  if (waitingCount > Math.max(1, capacity) || demandCount > capacity * 1.8) return "critical";
  if (waitingCount > 0 || demandCount >= capacity) return "watch";
  return "clear";
}

function serviceQueueStateValue(value: unknown): "clear" | "watch" | "critical" {
  if (value === "clear" || value === "watch" || value === "critical") return value;
  return "clear";
}

function residentServiceState(
  demandCount: number,
  servedCount: number,
  waitingCount: number
): "idle" | "served" | "queued" | "overloaded" {
  if (demandCount <= 0) return "idle";
  if (waitingCount <= 0 && servedCount > 0) return "served";
  if (servedCount <= 0) return "overloaded";
  return "queued";
}

function residentServiceStateMetric(state: "idle" | "served" | "queued" | "overloaded"): number {
  if (state === "overloaded") return 3;
  if (state === "queued") return 2;
  if (state === "served") return 1;
  return 0;
}

function residentServiceEvidenceState(
  demandCount: number,
  evidenceEventCount: number
): "clear" | "covered" | "missing" {
  if (demandCount <= 0) return "clear";
  return evidenceEventCount >= demandCount ? "covered" : "missing";
}

function residentServiceEvidenceStateMetric(state: "clear" | "covered" | "missing"): number {
  if (state === "covered") return 2;
  if (state === "missing") return 1;
  return 0;
}

function buildResidentPolicyEffectMetrics(
  intents: readonly SimulationActionIntent[]
): SimulationMetricInput[] {
  const serviceCount = intents.filter((intent) => intent.actionTypeId === "town.policy.adjust_services").length;
  const reliefCount = intents.filter((intent) => intent.actionTypeId === "town.policy.resident_relief").length;
  const householdIncomeCount = intents.filter((intent) => intent.actionTypeId === "town.policy.household_income_support").length;
  const activeCount = serviceCount + reliefCount + householdIncomeCount;
  const state = residentPolicyEffectsState(activeCount, serviceCount, reliefCount, householdIncomeCount);
  return [
    { metricKey: "town.resident.policy_effects.active_count", metricValue: activeCount, scopeType: "run" },
    { metricKey: "town.resident.policy_effects.household_income_count", metricValue: householdIncomeCount, scopeType: "run" },
    { metricKey: "town.resident.policy_effects.resident_relief_count", metricValue: reliefCount, scopeType: "run" },
    { metricKey: "town.resident.policy_effects.service_count", metricValue: serviceCount, scopeType: "run" },
    { dimensions: { state }, metricKey: "town.resident.policy_effects.state", metricValue: residentPolicyEffectsStateMetric(state), scopeType: "run" }
  ];
}

function residentPolicyEffectsState(
  activeCount: number,
  serviceCount: number,
  reliefCount: number,
  householdIncomeCount: number
): "idle" | "active" | "broad" {
  if (activeCount <= 0) return "idle";
  const activeKinds = [serviceCount, reliefCount, householdIncomeCount].filter((count) => count > 0).length;
  return activeKinds >= 2 ? "broad" : "active";
}

function residentPolicyEffectsStateMetric(state: "idle" | "active" | "broad"): number {
  if (state === "broad") return 2;
  if (state === "active") return 1;
  return 0;
}

function buildResidentCareEffectivenessMetrics(
  evolvedResidents: readonly EvolvedResident[],
  intents: readonly SimulationActionIntent[]
): SimulationMetricInput[] {
  const careIntents = intents.filter((intent) => (
    intent.actionTypeId === "town.policy.adjust_services"
    || intent.actionTypeId === "town.policy.resident_relief"
    || intent.actionTypeId === "town.policy.household_income_support"
  ));
  const careTargetIds = new Set(careIntents.flatMap((intent) => intent.targetObjectIds));
  const affectedResidents = evolvedResidents.filter(({ intent }) => (
    careIntents.some((policyIntent) => intentCovered(intent.resident.id, intent.targetObjectIds, new Set(policyIntent.targetObjectIds)))
  ));
  const deltas = affectedResidents.map(({ evolved, intent }) => ({
    serviceNeedDelta: round(evolved.serviceNeed - ratio(intent.resident.serviceNeed)),
    stressDelta: round(evolved.stress - ratio(intent.resident.stress))
  }));
  const affectedTargets = affectedResidents.length;
  const improvedTargets = deltas.filter((delta) => isCareImprovement(delta.stressDelta, delta.serviceNeedDelta)).length;
  const worsenedTargets = deltas.filter((delta) => isCareWorsening(delta.stressDelta, delta.serviceNeedDelta)).length;
  const stressDelta = round(deltas.reduce((sum, delta) => sum + delta.stressDelta, 0));
  const serviceNeedDelta = round(deltas.reduce((sum, delta) => sum + delta.serviceNeedDelta, 0));
  const state = residentCareEffectivenessState(affectedTargets, improvedTargets, worsenedTargets);
  const dimensions = {
    state,
    targetObjectCount: careTargetIds.size
  };
  return [
    { dimensions, metricKey: "town.resident.care_effectiveness.affected_targets", metricValue: affectedTargets, scopeType: "run" },
    { dimensions, metricKey: "town.resident.care_effectiveness.improved_targets", metricValue: improvedTargets, scopeType: "run" },
    { dimensions, metricKey: "town.resident.care_effectiveness.runs_with_outcome", metricValue: careIntents.length > 0 && affectedTargets > 0 ? 1 : 0, scopeType: "run" },
    { dimensions, metricKey: "town.resident.care_effectiveness.service_need_delta", metricValue: serviceNeedDelta, scopeType: "run" },
    { dimensions, metricKey: "town.resident.care_effectiveness.state", metricValue: residentCareEffectivenessStateMetric(state), scopeType: "run" },
    { dimensions, metricKey: "town.resident.care_effectiveness.stress_delta", metricValue: stressDelta, scopeType: "run" },
    { dimensions, metricKey: "town.resident.care_effectiveness.worsened_targets", metricValue: worsenedTargets, scopeType: "run" }
  ];
}

function isCareImprovement(stressDelta: number, serviceNeedDelta: number): boolean {
  return stressDelta <= 0 && serviceNeedDelta <= 0 && (stressDelta < 0 || serviceNeedDelta < 0);
}

function isCareWorsening(stressDelta: number, serviceNeedDelta: number): boolean {
  return stressDelta > 0 || serviceNeedDelta > 0;
}

function residentCareEffectivenessState(
  affectedTargets: number,
  improvedTargets: number,
  worsenedTargets: number
): "empty" | "effective" | "mixed" | "worsening" {
  if (affectedTargets <= 0) return "empty";
  if (worsenedTargets > 0) return "worsening";
  if (improvedTargets > 0) return improvedTargets === affectedTargets ? "effective" : "mixed";
  return "mixed";
}

function residentCareEffectivenessStateMetric(state: "empty" | "effective" | "mixed" | "worsening"): number {
  if (state === "worsening") return 3;
  if (state === "mixed") return 2;
  if (state === "effective") return 1;
  return 0;
}

function buildResidentStatePatch({ evolved, intent, serviceOutcome }: EvolvedResident): SimulationObjectStatePatch {
  return {
    objectId: intent.resident.id,
    objectTypeId: "town_resident",
    state: {
      behaviorCoverage: intent.covered ? "covered" : "open",
      behaviorIntent: intent.type,
      behaviorPriority: intent.priority,
      confidence: intent.confidence,
      cohortId: intent.resident.cohortId,
      currentRegionId: evolved.currentRegionId,
      health: evolved.health,
      homeRegionId: intent.resident.homeRegionId,
      householdId: intent.resident.householdId,
      identityReadiness: intent.resident.identityReadiness ?? identityReadiness(intent.resident),
      kind: intent.resident.kind,
      label: residentLabel(intent.resident),
      mobility: evolved.mobility,
      ontologyTypeId: intent.resident.ontologyTypeId,
      routinePhase: evolved.routinePhase,
      serviceFacilityId: serviceOutcome?.facilityId,
      serviceNeed: evolved.serviceNeed,
      serviceOutcome: serviceOutcome?.state ?? "none",
      serviceWaitPressure: serviceOutcome?.waitPressure ?? 0,
      stress: evolved.stress,
      unreviewedIdentityRisk: Math.max(0, Math.round(intent.resident.unreviewedIdentityRisk ?? 0)),
      workRegionId: intent.resident.workRegionId
    },
    derivedMetrics: {
      behaviorConfidence: intent.confidence,
      behaviorCovered: intent.covered ? 1 : 0,
      behaviorPriority: priorityMetric(intent.priority),
      health: evolved.health,
      mobility: evolved.mobility,
      serviceWaitPressure: serviceOutcome?.waitPressure ?? 0,
      serviceNeed: evolved.serviceNeed,
      stress: evolved.stress
    }
  };
}

function buildHouseholdStatePatches(
  evolvedResidents: readonly EvolvedResident[],
  currentState: readonly SimulationObjectState[],
  intents: readonly SimulationActionIntent[],
  resourcePressure: Readonly<Record<string, number>>
): SimulationObjectStatePatch[] {
  const stateById = stateByObjectId(currentState, "town_resident_household");
  const townPressure = averageResourcePressure(resourcePressure);
  const householdIds = uniqueStrings(evolvedResidents.map(({ intent }) => intent.resident.householdId));
  return householdIds.map((householdId) => {
    const members = evolvedResidents.filter(({ intent }) => intent.resident.householdId === householdId);
    const previous = stateById.get(householdId)?.state ?? {};
    const stress = average(members.map(({ evolved }) => evolved.stress), ratio(numberValue(previous.stress)));
    const careNeed = average(members.map(({ evolved }) => evolved.serviceNeed), ratio(numberValue(previous.careNeed)));
    const resourceNeed = average(members.map(({ evolved }) => evolved.serviceNeed), ratio(numberValue(previous.resourceNeed)));
    const previousStress = ratio(numberValue(previous.stress));
    const previousCareNeed = ratio(numberValue(previous.careNeed));
    const incomeSupport = householdIncomeSupportForHousehold(householdId, members, intents);
    const budgetPressure = round(Math.min(1, Math.max(0, ratio(numberValue(previous.budgetPressure)) + townPressure * 0.035 - Math.max(0, previousStress - stress) * 0.08 - Math.max(0, previousCareNeed - careNeed) * 0.06 - incomeSupport * 0.42)));
    const incomeStability = round(Math.min(1, Math.max(0, ratio(numberValue(previous.incomeStability) ?? 0.62) - townPressure * 0.018 + Math.max(0, previousStress - stress) * 0.04 + incomeSupport * 0.34)));
    const residentIds = uniqueStrings([
      ...stringList(previous.residentIds),
      ...members.map(({ intent }) => intent.resident.id)
    ]);
    const first = members[0]?.intent.resident;
    return {
      objectId: householdId,
      objectTypeId: "town_resident_household",
      state: {
        budgetPressure,
        careNeed,
        homeDistrictId: textValue(previous.homeDistrictId) ?? first?.homeRegionId ?? first?.currentRegionId,
        incomeStability,
        name: textValue(previous.name) ?? `${householdId} household`,
        residentIds,
        resourceNeed: round(Math.min(1, resourceNeed + townPressure * 0.04)),
        stress: round(Math.min(1, stress + townPressure * 0.025))
      },
      derivedMetrics: {
        budgetPressure,
        careNeed,
        incomeStability,
        resourceNeed: round(Math.min(1, resourceNeed + townPressure * 0.04)),
        stress: round(Math.min(1, stress + townPressure * 0.025))
      }
    };
  });
}

function buildCohortStatePatches(
  evolvedResidents: readonly EvolvedResident[],
  currentState: readonly SimulationObjectState[]
): SimulationObjectStatePatch[] {
  const stateById = stateByObjectId(currentState, "town_resident_cohort");
  const cohortIds = uniqueStrings(evolvedResidents.map(({ intent }) => intent.resident.cohortId));
  return cohortIds.map((cohortId) => {
    const members = evolvedResidents.filter(({ intent }) => intent.resident.cohortId === cohortId);
    const previous = stateById.get(cohortId)?.state ?? {};
    const health = average(members.map(({ evolved }) => evolved.health), ratio(numberValue(previous.health)));
    const mobility = average(members.map(({ evolved }) => evolved.mobility), ratio(numberValue(previous.mobility)));
    const serviceNeed = average(members.map(({ evolved }) => evolved.serviceNeed), ratio(numberValue(previous.serviceNeed)));
    const stress = average(members.map(({ evolved }) => evolved.stress), ratio(numberValue(previous.stress)));
    const first = members[0]?.intent.resident;
    return {
      objectId: cohortId,
      objectTypeId: "town_resident_cohort",
      state: {
        districtId: textValue(previous.districtId) ?? first?.currentRegionId,
        health,
        homeDistrictId: textValue(previous.homeDistrictId) ?? first?.homeRegionId ?? first?.currentRegionId,
        kind: textValue(previous.kind) ?? first?.kind,
        mobility,
        name: textValue(previous.name) ?? `${cohortId} cohort`,
        serviceNeed,
        size: numberValue(previous.size) ?? Math.max(1, members.length),
        stress,
        workDistrictId: textValue(previous.workDistrictId) ?? first?.workRegionId
      },
      derivedMetrics: {
        health,
        serviceNeed,
        stress
      }
    };
  });
}

function residentReliefAmount(
  behaviorIntent: ResidentBehaviorIntent,
  intents: readonly SimulationActionIntent[]
): number {
  const serviceNeed = ratio(behaviorIntent.resident.serviceNeed);
  return intents.reduce((sum, intent) => {
    if (!intentCovered(behaviorIntent.resident.id, behaviorIntent.targetObjectIds, new Set(intent.targetObjectIds))) {
      return sum;
    }
    if (intent.actionTypeId === "town.policy.resident_relief") {
      const multiplier = numberParameter(intent.parameters, "reliefMultiplier", 1);
      return sum + (0.11 + serviceNeed * 0.08) * multiplier * directTargetWeight(behaviorIntent, intent.targetObjectIds);
    }
    if (intent.actionTypeId === "town.policy.adjust_services") {
      const multiplier = numberParameter(intent.parameters, "outputMultiplier", 1);
      return sum + Math.max(0, multiplier - 1) * (0.08 + serviceNeed * 0.05);
    }
    if (intent.actionTypeId === "town.policy.adjust_inventory") {
      const amount = numberParameter(intent.parameters, "amount", 0);
      return sum + Math.min(0.1, Math.max(0, amount) / 500) + serviceNeed * 0.025;
    }
    return sum;
  }, 0);
}

function householdIncomeSupportAmount(
  behaviorIntent: ResidentBehaviorIntent,
  intents: readonly SimulationActionIntent[]
): number {
  return intents.reduce((sum, intent) => {
    if (intent.actionTypeId !== "town.policy.household_income_support") return sum;
    const targetIds = new Set(intent.targetObjectIds);
    if (!behaviorIntent.resident.householdId || !targetIds.has(behaviorIntent.resident.householdId)) return sum;
    const multiplier = numberParameter(intent.parameters, "supportMultiplier", 1);
    return sum + 0.16 * multiplier * directTargetWeight(behaviorIntent, intent.targetObjectIds);
  }, 0);
}

function householdIncomeSupportForHousehold(
  householdId: string,
  members: readonly EvolvedResident[],
  intents: readonly SimulationActionIntent[]
): number {
  return members.reduce((max, member) => Math.max(max, member.intent.resident.householdId === householdId ? householdIncomeSupportAmount(member.intent, intents) : 0), 0);
}

function directTargetWeight(
  behaviorIntent: ResidentBehaviorIntent,
  targetObjectIds: readonly string[]
): number {
  const targetIds = new Set(targetObjectIds);
  if (targetIds.has(behaviorIntent.resident.id)) return 1;
  if (behaviorIntent.resident.householdId && targetIds.has(behaviorIntent.resident.householdId)) return 0.55;
  if (behaviorIntent.resident.cohortId && targetIds.has(behaviorIntent.resident.cohortId)) return 0.45;
  return 0.25;
}

function residentPolicyEffectKind(actionTypeId: string): "household_income" | "resident_relief" | "service" | "other" {
  if (actionTypeId === "town.policy.adjust_services") return "service";
  if (actionTypeId === "town.policy.household_income_support") return "household_income";
  if (actionTypeId === "town.policy.resident_relief") return "resident_relief";
  return "other";
}

function residentPolicyIntensity(intent: SimulationActionIntent): number {
  if (intent.actionTypeId === "town.policy.adjust_services") {
    return round(Math.max(0, numberParameter(intent.parameters, "outputMultiplier", 1) - 1));
  }
  if (intent.actionTypeId === "town.policy.resident_relief") {
    return round(numberParameter(intent.parameters, "reliefMultiplier", 1) * Math.max(1, intent.targetObjectIds.length));
  }
  if (intent.actionTypeId === "town.policy.household_income_support") {
    return round(numberParameter(intent.parameters, "supportMultiplier", 1) * Math.max(1, intent.targetObjectIds.length));
  }
  return round(Math.max(1, intent.targetObjectIds.length));
}

function residentPolicyEstimatedCost(intent: SimulationActionIntent): number {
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

function residentPolicyDurationTicks(intent: SimulationActionIntent): number {
  const explicit = Math.round(numberParameter(intent.parameters, "durationTicks", 0));
  if (explicit > 0) return Math.min(24, explicit);
  if (intent.actionTypeId === "town.policy.adjust_services") return 3;
  return 2;
}

function effectiveResidentPolicyIntensity(intensity: number, remainingTicks: number, durationTicks: number): number {
  if (remainingTicks <= 0) return 0;
  return round(intensity * Math.max(0.2, remainingTicks / Math.max(1, durationTicks)));
}

function residentPolicyEffectEventTitle(status: string, actionTypeId: string): string {
  if (status === "expired") return `Expired ${actionTypeId} policy effect`;
  return `Active ${actionTypeId} policy effect`;
}

function numberParameter(parameters: Record<string, unknown>, key: string, fallback: number): number {
  const value = parameters[key];
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

function buildBehaviorEvents(
  intents: readonly ResidentBehaviorIntent[],
  elapsedTicks: number,
  summary: { readonly coverageRate: number; readonly intensity: TownResidentBehaviorTickSummary["intensity"]; readonly missedHighPriority: number }
): SimulationEventInput[] {
  const events = intents.map((intent): SimulationEventInput => ({
    eventType: "town.resident.behavior.intent",
    subjectObjectId: intent.resident.id,
    subjectObjectTypeId: "town_resident",
    payload: {
      confidence: intent.confidence,
      covered: intent.covered,
      priority: intent.priority,
      residentId: intent.resident.id,
      residentLabel: residentLabel(intent.resident),
      severity: intent.priority === "high" && !intent.covered ? "risk" : intent.priority === "medium" ? "watch" : "info",
      targetObjectIds: intent.targetObjectIds,
      tickAge: elapsedTicks,
      title: `${residentLabel(intent.resident)} behavior intent: ${intent.type}`,
      type: intent.type
    }
  }));
  events.push({
    eventType: "town.resident.behavior.coverage",
    subjectObjectId: "town-core",
    subjectObjectTypeId: "town",
    payload: {
      coverageRate: summary.coverageRate,
      intensity: summary.intensity,
      missedHighPriority: summary.missedHighPriority,
      severity: summary.missedHighPriority > 0 ? "watch" : "info",
      title: "Resident behavior coverage"
    }
  });
  return events;
}

function buildResidentReliefPolicyRecommendationEvents(
  evolvedResidents: readonly EvolvedResident[],
  householdPatches: readonly SimulationObjectStatePatch[]
): SimulationEventInput[] {
  const householdCandidates = householdPatches
    .filter((patch) => patch.objectTypeId === "town_resident_household")
    .map((patch) => ({
      patch,
      score: householdReliefNeedScore(patch)
    }))
    .filter(({ score }) => score >= 0.55)
    .sort((left, right) => right.score - left.score)
    .slice(0, 2);
  const householdResidentIds = new Set(householdCandidates.flatMap(({ patch }) => stringList(patch.state.residentIds)));
  const residentCandidates = evolvedResidents
    .filter(({ evolved, intent }) => (
      intent.priority === "high"
      || evolved.stress >= 0.55
      || evolved.serviceNeed >= 0.55
      || householdResidentIds.has(intent.resident.id)
    ))
    .sort((left, right) => residentReliefPriorityScore(right, householdResidentIds) - residentReliefPriorityScore(left, householdResidentIds))
    .slice(0, 3);
  if (!residentCandidates.length) return [];

  const residentIds = uniqueStrings(residentCandidates.map(({ intent }) => intent.resident.id));
  const householdIds = uniqueStrings([
    ...householdCandidates.map(({ patch }) => patch.objectId),
    ...residentCandidates.map(({ intent }) => intent.resident.householdId)
  ]);
  const residentCohortIds = uniqueStrings(residentCandidates.map(({ intent }) => intent.resident.cohortId));
  const regionIds = uniqueStrings(residentCandidates.flatMap(({ intent }) => [
    intent.resident.currentRegionId,
    intent.resident.homeRegionId,
    intent.resident.workRegionId
  ]));
  const stressWatch = evolvedResidents.filter(({ evolved }) => evolved.stress > 0.66).length;
  const needWatch = evolvedResidents.filter(({ evolved }) => evolved.serviceNeed > 0.72).length;
  const householdWatch = householdCandidates.length;
  const behaviorPriority = evolvedResidents.filter(({ intent }) => intent.priority === "high").length;
  const expectedRelief = round(Math.max(1, residentIds.length * 0.55 + householdIds.length * 0.45 + stressWatch * 0.35 + needWatch * 0.4 + householdWatch * 0.3));
  const reliefMultiplier = round(1.08 + Math.min(0.42, residentCandidates.reduce((max, item) => Math.max(max, residentReliefPriorityScore(item, householdResidentIds)), 0) * 0.28));
  const confidence = round(0.62 + Math.min(0.26, (behaviorPriority + stressWatch + needWatch) * 0.04));
  const estimatedCost = round(Math.max(1, residentIds.length * 1.2 + householdIds.length * 0.8));
  const expectedUnmetDemandAfter = round(Math.max(0, stressWatch + needWatch + householdWatch - expectedRelief));

  return [{
    eventType: "town.policy.recommendation",
    subjectObjectId: residentIds[0],
    subjectObjectTypeId: "town_resident",
    payload: {
      actionTypeId: "town.policy.resident_relief",
      confidence,
      estimatedCost,
      expectedUnmetDemandAfter,
      expectedUnmetDemandReduction: expectedRelief,
      parameters: {
        focus: "stressed_residents",
        householdIds,
        regionIds,
        reliefMultiplier,
        residentCohortIds,
        residentIds,
        serviceNeedThreshold: 0.55
      },
      priorityScore: recommendationPriorityScore(confidence, expectedRelief, estimatedCost),
      rationale: `${stressWatch} stress watch / ${needWatch} need watch residents / ${householdWatch} household watch / ${behaviorPriority} behavior-priority residents; target direct relief before automation resumes.`,
      severity: behaviorPriority > 0 || stressWatch > 0 || needWatch > 0 ? "risk" : "watch",
      strategy: "conservative",
      targetObjectIds: uniqueStrings([
        ...residentIds,
        ...householdIds,
        ...residentCohortIds,
        ...regionIds
      ]),
      title: "Resident relief"
    }
  }];
}

function buildHouseholdPolicyRecommendationEvents(
  householdPatches: readonly SimulationObjectStatePatch[]
): SimulationEventInput[] {
  const events: SimulationEventInput[] = [];
  for (const patch of householdPatches) {
    if (patch.objectTypeId !== "town_resident_household") continue;
    if (numberValue(patch.state.budgetPressure) === undefined && numberValue(patch.state.incomeStability) === undefined) continue;
    const budgetPressure = ratio(numberValue(patch.state.budgetPressure));
    const incomeStability = ratio(numberValue(patch.state.incomeStability) ?? 1);
    const pressure = Math.max(budgetPressure, 1 - incomeStability);
    if (budgetPressure < 0.55 && incomeStability > 0.52) continue;
    const supportMultiplier = round(1.05 + pressure * 0.25);
    const confidence = round(0.58 + pressure * 0.28);
    const estimatedCost = round(4 * supportMultiplier);
    const expectedRelief = round(pressure);
    events.push({
      eventType: "town.policy.recommendation",
      subjectObjectId: patch.objectId,
      subjectObjectTypeId: "town_resident_household",
      payload: {
        actionTypeId: "town.policy.household_income_support",
        confidence,
        estimatedCost,
        expectedUnmetDemandAfter: 0,
        expectedUnmetDemandReduction: expectedRelief,
        parameters: {
          householdIds: [patch.objectId],
          supportMultiplier
        },
        priorityScore: recommendationPriorityScore(confidence, expectedRelief, estimatedCost),
        rationale: `Stabilize household income for ${textValue(patch.state.name) ?? patch.objectId}.`,
        severity: pressure > 0.7 ? "risk" : "watch",
        strategy: pressure > 0.72 ? "aggressive" : "conservative",
        targetObjectIds: [patch.objectId],
        title: "Household income support"
      }
    });
  }
  return events;
}

function buildResidentServiceRecommendationEvents(
  facilityPatches: readonly SimulationObjectStatePatch[]
): SimulationEventInput[] {
  return facilityPatches
    .filter((patch) => patch.objectTypeId === "town_facility" && Math.max(0, Math.round(numberValue(patch.state.serviceWaitingCount) ?? 0)) > 0)
    .map((patch): SimulationEventInput => {
      const capacity = Math.max(1, Math.round(numberValue(patch.state.serviceCapacity) ?? 1));
      const demandCount = Math.max(0, Math.round(numberValue(patch.state.serviceDemandCount) ?? 0));
      const waitingCount = Math.max(0, Math.round(numberValue(patch.state.serviceWaitingCount) ?? 0));
      const queueState = serviceQueueStateValue(patch.state.serviceQueueState);
      const outputMultiplier = round(1 + Math.min(0.8, waitingCount / capacity * 0.35));
      const confidence = round(0.66 + Math.min(0.22, waitingCount * 0.04 + Math.max(0, demandCount - capacity) * 0.025));
      const estimatedCost = round(Math.max(2, waitingCount * 1.4 + capacity * 0.8));
      const expectedRelief = Math.min(waitingCount, Math.ceil(capacity * Math.max(0, outputMultiplier - 1)));
      return {
        eventType: "town.policy.recommendation",
        subjectObjectId: patch.objectId,
        subjectObjectTypeId: "town_facility",
        payload: {
          actionTypeId: "town.policy.adjust_services",
          confidence,
          estimatedCost,
          expectedUnmetDemandAfter: Math.max(0, waitingCount - expectedRelief),
          expectedUnmetDemandReduction: expectedRelief,
          parameters: {
            facilityIds: [patch.objectId],
            focus: "service_capacity_queue",
            outputMultiplier,
            serviceCapacity: capacity,
            serviceDemandCount: demandCount,
            serviceQueueState: queueState,
            serviceWaitingCount: waitingCount
          },
          priorityScore: recommendationPriorityScore(confidence, expectedRelief, estimatedCost),
          rationale: `${textValue(patch.state.name) ?? patch.objectId} has ${waitingCount} residents waiting against capacity ${capacity}.`,
          severity: queueState === "critical" ? "risk" : "watch",
          strategy: queueState === "critical" ? "aggressive" : "conservative",
          targetObjectIds: [patch.objectId],
          title: "Expand service capacity"
        }
      };
    });
}

function buildResidentLifecycleOutput(
  evolvedResidents: readonly EvolvedResident[],
  currentState: readonly SimulationObjectState[],
  elapsedTicks: number
): { readonly events: readonly SimulationEventInput[]; readonly metrics: readonly SimulationMetricInput[] } {
  const previousById = stateByObjectId(currentState, "town_resident");
  const currentIds = new Set(evolvedResidents.map(({ intent }) => intent.resident.id));
  const events: SimulationEventInput[] = [];
  let enteredCount = 0;
  let retainedCount = 0;
  let exitedCount = 0;
  let householdChangedCount = 0;
  let identityDriftCount = 0;
  let movedCount = 0;
  let phaseChangedCount = 0;
  let traitSeedChangedCount = 0;

  for (const item of evolvedResidents) {
    const resident = item.intent.resident;
    const nextRegionId = item.evolved.currentRegionId ?? resident.currentRegionId;
    const nextPhase = item.evolved.routinePhase ?? resident.routinePhase ?? "home";
    const previous = previousById.get(resident.id)?.state;
    if (!previous) {
      enteredCount += 1;
      events.push(residentLifecycleEvent("entered", resident, elapsedTicks, `entered ${nextRegionId ?? "unknown"}`));
      continue;
    }
    retainedCount += 1;
    const householdChanged = textValue(previous.householdId) !== resident.householdId;
    const ontologyChanged = textValue(previous.ontologyTypeId) !== resident.ontologyTypeId;
    const previousSeed = numberValue(recordValue(previous.traits)?.behaviorSeed);
    const currentSeed = typeof resident.traits?.behaviorSeed === "number" ? resident.traits.behaviorSeed : undefined;
    const seedChanged = previousSeed !== currentSeed;
    const previousRegion = textValue(previous.currentRegionId) ?? textValue(previous.currentDistrictId);
    const moved = Boolean(previousRegion && nextRegionId && previousRegion !== nextRegionId);
    const phaseChanged = (routinePhaseValue(previous.routinePhase) ?? "home") !== nextPhase;

    if (ontologyChanged || seedChanged) {
      identityDriftCount += 1;
      if (ontologyChanged) events.push(residentLifecycleEvent("identity_drift", resident, elapsedTicks, `ontology ${textValue(previous.ontologyTypeId) ?? "none"} -> ${resident.ontologyTypeId ?? "none"}`));
      if (seedChanged) traitSeedChangedCount += 1;
    }
    if (householdChanged) {
      householdChangedCount += 1;
      events.push(residentLifecycleEvent("household_changed", resident, elapsedTicks, `${textValue(previous.householdId) ?? "none"} -> ${resident.householdId ?? "none"}`));
    }
    if (moved) {
      movedCount += 1;
      events.push(residentLifecycleEvent("moved", resident, elapsedTicks, `${previousRegion ?? "unknown"} -> ${nextRegionId ?? "unknown"}`));
    }
    if (phaseChanged) {
      phaseChangedCount += 1;
      events.push(residentLifecycleEvent("phase_changed", resident, elapsedTicks, `${textValue(previous.routinePhase) ?? "home"} -> ${nextPhase}`));
    }
  }

  for (const [residentId, previous] of previousById) {
    if (currentIds.has(residentId)) continue;
    exitedCount += 1;
    events.push({
      eventType: "town.resident.lifecycle",
      subjectObjectId: residentId,
      subjectObjectTypeId: "town_resident",
      payload: {
        detail: `left from ${textValue(previous.state.currentRegionId) ?? textValue(previous.state.currentDistrictId) ?? "unknown"}`,
        residentId,
        residentLabel: textValue(previous.state.label) ?? textValue(previous.state.name) ?? residentId,
        severity: "risk",
        tick: elapsedTicks,
        title: "Resident lifecycle: exited",
        type: "exited"
      }
    });
  }

  const continuityState = residentContinuityState(previousById.size, retainedCount, enteredCount, exitedCount, identityDriftCount, traitSeedChangedCount);
  const lifecycleState = residentLifecycleState(events.length, identityDriftCount, enteredCount, exitedCount);
  return {
    events,
    metrics: [
      { metricKey: "town.resident.identity_continuity.entered_count", metricValue: enteredCount, scopeType: "run" },
      { metricKey: "town.resident.identity_continuity.exited_count", metricValue: exitedCount, scopeType: "run" },
      { metricKey: "town.resident.identity_continuity.household_changed_count", metricValue: householdChangedCount, scopeType: "run" },
      { metricKey: "town.resident.identity_continuity.location_changed_count", metricValue: movedCount, scopeType: "run" },
      { metricKey: "town.resident.identity_continuity.ontology_changed_count", metricValue: identityDriftCount, scopeType: "run" },
      { metricKey: "town.resident.identity_continuity.phase_changed_count", metricValue: phaseChangedCount, scopeType: "run" },
      { metricKey: "town.resident.identity_continuity.retained_count", metricValue: retainedCount, scopeType: "run" },
      { dimensions: { state: continuityState }, metricKey: "town.resident.identity_continuity.state", metricValue: residentContinuityStateMetric(continuityState), scopeType: "run" },
      { metricKey: "town.resident.identity_continuity.total_residents", metricValue: evolvedResidents.length, scopeType: "run" },
      { metricKey: "town.resident.identity_continuity.trait_seed_changed_count", metricValue: traitSeedChangedCount, scopeType: "run" },
      { metricKey: "town.resident.lifecycle.entered_count", metricValue: enteredCount, scopeType: "run" },
      { metricKey: "town.resident.lifecycle.event_count", metricValue: events.length, scopeType: "run" },
      { metricKey: "town.resident.lifecycle.exited_count", metricValue: exitedCount, scopeType: "run" },
      { metricKey: "town.resident.lifecycle.identity_drift_count", metricValue: identityDriftCount, scopeType: "run" },
      { metricKey: "town.resident.lifecycle.moved_count", metricValue: movedCount, scopeType: "run" },
      { metricKey: "town.resident.lifecycle.phase_changed_count", metricValue: phaseChangedCount, scopeType: "run" },
      { dimensions: { state: lifecycleState }, metricKey: "town.resident.lifecycle.state", metricValue: residentLifecycleStateMetric(lifecycleState), scopeType: "run" }
    ]
  };
}

function residentLifecycleEvent(
  type: "entered" | "household_changed" | "identity_drift" | "moved" | "phase_changed",
  resident: TownResidentBehaviorResident,
  elapsedTicks: number,
  detail: string
): SimulationEventInput {
  return {
    eventType: "town.resident.lifecycle",
    subjectObjectId: resident.id,
    subjectObjectTypeId: "town_resident",
    payload: {
      detail,
      residentId: resident.id,
      residentLabel: residentLabel(resident),
      severity: type === "identity_drift" ? "risk" : type === "entered" || type === "household_changed" ? "watch" : "info",
      tick: elapsedTicks,
      title: `Resident lifecycle: ${type}`,
      type
    }
  };
}

function residentContinuityState(
  previousTotal: number,
  retainedCount: number,
  enteredCount: number,
  exitedCount: number,
  ontologyChangedCount: number,
  traitSeedChangedCount: number
): "baseline" | "stable" | "watch" | "broken" {
  if (previousTotal <= 0) return "baseline";
  const retainedRatio = retainedCount / previousTotal;
  if (retainedRatio < 0.75 || ontologyChangedCount > 0 || traitSeedChangedCount > 0) return "broken";
  if (enteredCount > 0 || exitedCount > 0) return "watch";
  return "stable";
}

function residentContinuityStateMetric(state: "baseline" | "stable" | "watch" | "broken"): number {
  if (state === "broken") return 3;
  if (state === "watch") return 2;
  if (state === "stable") return 1;
  return 0;
}

function residentLifecycleState(
  eventCount: number,
  identityDriftCount: number,
  enteredCount: number,
  exitedCount: number
): "baseline" | "quiet" | "active" | "risk" {
  if (identityDriftCount > 0 || exitedCount > 0) return "risk";
  if (enteredCount > 0) return "baseline";
  if (eventCount > 0) return "active";
  return "quiet";
}

function residentLifecycleStateMetric(state: "baseline" | "quiet" | "active" | "risk"): number {
  if (state === "risk") return 3;
  if (state === "active") return 2;
  if (state === "quiet") return 1;
  return 0;
}

function residentReliefPriorityScore(
  candidate: EvolvedResident,
  householdResidentIds: ReadonlySet<string>
): number {
  const healthPressure = 1 - candidate.evolved.health;
  const mobilityPressure = 1 - candidate.evolved.mobility;
  const phasePressure = candidate.intent.resident.routinePhase === "service" ? 0.15 : candidate.intent.resident.routinePhase === "commute" ? 0.08 : 0;
  const householdPressure = householdResidentIds.has(candidate.intent.resident.id) ? 0.16 : 0;
  const priorityPressure = candidate.intent.priority === "high" ? 0.2 : candidate.intent.priority === "medium" ? 0.08 : 0;
  return round(candidate.evolved.stress * 0.42 + candidate.evolved.serviceNeed * 0.36 + healthPressure * 0.14 + mobilityPressure * 0.08 + phasePressure + householdPressure + priorityPressure);
}

function householdReliefNeedScore(patch: SimulationObjectStatePatch): number {
  const incomePressure = 1 - ratio(numberValue(patch.state.incomeStability));
  return round(
    ratio(numberValue(patch.state.stress)) * 0.34
    + ratio(numberValue(patch.state.careNeed)) * 0.24
    + ratio(numberValue(patch.state.resourceNeed)) * 0.2
    + ratio(numberValue(patch.state.budgetPressure)) * 0.14
    + incomePressure * 0.08
  );
}

function buildBehaviorMetrics(
  intents: readonly ResidentBehaviorIntent[],
  summary: { readonly coverageRate: number; readonly intensity: TownResidentBehaviorTickSummary["intensity"]; readonly missedHighPriority: number }
): SimulationMetricInput[] {
  const highPriority = intents.filter((intent) => intent.priority === "high");
  const covered = intents.filter((intent) => intent.covered);
  const coveredHighPriority = highPriority.filter((intent) => intent.covered);
  const attentionState = highPriority.length > 0 ? "risk" : intents.some((intent) => intent.priority === "medium") ? "watch" : "stable";
  const coverageState = behaviorCoverageState(intents.length, covered.length, highPriority.length, coveredHighPriority.length);
  return [
    {
      dimensions: { state: attentionState },
      metricKey: "town.resident.behavior.intent.attention_state",
      metricValue: behaviorAttentionStateMetric(attentionState),
      scopeType: "run"
    },
    {
      metricKey: "town.resident.behavior.intent.high_priority_count",
      metricValue: highPriority.length,
      scopeType: "run"
    },
    {
      metricKey: "town.resident.behavior.intent.resident_count",
      metricValue: intents.length,
      scopeType: "run"
    },
    {
      metricKey: "town.resident.behavior.intent.review_identity_count",
      metricValue: intents.filter((intent) => intent.type === "review_identity").length,
      scopeType: "run"
    },
    {
      metricKey: "town.resident.behavior.intent.seek_care_count",
      metricValue: intents.filter((intent) => intent.type === "seek_care").length,
      scopeType: "run"
    },
    {
      metricKey: "town.resident.behavior.intent.stabilize_household_count",
      metricValue: intents.filter((intent) => intent.type === "stabilize_household").length,
      scopeType: "run"
    },
    {
      metricKey: "town.resident.behavior.intent.work_or_commute_count",
      metricValue: intents.filter((intent) => intent.type === "work" || intent.type === "commute").length,
      scopeType: "run"
    },
    {
      dimensions: { intensity: summary.intensity },
      metricKey: "town.resident.behavior.coverage_rate",
      metricValue: summary.coverageRate,
      scopeType: "run"
    },
    {
      metricKey: "town.resident.behavior.covered_count",
      metricValue: covered.length,
      scopeType: "run"
    },
    {
      metricKey: "town.resident.behavior.high_priority_covered",
      metricValue: coveredHighPriority.length,
      scopeType: "run"
    },
    {
      metricKey: "town.resident.behavior.high_priority_missed",
      metricValue: summary.missedHighPriority,
      scopeType: "run"
    },
    {
      metricKey: "town.resident.behavior.high_priority_total",
      metricValue: highPriority.length,
      scopeType: "run"
    },
    {
      dimensions: { state: coverageState },
      metricKey: "town.resident.behavior.coverage_state",
      metricValue: behaviorCoverageStateMetric(coverageState),
      scopeType: "run"
    },
    {
      metricKey: "town.resident.behavior.total_intent_count",
      metricValue: intents.length,
      scopeType: "run"
    }
  ];
}

function behaviorCoverageState(
  totalIntentCount: number,
  coveredCount: number,
  highIntentCount: number,
  highCoveredCount: number
): "idle" | "covered" | "partial" | "missed" {
  if (!totalIntentCount) return "idle";
  if (highIntentCount > 0 && highCoveredCount === 0) return "missed";
  if (coveredCount === totalIntentCount || (highIntentCount > 0 && highCoveredCount === highIntentCount)) return "covered";
  if (coveredCount > 0) return "partial";
  return "missed";
}

function behaviorCoverageStateMetric(state: "idle" | "covered" | "partial" | "missed"): number {
  if (state === "covered") return 3;
  if (state === "partial") return 2;
  if (state === "missed") return 1;
  return 0;
}

function behaviorAttentionStateMetric(state: "stable" | "watch" | "risk"): number {
  if (state === "risk") return 2;
  if (state === "watch") return 1;
  return 0;
}

function buildResidentQueueMetrics(
  evolvedResidents: readonly EvolvedResident[],
  householdPatches: readonly SimulationObjectStatePatch[]
): SimulationMetricInput[] {
  const residentStatuses = evolvedResidents.map(({ evolved }) => residentQueueStatus(evolved));
  const householdStatuses = householdPatches
    .filter((patch) => patch.objectTypeId === "town_resident_household")
    .map((patch) => householdQueueStatus(patch));
  const residentCritical = residentStatuses.filter((status) => status === "critical").length;
  const residentWatch = residentStatuses.filter((status) => status === "watch").length;
  const householdCritical = householdStatuses.filter((status) => status === "critical").length;
  const householdWatch = householdStatuses.filter((status) => status === "watch").length;
  const residentState = queueState(residentCritical, residentWatch);
  const householdState = queueState(householdCritical, householdWatch);
  return [
    { dimensions: { state: residentState }, metricKey: "town.resident.care_queue.state", metricValue: queueStateMetric(residentState), scopeType: "run" },
    { metricKey: "town.resident.care_queue.critical_count", metricValue: residentCritical, scopeType: "run" },
    { metricKey: "town.resident.care_queue.resident_count", metricValue: evolvedResidents.length, scopeType: "run" },
    { metricKey: "town.resident.care_queue.watch_count", metricValue: residentWatch, scopeType: "run" },
    { dimensions: { state: householdState }, metricKey: "town.resident.household_pressure.state", metricValue: queueStateMetric(householdState), scopeType: "run" },
    { metricKey: "town.resident.household_pressure.critical_count", metricValue: householdCritical, scopeType: "run" },
    { metricKey: "town.resident.household_pressure.household_count", metricValue: householdStatuses.length, scopeType: "run" },
    { metricKey: "town.resident.household_pressure.watch_count", metricValue: householdWatch, scopeType: "run" }
  ];
}

function buildResidentIdentityMetrics(
  residents: readonly TownResidentBehaviorResident[],
  evolvedResidents: readonly EvolvedResident[]
): SimulationMetricInput[] {
  const dossierStatuses = evolvedResidents.map(({ evolved, intent }) => residentDossierStatus(intent.resident, evolved));
  const dossierRisk = dossierStatuses.filter((status) => status === "risk").length;
  const dossierActive = dossierStatuses.filter((status) => status === "active").length;
  const dossierQuiet = dossierStatuses.filter((status) => status === "quiet").length;
  const unreviewedRisk = residents.reduce((sum, resident) => sum + Math.max(0, Math.round(resident.unreviewedIdentityRisk ?? 0)), 0);
  const reviewedRisk = 0;
  const dossierState = dossierRisk > 0 ? "risk" : dossierActive > 0 ? "active" : "clear";
  const ontologyTypes = new Set(residents.map((resident) => resident.ontologyTypeId).filter((value): value is string => Boolean(value)));
  const ontologyLinked = residents.filter((resident) => Boolean(resident.ontologyTypeId)).length;
  const householdLinked = residents.filter((resident) => Boolean(resident.householdId)).length;
  const districtLinked = residents.filter(hasResidentRegionLinks).length;
  const traitReady = residents.filter(hasResidentTraitPayload).length;
  const missingCount = residents.filter((resident) => residentIdentityMissingFields(resident).length > 0).length;
  const ontologyState = ontologyReadinessState(residents.length, missingCount, ontologyTypes.size);
  const residentViewStatuses = evolvedResidents.map(({ evolved, intent }) => {
    const dossierStatus = residentDossierStatus(intent.resident, evolved);
    const queueStatus = residentQueueStatus(evolved);
    if (dossierStatus === "risk" || queueStatus === "critical") return "risk";
    if (dossierStatus === "active" || queueStatus === "watch") return "watch";
    return "stable";
  });
  const stateViewRisk = residentViewStatuses.filter((status) => status === "risk").length;
  const stateViewWatch = residentViewStatuses.filter((status) => status === "watch").length;
  const stateViewState = residentSelectionAttentionState(residents, evolvedResidents);
  const linkedIdentity = residents.filter((resident) => (resident.identityReadiness ?? identityReadiness(resident)) === "linked").length;
  const partialIdentity = residents.filter((resident) => (resident.identityReadiness ?? identityReadiness(resident)) === "partial").length;
  const unlinkedIdentity = residents.filter((resident) => (resident.identityReadiness ?? identityReadiness(resident)) === "unlinked").length;
  const focus = residentSelectionFocus(evolvedResidents, stateViewState);
  return [
    { dimensions: { state: dossierState }, metricKey: "town.resident.dossier_queue.state", metricValue: dossierQueueStateMetric(dossierState), scopeType: "run" },
    { metricKey: "town.resident.dossier_queue.active_count", metricValue: dossierActive, scopeType: "run" },
    { metricKey: "town.resident.dossier_queue.quiet_count", metricValue: dossierQuiet, scopeType: "run" },
    { metricKey: "town.resident.dossier_queue.reviewed_risk_count", metricValue: reviewedRisk, scopeType: "run" },
    { metricKey: "town.resident.dossier_queue.risk_count", metricValue: dossierRisk, scopeType: "run" },
    { metricKey: "town.resident.dossier_queue.total_residents", metricValue: residents.length, scopeType: "run" },
    { metricKey: "town.resident.dossier_queue.unreviewed_risk_count", metricValue: unreviewedRisk, scopeType: "run" },
    { metricKey: "town.resident.ontology.district_linked_count", metricValue: districtLinked, scopeType: "run" },
    { metricKey: "town.resident.ontology.household_linked_count", metricValue: householdLinked, scopeType: "run" },
    { metricKey: "town.resident.ontology.missing_count", metricValue: missingCount, scopeType: "run" },
    { metricKey: "town.resident.ontology.ontology_linked_count", metricValue: ontologyLinked, scopeType: "run" },
    { dimensions: { state: ontologyState }, metricKey: "town.resident.ontology.state", metricValue: ontologyReadinessStateMetric(ontologyState), scopeType: "run" },
    { metricKey: "town.resident.ontology.total_residents", metricValue: residents.length, scopeType: "run" },
    { metricKey: "town.resident.ontology.trait_ready_count", metricValue: traitReady, scopeType: "run" },
    { metricKey: "town.resident.ontology.unique_type_count", metricValue: ontologyTypes.size, scopeType: "run" },
    { dimensions: { state: stateViewState }, metricKey: "town.resident.state_view.attention_state", metricValue: residentStateViewMetric(stateViewState), scopeType: "run" },
    { metricKey: "town.resident.state_view.linked_identity_count", metricValue: linkedIdentity, scopeType: "run" },
    { metricKey: "town.resident.state_view.partial_identity_count", metricValue: partialIdentity, scopeType: "run" },
    { metricKey: "town.resident.state_view.risk_count", metricValue: stateViewRisk, scopeType: "run" },
    { metricKey: "town.resident.state_view.total_residents", metricValue: residents.length, scopeType: "run" },
    { metricKey: "town.resident.state_view.unlinked_identity_count", metricValue: unlinkedIdentity, scopeType: "run" },
    { metricKey: "town.resident.state_view.unreviewed_risk_count", metricValue: unreviewedRisk, scopeType: "run" },
    { metricKey: "town.resident.state_view.watch_count", metricValue: stateViewWatch, scopeType: "run" },
    {
      dimensions: {
        attentionState: focus.attentionState,
        manualActionId: residentSelectionManualActionId(focus.reason),
        reason: focus.reason,
        residentId: focus.resident.id,
        residentLabel: residentLabel(focus.resident)
      },
      metricKey: "town.resident.selection.focus",
      metricValue: focus.pressureScore,
      scopeType: "run"
    }
  ];
}

function buildResidentSelectionFocusEvent(
  residents: readonly TownResidentBehaviorResident[],
  evolvedResidents: readonly EvolvedResident[]
): SimulationEventInput {
  const focus = residentSelectionFocus(evolvedResidents, residentSelectionAttentionState(residents, evolvedResidents));
  const manualActionId = residentSelectionManualActionId(focus.reason);
  return {
    eventType: "town.resident.selection.focus",
    subjectObjectId: focus.resident.id,
    subjectObjectTypeId: "town_resident",
    payload: {
      attentionState: focus.attentionState,
      impactSummary: `${residentLabel(focus.resident)} selected for ${manualActionId === "resident_dossier_review" ? "dossier review" : "resident relief"} (${focus.reason}).`,
      manualActionId,
      pressureScore: focus.pressureScore,
      reason: focus.reason,
      residentId: focus.resident.id,
      residentLabel: residentLabel(focus.resident),
      severity: focus.attentionState === "risk" ? "risk" : focus.attentionState === "watch" ? "watch" : "info",
      title: `Resident focus: ${residentLabel(focus.resident)}`
    }
  };
}

function residentSelectionFocus(
  evolvedResidents: readonly EvolvedResident[],
  attentionState: "stable" | "watch" | "risk"
): {
  readonly attentionState: "stable" | "watch" | "risk";
  readonly pressureScore: number;
  readonly reason: "care_pressure" | "default" | "identity_risk" | "watch";
  readonly resident: TownResidentBehaviorResident;
} {
  const [focus] = evolvedResidents
    .map((item) => ({
      pressureScore: residentSelectionPressureScore(item),
      reason: residentSelectionReason(item),
      resident: item.intent.resident
    }))
    .sort((left, right) => right.pressureScore - left.pressureScore || residentLabel(left.resident).localeCompare(residentLabel(right.resident)));
  return focus
    ? { ...focus, attentionState }
    : { attentionState, pressureScore: 0, reason: "default", resident: { id: "none", label: "No residents" } };
}

function residentSelectionAttentionState(
  residents: readonly TownResidentBehaviorResident[],
  evolvedResidents: readonly EvolvedResident[]
): "stable" | "watch" | "risk" {
  const missingCount = residents.filter((resident) => residentIdentityMissingFields(resident).length > 0).length;
  const statuses = evolvedResidents.map(({ evolved, intent }) => {
    const dossierStatus = residentDossierStatus(intent.resident, evolved);
    const queueStatus = residentQueueStatus(evolved);
    if (dossierStatus === "risk" || queueStatus === "critical") return "risk";
    if (dossierStatus === "active" || queueStatus === "watch") return "watch";
    return "stable";
  });
  if (statuses.some((status) => status === "risk")) return "risk";
  if (statuses.some((status) => status === "watch") || missingCount > 0) return "watch";
  return "stable";
}

function residentSelectionPressureScore(item: EvolvedResident): number {
  const identityRisk = Math.max(0, Math.round(item.intent.resident.unreviewedIdentityRisk ?? 0));
  const readiness = item.intent.resident.identityReadiness ?? identityReadiness(item.intent.resident);
  const queueStatus = residentQueueStatus(item.evolved);
  return round(
    item.evolved.serviceNeed * 0.38
    + item.evolved.stress * 0.34
    + (1 - item.evolved.health) * 0.12
    + Math.min(0.2, identityRisk * 0.08)
    + (readiness === "unlinked" ? 0.1 : readiness === "partial" ? 0.05 : 0)
    + (queueStatus === "critical" ? 0.12 : queueStatus === "watch" ? 0.05 : 0)
  );
}

function residentSelectionReason(item: EvolvedResident): "care_pressure" | "default" | "identity_risk" | "watch" {
  if (Math.max(0, Math.round(item.intent.resident.unreviewedIdentityRisk ?? 0)) > 0 || (item.intent.resident.identityReadiness ?? identityReadiness(item.intent.resident)) === "unlinked") {
    return "identity_risk";
  }
  const queueStatus = residentQueueStatus(item.evolved);
  if (queueStatus === "critical") return "care_pressure";
  if (queueStatus === "watch") return "watch";
  return "default";
}

function residentSelectionManualActionId(reason: "care_pressure" | "default" | "identity_risk" | "watch"): "resident_dossier_review" | "resident_relief" {
  return reason === "identity_risk" ? "resident_dossier_review" : "resident_relief";
}

function residentStateViewMetric(state: "stable" | "watch" | "risk"): number {
  if (state === "risk") return 2;
  if (state === "watch") return 1;
  return 0;
}

function residentDossierStatus(
  resident: TownResidentBehaviorResident,
  evolved: EvolvedResident["evolved"]
): "quiet" | "active" | "risk" {
  if (Math.max(0, Math.round(resident.unreviewedIdentityRisk ?? 0)) > 0 || (resident.identityReadiness ?? identityReadiness(resident)) === "unlinked" || evolved.stress > 0.76 || evolved.serviceNeed > 0.82) return "risk";
  if ((resident.identityReadiness ?? identityReadiness(resident)) !== "linked" || evolved.stress > 0.66 || evolved.serviceNeed > 0.72) return "active";
  return "quiet";
}

function dossierQueueStateMetric(state: "clear" | "active" | "risk"): number {
  if (state === "risk") return 2;
  if (state === "active") return 1;
  return 0;
}

function ontologyReadinessState(
  totalResidents: number,
  missingCount: number,
  uniqueOntologyTypeCount: number
): "ready" | "watch" | "blocking" {
  if (totalResidents <= 0 || missingCount > Math.max(2, totalResidents * 0.25)) return "blocking";
  if (missingCount > 0 || uniqueOntologyTypeCount <= 1) return "watch";
  return "ready";
}

function ontologyReadinessStateMetric(state: "ready" | "watch" | "blocking"): number {
  if (state === "blocking") return 2;
  if (state === "watch") return 1;
  return 0;
}

function residentIdentityMissingFields(resident: TownResidentBehaviorResident): readonly string[] {
  const missing: string[] = [];
  if (!resident.id) missing.push("id");
  if (!resident.ontologyTypeId) missing.push("ontologyTypeId");
  if (!resident.cohortId) missing.push("cohort");
  if (!resident.householdId) missing.push("household");
  if (!hasResidentRegionLinks(resident)) missing.push("location links");
  if (!hasResidentTraitPayload(resident)) missing.push("traits");
  return missing;
}

function hasResidentRegionLinks(resident: TownResidentBehaviorResident): boolean {
  return Boolean(resident.homeRegionId && resident.currentRegionId && (resident.routinePhase !== "work" || resident.workRegionId));
}

function hasResidentTraitPayload(resident: TownResidentBehaviorResident): boolean {
  return Boolean(resident.traits && typeof resident.traits.behaviorSeed === "number" && (resident.traits.tags?.length ?? 0) > 0);
}

function residentQueueStatus(evolved: EvolvedResident["evolved"]): "stable" | "watch" | "critical" {
  if (evolved.stress > 0.76 || evolved.serviceNeed > 0.82) return "critical";
  if (evolved.stress > 0.66 || evolved.serviceNeed > 0.72) return "watch";
  return "stable";
}

function householdQueueStatus(patch: SimulationObjectStatePatch): "stable" | "watch" | "critical" {
  const pressureScore = householdReliefNeedScore(patch);
  const budgetPressure = ratio(numberValue(patch.state.budgetPressure));
  if (pressureScore >= 0.7 || budgetPressure >= 0.9) return "critical";
  if (
    pressureScore >= 0.52
    || budgetPressure >= 0.55
    || ratio(numberValue(patch.state.careNeed)) >= 0.55
    || ratio(numberValue(patch.state.resourceNeed)) >= 0.55
    || ratio(numberValue(patch.state.stress)) >= 0.55
  ) return "watch";
  return "stable";
}

function queueState(
  criticalCount: number,
  watchCount: number
): "clear" | "watch" | "critical" {
  if (criticalCount > 0) return "critical";
  if (watchCount > 0) return "watch";
  return "clear";
}

function queueStateMetric(state: "clear" | "watch" | "critical"): number {
  if (state === "critical") return 2;
  if (state === "watch") return 1;
  return 0;
}

function behaviorIntensity(
  missedHighPriority: number,
  coverageRate: number
): TownResidentBehaviorTickSummary["intensity"] {
  if (missedHighPriority >= 2) return "intensified";
  if (missedHighPriority === 1 || coverageRate < 0.5) return "boosted";
  return "baseline";
}

function residentTargets(resident: TownResidentBehaviorResident): readonly string[] {
  return [...new Set([
    resident.id,
    resident.householdId,
    resident.currentRegionId,
    resident.homeRegionId,
    resident.workRegionId
  ].filter((value): value is string => Boolean(value)))];
}

function resourcePressureForResident(
  resident: TownResidentBehaviorResident,
  resourcePressure: Readonly<Record<string, number>>
): number {
  const average = averageResourcePressure(resourcePressure);
  const priorityResource = isRecord(resident.traits) ? textValue(resident.traits.resourcePriority) : undefined;
  const priorityPressure = priorityResource ? ratio(numberValue(resourcePressure[priorityResource]) ?? 0) : undefined;
  return round(priorityPressure === undefined ? average : priorityPressure * 0.7 + average * 0.3);
}

function averageResourcePressure(resourcePressure: Readonly<Record<string, number>>): number {
  const values = Object.values(resourcePressure)
    .filter((value) => typeof value === "number" && Number.isFinite(value))
    .map((value) => ratio(value));
  if (!values.length) return 0;
  return round(values.reduce((sum, value) => sum + value, 0) / values.length);
}

function intentCovered(
  residentId: string,
  targetObjectIds: readonly string[],
  targetIds: ReadonlySet<string>
): boolean {
  if (!targetIds.size) return false;
  return targetIds.has(residentId) || targetObjectIds.some((targetId) => targetIds.has(targetId));
}

function identityReadiness(resident: TownResidentBehaviorResident): TownResidentBehaviorResident["identityReadiness"] {
  const linked = [Boolean(resident.ontologyTypeId), Boolean(resident.householdId), Boolean(resident.traits)].filter(Boolean).length;
  if (linked === 3) return "linked";
  if (linked > 0) return "partial";
  return "unlinked";
}

function priorityMetric(priority: ResidentBehaviorIntent["priority"]): number {
  if (priority === "high") return 3;
  if (priority === "medium") return 2;
  return 1;
}

function residentLabel(resident: TownResidentBehaviorResident): string {
  return resident.label?.trim() || resident.id;
}

function ratio(value: number | undefined): number {
  return typeof value === "number" && Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : 0;
}

function rate(numerator: number, denominator: number): number {
  if (denominator <= 0) return 1;
  return round(numerator / denominator);
}

function recommendationPriorityScore(confidence: number, expectedRelief: number, estimatedCost: number): number {
  const reliefScore = Math.min(1, Math.max(0, expectedRelief) / 4);
  const costPenalty = Math.min(0.28, Math.max(0, estimatedCost) / 40);
  return round(Math.max(0, Math.min(1, confidence * 0.62 + reliefScore * 0.42 - costPenalty)));
}

function round(value: number): number {
  return Math.round(value * 1000) / 1000;
}

function isResident(value: unknown): value is TownResidentBehaviorResident {
  return isRecord(value) && typeof value.id === "string" && value.id.trim().length > 0;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function textValue(value: unknown): string | undefined {
  return typeof value === "string" && value.trim().length > 0 ? value.trim() : undefined;
}

function numberValue(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

function ratioValue(value: unknown): number | undefined {
  const numeric = numberValue(value);
  return numeric === undefined ? undefined : Math.max(0, Math.min(1, numeric));
}

function recordValue(value: unknown): Record<string, unknown> | undefined {
  return isRecord(value) ? value : undefined;
}

function identityReadinessValue(value: unknown): TownResidentBehaviorResident["identityReadiness"] {
  if (value === "linked" || value === "partial" || value === "unlinked") return value;
  return undefined;
}

function actorTypeValue(value: unknown): SimulationActionIntent["actorType"] | undefined {
  if (value === "agent" || value === "system" || value === "user") return value;
  return undefined;
}

function routinePhaseValue(value: unknown): TownResidentBehaviorResident["routinePhase"] {
  if (value === "home" || value === "commute" || value === "work" || value === "service") return value;
  return undefined;
}

function stateByObjectId(
  currentState: readonly SimulationObjectState[],
  objectTypeId: string
): ReadonlyMap<string, SimulationObjectState> {
  return new Map(currentState.filter((state) => state.objectTypeId === objectTypeId).map((state) => [state.objectId, state]));
}

function uniqueStrings(values: readonly (string | undefined)[]): string[] {
  return [...new Set(values.filter((value): value is string => Boolean(value && value.trim())))];
}

function stringList(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string" && item.trim().length > 0) : [];
}

function average(values: readonly number[], fallback: number): number {
  const finite = values.filter((value) => Number.isFinite(value));
  if (!finite.length) return round(fallback);
  return round(finite.reduce((sum, value) => sum + value, 0) / finite.length);
}
