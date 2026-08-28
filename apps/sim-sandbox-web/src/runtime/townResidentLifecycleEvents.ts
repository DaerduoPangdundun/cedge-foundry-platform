import type { TownDecisionSignal, TownResidentLifecycleBackendSummary, TownResidentLifecycleEvent, TownResidentLifecycleEventType, TownResidentSample, TownSimulationSnapshot } from "./townSimulationTypes";

export interface TownResidentLifecycleSummary {
  readonly enteredCount: number;
  readonly eventCount: number;
  readonly events: readonly TownResidentLifecycleEvent[];
  readonly exitedCount: number;
  readonly identityDriftCount: number;
  readonly movedCount: number;
  readonly phaseChangedCount: number;
  readonly state: "baseline" | "quiet" | "active" | "risk";
  readonly tickFrom?: number;
  readonly tickTo: number;
}

export function summarizeTownResidentLifecycleEvents(
  current: Pick<TownSimulationSnapshot, "residentSamples" | "tick">,
  previous?: Pick<TownSimulationSnapshot, "residentSamples" | "tick"> | null,
  backendSummary?: TownResidentLifecycleBackendSummary
): TownResidentLifecycleSummary {
  if (!previous) {
    const events = current.residentSamples.slice(0, 8).map((resident) => lifecycleEvent("baseline", resident, current.tick, "registered baseline identity"));
    return {
      enteredCount: backendSummary?.enteredCount ?? current.residentSamples.length,
      eventCount: backendSummary?.eventCount ?? events.length,
      events,
      exitedCount: backendSummary?.exitedCount ?? 0,
      identityDriftCount: backendSummary?.identityDriftCount ?? 0,
      movedCount: backendSummary?.movedCount ?? 0,
      phaseChangedCount: backendSummary?.phaseChangedCount ?? 0,
      state: backendSummary?.state ?? "baseline",
      tickTo: current.tick
    };
  }

  const previousById = new Map(previous.residentSamples.map((resident) => [resident.id, resident]));
  const currentById = new Map(current.residentSamples.map((resident) => [resident.id, resident]));
  const events: TownResidentLifecycleEvent[] = [];
  let enteredCount = 0;
  let exitedCount = 0;
  let identityDriftCount = 0;
  let movedCount = 0;
  let phaseChangedCount = 0;

  for (const resident of current.residentSamples) {
    const before = previousById.get(resident.id);
    if (!before) {
      enteredCount += 1;
      events.push(lifecycleEvent("entered", resident, current.tick, `entered ${resident.currentDistrictId}`));
      continue;
    }
    if (before.ontologyTypeId !== resident.ontologyTypeId || before.traits?.behaviorSeed !== resident.traits?.behaviorSeed) {
      identityDriftCount += 1;
      events.push(lifecycleEvent("identity_drift", resident, current.tick, identityDriftDetail(before, resident)));
    }
    if (before.householdId !== resident.householdId) {
      events.push(lifecycleEvent("household_changed", resident, current.tick, `${before.householdId ?? "none"} -> ${resident.householdId ?? "none"}`));
    }
    if (before.currentDistrictId !== resident.currentDistrictId) {
      movedCount += 1;
      events.push(lifecycleEvent("moved", resident, current.tick, `${before.currentDistrictId} -> ${resident.currentDistrictId}`));
    }
    if (before.routinePhase !== resident.routinePhase) {
      phaseChangedCount += 1;
      events.push(lifecycleEvent("phase_changed", resident, current.tick, `${before.routinePhase} -> ${resident.routinePhase}`));
    }
  }

  for (const resident of previous.residentSamples) {
    if (currentById.has(resident.id)) continue;
    exitedCount += 1;
    events.push(lifecycleEvent("exited", resident, current.tick, `left from ${resident.currentDistrictId}`));
  }

  const sortedEvents = events.sort(compareLifecycleEvents).slice(0, 10);
  return {
    enteredCount: backendSummary?.enteredCount ?? enteredCount,
    eventCount: backendSummary?.eventCount ?? events.length,
    events: sortedEvents,
    exitedCount: backendSummary?.exitedCount ?? exitedCount,
    identityDriftCount: backendSummary?.identityDriftCount ?? identityDriftCount,
    movedCount: backendSummary?.movedCount ?? movedCount,
    phaseChangedCount: backendSummary?.phaseChangedCount ?? phaseChangedCount,
    state: backendSummary?.state ?? lifecycleState(events.length, identityDriftCount, enteredCount, exitedCount),
    tickFrom: previous.tick,
    tickTo: current.tick
  };
}

export function townResidentLifecycleSignal(summary: TownResidentLifecycleSummary): TownDecisionSignal {
  return {
    label: "Resident lifecycle",
    tone: summary.state === "risk" ? "warn" : summary.state === "quiet" || summary.state === "baseline" ? "good" : "neutral",
    value: `${summary.state}:${summary.eventCount} events / ${summary.enteredCount} entered / ${summary.exitedCount} exited / ${summary.movedCount} moved`
  };
}

function lifecycleEvent(
  type: TownResidentLifecycleEventType,
  resident: TownResidentSample,
  tick: number,
  detail: string
): TownResidentLifecycleEvent {
  return {
    detail,
    id: `${tick}:${resident.id}:${type}`,
    residentId: resident.id,
    residentLabel: resident.name,
    severity: eventSeverity(type),
    tick,
    type
  };
}

function identityDriftDetail(before: TownResidentSample, after: TownResidentSample): string {
  const parts = [
    before.ontologyTypeId !== after.ontologyTypeId ? `ontology ${before.ontologyTypeId ?? "none"} -> ${after.ontologyTypeId ?? "none"}` : undefined,
    before.traits?.behaviorSeed !== after.traits?.behaviorSeed ? `seed ${before.traits?.behaviorSeed ?? "none"} -> ${after.traits?.behaviorSeed ?? "none"}` : undefined
  ].filter((part): part is string => Boolean(part));
  return parts.join(" / ");
}

function eventSeverity(type: TownResidentLifecycleEventType): TownResidentLifecycleEvent["severity"] {
  if (type === "identity_drift" || type === "exited") return "risk";
  if (type === "entered" || type === "household_changed") return "watch";
  return "info";
}

function lifecycleState(
  eventCount: number,
  identityDriftCount: number,
  enteredCount: number,
  exitedCount: number
): TownResidentLifecycleSummary["state"] {
  if (identityDriftCount > 0 || exitedCount > 0) return "risk";
  if (enteredCount > 0 || eventCount > 0) return "active";
  return "quiet";
}

function compareLifecycleEvents(left: TownResidentLifecycleEvent, right: TownResidentLifecycleEvent): number {
  return severityRank(right.severity) - severityRank(left.severity)
    || eventTypeRank(right.type) - eventTypeRank(left.type)
    || left.residentLabel.localeCompare(right.residentLabel);
}

function severityRank(severity: TownResidentLifecycleEvent["severity"]): number {
  if (severity === "risk") return 3;
  if (severity === "watch") return 2;
  return 1;
}

function eventTypeRank(type: TownResidentLifecycleEventType): number {
  if (type === "identity_drift") return 6;
  if (type === "exited") return 5;
  if (type === "entered") return 4;
  if (type === "household_changed") return 3;
  if (type === "moved") return 2;
  if (type === "phase_changed") return 1;
  if (type === "dossier_reviewed") return 1;
  return 0;
}
