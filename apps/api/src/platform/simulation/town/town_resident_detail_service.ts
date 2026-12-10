import type {
  SimulationEvent,
  SimulationObjectState,
  SimulationProjectScope,
  SimulationRunResponse,
  SimulationTownResidentDetailResponse,
  SimulationTownResidentEventReference,
  SimulationTownResidentRelatedState,
  SimulationTownWorldPolicyEffect
} from "#shared/simulation";
import type { PlatformSimulationService } from "../../../core/runtime/platform_runtime_services.js";
import { SimulationServiceError } from "../contracts/simulation_errors.js";
import {
  loadTownSnapshot,
  type TownSnapshotLoadOptions
} from "./town_snapshot_service.js";

export type TownResidentDetailLoadOptions = TownSnapshotLoadOptions & {
  eventLimit?: number;
};

export async function loadTownResidentDetail(
  simulation: PlatformSimulationService,
  run: SimulationRunResponse,
  scope: SimulationProjectScope,
  residentId: string,
  options: TownResidentDetailLoadOptions = {}
): Promise<SimulationTownResidentDetailResponse> {
  const normalizedResidentId = residentId.trim();
  if (!normalizedResidentId) {
    throw new SimulationServiceError("simulation town resident id is required", 400);
  }
  const townSnapshot = await loadTownSnapshot(simulation, run, scope, options);
  const resident = townSnapshot.townResidents.residents.find((candidate) => candidate.residentId === normalizedResidentId);
  if (!resident) {
    throw new SimulationServiceError("simulation town resident not found", 404);
  }

  const states = townSnapshot.townStatus.state.items;
  const events = townSnapshot.townStatus.events.items;
  const policyEffects = states
    .filter((state) => state.objectTypeId === "town_policy_effect")
    .filter((state) => policyEffectTargetsResident(state, resident))
    .map(townResidentPolicyEffect)
    .sort((left, right) => left.effectId.localeCompare(right.effectId));
  const recentEvents = events
    .filter((event) => eventMatchesResident(event, resident, policyEffects))
    .map(townResidentEventReference)
    .sort((left, right) => right.tickIndex - left.tickIndex || left.eventId.localeCompare(right.eventId))
    .slice(0, options.eventLimit ?? 20);

  return {
    ok: true,
    kind: "simulation_town_resident_detail",
    generatedAt: new Date().toISOString(),
    run: townSnapshot.run,
    readiness: townSnapshot.readiness,
    resident,
    summary: {
      cohortLinked: Boolean(resident.cohortId),
      currentTick: townSnapshot.summary.currentTick,
      eventCount: recentEvents.length,
      householdLinked: Boolean(resident.householdId),
      ontologyLinked: Boolean(resident.ontologyTypeId),
      policyEffectCount: policyEffects.length,
      residentId: resident.residentId,
      runId: townSnapshot.summary.runId,
      status: resident.status
    },
    ...(relatedState(states, "town_resident_cohort", resident.cohortId) ? { cohort: relatedState(states, "town_resident_cohort", resident.cohortId) } : {}),
    ...(relatedState(states, "town_district", resident.currentRegionId) ? { currentDistrict: relatedState(states, "town_district", resident.currentRegionId) } : {}),
    ...(relatedState(states, "town_district", resident.homeRegionId) ? { homeDistrict: relatedState(states, "town_district", resident.homeRegionId) } : {}),
    ...(relatedState(states, "town_resident_household", resident.householdId) ? { household: relatedState(states, "town_resident_household", resident.householdId) } : {}),
    policyEffects,
    recentEvents,
    ...(relatedState(states, "town_district", resident.workRegionId) ? { workDistrict: relatedState(states, "town_district", resident.workRegionId) } : {})
  };
}

function relatedState(
  states: readonly SimulationObjectState[],
  objectTypeId: string,
  objectId: string | undefined
): SimulationTownResidentRelatedState | undefined {
  if (!objectId) return undefined;
  const state = states.find((candidate) => candidate.objectTypeId === objectTypeId && candidate.objectId === objectId);
  if (!state) return undefined;
  return {
    objectId: state.objectId,
    objectTypeId: state.objectTypeId,
    ...(textFromState(state.state.kind) ? { kind: textFromState(state.state.kind) } : {}),
    ...(labelFromState(state) ? { label: labelFromState(state) } : {}),
    updatedTickIndex: state.tickIndex,
    state: state.state
  };
}

function policyEffectTargetsResident(
  state: SimulationObjectState,
  resident: SimulationTownResidentDetailResponse["resident"]
): boolean {
  const targets = stringArrayFromState(state.state.targetObjectIds);
  return targets.includes(resident.residentId)
    || Boolean(resident.householdId && targets.includes(resident.householdId))
    || Boolean(resident.cohortId && targets.includes(resident.cohortId));
}

function townResidentPolicyEffect(state: SimulationObjectState): SimulationTownWorldPolicyEffect {
  return {
    effectId: state.objectId,
    ...(textFromState(state.state.actionTypeId) ? { actionTypeId: textFromState(state.state.actionTypeId) } : {}),
    ...(textFromState(state.state.status) ? { status: textFromState(state.state.status) } : {}),
    ...(textFromState(state.state.effectKind) ? { effectKind: textFromState(state.state.effectKind) } : {}),
    ...(numberFromState(state.state.remainingTicks) !== undefined ? { remainingTicks: numberFromState(state.state.remainingTicks) } : {}),
    targetObjectIds: stringArrayFromState(state.state.targetObjectIds),
    updatedTickIndex: state.tickIndex,
    state: state.state
  };
}

function eventMatchesResident(
  event: SimulationEvent,
  resident: SimulationTownResidentDetailResponse["resident"],
  policyEffects: readonly SimulationTownWorldPolicyEffect[]
): boolean {
  if (event.subjectObjectId === resident.residentId) return true;
  if (resident.householdId && event.subjectObjectId === resident.householdId) return true;
  if (resident.cohortId && event.subjectObjectId === resident.cohortId) return true;
  const targetObjectIds = stringArrayFromState(event.payload.targetObjectIds);
  if (targetObjectIds.includes(resident.residentId)) return true;
  if (resident.householdId && targetObjectIds.includes(resident.householdId)) return true;
  if (resident.cohortId && targetObjectIds.includes(resident.cohortId)) return true;
  const causedByIntent = textFromState(event.causedByActionIntentId);
  return Boolean(causedByIntent && policyEffects.some((effect) => textFromState(effect.state.intentId) === causedByIntent));
}

function townResidentEventReference(event: SimulationEvent): SimulationTownResidentEventReference {
  return {
    eventId: event.eventId,
    eventType: event.eventType,
    ...(textFromState(event.payload.actionTypeId) ? { actionTypeId: textFromState(event.payload.actionTypeId) } : {}),
    ...(textFromState(event.payload.severity) ? { severity: textFromState(event.payload.severity) } : {}),
    ...(event.subjectObjectId ? { subjectObjectId: event.subjectObjectId } : {}),
    ...(event.subjectObjectTypeId ? { subjectObjectTypeId: event.subjectObjectTypeId } : {}),
    tickIndex: event.tickIndex,
    ...(textFromState(event.payload.title) ? { title: textFromState(event.payload.title) } : {})
  };
}

function labelFromState(state: SimulationObjectState): string | undefined {
  return textFromState(state.state.label) ?? textFromState(state.state.name);
}

function stringArrayFromState(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .map(textFromState)
    .filter((item): item is string => Boolean(item));
}

function numberFromState(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

function textFromState(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}
