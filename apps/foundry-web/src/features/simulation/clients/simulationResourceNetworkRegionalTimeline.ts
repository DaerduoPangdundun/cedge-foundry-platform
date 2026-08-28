import {
  type SimulationKernelMetric
} from "./simulationKernel";
import {
  type SimulationResourceNetworkRegionalRun,
  type SimulationResourceNetworkRegionalScenario
} from "./simulationResourceNetworkRegion";

export interface SimulationResourceNetworkRegionalTimelineFrame {
  regions: SimulationResourceNetworkRegionalTimelineRegionFrame[];
  routes: SimulationResourceNetworkRegionalTimelineRouteFrame[];
  tickIndex: number;
}

export interface SimulationResourceNetworkRegionalTimelineRegionFrame {
  fulfillmentRate: number;
  id: string;
  inventory: Record<string, number>;
  served: number;
  unmetDemand: number;
}

export interface SimulationResourceNetworkRegionalTimelineRouteFrame {
  capacity: number;
  id: string;
  runAmount: number;
  utilizationRate: number;
}

export interface SimulationResourceNetworkRegionalTimelineSummary {
  frameCount: number;
  lowestFulfillmentRate: number;
  peakRouteUtilizationRate: number;
  totalServed: number;
  totalUnmetDemand: number;
}

export interface SimulationResourceNetworkRegionalTimelineKeyframes {
  firstRouteSaturationTick?: number;
  firstShortageTick?: number;
  worstFulfillmentTick?: number;
}

export function timelineSimulationResourceNetworkRegionalRun(
  run: SimulationResourceNetworkRegionalRun
): SimulationResourceNetworkRegionalTimelineFrame[] {
  return run.networkRun.ticks.map((tick) => ({
    regions: run.regionalScenario.regions.map((region) => regionFrame(region.id, tick.metrics)),
    routes: (run.regionalScenario.routes ?? []).map((route) => {
      const runAmount = metricValue(tick.metrics, `resource_network_activity.route:${route.id}.runs`);
      const capacity = route.capacitySchedule?.[tick.state.tickIndex - 1] ?? route.capacity;
      return {
        capacity,
        id: route.id,
        runAmount,
        utilizationRate: capacity === 0 ? 0 : runAmount / capacity
      };
    }),
    tickIndex: tick.state.tickIndex
  }));
}

export function summarizeSimulationResourceNetworkRegionalTimeline(
  frames: SimulationResourceNetworkRegionalTimelineFrame[]
): SimulationResourceNetworkRegionalTimelineSummary {
  const regionFrames = frames.flatMap((frame) => frame.regions);
  const routeFrames = frames.flatMap((frame) => frame.routes);
  return {
    frameCount: frames.length,
    lowestFulfillmentRate: regionFrames.length === 0
      ? 1
      : Math.min(...regionFrames.map((region) => region.fulfillmentRate)),
    peakRouteUtilizationRate: routeFrames.length === 0
      ? 0
      : Math.max(...routeFrames.map((route) => route.utilizationRate)),
    totalServed: regionFrames.reduce((total, region) => total + region.served, 0),
    totalUnmetDemand: regionFrames.reduce((total, region) => total + region.unmetDemand, 0)
  };
}

export function detectSimulationResourceNetworkRegionalTimelineKeyframes(
  frames: SimulationResourceNetworkRegionalTimelineFrame[]
): SimulationResourceNetworkRegionalTimelineKeyframes {
  const firstShortageFrame = frames.find((frame) =>
    frame.regions.some((region) => region.unmetDemand > 0)
  );
  const firstRouteSaturationFrame = frames.find((frame) =>
    frame.routes.some((route) => route.utilizationRate >= 1)
  );
  const worstFulfillmentFrame = [...frames].sort((left, right) =>
    lowestFulfillment(left) - lowestFulfillment(right)
    || left.tickIndex - right.tickIndex
  )[0];
  return {
    firstRouteSaturationTick: firstRouteSaturationFrame?.tickIndex,
    firstShortageTick: firstShortageFrame?.tickIndex,
    worstFulfillmentTick: worstFulfillmentFrame?.tickIndex
  };
}

function regionFrame(
  regionId: string,
  metrics: SimulationKernelMetric[]
): SimulationResourceNetworkRegionalTimelineRegionFrame {
  const demandPrefix = `resource_network_demand.${regionId}:`;
  const inventoryPrefix = `resource_network_inventory.${regionId}:`;
  const served = metrics
    .filter((metric) => metric.key.startsWith(demandPrefix) && metric.key.endsWith(".served"))
    .reduce((total, metric) => total + metric.value, 0);
  const unmetDemand = metrics
    .filter((metric) => metric.key.startsWith(demandPrefix) && metric.key.endsWith(".unmet"))
    .reduce((total, metric) => total + metric.value, 0);
  return {
    fulfillmentRate: served + unmetDemand === 0 ? 1 : served / (served + unmetDemand),
    id: regionId,
    inventory: Object.fromEntries(
      metrics
        .filter((metric) => metric.key.startsWith(inventoryPrefix))
        .map((metric) => [metric.key.slice(inventoryPrefix.length), metric.value])
    ),
    served,
    unmetDemand
  };
}

function metricValue(metrics: SimulationKernelMetric[], key: string): number {
  return metrics.find((metric) => metric.key === key)?.value ?? 0;
}

function lowestFulfillment(frame: SimulationResourceNetworkRegionalTimelineFrame): number {
  return frame.regions.length === 0 ? 1 : Math.min(...frame.regions.map((region) => region.fulfillmentRate));
}
