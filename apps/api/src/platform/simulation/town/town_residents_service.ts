import type {
  SimulationObjectState,
  SimulationProjectScope,
  SimulationRunResponse,
  SimulationTownResidentIdentityReadiness,
  SimulationTownResidentRoutinePhase,
  SimulationTownResidentTrackingRecord,
  SimulationTownResidentTrackingStatus,
  SimulationTownResidentsResponse
} from "#shared/simulation";
import type { PlatformSimulationService } from "../../../core/runtime/platform_runtime_services.js";

export interface TownResidentsLoadOptions {
  limit?: number;
}

export async function loadTownResidents(
  simulation: PlatformSimulationService,
  run: SimulationRunResponse,
  scope: SimulationProjectScope,
  options: TownResidentsLoadOptions = {}
): Promise<SimulationTownResidentsResponse> {
  const state = await simulation.listState(run.run.runId, {
    limit: options.limit ?? 200,
    objectTypeId: "town_resident"
  }, scope);
  const residents = state.items
    .map(townResidentTrackingRecord)
    .sort((left, right) => townResidentSortScore(right) - townResidentSortScore(left) || left.residentId.localeCompare(right.residentId));
  return {
    ok: true,
    kind: "simulation_town_residents",
    generatedAt: new Date().toISOString(),
    run,
    residents,
    summary: townResidentsSummary(run, residents)
  };
}

function townResidentTrackingRecord(state: SimulationObjectState): SimulationTownResidentTrackingRecord {
  const stress = ratioFromState(state.state.stress);
  const serviceNeed = ratioFromState(state.state.serviceNeed);
  const identityReadiness = identityReadinessFromState(state.state.identityReadiness);
  const traits = traitsFromState(state.state.traits);
  const status = residentStatus({
    identityReadiness,
    serviceNeed,
    stress,
    unreviewedIdentityRisk: numberFromState(state.state.unreviewedIdentityRisk)
  });
  return {
    residentId: state.objectId,
    ...(textFromState(state.state.behaviorIntent) ? { behaviorIntent: textFromState(state.state.behaviorIntent) } : {}),
    ...(textFromState(state.state.cohortId) ? { cohortId: textFromState(state.state.cohortId) } : {}),
    ...(textFromState(state.state.currentRegionId) ? { currentRegionId: textFromState(state.state.currentRegionId) } : {}),
    ...(numberFromState(state.state.health) !== undefined ? { health: ratioFromState(state.state.health) } : {}),
    ...(textFromState(state.state.homeRegionId) ? { homeRegionId: textFromState(state.state.homeRegionId) } : {}),
    ...(textFromState(state.state.householdId) ? { householdId: textFromState(state.state.householdId) } : {}),
    ...(identityReadiness ? { identityReadiness } : {}),
    ...(textFromState(state.state.kind) ? { kind: textFromState(state.state.kind) } : {}),
    ...(textFromState(state.state.label) ?? textFromState(state.state.name) ? { label: textFromState(state.state.label) ?? textFromState(state.state.name) } : {}),
    ...(numberFromState(state.state.mobility) !== undefined ? { mobility: ratioFromState(state.state.mobility) } : {}),
    ...(textFromState(state.state.ontologyTypeId) ? { ontologyTypeId: textFromState(state.state.ontologyTypeId) } : {}),
    ...(numberFromState(state.state.priorityScore) !== undefined ? { priorityScore: ratioFromState(state.state.priorityScore) } : {}),
    ...(routinePhaseFromState(state.state.routinePhase) ? { routinePhase: routinePhaseFromState(state.state.routinePhase) } : {}),
    serviceNeed,
    status,
    stress,
    ...(traits ? { traits } : {}),
    updatedTickIndex: state.tickIndex,
    ...(textFromState(state.state.workRegionId) ? { workRegionId: textFromState(state.state.workRegionId) } : {})
  };
}

function townResidentsSummary(
  run: SimulationRunResponse,
  residents: readonly SimulationTownResidentTrackingRecord[]
): SimulationTownResidentsResponse["summary"] {
  return {
    averageServiceNeed: roundedAverage(residents.map((resident) => resident.serviceNeed)),
    averageStress: roundedAverage(residents.map((resident) => resident.stress)),
    currentTick: run.run.currentTick,
    householdLinkedCount: residents.filter((resident) => Boolean(resident.householdId)).length,
    linkedOntologyCount: residents.filter((resident) => Boolean(resident.ontologyTypeId)).length,
    residentCount: residents.length,
    riskCount: residents.filter((resident) => resident.status === "risk").length,
    runId: run.run.runId,
    traitReadyCount: residents.filter((resident) => hasReadyTraits(resident.traits)).length,
    watchCount: residents.filter((resident) => resident.status === "watch").length
  };
}

function residentStatus(input: {
  identityReadiness?: SimulationTownResidentIdentityReadiness;
  serviceNeed: number;
  stress: number;
  unreviewedIdentityRisk?: number;
}): SimulationTownResidentTrackingStatus {
  if (input.identityReadiness === "unlinked" || (input.unreviewedIdentityRisk ?? 0) > 0 || input.stress >= 0.78 || input.serviceNeed >= 0.82) {
    return "risk";
  }
  if (input.identityReadiness === "partial" || input.stress >= 0.66 || input.serviceNeed >= 0.72) {
    return "watch";
  }
  return "stable";
}

function townResidentSortScore(resident: SimulationTownResidentTrackingRecord): number {
  const statusScore = resident.status === "risk" ? 2 : resident.status === "watch" ? 1 : 0;
  return statusScore * 10 + resident.stress * 0.55 + resident.serviceNeed * 0.45;
}

function traitsFromState(value: unknown): SimulationTownResidentTrackingRecord["traits"] | undefined {
  if (!isRecord(value)) return undefined;
  const behaviorSeed = numberFromState(value.behaviorSeed);
  const resourcePriority = textFromState(value.resourcePriority);
  const tags = Array.isArray(value.tags)
    ? value.tags.map(textFromState).filter((tag): tag is string => Boolean(tag))
    : [];
  if (behaviorSeed === undefined && !resourcePriority && !tags.length) return undefined;
  return {
    ...(behaviorSeed !== undefined ? { behaviorSeed } : {}),
    ...(resourcePriority ? { resourcePriority } : {}),
    ...(tags.length ? { tags } : {})
  };
}

function hasReadyTraits(traits: SimulationTownResidentTrackingRecord["traits"] | undefined): boolean {
  return typeof traits?.behaviorSeed === "number" && (traits.tags?.length ?? 0) > 0;
}

function identityReadinessFromState(value: unknown): SimulationTownResidentIdentityReadiness | undefined {
  return value === "linked" || value === "partial" || value === "unlinked" ? value : undefined;
}

function routinePhaseFromState(value: unknown): SimulationTownResidentRoutinePhase | undefined {
  return value === "home" || value === "commute" || value === "work" || value === "service" ? value : undefined;
}

function ratioFromState(value: unknown): number {
  const numberValue = numberFromState(value);
  if (numberValue === undefined) return 0;
  return Math.max(0, Math.min(1, numberValue > 1 ? numberValue / 100 : numberValue));
}

function roundedAverage(values: readonly number[]): number {
  if (!values.length) return 0;
  return Math.round((values.reduce((sum, value) => sum + value, 0) / values.length) * 1000) / 1000;
}

function numberFromState(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

function textFromState(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
