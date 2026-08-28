import type { ResourceKind, ResourceMeter, TownFacility } from "./townSimulationTypes";

export function constrainTownFacilityLoadsByResources(
  facilities: readonly TownFacility[],
  resources: readonly ResourceMeter[]
): readonly TownFacility[] {
  const resourcePressure = resourcePressureByKind(resources);
  return facilities.map((facility) => {
    const constraint = constraintForFacility(facility, resourcePressure);
    return {
      ...facility,
      load: round(clamp01(facility.load * constraint))
    };
  });
}

function constraintForFacility(
  facility: TownFacility,
  resourcePressure: Readonly<Record<ResourceKind, number>>
): number {
  const pressure = facility.kind === "power"
    ? resourcePressure.power * 0.9 + resourcePressure.labor * 0.1
    : facility.kind === "water"
      ? resourcePressure.water * 0.78 + resourcePressure.power * 0.16 + resourcePressure.labor * 0.06
      : facility.kind === "warehouse"
        ? resourcePressure.food * 0.64 + resourcePressure.power * 0.16 + resourcePressure.labor * 0.2
        : facility.kind === "clinic"
          ? resourcePressure.water * 0.28 + resourcePressure.power * 0.16 + resourcePressure.labor * 0.24 + resourcePressure.budget * 0.32
          : resourcePressure.food * 0.34 + resourcePressure.power * 0.18 + resourcePressure.labor * 0.22 + resourcePressure.budget * 0.26;
  return Math.max(0.42, 1 - pressure * 0.52);
}

function resourcePressureByKind(resources: readonly ResourceMeter[]): Readonly<Record<ResourceKind, number>> {
  return resources.reduce<Record<ResourceKind, number>>((pressure, resource) => {
    const capacity = Math.max(1, resource.capacity);
    const ratio = resource.current / capacity;
    pressure[resource.kind] = ratio < resource.warningAt
      ? Math.min(1, (resource.warningAt - ratio) / Math.max(0.01, resource.warningAt))
      : 0;
    return pressure;
  }, {
    budget: 0,
    food: 0,
    labor: 0,
    power: 0,
    water: 0
  });
}

function round(value: number): number {
  return Math.round(value * 1000) / 1000;
}

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}
