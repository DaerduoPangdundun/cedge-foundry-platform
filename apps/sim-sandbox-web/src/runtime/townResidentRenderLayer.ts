import type { TownDecisionSignal, TownResidentCohortKind, TownResidentSample, TownSimulationSnapshot } from "./townSimulationTypes";

export interface TownResidentRenderLayerKind {
  readonly id: TownResidentCohortKind;
  readonly count: number;
  readonly label: string;
}

export interface TownResidentRenderLayerSummary {
  readonly activeResidents: number;
  readonly highlightedResidents: number;
  readonly kinds: readonly TownResidentRenderLayerKind[];
  readonly label: string;
  readonly phaseCounts: Readonly<Record<TownResidentSample["routinePhase"], number>>;
  readonly serviceNeedWatchResidents: number;
  readonly stressWatchResidents: number;
  readonly totalResidents: number;
  readonly watchLabel: string;
}

const KIND_LABELS: Record<TownResidentCohortKind, string> = {
  child: "Child",
  elder: "Elder",
  merchant: "Merchant",
  patient: "Patient",
  planner: "Planner",
  worker: "Worker"
};

const KIND_ORDER: readonly TownResidentCohortKind[] = ["worker", "elder", "patient", "child", "merchant", "planner"];

export function summarizeTownResidentRenderLayer(
  snapshot: Pick<TownSimulationSnapshot, "residentSamples">,
  highlightedObjectIds: readonly string[]
): TownResidentRenderLayerSummary {
  const highlighted = new Set(highlightedObjectIds);
  const highlightedResidents = snapshot.residentSamples.filter((resident) => (
    highlighted.has(resident.id) || highlighted.has(resident.cohortId) || highlighted.has(resident.currentDistrictId)
  )).length;
  const activeResidents = snapshot.residentSamples.filter((resident) => resident.routinePhase === "service" || resident.routinePhase === "commute").length;
  const stressWatchResidents = snapshot.residentSamples.filter((resident) => resident.stress > 0.66).length;
  const serviceNeedWatchResidents = snapshot.residentSamples.filter((resident) => resident.serviceNeed > 0.72).length;
  const phaseCounts = phaseCountsForResidents(snapshot.residentSamples);
  const kinds = KIND_ORDER
    .map((kind) => ({
      count: snapshot.residentSamples.filter((resident) => resident.kind === kind).length,
      id: kind,
      label: KIND_LABELS[kind]
    }))
    .filter((kind) => kind.count > 0);

  return {
    activeResidents,
    highlightedResidents,
    kinds,
    label: `${snapshot.residentSamples.length} resident point${snapshot.residentSamples.length === 1 ? "" : "s"}`,
    phaseCounts,
    serviceNeedWatchResidents,
    stressWatchResidents,
    totalResidents: snapshot.residentSamples.length,
    watchLabel: `${stressWatchResidents} stress watch / ${serviceNeedWatchResidents} need watch`
  };
}

export function townResidentRenderLayerSignal(
  summary: Pick<TownResidentRenderLayerSummary, "highlightedResidents" | "serviceNeedWatchResidents" | "stressWatchResidents" | "totalResidents">
): TownDecisionSignal {
  const watchResidents = summary.stressWatchResidents + summary.serviceNeedWatchResidents;
  return {
    label: "Resident layer",
    tone: watchResidents > 0 ? "warn" : "good",
    value: `${summary.totalResidents} points / ${summary.highlightedResidents} highlighted / ${summary.stressWatchResidents} stress watch / ${summary.serviceNeedWatchResidents} need watch`
  };
}

function phaseCountsForResidents(
  residents: readonly TownResidentSample[]
): Readonly<Record<TownResidentSample["routinePhase"], number>> {
  return {
    commute: residents.filter((resident) => resident.routinePhase === "commute").length,
    home: residents.filter((resident) => resident.routinePhase === "home").length,
    service: residents.filter((resident) => resident.routinePhase === "service").length,
    work: residents.filter((resident) => resident.routinePhase === "work").length
  };
}
