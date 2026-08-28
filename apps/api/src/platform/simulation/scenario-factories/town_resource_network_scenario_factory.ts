import type {
  SimulationEventInput,
  SimulationMetricInput,
  SimulationObjectStatePatch,
  SimulationTickAdvanceRequest
} from "#shared/simulation";
import type {
  OntologyResourceNetworkActivityDraft,
  OntologyResourceNetworkDemandDraft,
  OntologyResourceNetworkInventory,
  OntologyResourceNetworkRegionalScenarioDraft,
  OntologyResourceNetworkRegionDraft,
  OntologyResourceNetworkRouteDraft
} from "../snapshot-adapters/ontology_resource_network_snapshot_adapter.js";

export const TOWN_RESOURCE_NETWORK_SCENARIO_PARAMETER = "townResourceNetworkScenario";
export const TOWN_RESOURCE_NETWORK_VERSION_PARAMETER = "townResourceNetworkVersion";

const TOWN_RESOURCE_NETWORK_PARAMETER_VERSION = 1;
const MAX_INLINE_ELAPSED_TICKS = 10_000;
const DISTRICT_KINDS = ["residential", "market", "industry", "civic", "utility"] as const;

type TownDistrictKind = typeof DISTRICT_KINDS[number];

export interface TownResourceNetworkRunParameters extends Record<string, unknown> {
  readonly [TOWN_RESOURCE_NETWORK_SCENARIO_PARAMETER]: OntologyResourceNetworkRegionalScenarioDraft;
  readonly [TOWN_RESOURCE_NETWORK_VERSION_PARAMETER]: typeof TOWN_RESOURCE_NETWORK_PARAMETER_VERSION;
}

export interface TownResourceNetworkTickBuildInput {
  readonly elapsedTicks: number;
  readonly includeReadyEvent?: boolean;
  readonly interventions?: readonly TownResourceNetworkIntervention[];
  readonly label?: string;
  readonly scenario: OntologyResourceNetworkRegionalScenarioDraft;
  readonly startTickOffset?: number;
}

export interface TownResourceNetworkTickBuildResult {
  readonly events: SimulationEventInput[];
  readonly metrics: SimulationMetricInput[];
  readonly statePatches: SimulationObjectStatePatch[];
  readonly summary: TownResourceNetworkTickSummary;
}

export interface TownResourceNetworkTickSummary {
  readonly elapsedTicks: number;
  readonly regionCount: number;
  readonly resourceCount: number;
  readonly routeCount: number;
  readonly totalDemand: number;
  readonly totalInventory: number;
  readonly totalUnmetDemand: number;
}

export interface TownResourceNetworkIntervention {
  readonly amount?: number;
  readonly kind: "inventory_boost" | "service_boost";
  readonly outputMultiplier?: number;
  readonly regionIds?: readonly string[];
  readonly resourceId?: string;
}

interface RuntimeRegion {
  consumedDemand: number;
  exportedAmount: number;
  importedAmount: number;
  inventory: OntologyResourceNetworkInventory;
  producedAmount: number;
  region: OntologyResourceNetworkRegionDraft;
  unmetDemand: number;
}

interface RecommendationCandidate {
  readonly actionTypeId: "town.policy.adjust_inventory" | "town.policy.adjust_services";
  readonly confidence: number;
  readonly estimatedCost: number;
  readonly mitigation: number;
  readonly parameters: Record<string, unknown>;
  readonly rationale: string;
  readonly strategy: "conservative" | "aggressive" | "buffer";
  readonly targetObjectIds: readonly string[];
  readonly title: string;
}

export function createTownResourceNetworkRunParameters(
  scenario: OntologyResourceNetworkRegionalScenarioDraft
): TownResourceNetworkRunParameters {
  return {
    [TOWN_RESOURCE_NETWORK_SCENARIO_PARAMETER]: cloneScenario(scenario),
    [TOWN_RESOURCE_NETWORK_VERSION_PARAMETER]: TOWN_RESOURCE_NETWORK_PARAMETER_VERSION
  };
}

export function townResourceNetworkScenarioFromParameters(
  parameters: Record<string, unknown>
): OntologyResourceNetworkRegionalScenarioDraft | undefined {
  const value = parameters[TOWN_RESOURCE_NETWORK_SCENARIO_PARAMETER];
  return isTownResourceNetworkScenario(value) ? value : undefined;
}

export function createTownResourceNetworkBootstrapTick(
  scenario: OntologyResourceNetworkRegionalScenarioDraft,
  options: {
    label?: string;
    simTime?: string;
    tickIndex?: number;
  } = {}
): SimulationTickAdvanceRequest {
  const output = buildTownResourceNetworkTickOutput({
    elapsedTicks: 0,
    includeReadyEvent: true,
    label: options.label,
    scenario
  });
  return {
    ...(options.tickIndex === undefined ? {} : { tickIndex: options.tickIndex }),
    ...(options.simTime ? { simTime: options.simTime } : {}),
    events: output.events,
    metrics: output.metrics,
    statePatches: output.statePatches
  };
}

export function buildTownResourceNetworkTickOutput(
  input: TownResourceNetworkTickBuildInput
): TownResourceNetworkTickBuildResult {
  const elapsedTicks = boundedElapsedTicks(input.elapsedTicks);
  const startTickOffset = boundedElapsedTicks(input.startTickOffset ?? 0);
  const tickAge = startTickOffset + elapsedTicks;
  const resources = collectResourceIds(input.scenario);
  const runtime = simulateResourceNetwork(input.scenario, elapsedTicks, resources, input.interventions ?? [], startTickOffset);
  const statePatches = buildRegionStatePatches(runtime, input.scenario.routes, tickAge);
  const metrics = [
    ...buildResourceMetrics(runtime, resources, tickAge),
    ...buildRegionMetrics(runtime)
  ];
  const events = buildEvents(runtime, tickAge, input.includeReadyEvent ?? false, input.label, input.interventions ?? []);

  return {
    events,
    metrics,
    statePatches,
    summary: {
      elapsedTicks: tickAge,
      regionCount: runtime.length,
      resourceCount: resources.length,
      routeCount: input.scenario.routes.length,
      totalDemand: round(sum(runtime.map((region) => region.consumedDemand + region.unmetDemand))),
      totalInventory: round(totalInventory(runtime)),
      totalUnmetDemand: round(sum(runtime.map((region) => region.unmetDemand)))
    }
  };
}

function simulateResourceNetwork(
  scenario: OntologyResourceNetworkRegionalScenarioDraft,
  elapsedTicks: number,
  resources: readonly string[],
  interventions: readonly TownResourceNetworkIntervention[],
  startTickOffset = 0
): RuntimeRegion[] {
  const runtime = scenario.regions.map((region): RuntimeRegion => ({
    consumedDemand: 0,
    exportedAmount: 0,
    importedAmount: 0,
    inventory: cloneInventory(region.initialInventory),
    producedAmount: 0,
    region,
    unmetDemand: 0
  }));
  const byRegion = new Map(runtime.map((region) => [region.region.id, region]));

  for (let tickStep = 0; tickStep < elapsedTicks; tickStep += 1) {
    const tickOffset = startTickOffset + tickStep;
    const currentTickInterventions = tickStep === elapsedTicks - 1 ? interventions : [];
    for (const region of runtime) {
      applyInventoryBoosts(region, currentTickInterventions);
      applyActivities(region, tickOffset, currentTickInterventions);
    }
    for (const route of scenario.routes) {
      applyRoute(route, byRegion, tickOffset);
    }
    for (const region of runtime) {
      applyDemands(region, tickOffset);
    }
  }

  for (const region of runtime) {
    for (const resourceId of resources) {
      region.inventory[resourceId] = round(nonNegative(region.inventory[resourceId]));
    }
  }
  return runtime;
}

function applyInventoryBoosts(
  region: RuntimeRegion,
  interventions: readonly TownResourceNetworkIntervention[]
): void {
  for (const intervention of interventions) {
    if (intervention.kind !== "inventory_boost" || !intervention.resourceId || !matchesRegion(region.region.id, intervention.regionIds)) continue;
    region.inventory[intervention.resourceId] = nonNegative(region.inventory[intervention.resourceId]) + nonNegative(intervention.amount);
  }
}

function applyActivities(
  region: RuntimeRegion,
  tickOffset: number,
  interventions: readonly TownResourceNetworkIntervention[]
): void {
  for (const activity of region.region.activities) {
    const activityScale = activityThroughput(region.inventory, activity, tickOffset) * serviceMultiplier(region.region.id, interventions);
    if (activityScale <= 0) continue;

    for (const [resourceId, amount] of Object.entries(activity.inputs ?? {})) {
      region.inventory[resourceId] = nonNegative(region.inventory[resourceId]) - nonNegative(amount) * activityScale;
    }
    for (const [resourceId, amount] of Object.entries(activity.outputs ?? {})) {
      const produced = nonNegative(amount) * activityScale;
      region.inventory[resourceId] = nonNegative(region.inventory[resourceId]) + produced;
      region.producedAmount += produced;
    }
  }
}

function activityThroughput(
  inventory: OntologyResourceNetworkInventory,
  activity: OntologyResourceNetworkActivityDraft,
  _tickOffset: number
): number {
  let throughput = nonNegative(activity.capacity);
  for (const [resourceId, required] of Object.entries(activity.inputs ?? {})) {
    const requiredAmount = nonNegative(required);
    if (requiredAmount > 0) {
      throughput = Math.min(throughput, nonNegative(inventory[resourceId]) / requiredAmount);
    }
  }
  return round(throughput);
}

function serviceMultiplier(
  regionId: string,
  interventions: readonly TownResourceNetworkIntervention[]
): number {
  return interventions
    .filter((intervention) => intervention.kind === "service_boost" && matchesRegion(regionId, intervention.regionIds))
    .reduce((multiplier, intervention) => multiplier * clamp(intervention.outputMultiplier ?? 1.25, 0.1, 5), 1);
}

function matchesRegion(regionId: string, regionIds: readonly string[] | undefined): boolean {
  return !regionIds?.length || regionIds.includes(regionId);
}

function applyRoute(
  route: OntologyResourceNetworkRouteDraft,
  byRegion: Map<string, RuntimeRegion>,
  tickOffset: number
): void {
  const from = byRegion.get(route.fromRegionId);
  const to = byRegion.get(route.toRegionId);
  if (!from || !to) return;

  const capacity = scheduleValue(route.capacitySchedule, tickOffset, route.capacity);
  const moved = Math.min(nonNegative(from.inventory[route.resourceId]), nonNegative(capacity));
  if (moved <= 0) return;

  const delivered = moved * (1 - clamp(route.lossRate ?? 0, 0, 1));
  from.inventory[route.resourceId] = nonNegative(from.inventory[route.resourceId]) - moved;
  to.inventory[route.resourceId] = nonNegative(to.inventory[route.resourceId]) + delivered;
  from.exportedAmount += moved;
  to.importedAmount += delivered;
}

function applyDemands(region: RuntimeRegion, tickOffset: number): void {
  const demands = [...region.region.demands].sort((left, right) => (right.priority ?? 0) - (left.priority ?? 0));
  for (const demand of demands) {
    const amount = demandAmount(demand, tickOffset);
    const available = nonNegative(region.inventory[demand.resourceId]);
    const consumed = Math.min(available, amount);
    region.inventory[demand.resourceId] = available - consumed;
    region.consumedDemand += consumed;
    region.unmetDemand += amount - consumed;
  }
}

function buildRegionStatePatches(
  runtime: readonly RuntimeRegion[],
  routes: readonly OntologyResourceNetworkRouteDraft[],
  elapsedTicks: number
): SimulationObjectStatePatch[] {
  return runtime.map((region, index) => {
    const demand = demandPerTick(region.region);
    const stress = regionStress(region, demand);
    const position = districtPosition(index);
    return {
      objectId: region.region.id,
      objectTypeId: "town_district",
      state: {
        demandPerTick: round(demand),
        employment: round(regionEmployment(region, routes)),
        health: round(clamp(0.96 - stress * 0.5, 0.32, 0.98)),
        height: position.height,
        inventory: cloneInventory(region.inventory),
        kind: inferDistrictKind(region.region, index),
        name: region.region.label ?? region.region.id,
        population: estimatedPopulation(region.region, region.inventory),
        regionId: region.region.id,
        stress: round(stress),
        tickAge: elapsedTicks,
        width: position.width,
        x: position.x,
        y: position.y,
        zoneId: region.region.id
      },
      derivedMetrics: {
        consumedDemand: round(region.consumedDemand),
        exportedAmount: round(region.exportedAmount),
        importedAmount: round(region.importedAmount),
        inventoryTotal: round(inventoryTotal(region.inventory)),
        producedAmount: round(region.producedAmount),
        stress: round(stress),
        unmetDemand: round(region.unmetDemand)
      }
    };
  });
}

function buildResourceMetrics(
  runtime: readonly RuntimeRegion[],
  resources: readonly string[],
  elapsedTicks: number
): SimulationMetricInput[] {
  return resources.map((resourceId) => {
    const current = sum(runtime.map((region) => nonNegative(region.inventory[resourceId])));
    const initial = sum(runtime.map((region) => nonNegative(region.region.initialInventory[resourceId])));
    const demand = sum(runtime.map((region) => sum(region.region.demands
      .filter((item) => item.resourceId === resourceId)
      .map((item) => demandAmount(item, Math.max(0, elapsedTicks - 1))))));
    const unmetDemand = sum(runtime.map((region) => region.region.demands.some((item) => item.resourceId === resourceId) ? region.unmetDemand : 0));
    const capacity = Math.max(initial, current, demand, 1);
    return {
      dimensions: {
        capacity: round(capacity),
        demandPerTick: round(demand),
        initialTotal: round(initial),
        resourceKind: resourceId,
        trendPerHour: elapsedTicks > 0 ? round((current - initial) / elapsedTicks) : 0,
        unmetDemand: round(unmetDemand),
        warningAt: 0.35
      },
      metricKey: `town.resource.${resourceId}`,
      metricValue: round(current),
      scopeType: "run",
      unit: resourceUnit(resourceId)
    };
  });
}

function buildRegionMetrics(runtime: readonly RuntimeRegion[]): SimulationMetricInput[] {
  return runtime.map((region) => ({
    dimensions: {
      regionId: region.region.id
    },
    metricKey: "town.region.stress",
    metricValue: round(regionStress(region, demandPerTick(region.region))),
    scopeId: region.region.id,
    scopeType: "region"
  }));
}

function buildEvents(
  runtime: readonly RuntimeRegion[],
  elapsedTicks: number,
  includeReadyEvent: boolean,
  label: string | undefined,
  interventions: readonly TownResourceNetworkIntervention[] = []
): SimulationEventInput[] {
  const events: SimulationEventInput[] = [];
  if (includeReadyEvent) {
    events.push({
      eventType: "town.resource_network.ready",
      subjectObjectId: "town-core",
      subjectObjectTypeId: "town",
      payload: {
        severity: "info",
        title: label ? `${label} ready` : "Town resource network ready"
      }
    });
  }

  for (const intervention of interventions) {
    const affected = affectedRuntimeRegions(runtime, intervention.regionIds);
    const totalProduced = sum(affected.map((region) => region.producedAmount));
    const totalUnmetDemand = sum(affected.map((region) => region.unmetDemand));
    events.push({
      eventType: `town.policy.${intervention.kind}`,
      subjectObjectId: intervention.regionIds?.[0] ?? "town-core",
      subjectObjectTypeId: intervention.regionIds?.length ? "town_district" : "town",
      payload: {
        affectedRegionCount: affected.length,
        amount: intervention.amount,
        impactSummary: interventionImpactSummary(intervention, affected.length, totalProduced, totalUnmetDemand),
        outputMultiplier: intervention.outputMultiplier,
        resourceId: intervention.resourceId,
        severity: "info",
        title: intervention.kind === "service_boost" ? "Service policy applied" : "Inventory policy applied",
        totalProduced: round(totalProduced),
        totalUnmetDemand: round(totalUnmetDemand)
      }
    });
  }

  for (const region of runtime) {
    if (region.unmetDemand <= 0) continue;
    events.push({
      eventType: "town.resource.shortage",
      subjectObjectId: region.region.id,
      subjectObjectTypeId: "town_district",
      payload: {
        districtId: region.region.id,
        severity: region.unmetDemand > demandPerTick(region.region) ? "risk" : "watch",
        title: `${region.region.label ?? region.region.id} demand pressure`,
        unmetDemand: round(region.unmetDemand)
      }
    });
  }
  events.push(...buildRecommendationEvents(runtime));

  if (elapsedTicks > 0 && events.length === 0) {
    events.push({
      eventType: "town.resource.flow",
      subjectObjectId: "town-core",
      subjectObjectTypeId: "town",
      payload: {
        severity: "info",
        title: "Town resource flow stable"
      }
    });
  }
  return events;
}

function buildRecommendationEvents(runtime: readonly RuntimeRegion[]): SimulationEventInput[] {
  const stressed = runtime
    .filter((region) => region.unmetDemand > 0)
    .sort((left, right) => right.unmetDemand - left.unmetDemand);
  const topRegion = stressed[0];
  if (!topRegion) return [];

  const resourceId = topUnmetResource(topRegion);
  const serviceRegion = runtime.find((region) => producesResource(region.region, resourceId));
  const candidates = recommendationCandidates(topRegion, resourceId, serviceRegion);

  return candidates.map((candidate) => {
    const expectedRelief = round(Math.min(topRegion.unmetDemand, candidate.mitigation));
    return {
      eventType: "town.policy.recommendation",
      subjectObjectId: topRegion.region.id,
      subjectObjectTypeId: "town_district",
      payload: {
        actionTypeId: candidate.actionTypeId,
        confidence: candidate.confidence,
        estimatedCost: candidate.estimatedCost,
        expectedUnmetDemandAfter: round(nonNegative(topRegion.unmetDemand - candidate.mitigation)),
        expectedUnmetDemandReduction: expectedRelief,
        parameters: candidate.parameters,
        priorityScore: recommendationPriorityScore(candidate.confidence, expectedRelief, candidate.estimatedCost),
        rationale: candidate.rationale,
        severity: topRegion.unmetDemand > demandPerTick(topRegion.region) ? "watch" : "info",
        strategy: candidate.strategy,
        targetObjectIds: candidate.targetObjectIds,
        title: candidate.title,
        unmetDemand: round(topRegion.unmetDemand)
      }
    };
  });
}

function recommendationCandidates(
  topRegion: RuntimeRegion,
  resourceId: string,
  serviceRegion: RuntimeRegion | undefined
): RecommendationCandidate[] {
  const unmetDemand = nonNegative(topRegion.unmetDemand);
  const demandRegionLabel = topRegion.region.label ?? topRegion.region.id;
  const inventoryAmount = Math.ceil(unmetDemand);
  const inventoryTargetIds = [topRegion.region.id];
  const bufferCandidate: RecommendationCandidate = {
    actionTypeId: "town.policy.adjust_inventory",
    confidence: serviceRegion ? 0.62 : 0.68,
    estimatedCost: round(inventoryAmount * 1.2),
    mitigation: inventoryAmount,
    parameters: { amount: inventoryAmount, resourceId, regionIds: inventoryTargetIds },
    rationale: `Inject ${resourceId} inventory into ${demandRegionLabel} to cover the visible shortage now.`,
    strategy: "buffer",
    targetObjectIds: inventoryTargetIds,
    title: "Buffer inventory support"
  };

  if (!serviceRegion) {
    const aggressiveAmount = Math.ceil(unmetDemand * 1.5);
    return [
      bufferCandidate,
      {
        ...bufferCandidate,
        confidence: 0.56,
        estimatedCost: round(aggressiveAmount * 1.35),
        mitigation: aggressiveAmount,
        parameters: { amount: aggressiveAmount, resourceId, regionIds: inventoryTargetIds },
        rationale: `Overfill ${resourceId} inventory in ${demandRegionLabel} to absorb another shortage tick.`,
        strategy: "aggressive",
        title: "Aggressive inventory reserve"
      }
    ];
  }

  const serviceLabel = serviceRegion.region.label ?? serviceRegion.region.id;
  return [
    serviceCandidate(topRegion, resourceId, serviceRegion, {
      confidence: 0.7,
      multiplier: 1.25,
      strategy: "conservative",
      title: "Conservative service lift"
    }),
    serviceCandidate(topRegion, resourceId, serviceRegion, {
      confidence: 0.74,
      multiplier: 1.75,
      strategy: "aggressive",
      title: "Aggressive service surge"
    }),
    {
      ...bufferCandidate,
      rationale: `Add a ${resourceId} buffer in ${demandRegionLabel} while ${serviceLabel} output catches up.`
    }
  ];
}

function serviceCandidate(
  topRegion: RuntimeRegion,
  resourceId: string,
  serviceRegion: RuntimeRegion,
  options: {
    readonly confidence: number;
    readonly multiplier: number;
    readonly strategy: "conservative" | "aggressive";
    readonly title: string;
  }
): RecommendationCandidate {
  const targetObjectIds = [serviceRegion.region.id];
  const serviceLabel = serviceRegion.region.label ?? serviceRegion.region.id;
  const demandRegionLabel = topRegion.region.label ?? topRegion.region.id;
  const incrementalOutput = productionCapacity(serviceRegion.region, resourceId) * (options.multiplier - 1);
  return {
    actionTypeId: "town.policy.adjust_services",
    confidence: options.confidence,
    estimatedCost: round(incrementalOutput * (options.strategy === "aggressive" ? 1.6 : 1)),
    mitigation: incrementalOutput,
    parameters: { outputMultiplier: options.multiplier, regionIds: targetObjectIds },
    rationale: `Increase ${serviceLabel} output to reduce ${resourceId} shortage in ${demandRegionLabel}.`,
    strategy: options.strategy,
    targetObjectIds,
    title: options.title
  };
}

function topUnmetResource(region: RuntimeRegion): string {
  const entries = region.region.demands
    .map((demand) => ({
      amount: nonNegative(demand.amount),
      resourceId: demand.resourceId
    }))
    .sort((left, right) => right.amount - left.amount);
  return entries[0]?.resourceId ?? Object.keys(region.inventory)[0] ?? "resource";
}

function producesResource(region: OntologyResourceNetworkRegionDraft, resourceId: string): boolean {
  return region.activities.some((activity) => nonNegative(activity.outputs?.[resourceId]) > 0);
}

function productionCapacity(region: OntologyResourceNetworkRegionDraft, resourceId: string): number {
  return sum(region.activities.map((activity) => nonNegative(activity.capacity) * nonNegative(activity.outputs?.[resourceId])));
}

function affectedRuntimeRegions(
  runtime: readonly RuntimeRegion[],
  regionIds: readonly string[] | undefined
): RuntimeRegion[] {
  return runtime.filter((region) => matchesRegion(region.region.id, regionIds));
}

function interventionImpactSummary(
  intervention: TownResourceNetworkIntervention,
  affectedRegionCount: number,
  totalProduced: number,
  totalUnmetDemand: number
): string {
  if (intervention.kind === "service_boost") {
    return `Boosted ${affectedRegionCount} service region${affectedRegionCount === 1 ? "" : "s"}; produced ${round(totalProduced)} units, unmet demand ${round(totalUnmetDemand)}.`;
  }
  return `Adjusted ${intervention.resourceId ?? "resource"} inventory across ${affectedRegionCount} region${affectedRegionCount === 1 ? "" : "s"}; unmet demand ${round(totalUnmetDemand)}.`;
}

function collectResourceIds(scenario: OntologyResourceNetworkRegionalScenarioDraft): string[] {
  const resources = new Set<string>();
  for (const region of scenario.regions) {
    for (const resourceId of Object.keys(region.initialInventory)) resources.add(resourceId);
    for (const activity of region.activities) {
      for (const resourceId of Object.keys(activity.inputs ?? {})) resources.add(resourceId);
      for (const resourceId of Object.keys(activity.outputs ?? {})) resources.add(resourceId);
    }
    for (const demand of region.demands) resources.add(demand.resourceId);
  }
  for (const route of scenario.routes) resources.add(route.resourceId);
  return [...resources].sort();
}

function demandPerTick(region: OntologyResourceNetworkRegionDraft): number {
  return sum(region.demands.map((demand) => nonNegative(demand.amount)));
}

function demandAmount(demand: OntologyResourceNetworkDemandDraft, tickOffset: number): number {
  return nonNegative(scheduleValue(demand.amountSchedule, tickOffset, demand.amount));
}

function scheduleValue(schedule: readonly number[] | undefined, tickOffset: number, fallback: number): number {
  if (!schedule?.length) return fallback;
  return schedule[Math.min(tickOffset, schedule.length - 1)] ?? fallback;
}

function regionStress(region: RuntimeRegion, demand: number): number {
  const unmetPressure = demand > 0 ? region.unmetDemand / Math.max(1, demand) : 0;
  const emptyInventoryPressure = demand > 0 && inventoryTotal(region.inventory) <= 0.001 ? 0.15 : 0;
  return clamp(unmetPressure + emptyInventoryPressure, 0, 1);
}

function regionEmployment(
  region: RuntimeRegion,
  routes: readonly OntologyResourceNetworkRouteDraft[]
): number {
  const activityCapacity = sum(region.region.activities.map((activity) => nonNegative(activity.capacity)));
  const routeCapacity = sum(routes
    .filter((route) => route.fromRegionId === region.region.id || route.toRegionId === region.region.id)
    .map((route) => nonNegative(route.capacity)));
  return clamp(0.42 + (activityCapacity + routeCapacity) / Math.max(20, activityCapacity + routeCapacity + demandPerTick(region.region)), 0.35, 0.97);
}

function inferDistrictKind(region: OntologyResourceNetworkRegionDraft, index: number): TownDistrictKind {
  const text = `${region.id} ${region.label ?? ""}`.toLowerCase();
  if (text.includes("home") || text.includes("residential") || text.includes("housing")) return "residential";
  if (text.includes("market") || text.includes("trade")) return "market";
  if (text.includes("water") || text.includes("power") || text.includes("utility")) return "utility";
  if (region.activities.length > 0) return "industry";
  if (region.demands.length > 0) return "residential";
  return DISTRICT_KINDS[index % DISTRICT_KINDS.length]!;
}

function estimatedPopulation(
  region: OntologyResourceNetworkRegionDraft,
  inventory: OntologyResourceNetworkInventory
): number {
  return Math.round(180 + demandPerTick(region) * 120 + inventoryTotal(inventory) * 6);
}

function districtPosition(index: number): { height: number; width: number; x: number; y: number } {
  const column = index % 3;
  const row = Math.floor(index / 3);
  return {
    height: 154,
    width: 218,
    x: 96 + column * 290,
    y: 118 + row * 218
  };
}

function resourceUnit(resourceId: string): string {
  if (resourceId === "power") return "MW";
  if (resourceId === "water") return "m3/h";
  if (resourceId === "food") return "t";
  if (resourceId === "labor") return "%";
  if (resourceId === "budget") return "k";
  return "units";
}

function boundedElapsedTicks(value: number): number {
  if (!Number.isFinite(value) || value <= 0) return 0;
  return Math.min(Math.floor(value), MAX_INLINE_ELAPSED_TICKS);
}

function isTownResourceNetworkScenario(value: unknown): value is OntologyResourceNetworkRegionalScenarioDraft {
  if (!isRecord(value)) return false;
  return (
    value.kind === "resource_network_regional_scenario" &&
    Array.isArray(value.regions) &&
    Array.isArray(value.routes)
  );
}

function cloneScenario(
  scenario: OntologyResourceNetworkRegionalScenarioDraft
): OntologyResourceNetworkRegionalScenarioDraft {
  return {
    kind: "resource_network_regional_scenario",
    regions: scenario.regions.map((region) => ({
      activities: region.activities.map((activity) => ({
        capacity: activity.capacity,
        id: activity.id,
        ...(activity.inputs ? { inputs: cloneInventory(activity.inputs) } : {}),
        ...(activity.label ? { label: activity.label } : {}),
        ...(activity.outputs ? { outputs: cloneInventory(activity.outputs) } : {})
      })),
      demands: region.demands.map((demand) => ({
        amount: demand.amount,
        ...(demand.amountSchedule ? { amountSchedule: [...demand.amountSchedule] } : {}),
        id: demand.id,
        ...(demand.priority === undefined ? {} : { priority: demand.priority }),
        resourceId: demand.resourceId
      })),
      id: region.id,
      initialInventory: cloneInventory(region.initialInventory),
      ...(region.label ? { label: region.label } : {})
    })),
    routes: scenario.routes.map((route) => ({
      capacity: route.capacity,
      ...(route.capacitySchedule ? { capacitySchedule: [...route.capacitySchedule] } : {}),
      fromRegionId: route.fromRegionId,
      id: route.id,
      ...(route.lossRate === undefined ? {} : { lossRate: route.lossRate }),
      resourceId: route.resourceId,
      toRegionId: route.toRegionId
    }))
  };
}

function cloneInventory(inventory: OntologyResourceNetworkInventory): OntologyResourceNetworkInventory {
  return Object.fromEntries(Object.entries(inventory).map(([key, value]) => [key, round(nonNegative(value))]));
}

function inventoryTotal(inventory: OntologyResourceNetworkInventory): number {
  return sum(Object.values(inventory).map(nonNegative));
}

function totalInventory(runtime: readonly RuntimeRegion[]): number {
  return sum(runtime.map((region) => inventoryTotal(region.inventory)));
}

function nonNegative(value: number | undefined): number {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : 0;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function round(value: number): number {
  return Math.round(value * 1000) / 1000;
}

function recommendationPriorityScore(confidence: number, expectedRelief: number, estimatedCost: number): number {
  const reliefScore = Math.min(1, Math.max(0, expectedRelief) / 8);
  const costPenalty = Math.min(0.28, Math.max(0, estimatedCost) / 80);
  return round(Math.max(0, Math.min(1, confidence * 0.62 + reliefScore * 0.42 - costPenalty)));
}

function sum(values: readonly number[]): number {
  return values.reduce((total, value) => total + value, 0);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
