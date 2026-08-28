import { summarizeTownFacilityBottlenecks } from "./townFacilityBottleneck";
import type { ResourceKind, TownRecommendation, TownSimulationSnapshot } from "./townSimulationTypes";

export function buildTownFacilityBottleneckRecommendation(snapshot: TownSimulationSnapshot): TownRecommendation | undefined {
  const summary = summarizeTownFacilityBottlenecks(snapshot);
  const top = summary.items[0];
  const resourceId = top?.resourceKinds[0] ?? summary.shortageResources[0];
  if (!top || !resourceId) return undefined;
  const resource = snapshot.resources.find((candidate) => candidate.kind === resourceId);
  if (!resource) return undefined;
  const regionIds = targetRegionsForFacility(snapshot, top.facilityId);
  const amount = Math.ceil(Math.max(
    resource.capacity * resource.warningAt - resource.current,
    resource.capacity * 0.1,
    top.score * resource.capacity * 0.18,
    1
  ));

  return {
    actionTypeId: "town.policy.adjust_inventory",
    confidence: summary.state === "critical" ? 0.78 : 0.64,
    estimatedCost: Math.max(1, Math.round(amount * inventoryCostWeight(resource.kind) * 10) / 10),
    expectedUnmetDemandAfter: Math.max(0, summary.bottleneckCount - 1),
    expectedUnmetDemandReduction: Math.max(1, Math.round((top.score + summary.totalLoadLoss) * 10) / 10),
    id: `rec-bottleneck-${resource.kind}`,
    parameters: {
      amount,
      focus: "facility_bottleneck",
      facilityIds: [top.facilityId],
      regionIds,
      resourceId: resource.kind
    },
    rationale: `${top.label} constrained by ${top.resourceKinds.join("/") || resource.kind}; buffer ${resource.kind} before facility load degrades residents.`,
    strategy: summary.state === "critical" ? "aggressive" : "buffer",
    targetObjectIds: [...new Set([top.facilityId, ...regionIds])],
    title: `Buffer ${resource.label}`
  };
}

export function buildTownFacilityBottleneckRecommendations(snapshot: TownSimulationSnapshot): readonly TownRecommendation[] {
  const recommendation = buildTownFacilityBottleneckRecommendation(snapshot);
  return recommendation ? [recommendation] : [];
}

function targetRegionsForFacility(snapshot: TownSimulationSnapshot, facilityId: string): readonly string[] {
  const facility = snapshot.facilities.find((candidate) => candidate.id === facilityId);
  if (!facility) return [];
  return snapshot.districts
    .map((district) => ({
      district,
      distance: Math.hypot(district.x + district.width / 2 - facility.x, district.y + district.height / 2 - facility.y)
    }))
    .sort((left, right) => left.distance - right.distance)
    .slice(0, 2)
    .map((entry) => entry.district.id);
}

function inventoryCostWeight(kind: ResourceKind): number {
  if (kind === "budget") return 0.5;
  if (kind === "labor") return 0.8;
  if (kind === "power") return 0.7;
  if (kind === "water") return 0.45;
  return 0.6;
}
