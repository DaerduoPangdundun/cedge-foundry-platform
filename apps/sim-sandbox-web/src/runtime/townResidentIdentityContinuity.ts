import type { TownDecisionSignal, TownResidentIdentityContinuityBackendSummary, TownResidentSample, TownSimulationSnapshot } from "./townSimulationTypes";

export interface TownResidentIdentityContinuitySummary {
  readonly enteredCount: number;
  readonly exitedCount: number;
  readonly householdChangedCount: number;
  readonly locationChangedCount: number;
  readonly ontologyChangedCount: number;
  readonly phaseChangedCount: number;
  readonly retainedCount: number;
  readonly samples: readonly TownResidentIdentityContinuitySample[];
  readonly state: "baseline" | "stable" | "watch" | "broken";
  readonly tickFrom?: number;
  readonly tickTo: number;
  readonly totalResidents: number;
  readonly traitSeedChangedCount: number;
}

export interface TownResidentIdentityContinuitySample {
  readonly id: string;
  readonly label: string;
  readonly reason: string;
}

export function summarizeTownResidentIdentityContinuity(
  current: Pick<TownSimulationSnapshot, "residentSamples" | "tick">,
  previous?: Pick<TownSimulationSnapshot, "residentSamples" | "tick"> | null,
  backendSummary?: TownResidentIdentityContinuityBackendSummary
): TownResidentIdentityContinuitySummary {
  if (!previous) {
    return {
      enteredCount: backendSummary?.enteredCount ?? current.residentSamples.length,
      exitedCount: backendSummary?.exitedCount ?? 0,
      householdChangedCount: backendSummary?.householdChangedCount ?? 0,
      locationChangedCount: backendSummary?.locationChangedCount ?? 0,
      ontologyChangedCount: backendSummary?.ontologyChangedCount ?? 0,
      phaseChangedCount: backendSummary?.phaseChangedCount ?? 0,
      retainedCount: backendSummary?.retainedCount ?? 0,
      samples: current.residentSamples.slice(0, 5).map((resident) => sample(resident, "baseline identity")),
      state: backendSummary?.state ?? "baseline",
      tickTo: current.tick,
      totalResidents: backendSummary?.totalResidents ?? current.residentSamples.length,
      traitSeedChangedCount: backendSummary?.traitSeedChangedCount ?? 0
    };
  }

  const previousById = new Map(previous.residentSamples.map((resident) => [resident.id, resident]));
  const currentById = new Map(current.residentSamples.map((resident) => [resident.id, resident]));
  const samples: TownResidentIdentityContinuitySample[] = [];
  let householdChangedCount = 0;
  let locationChangedCount = 0;
  let ontologyChangedCount = 0;
  let phaseChangedCount = 0;
  let retainedCount = 0;
  let traitSeedChangedCount = 0;

  for (const resident of current.residentSamples) {
    const before = previousById.get(resident.id);
    if (!before) {
      samples.push(sample(resident, "entered"));
      continue;
    }
    retainedCount += 1;
    const changes = residentIdentityChanges(before, resident);
    if (changes.includes("household")) householdChangedCount += 1;
    if (changes.includes("location")) locationChangedCount += 1;
    if (changes.includes("ontology")) ontologyChangedCount += 1;
    if (changes.includes("phase")) phaseChangedCount += 1;
    if (changes.includes("trait seed")) traitSeedChangedCount += 1;
    if (changes.length) samples.push(sample(resident, changes.join(", ")));
  }

  for (const resident of previous.residentSamples) {
    if (!currentById.has(resident.id)) samples.push(sample(resident, "exited"));
  }

  const enteredCount = current.residentSamples.length - retainedCount;
  const exitedCount = previous.residentSamples.length - retainedCount;
  return {
    enteredCount: backendSummary?.enteredCount ?? enteredCount,
    exitedCount: backendSummary?.exitedCount ?? exitedCount,
    householdChangedCount: backendSummary?.householdChangedCount ?? householdChangedCount,
    locationChangedCount: backendSummary?.locationChangedCount ?? locationChangedCount,
    ontologyChangedCount: backendSummary?.ontologyChangedCount ?? ontologyChangedCount,
    phaseChangedCount: backendSummary?.phaseChangedCount ?? phaseChangedCount,
    retainedCount: backendSummary?.retainedCount ?? retainedCount,
    samples: samples.slice(0, 6),
    state: backendSummary?.state ?? continuityState(previous.residentSamples.length, retainedCount, enteredCount, exitedCount, ontologyChangedCount, traitSeedChangedCount),
    tickFrom: previous.tick,
    tickTo: current.tick,
    totalResidents: backendSummary?.totalResidents ?? current.residentSamples.length,
    traitSeedChangedCount: backendSummary?.traitSeedChangedCount ?? traitSeedChangedCount
  };
}

export function townResidentIdentityContinuitySignal(summary: TownResidentIdentityContinuitySummary): TownDecisionSignal {
  return {
    label: "Resident identity",
    tone: summary.state === "stable" || summary.state === "baseline" ? "good" : summary.state === "watch" ? "neutral" : "warn",
    value: `${summary.state}:${summary.retainedCount}/${summary.totalResidents} retained / ${summary.enteredCount} entered / ${summary.exitedCount} exited`
  };
}

function residentIdentityChanges(before: TownResidentSample, after: TownResidentSample): readonly string[] {
  const changes: string[] = [];
  if (before.householdId !== after.householdId) changes.push("household");
  if (before.ontologyTypeId !== after.ontologyTypeId) changes.push("ontology");
  if (before.traits?.behaviorSeed !== after.traits?.behaviorSeed) changes.push("trait seed");
  if (before.routinePhase !== after.routinePhase) changes.push("phase");
  if (
    before.currentDistrictId !== after.currentDistrictId
    || before.homeDistrictId !== after.homeDistrictId
    || before.workDistrictId !== after.workDistrictId
  ) {
    changes.push("location");
  }
  return changes;
}

function continuityState(
  previousTotal: number,
  retainedCount: number,
  enteredCount: number,
  exitedCount: number,
  ontologyChangedCount: number,
  traitSeedChangedCount: number
): TownResidentIdentityContinuitySummary["state"] {
  if (previousTotal <= 0) return enteredCount > 0 ? "watch" : "stable";
  const retainedRatio = retainedCount / previousTotal;
  if (retainedRatio < 0.75 || ontologyChangedCount > 0 || traitSeedChangedCount > 0) return "broken";
  if (enteredCount > 0 || exitedCount > 0) return "watch";
  return "stable";
}

function sample(resident: TownResidentSample, reason: string): TownResidentIdentityContinuitySample {
  return {
    id: resident.id,
    label: resident.name,
    reason
  };
}
