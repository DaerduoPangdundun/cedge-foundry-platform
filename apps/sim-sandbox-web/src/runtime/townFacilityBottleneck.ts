import type { ResourceKind, ResourceMeter, TownDecisionSignal, TownFacility, TownFacilityBottleneckBackendSummary } from "./townSimulationTypes";

export interface TownFacilityBottleneckItem {
  readonly facilityId: string;
  readonly facilityKind: TownFacility["kind"];
  readonly label: string;
  readonly loadLoss: number;
  readonly loadRatio: number;
  readonly resourceKinds: readonly ResourceKind[];
  readonly score: number;
}

export interface TownFacilityBottleneckSummary {
  readonly bottleneckCount: number;
  readonly items: readonly TownFacilityBottleneckItem[];
  readonly label: string;
  readonly shortageResources: readonly ResourceKind[];
  readonly state: "clear" | "watch" | "critical";
  readonly totalLoadLoss: number;
}

export function summarizeTownFacilityBottlenecks(input: {
  readonly facilityBottleneck?: TownFacilityBottleneckBackendSummary;
  readonly demandedFacilities?: readonly TownFacility[];
  readonly facilities: readonly TownFacility[];
  readonly resources: readonly ResourceMeter[];
}): TownFacilityBottleneckSummary {
  const shortageResources = input.resources
    .filter((resource) => resourcePressure(resource) > 0)
    .map((resource) => resource.kind);
  const demandedById = new Map((input.demandedFacilities ?? input.facilities).map((facility) => [facility.id, facility]));
  const items = input.facilities
    .map((facility) => bottleneckItem(facility, demandedById.get(facility.id), shortageResources, input.resources))
    .filter((item): item is TownFacilityBottleneckItem => Boolean(item))
    .sort((left, right) => right.score - left.score || left.label.localeCompare(right.label));
  const totalLoadLoss = round(items.reduce((sum, item) => sum + item.loadLoss, 0));
  const state: TownFacilityBottleneckSummary["state"] = items.some((item) => item.score >= 0.48) || totalLoadLoss >= 0.3
    ? "critical"
    : items.length || shortageResources.length >= 2
      ? "watch"
      : "clear";
  const localSummary = {
    bottleneckCount: items.length,
    items,
    label: labelForState(state, items, shortageResources),
    shortageResources,
    state,
    totalLoadLoss
  };
  return input.facilityBottleneck ? facilityBottleneckFromBackend(input.facilityBottleneck, localSummary) : localSummary;
}

export function townFacilityBottleneckSignal(summary: TownFacilityBottleneckSummary): TownDecisionSignal {
  const top = summary.items[0];
  return {
    label: "Facility bottleneck",
    tone: summary.state === "critical" ? "warn" : summary.state === "watch" ? "neutral" : "good",
    value: summary.state === "clear"
      ? "clear:no constrained facilities"
      : `${summary.state}:${summary.bottleneckCount} facility${summary.bottleneckCount === 1 ? "" : "ies"} / loss ${formatSigned(summary.totalLoadLoss)}${top ? ` / ${top.label}` : ""}`
  };
}

function bottleneckItem(
  facility: TownFacility,
  demanded: TownFacility | undefined,
  shortageResources: readonly ResourceKind[],
  resources: readonly ResourceMeter[]
): TownFacilityBottleneckItem | undefined {
  const requiredResources = requiredResourcesForFacility(facility.kind);
  const constrainedResources = requiredResources.filter((kind) => shortageResources.includes(kind));
  const loadLoss = round(Math.max(0, (demanded?.load ?? facility.load) - facility.load));
  const shortagePressure = constrainedResources.reduce((sum, kind) => sum + resourcePressure(resources.find((resource) => resource.kind === kind)), 0);
  const score = round(loadLoss * 0.72 + shortagePressure * 0.18 + (facility.load > 0.76 ? 0.08 : 0));
  if (score < 0.08 && !loadLoss) return undefined;
  return {
    facilityId: facility.id,
    facilityKind: facility.kind,
    label: `${facility.name} (${facility.kind})`,
    loadLoss,
    loadRatio: round(facility.load),
    resourceKinds: constrainedResources,
    score
  };
}

function facilityBottleneckFromBackend(
  backend: TownFacilityBottleneckBackendSummary,
  localSummary: TownFacilityBottleneckSummary
): TownFacilityBottleneckSummary {
  const topItem = backend.topFacilityId
    ? localSummary.items.find((item) => item.facilityId === backend.topFacilityId) ?? {
      facilityId: backend.topFacilityId,
      facilityKind: backend.topFacilityKind ?? "market",
      label: backend.topFacilityLabel ?? backend.topFacilityId,
      loadLoss: backend.topLoadLoss,
      loadRatio: 0,
      resourceKinds: backend.topResourceKinds,
      score: backend.topScore
    }
    : undefined;
  const items = topItem
    ? [topItem, ...localSummary.items.filter((item) => item.facilityId !== topItem.facilityId)]
    : localSummary.items;
  return {
    bottleneckCount: backend.bottleneckCount,
    items,
    label: labelForState(backend.state, items, backend.shortageResources),
    shortageResources: backend.shortageResources,
    state: backend.state,
    totalLoadLoss: backend.totalLoadLoss
  };
}

function requiredResourcesForFacility(kind: TownFacility["kind"]): readonly ResourceKind[] {
  if (kind === "power") return ["power", "labor"];
  if (kind === "water") return ["water", "power", "labor"];
  if (kind === "warehouse") return ["food", "power", "labor"];
  if (kind === "clinic") return ["water", "power", "labor", "budget"];
  return ["food", "power", "labor", "budget"];
}

function resourcePressure(resource: ResourceMeter | undefined): number {
  if (!resource) return 0;
  const ratio = resource.current / Math.max(1, resource.capacity);
  return ratio < resource.warningAt
    ? Math.min(1, (resource.warningAt - ratio) / Math.max(0.01, resource.warningAt))
    : 0;
}

function labelForState(
  state: TownFacilityBottleneckSummary["state"],
  items: readonly TownFacilityBottleneckItem[],
  shortageResources: readonly ResourceKind[]
): string {
  if (state === "clear") return "No facility bottleneck";
  const resourceText = shortageResources.length ? shortageResources.join("/") : "resource";
  return `${items.length} constrained by ${resourceText}`;
}

function formatSigned(value: number): string {
  if (Math.abs(value) < 0.001) return "0";
  return value > 0 ? `+${value}` : String(value);
}

function round(value: number): number {
  return Math.round(value * 1000) / 1000;
}
