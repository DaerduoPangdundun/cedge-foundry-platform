import type { TownFacility, TownResidentSample } from "./townSimulationTypes";

export function projectTownFacilityLoads(
  facilities: readonly TownFacility[],
  residents: readonly TownResidentSample[]
): readonly TownFacility[] {
  const demand = summarizeFacilityDemand(residents);
  return facilities.map((facility) => {
    const demandDelta = demandDeltaForFacility(facility, demand);
    const relaxation = facility.load > 0.55 ? -0.012 : 0.006;
    return {
      ...facility,
      load: clamp01(facility.load + demandDelta + relaxation)
    };
  });
}

function summarizeFacilityDemand(residents: readonly TownResidentSample[]): FacilityDemand {
  return residents.reduce<FacilityDemand>((state, resident) => {
    if (resident.routinePhase === "service") {
      state.clinic += resident.kind === "elder" || resident.kind === "patient" ? 0.045 : 0.025;
      state.water += 0.012;
    }
    if (resident.routinePhase === "work") {
      state.power += resident.kind === "worker" ? 0.016 : resident.kind === "merchant" ? 0.018 : 0.01;
      state.market += resident.kind === "merchant" ? 0.024 : resident.kind === "worker" ? 0.014 : 0.008;
      state.warehouse += resident.kind === "merchant" ? 0.016 : 0.008;
    }
    if (resident.routinePhase === "commute") {
      state.power += 0.006;
      state.market += 0.005;
    }
    return state;
  }, {
    clinic: 0,
    market: 0,
    power: 0,
    warehouse: 0,
    water: 0
  });
}

function demandDeltaForFacility(facility: TownFacility, demand: FacilityDemand): number {
  if (facility.kind === "clinic") return Math.min(0.18, demand.clinic);
  if (facility.kind === "market") return Math.min(0.16, demand.market);
  if (facility.kind === "power") return Math.min(0.14, demand.power);
  if (facility.kind === "warehouse") return Math.min(0.12, demand.warehouse);
  return Math.min(0.1, demand.water);
}

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}

interface FacilityDemand {
  clinic: number;
  market: number;
  power: number;
  warehouse: number;
  water: number;
}
