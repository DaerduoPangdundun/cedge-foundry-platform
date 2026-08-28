import {
  analyzeSimulationResourceNetworkDemandFulfillment,
  runSimulationResourceNetwork,
  summarizeSimulationResourceNetworkRun,
  type SimulationResourceNetworkActivity,
  type SimulationResourceNetworkDemand,
  type SimulationResourceNetworkInventory,
  type SimulationResourceNetworkRun,
  type SimulationResourceNetworkRunOptions,
  type SimulationResourceNetworkScenario
} from "./simulationResourceNetworkKernel";

export interface SimulationResourceNetworkRegion {
  activities: SimulationResourceNetworkActivity[];
  demands?: SimulationResourceNetworkDemand[];
  id: string;
  initialInventory: SimulationResourceNetworkInventory;
  label?: string;
}

export interface SimulationResourceNetworkRegionRoute {
  capacity: number;
  capacitySchedule?: number[];
  fromRegionId: string;
  id: string;
  lossRate?: number;
  resourceId: string;
  toRegionId: string;
}

export interface SimulationResourceNetworkRegionalScenario {
  regions: SimulationResourceNetworkRegion[];
  routes?: SimulationResourceNetworkRegionRoute[];
}

export interface SimulationResourceNetworkRegionalRun {
  networkRun: SimulationResourceNetworkRun;
  regionalScenario: SimulationResourceNetworkRegionalScenario;
  scenario: SimulationResourceNetworkScenario;
  summary: SimulationResourceNetworkRegionalSummary;
}

export interface SimulationResourceNetworkRegionalSummary {
  regionCount: number;
  regions: SimulationResourceNetworkRegionSummary[];
  routeCount: number;
  totalServed: number;
  totalUnmetDemand: number;
}

export interface SimulationResourceNetworkRegionSummary {
  averageFulfillmentRate: number;
  finalInventory: SimulationResourceNetworkInventory;
  id: string;
  served: number;
  unmetDemand: number;
}

export interface SimulationResourceNetworkRegionBottleneck {
  averageFulfillmentRate: number;
  id: string;
  severityScore: number;
  unmetDemand: number;
}

export interface SimulationResourceNetworkRouteUtilization {
  capacity: number;
  id: string;
  runAmount: number;
  utilizationRate: number;
}

export function buildSimulationResourceNetworkRegionalScenario(
  regionalScenario: SimulationResourceNetworkRegionalScenario
): SimulationResourceNetworkScenario {
  return {
    activities: [
      ...regionalScenario.regions.flatMap((region) => region.activities.map((activity) => namespaceActivity(region.id, activity))),
      ...(regionalScenario.routes ?? []).map(routeActivity)
    ],
    demands: regionalScenario.regions.flatMap((region) =>
      (region.demands ?? []).map((demand) => namespaceDemand(region.id, demand))
    ),
    initialInventory: regionalScenario.regions.reduce<SimulationResourceNetworkInventory>((inventory, region) => {
      for (const [resourceId, amount] of Object.entries(region.initialInventory)) {
        inventory[regionalResourceId(region.id, resourceId)] = amount;
      }
      return inventory;
    }, {})
  };
}

export function runSimulationResourceNetworkRegional(
  regionalScenario: SimulationResourceNetworkRegionalScenario,
  options: SimulationResourceNetworkRunOptions
): SimulationResourceNetworkRegionalRun {
  const scenario = buildSimulationResourceNetworkRegionalScenario(regionalScenario);
  const networkRun = runSimulationResourceNetwork(scenario, options);
  return {
    networkRun,
    regionalScenario,
    scenario,
    summary: summarizeSimulationResourceNetworkRegionalRun(regionalScenario, networkRun)
  };
}

export function summarizeSimulationResourceNetworkRegionalRun(
  regionalScenario: SimulationResourceNetworkRegionalScenario,
  networkRun: SimulationResourceNetworkRun
): SimulationResourceNetworkRegionalSummary {
  const networkSummary = summarizeSimulationResourceNetworkRun(networkRun);
  const fulfillment = analyzeSimulationResourceNetworkDemandFulfillment(networkRun);
  const regions = regionalScenario.regions.map((region) => {
    const regionDemandPrefix = `${region.id}:`;
    const regionFulfillment = fulfillment.filter((item) => item.demandId.startsWith(regionDemandPrefix));
    return {
      averageFulfillmentRate: regionFulfillment.length === 0
        ? 1
        : regionFulfillment.reduce((total, item) => total + item.fulfillmentRate, 0) / regionFulfillment.length,
      finalInventory: unnamespaceInventory(region.id, networkSummary.finalInventory),
      id: region.id,
      served: regionFulfillment.reduce((total, item) => total + item.served, 0),
      unmetDemand: regionFulfillment.reduce((total, item) => total + item.unmet, 0)
    };
  });
  return {
    regionCount: regionalScenario.regions.length,
    regions,
    routeCount: regionalScenario.routes?.length ?? 0,
    totalServed: regions.reduce((total, region) => total + region.served, 0),
    totalUnmetDemand: regions.reduce((total, region) => total + region.unmetDemand, 0)
  };
}

export function regionalResourceId(regionId: string, resourceId: string): string {
  return `${regionId}:${resourceId}`;
}

export function rankSimulationResourceNetworkRegionalBottlenecks(
  summary: SimulationResourceNetworkRegionalSummary
): SimulationResourceNetworkRegionBottleneck[] {
  return summary.regions
    .filter((region) => region.unmetDemand > 0 || region.averageFulfillmentRate < 1)
    .map((region) => ({
      averageFulfillmentRate: region.averageFulfillmentRate,
      id: region.id,
      severityScore: roundScore(region.unmetDemand + (1 - region.averageFulfillmentRate) * 10),
      unmetDemand: region.unmetDemand
    }))
    .sort((left, right) =>
      right.severityScore - left.severityScore
      || right.unmetDemand - left.unmetDemand
      || left.id.localeCompare(right.id)
    );
}

export function analyzeSimulationResourceNetworkRouteUtilization(
  regionalScenario: SimulationResourceNetworkRegionalScenario,
  networkRun: SimulationResourceNetworkRun
): SimulationResourceNetworkRouteUtilization[] {
  return (regionalScenario.routes ?? []).map((route) => {
    const runAmount = networkRun.metrics
      .filter((metric) => metric.key === `resource_network_activity.route:${route.id}.runs`)
      .reduce((total, metric) => total + metric.value, 0);
    const capacity = route.capacity * networkRun.tickCount;
    return {
      capacity,
      id: route.id,
      runAmount,
      utilizationRate: capacity === 0 ? 0 : runAmount / capacity
    };
  }).sort((left, right) => right.utilizationRate - left.utilizationRate || left.id.localeCompare(right.id));
}

function namespaceActivity(regionId: string, activity: SimulationResourceNetworkActivity): SimulationResourceNetworkActivity {
  return {
    ...activity,
    id: `${regionId}:${activity.id}`,
    inputs: namespaceInventory(regionId, activity.inputs ?? {}),
    outputs: namespaceInventory(regionId, activity.outputs ?? {})
  };
}

function namespaceDemand(regionId: string, demand: SimulationResourceNetworkDemand): SimulationResourceNetworkDemand {
  return {
    ...demand,
    id: `${regionId}:${demand.id}`,
    resourceId: regionalResourceId(regionId, demand.resourceId)
  };
}

function routeActivity(route: SimulationResourceNetworkRegionRoute): SimulationResourceNetworkActivity {
  return {
    capacity: route.capacity,
    capacitySchedule: route.capacitySchedule,
    id: `route:${route.id}`,
    inputs: {
      [regionalResourceId(route.fromRegionId, route.resourceId)]: 1
    },
    outputs: {
      [regionalResourceId(route.toRegionId, route.resourceId)]: Math.max(0, 1 - (route.lossRate ?? 0))
    }
  };
}

function namespaceInventory(regionId: string, inventory: SimulationResourceNetworkInventory): SimulationResourceNetworkInventory {
  return Object.fromEntries(
    Object.entries(inventory).map(([resourceId, amount]) => [regionalResourceId(regionId, resourceId), amount])
  );
}

function unnamespaceInventory(
  regionId: string,
  inventory: SimulationResourceNetworkInventory
): SimulationResourceNetworkInventory {
  const prefix = `${regionId}:`;
  return Object.fromEntries(
    Object.entries(inventory)
      .filter(([resourceId]) => resourceId.startsWith(prefix))
      .map(([resourceId, amount]) => [resourceId.slice(prefix.length), amount])
  );
}

function roundScore(value: number): number {
  return Math.round(value * 1000000) / 1000000;
}
