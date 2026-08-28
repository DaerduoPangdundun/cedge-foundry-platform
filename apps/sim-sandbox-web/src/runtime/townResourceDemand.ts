import type { ResourceKind, ResourceMeter, TownFacility } from "./townSimulationTypes";

export function projectTownResourcesFromFacilityLoad(
  resources: readonly ResourceMeter[],
  facilities: readonly TownFacility[]
): readonly ResourceMeter[] {
  const demand = summarizeResourceDemand(facilities);
  return resources.map((resource) => {
    const facilityDrain = demand[resource.kind] ?? 0;
    const trendDelta = resource.trendPerHour / 4;
    return {
      ...resource,
      current: round(clamp(resource.current + trendDelta - facilityDrain, 0, resource.capacity))
    };
  });
}

function summarizeResourceDemand(facilities: readonly TownFacility[]): Readonly<Record<ResourceKind, number>> {
  return facilities.reduce<Record<ResourceKind, number>>((demand, facility) => {
    const load = Math.max(0, facility.load);
    if (facility.kind === "power") {
      demand.power += load * 1.1;
      demand.labor += load * 0.18;
    } else if (facility.kind === "water") {
      demand.water += load * 1.35;
      demand.power += load * 0.22;
      demand.labor += load * 0.12;
    } else if (facility.kind === "warehouse") {
      demand.food += load * 0.65;
      demand.power += load * 0.1;
      demand.labor += load * 0.18;
    } else if (facility.kind === "clinic") {
      demand.water += load * 0.45;
      demand.power += load * 0.16;
      demand.labor += load * 0.26;
      demand.budget += load * 0.75;
    } else {
      demand.food += load * 0.45;
      demand.power += load * 0.18;
      demand.labor += load * 0.2;
      demand.budget += load * 0.35;
    }
    return demand;
  }, {
    budget: 0,
    food: 0,
    labor: 0,
    power: 0,
    water: 0
  });
}

function round(value: number): number {
  return Math.round(value * 10) / 10;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}
