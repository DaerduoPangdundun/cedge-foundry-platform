import type {
  SimulationEvent,
  SimulationObjectState,
  SimulationProjectScope,
  SimulationRunResponse,
  SimulationTownWorldDistrict,
  SimulationTownWorldFacility,
  SimulationTownWorldPolicyEffect,
  SimulationTownWorldRecommendation,
  SimulationTownWorldResponse,
  SimulationTownSnapshotResponse
} from "#shared/simulation";
import type { PlatformSimulationService } from "../../../core/runtime/platform_runtime_services.js";
import {
  loadTownSnapshot,
  type TownSnapshotLoadOptions
} from "./town_snapshot_service.js";

export type TownWorldLoadOptions = TownSnapshotLoadOptions;

export async function loadTownWorld(
  simulation: PlatformSimulationService,
  run: SimulationRunResponse,
  scope: SimulationProjectScope,
  options: TownWorldLoadOptions = {}
): Promise<SimulationTownWorldResponse> {
  const townSnapshot = await loadTownSnapshot(simulation, run, scope, options);
  return townWorldFromSnapshot(townSnapshot);
}

export function townWorldFromSnapshot(
  townSnapshot: SimulationTownSnapshotResponse
): SimulationTownWorldResponse {
  const states = townSnapshot.townStatus.state.items;
  const districts = states
    .filter((state) => state.objectTypeId === "town_district")
    .map(townWorldDistrict)
    .sort((left, right) => left.districtId.localeCompare(right.districtId));
  const facilities = states
    .filter((state) => state.objectTypeId === "town_facility")
    .map(townWorldFacility)
    .sort((left, right) => left.facilityId.localeCompare(right.facilityId));
  const policyEffects = states
    .filter((state) => state.objectTypeId === "town_policy_effect")
    .map(townWorldPolicyEffect)
    .sort((left, right) => left.effectId.localeCompare(right.effectId));
  const recommendations = townSnapshot.townStatus.events.items
    .filter((event) => event.eventType === "town.policy.recommendation")
    .map(townWorldRecommendation)
    .sort((left, right) => right.tickIndex - left.tickIndex || left.eventId.localeCompare(right.eventId));

  return {
    ok: true,
    kind: "simulation_town_world",
    generatedAt: new Date().toISOString(),
    run: townSnapshot.run,
    readiness: townSnapshot.readiness,
    summary: {
      currentTick: townSnapshot.summary.currentTick,
      districtCount: districts.length,
      facilityCount: facilities.length,
      policyEffectCount: policyEffects.length,
      recommendationCount: recommendations.length,
      residentCount: townSnapshot.summary.residentCount,
      resourceCount: townSnapshot.townStatus.summary.resourceMetrics.length,
      riskCount: townSnapshot.summary.riskCount,
      runId: townSnapshot.summary.runId,
      stateCount: townSnapshot.summary.stateCount,
      watchCount: townSnapshot.summary.watchCount
    },
    districts,
    facilities,
    policyEffects,
    recommendations,
    residents: townSnapshot.townResidents.residents,
    resources: townSnapshot.townStatus.summary.resourceMetrics
  };
}

function townWorldDistrict(state: SimulationObjectState): SimulationTownWorldDistrict {
  return {
    districtId: state.objectId,
    ...(textFromState(state.state.kind) ? { kind: textFromState(state.state.kind) } : {}),
    ...(labelFromState(state) ? { label: labelFromState(state) } : {}),
    ...(numberFromState(state.state.population) !== undefined ? { population: numberFromState(state.state.population) } : {}),
    ...(pointFromState(state) ? { position: pointFromState(state) } : {}),
    ...(sizeFromState(state) ? { size: sizeFromState(state) } : {}),
    ...(ratioFromState(state.state.stress) !== undefined ? { stress: ratioFromState(state.state.stress) } : {}),
    ...(ratioFromState(state.state.health) !== undefined ? { health: ratioFromState(state.state.health) } : {}),
    ...(ratioFromState(state.state.employment) !== undefined ? { employment: ratioFromState(state.state.employment) } : {}),
    updatedTickIndex: state.tickIndex,
    state: state.state
  };
}

function townWorldFacility(state: SimulationObjectState): SimulationTownWorldFacility {
  return {
    facilityId: state.objectId,
    ...(textFromState(state.state.kind) ? { kind: textFromState(state.state.kind) } : {}),
    ...(labelFromState(state) ? { label: labelFromState(state) } : {}),
    ...(ratioFromState(state.state.load) !== undefined ? { load: ratioFromState(state.state.load) } : {}),
    ...(pointFromState(state) ? { position: pointFromState(state) } : {}),
    updatedTickIndex: state.tickIndex,
    state: state.state
  };
}

function townWorldPolicyEffect(state: SimulationObjectState): SimulationTownWorldPolicyEffect {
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

function townWorldRecommendation(event: SimulationEvent): SimulationTownWorldRecommendation {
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

function pointFromState(state: SimulationObjectState): SimulationTownWorldDistrict["position"] | undefined {
  const x = numberFromState(state.state.x);
  const y = numberFromState(state.state.y);
  if (x === undefined || y === undefined) return undefined;
  return { x, y };
}

function sizeFromState(state: SimulationObjectState): SimulationTownWorldDistrict["size"] | undefined {
  const width = numberFromState(state.state.width);
  const height = numberFromState(state.state.height);
  if (width === undefined || height === undefined) return undefined;
  return {
    height: Math.max(0, height),
    width: Math.max(0, width)
  };
}

function stringArrayFromState(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .map(textFromState)
    .filter((item): item is string => Boolean(item));
}

function ratioFromState(value: unknown): number | undefined {
  const numberValue = numberFromState(value);
  if (numberValue === undefined) return undefined;
  return Math.max(0, Math.min(1, numberValue > 1 ? numberValue / 100 : numberValue));
}

function numberFromState(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

function textFromState(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}
