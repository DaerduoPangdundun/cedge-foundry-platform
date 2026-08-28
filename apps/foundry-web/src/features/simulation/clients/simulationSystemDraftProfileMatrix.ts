import type { SimulationMinimalClosedLoopSurface } from "./simulationMinimalClosedLoopClient";
import type {
  SimulationSystemDraftFixtureEvaluationSet,
  SimulationSystemDraftFixturePreviewEvaluation
} from "./simulationSystemDraftFixtureEvaluation";
import {
  classifySimulationSystemDraftFixtureMaturities,
  type SimulationSystemDraftFixtureMaturity,
  type SimulationSystemDraftFixtureMaturityLevel
} from "./simulationSystemDraftFixtureMaturity";

export interface SimulationSystemDraftProfileCapability {
  blockedCount: number;
  fixtureCount: number;
  fixtureKeys: string[];
  highestLevel: SimulationSystemDraftFixtureMaturityLevel;
  profile: string;
  requiredCapability: SimulationSystemDraftFixtureMaturityLevel;
  requiredSurfaces: SimulationMinimalClosedLoopSurface[];
}

export interface SimulationSystemDraftProfileCapabilityMatrix {
  profiles: SimulationSystemDraftProfileCapability[];
  totals: SimulationSystemDraftProfileCapabilityTotals;
}

export interface SimulationSystemDraftProfileCapabilityTotals {
  asyncProfileCount: number;
  basicProfileCount: number;
  blockedProfileCount: number;
  derivedProfileCount: number;
  profileCount: number;
}

export function buildSimulationSystemDraftProfileCapabilityMatrix(
  evaluationSet: SimulationSystemDraftFixtureEvaluationSet<SimulationSystemDraftFixturePreviewEvaluation>
): SimulationSystemDraftProfileCapabilityMatrix {
  const maturitySet = classifySimulationSystemDraftFixtureMaturities(evaluationSet);
  const profiles = [...new Set(evaluationSet.items.map((item) => item.profile))]
    .sort()
    .map((profile) => profileCapability(profile, evaluationSet.items, maturitySet.items));
  return {
    profiles,
    totals: {
      asyncProfileCount: countProfiles(profiles, "async_ready"),
      basicProfileCount: countProfiles(profiles, "basic_ready"),
      blockedProfileCount: profiles.filter((profile) => profile.blockedCount > 0).length,
      derivedProfileCount: countProfiles(profiles, "derived_ready"),
      profileCount: profiles.length
    }
  };
}

function profileCapability(
  profile: string,
  evaluations: SimulationSystemDraftFixturePreviewEvaluation[],
  maturities: SimulationSystemDraftFixtureMaturity[]
): SimulationSystemDraftProfileCapability {
  const profileEvaluations = evaluations.filter((item) => item.profile === profile);
  const profileMaturities = maturities.filter((item) => item.profile === profile);
  return {
    blockedCount: profileMaturities.filter((item) => item.level === "blocked").length,
    fixtureCount: profileEvaluations.length,
    fixtureKeys: profileEvaluations.map((item) => item.key),
    highestLevel: highestLevel(profileMaturities.map((item) => item.level)),
    profile,
    requiredCapability: highestLevel(profileMaturities.map((item) => item.requiredCapability)),
    requiredSurfaces: uniqueSurfaces(profileEvaluations.flatMap((item) => item.requiredSurfaces))
  };
}

function highestLevel(
  levels: SimulationSystemDraftFixtureMaturityLevel[]
): SimulationSystemDraftFixtureMaturityLevel {
  const order: SimulationSystemDraftFixtureMaturityLevel[] = [
    "blocked",
    "basic_ready",
    "derived_ready",
    "async_ready"
  ];
  return order[Math.max(0, ...levels.map((level) => order.indexOf(level)))] ?? "blocked";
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

function countProfiles(
  profiles: SimulationSystemDraftProfileCapability[],
  level: SimulationSystemDraftFixtureMaturityLevel
): number {
  return profiles.filter((profile) => profile.highestLevel === level).length;
}
