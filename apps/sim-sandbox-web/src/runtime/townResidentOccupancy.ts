import type { TownResidentSample } from "./townSimulationTypes";

export interface TownResidentDistrictOccupancy {
  readonly currentResidents: number;
  readonly homeResidents: number;
  readonly pressureDelta: number;
  readonly serviceResidents: number;
  readonly workResidents: number;
}

export function summarizeTownResidentOccupancy(
  residents: readonly TownResidentSample[]
): ReadonlyMap<string, TownResidentDistrictOccupancy> {
  const byDistrict = new Map<string, MutableTownResidentDistrictOccupancy>();
  for (const resident of residents) {
    const current = ensureOccupancy(byDistrict, resident.currentDistrictId);
    current.currentResidents += 1;
    if (resident.routinePhase === "service") current.serviceResidents += 1;
    if (resident.routinePhase === "work") current.workResidents += 1;

    ensureOccupancy(byDistrict, resident.homeDistrictId).homeResidents += 1;
  }

  return new Map([...byDistrict.entries()].map(([districtId, occupancy]) => [
    districtId,
    {
      currentResidents: occupancy.currentResidents,
      homeResidents: occupancy.homeResidents,
      pressureDelta: pressureDelta(occupancy),
      serviceResidents: occupancy.serviceResidents,
      workResidents: occupancy.workResidents
    }
  ]));
}

function ensureOccupancy(
  byDistrict: Map<string, MutableTownResidentDistrictOccupancy>,
  districtId: string
): MutableTownResidentDistrictOccupancy {
  const existing = byDistrict.get(districtId);
  if (existing) return existing;
  const next = {
    currentResidents: 0,
    homeResidents: 0,
    serviceResidents: 0,
    workResidents: 0
  };
  byDistrict.set(districtId, next);
  return next;
}

function pressureDelta(occupancy: MutableTownResidentDistrictOccupancy): number {
  const baseline = Math.max(1, occupancy.homeResidents);
  const influx = Math.max(0, occupancy.currentResidents - occupancy.homeResidents) / baseline;
  const activity = occupancy.workResidents * 0.006 + occupancy.serviceResidents * 0.01;
  return Math.min(0.075, influx * 0.03 + activity);
}

interface MutableTownResidentDistrictOccupancy {
  currentResidents: number;
  homeResidents: number;
  serviceResidents: number;
  workResidents: number;
}
