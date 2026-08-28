import type { SimulationMinimalClosedLoopSurface } from "./simulationMinimalClosedLoopClient";
import type { SimulationSystemDraftFixtureMaturityLevel } from "./simulationSystemDraftFixtureMaturity";
import type {
  SimulationSystemDraftProfileCapability,
  SimulationSystemDraftProfileCapabilityMatrix
} from "./simulationSystemDraftProfileMatrix";

export interface SimulationSystemDraftProfileGap {
  currentLevel: SimulationSystemDraftFixtureMaturityLevel;
  fixtureKeys: string[];
  missingCapabilities: SimulationSystemDraftFixtureMaturityLevel[];
  missingSurfaces: SimulationMinimalClosedLoopSurface[];
  profile: string;
  targetLevel: SimulationSystemDraftFixtureMaturityLevel;
}

export interface SimulationSystemDraftProfileGapAnalysis {
  gaps: SimulationSystemDraftProfileGap[];
  targetLevel: SimulationSystemDraftFixtureMaturityLevel;
  totals: SimulationSystemDraftProfileGapTotals;
}

export interface SimulationSystemDraftProfileGapTotals {
  blockedProfileCount: number;
  gapProfileCount: number;
  missingSurfaceCount: number;
  profileCount: number;
}

export function analyzeSimulationSystemDraftProfileGaps(
  matrix: SimulationSystemDraftProfileCapabilityMatrix,
  targetLevel: SimulationSystemDraftFixtureMaturityLevel = "async_ready"
): SimulationSystemDraftProfileGapAnalysis {
  const gaps = matrix.profiles.map((profile) => profileGap(profile, targetLevel));
  return {
    gaps,
    targetLevel,
    totals: {
      blockedProfileCount: matrix.profiles.filter((profile) => profile.blockedCount > 0).length,
      gapProfileCount: gaps.filter((gap) => gap.missingCapabilities.length > 0 || gap.missingSurfaces.length > 0).length,
      missingSurfaceCount: uniqueSurfaces(gaps.flatMap((gap) => gap.missingSurfaces)).length,
      profileCount: matrix.profiles.length
    }
  };
}

function profileGap(
  profile: SimulationSystemDraftProfileCapability,
  targetLevel: SimulationSystemDraftFixtureMaturityLevel
): SimulationSystemDraftProfileGap {
  return {
    currentLevel: profile.highestLevel,
    fixtureKeys: profile.fixtureKeys,
    missingCapabilities: missingCapabilities(profile.highestLevel, targetLevel),
    missingSurfaces: missingSurfaces(profile.requiredSurfaces, targetLevel),
    profile: profile.profile,
    targetLevel
  };
}

function missingCapabilities(
  currentLevel: SimulationSystemDraftFixtureMaturityLevel,
  targetLevel: SimulationSystemDraftFixtureMaturityLevel
): SimulationSystemDraftFixtureMaturityLevel[] {
  const order: SimulationSystemDraftFixtureMaturityLevel[] = [
    "basic_ready",
    "derived_ready",
    "async_ready"
  ];
  const currentIndex = order.indexOf(currentLevel);
  const targetIndex = order.indexOf(targetLevel);
  if (targetIndex < 0) return [];
  return order.slice(Math.max(0, currentIndex + 1), targetIndex + 1);
}

function missingSurfaces(
  currentSurfaces: SimulationMinimalClosedLoopSurface[],
  targetLevel: SimulationSystemDraftFixtureMaturityLevel
): SimulationMinimalClosedLoopSurface[] {
  return surfacesThroughLevel(targetLevel).filter((surface) => !currentSurfaces.includes(surface));
}

function surfacesThroughLevel(
  level: SimulationSystemDraftFixtureMaturityLevel
): SimulationMinimalClosedLoopSurface[] {
  if (level === "async_ready") return ["rollups", "spatial", "proposal_evidence", "workers", "replay_evidence"];
  if (level === "derived_ready") return ["rollups", "spatial", "proposal_evidence"];
  return [];
}

function uniqueSurfaces(
  surfaces: SimulationMinimalClosedLoopSurface[]
): SimulationMinimalClosedLoopSurface[] {
  const ordered: SimulationMinimalClosedLoopSurface[] = [
    "runtime",
    "store",
    "rollups",
    "spatial",
    "proposal_evidence",
    "workers",
    "replay_evidence"
  ];
  return ordered.filter((surface) => surfaces.includes(surface));
}
