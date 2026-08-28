import type { SimulationCapabilitiesResponse, SimulationReadinessSignal } from "#shared/simulation";
import type { SimulationMinimalClosedLoopSurface } from "./simulationMinimalClosedLoopClient";
import type { SimulationSystemDraftFixtureMaturityLevel } from "./simulationSystemDraftFixtureMaturity";
import type { SimulationSystemDraftPlanningResult } from "./simulationSystemDraftPlanningOrchestrator";

export type SimulationSystemDraftRuntimeReadinessStatus =
  | "blocked"
  | "degraded"
  | "ready";

export interface SimulationSystemDraftRuntimeReadiness {
  blockedSurfaces: SimulationSystemDraftRuntimeSurfaceReadiness[];
  blockers: string[];
  canReachTarget: boolean;
  canStartBasicLoop: boolean;
  gapWarnings: string[];
  readySurfaces: SimulationMinimalClosedLoopSurface[];
  requiredSurfaces: SimulationMinimalClosedLoopSurface[];
  status: SimulationSystemDraftRuntimeReadinessStatus;
  targetLevel: SimulationSystemDraftFixtureMaturityLevel;
  warnings: string[];
}

export interface SimulationSystemDraftRuntimeSurfaceReadiness {
  details?: string;
  mode?: string;
  status: string;
  surface: SimulationMinimalClosedLoopSurface;
}

export function evaluateSimulationSystemDraftRuntimeReadiness(
  capabilities: SimulationCapabilitiesResponse,
  planning: SimulationSystemDraftPlanningResult
): SimulationSystemDraftRuntimeReadiness {
  const targetLevel = planning.gaps.targetLevel;
  const requiredSurfaces = simulationRuntimeSurfacesForDraftTarget(targetLevel);
  const surfaceReadiness = requiredSurfaces.map((surface) => runtimeSurfaceReadiness(surface, capabilities));
  const blockedSurfaces = surfaceReadiness.filter((surface) => surface.status !== "ready");
  const readySurfaces = surfaceReadiness
    .filter((surface) => surface.status === "ready")
    .map((surface) => surface.surface);
  const blockers = basicLoopBlockers(blockedSurfaces, planning);
  const gapWarnings = planningGapWarnings(planning);
  const canStartBasicLoop = blockers.length === 0;
  const canReachTarget = canStartBasicLoop && blockedSurfaces.length === 0 && gapWarnings.length === 0;

  return {
    blockedSurfaces,
    blockers,
    canReachTarget,
    canStartBasicLoop,
    gapWarnings,
    readySurfaces,
    requiredSurfaces,
    status: runtimeReadinessStatus(canStartBasicLoop, canReachTarget),
    targetLevel,
    warnings: [...capabilities.warnings, ...gapWarnings]
  };
}

export function simulationRuntimeSurfacesForDraftTarget(
  targetLevel: SimulationSystemDraftFixtureMaturityLevel
): SimulationMinimalClosedLoopSurface[] {
  if (targetLevel === "async_ready") {
    return ["runtime", "store", "rollups", "spatial", "proposal_evidence", "workers", "replay_evidence"];
  }
  if (targetLevel === "derived_ready") {
    return ["runtime", "store", "rollups", "spatial", "proposal_evidence"];
  }
  return ["runtime", "store"];
}

function runtimeSurfaceReadiness(
  surface: SimulationMinimalClosedLoopSurface,
  capabilities: SimulationCapabilitiesResponse
): SimulationSystemDraftRuntimeSurfaceReadiness {
  return surfaceReadiness(surface, readinessSignalForSurface(surface, capabilities));
}

function readinessSignalForSurface(
  surface: SimulationMinimalClosedLoopSurface,
  capabilities: SimulationCapabilitiesResponse
): SimulationReadinessSignal {
  if (surface === "runtime") return capabilities.readiness.runtime;
  if (surface === "store") return capabilities.readiness.store;
  if (surface === "rollups") return capabilities.surfaces.rollups;
  if (surface === "spatial") return capabilities.surfaces.spatial;
  if (surface === "proposal_evidence") return capabilities.surfaces.proposals;
  if (surface === "workers") return capabilities.surfaces.workers;
  return capabilities.surfaces.replayEvidence;
}

function surfaceReadiness(
  surface: SimulationMinimalClosedLoopSurface,
  signal: SimulationReadinessSignal
): SimulationSystemDraftRuntimeSurfaceReadiness {
  return {
    details: signal.details,
    mode: signal.mode,
    status: signal.status,
    surface
  };
}

function basicLoopBlockers(
  blockedSurfaces: SimulationSystemDraftRuntimeSurfaceReadiness[],
  planning: SimulationSystemDraftPlanningResult
): string[] {
  const blockers = blockedSurfaces
    .filter((surface) => surface.surface === "runtime" || surface.surface === "store")
    .map((surface) => `simulation ${surface.surface} is ${surface.status}`);
  if (planning.gaps.totals.blockedProfileCount > 0) {
    blockers.push(`${planning.gaps.totals.blockedProfileCount} simulation draft profiles are blocked`);
  }
  return blockers;
}

function planningGapWarnings(
  planning: SimulationSystemDraftPlanningResult
): string[] {
  const warnings: string[] = [];
  if (planning.gaps.totals.gapProfileCount > 0) {
    warnings.push(`${planning.gaps.totals.gapProfileCount} simulation draft profiles need target upgrades`);
  }
  if (planning.gaps.totals.missingSurfaceCount > 0) {
    warnings.push(`${planning.gaps.totals.missingSurfaceCount} simulation draft surfaces are missing from fixtures`);
  }
  return warnings;
}

function runtimeReadinessStatus(
  canStartBasicLoop: boolean,
  canReachTarget: boolean
): SimulationSystemDraftRuntimeReadinessStatus {
  if (!canStartBasicLoop) return "blocked";
  return canReachTarget ? "ready" : "degraded";
}
