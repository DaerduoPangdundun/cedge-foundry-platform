import {
  createSimulationKernelState,
  runSimulationKernel,
  simulationKernelEvent,
  simulationKernelMetric,
  type SimulationKernelRule,
  type SimulationKernelRunResult
} from "./simulationKernel";

export type SimulationResourceNetworkInventory = Record<string, number>;

export interface SimulationResourceNetworkActivity {
  capacity: number;
  capacitySchedule?: number[];
  id: string;
  inputs?: SimulationResourceNetworkInventory;
  label?: string;
  outputs?: SimulationResourceNetworkInventory;
}

export interface SimulationResourceNetworkDemand {
  amount: number;
  amountSchedule?: number[];
  id: string;
  priority?: number;
  resourceId: string;
}

export interface SimulationResourceNetworkScenario {
  activities: SimulationResourceNetworkActivity[];
  demands?: SimulationResourceNetworkDemand[];
  initialInventory: SimulationResourceNetworkInventory;
}

export interface SimulationResourceNetworkActivityTotal {
  blocked: number;
  runs: number;
}

export interface SimulationResourceNetworkResourceTotal {
  consumed: number;
  produced: number;
  served: number;
  unmetDemand: number;
}

export interface SimulationResourceNetworkInputBottleneck {
  activityId: string;
  available: number;
  missing: number;
  required: number;
  resourceId: string;
  tickIndex: number;
}

export interface SimulationResourceNetworkState {
  activities: SimulationResourceNetworkActivity[];
  activityTotals: Record<string, SimulationResourceNetworkActivityTotal>;
  demands: SimulationResourceNetworkDemand[];
  inputBottlenecks: SimulationResourceNetworkInputBottleneck[];
  inventory: SimulationResourceNetworkInventory;
  resourceTotals: Record<string, SimulationResourceNetworkResourceTotal>;
}

export interface SimulationResourceNetworkRunOptions {
  tickCount: number;
}

export interface SimulationResourceNetworkSummary {
  activityCount: number;
  blockedActivityIds: string[];
  bottleneckResourceIds: string[];
  demandCount: number;
  finalInventory: SimulationResourceNetworkInventory;
  resourceCount: number;
  totalBlockedActivityCapacity: number;
  totalConsumed: number;
  totalProduced: number;
  totalServed: number;
  totalUnmetDemand: number;
}

export type SimulationResourceNetworkRun = SimulationKernelRunResult<SimulationResourceNetworkState>;

export interface SimulationResourceNetworkIntervention {
  activityCapacityDeltas?: Record<string, number>;
  demandAmountDeltas?: Record<string, number>;
  id: string;
  inventoryDeltas?: SimulationResourceNetworkInventory;
  label?: string;
}

export interface SimulationResourceNetworkComparison {
  baseline: SimulationResourceNetworkRun;
  baselineSummary: SimulationResourceNetworkSummary;
  candidate: SimulationResourceNetworkRun;
  candidateSummary: SimulationResourceNetworkSummary;
  summaryDelta: SimulationResourceNetworkSummaryDelta;
}

export interface SimulationResourceNetworkSummaryDelta {
  totalBlockedActivityCapacityDelta: number;
  totalProducedDelta: number;
  totalServedDelta: number;
  totalUnmetDemandDelta: number;
}

export interface SimulationResourceNetworkInterventionScore {
  comparison: SimulationResourceNetworkComparison;
  id: string;
  label?: string;
  totalBlockedReduction: number;
  totalServedIncrease: number;
  totalUnmetDemandReduction: number;
}

export interface SimulationResourceNetworkRecommendationOptions extends SimulationResourceNetworkRunOptions {
  maxRecommendations?: number;
}

export interface SimulationResourceNetworkTimelineFrame {
  activityBlocked: Record<string, number>;
  activityRuns: Record<string, number>;
  demandServed: Record<string, number>;
  demandUnmet: Record<string, number>;
  inventory: SimulationResourceNetworkInventory;
  tickIndex: number;
}

export interface SimulationResourceNetworkBottleneckDiagnosis {
  blockedActivityIds: string[];
  inputBottleneckResourceIds: string[];
  inputBottlenecks: SimulationResourceNetworkInputBottleneck[];
  totalMissingInputs: SimulationResourceNetworkInventory;
}

export interface SimulationResourceNetworkDemandFulfillment {
  demandId: string;
  fulfillmentRate: number;
  served: number;
  unmet: number;
}

export interface SimulationResourceNetworkServiceQuality {
  averageFulfillmentRate: number;
  demandCount: number;
  fullyUnmetDemandCount: number;
  lowestFulfillmentDemandIds: string[];
  lowestFulfillmentRate: number;
}

export interface SimulationResourceNetworkScorecard {
  blockedActivityCount: number;
  bottleneckResourceCount: number;
  serviceQuality: SimulationResourceNetworkServiceQuality;
  summary: SimulationResourceNetworkSummary;
  viabilityScore: number;
}

export function createSimulationResourceNetworkState(
  scenario: SimulationResourceNetworkScenario
): SimulationResourceNetworkState {
  const activities = scenario.activities.map(normalizeActivity);
  const demands = (scenario.demands ?? []).map(normalizeDemand);
  return {
    activities,
    activityTotals: Object.fromEntries(
      activities.map((activity) => [activity.id, { blocked: 0, runs: 0 }])
    ),
    demands,
    inputBottlenecks: [],
    inventory: normalizeInventory(scenario.initialInventory),
    resourceTotals: Object.fromEntries(resourceIdsForScenario(activities, demands, scenario.initialInventory)
      .map((resourceId) => [resourceId, emptyResourceTotal()]))
  };
}

export function simulationResourceNetworkRules(): Array<SimulationKernelRule<SimulationResourceNetworkState>> {
  return [
    simulationResourceNetworkActivityRule(),
    simulationResourceNetworkDemandRule()
  ];
}

export function simulationResourceNetworkActivityRule(): SimulationKernelRule<SimulationResourceNetworkState> {
  return {
    apply: (state) => {
      let data = cloneNetworkData(state.data);
      const events = [];
      const metrics = [];
      for (const activity of data.activities) {
        const planned = scheduledAmount(activity.capacity, activity.capacitySchedule ?? [], state.tickIndex);
        const runs = availableRuns(planned, activity.inputs ?? {}, data.inventory);
        const blocked = planned - runs;
        const inputBottlenecks = inputBottlenecksForActivity(activity, planned, data.inventory, state.tickIndex);
        data.inputBottlenecks.push(...inputBottlenecks);
        consumeInputs(activity.inputs ?? {}, runs, data);
        produceOutputs(activity.outputs ?? {}, runs, data);
        data.activityTotals[activity.id] = {
          blocked: data.activityTotals[activity.id].blocked + blocked,
          runs: data.activityTotals[activity.id].runs + runs
        };
        events.push(simulationKernelEvent("resource_network_activity", `${activity.id} ran ${runs}`, state.tickIndex));
        if (blocked > 0) {
          events.push(simulationKernelEvent("resource_network_activity_blocked", `${activity.id} blocked ${blocked}`, state.tickIndex));
        }
        for (const bottleneck of inputBottlenecks) {
          events.push(simulationKernelEvent(
            "resource_network_input_bottleneck",
            `${activity.id} missing ${bottleneck.missing} ${bottleneck.resourceId}`,
            state.tickIndex
          ));
          metrics.push(simulationKernelMetric(
            `resource_network_activity.${activity.id}.input_gap.${bottleneck.resourceId}`,
            bottleneck.missing,
            state.tickIndex
          ));
        }
        metrics.push(simulationKernelMetric(`resource_network_activity.${activity.id}.runs`, runs, state.tickIndex));
        metrics.push(simulationKernelMetric(`resource_network_activity.${activity.id}.blocked`, blocked, state.tickIndex));
      }
      return {
        events,
        metrics: [...metrics, ...inventoryMetrics(data.inventory, state.tickIndex)],
        state: {
          ...state,
          data
        }
      };
    },
    kind: "resource_network_activity"
  };
}

export function simulationResourceNetworkDemandRule(): SimulationKernelRule<SimulationResourceNetworkState> {
  return {
    apply: (state) => {
      const data = cloneNetworkData(state.data);
      const events = [];
      const metrics = [];
      for (const demand of demandExecutionOrder(data.demands)) {
        const amount = scheduledAmount(demand.amount, demand.amountSchedule ?? [], state.tickIndex);
        const served = Math.min(data.inventory[demand.resourceId] ?? 0, amount);
        const unmet = amount - served;
        data.inventory[demand.resourceId] = (data.inventory[demand.resourceId] ?? 0) - served;
        ensureResourceTotal(data, demand.resourceId).served += served;
        ensureResourceTotal(data, demand.resourceId).unmetDemand += unmet;
        events.push(simulationKernelEvent("resource_network_demand", `${demand.id} served ${served}`, state.tickIndex));
        if (unmet > 0) {
          events.push(simulationKernelEvent("resource_network_shortage", `${demand.id} unmet ${unmet}`, state.tickIndex));
        }
        metrics.push(simulationKernelMetric(`resource_network_demand.${demand.id}.served`, served, state.tickIndex));
        metrics.push(simulationKernelMetric(`resource_network_demand.${demand.id}.unmet`, unmet, state.tickIndex));
      }
      return {
        events,
        metrics: [...metrics, ...inventoryMetrics(data.inventory, state.tickIndex)],
        state: {
          ...state,
          data
        }
      };
    },
    kind: "resource_network_demand"
  };
}

export function runSimulationResourceNetwork(
  scenario: SimulationResourceNetworkScenario,
  options: SimulationResourceNetworkRunOptions
): SimulationResourceNetworkRun {
  return runSimulationKernel(
    createSimulationKernelState(createSimulationResourceNetworkState(scenario)),
    simulationResourceNetworkRules(),
    normalizeTickCount(options.tickCount)
  );
}

export function summarizeSimulationResourceNetworkRun(
  run: SimulationResourceNetworkRun
): SimulationResourceNetworkSummary {
  const data = run.finalState.data;
  return {
    activityCount: data.activities.length,
    blockedActivityIds: Object.entries(data.activityTotals)
      .filter(([, total]) => total.blocked > 0)
      .sort((left, right) => right[1].blocked - left[1].blocked || left[0].localeCompare(right[0]))
      .map(([activityId]) => activityId),
    bottleneckResourceIds: Object.entries(data.resourceTotals)
      .filter(([, total]) => total.unmetDemand > 0)
      .sort((left, right) => right[1].unmetDemand - left[1].unmetDemand || left[0].localeCompare(right[0]))
      .map(([resourceId]) => resourceId),
    demandCount: data.demands.length,
    finalInventory: data.inventory,
    resourceCount: Object.keys(data.resourceTotals).length,
    totalBlockedActivityCapacity: sumValues(data.activityTotals, (total) => total.blocked),
    totalConsumed: sumValues(data.resourceTotals, (total) => total.consumed),
    totalProduced: sumValues(data.resourceTotals, (total) => total.produced),
    totalServed: sumValues(data.resourceTotals, (total) => total.served),
    totalUnmetDemand: sumValues(data.resourceTotals, (total) => total.unmetDemand)
  };
}

export function applySimulationResourceNetworkIntervention(
  scenario: SimulationResourceNetworkScenario,
  intervention: SimulationResourceNetworkIntervention
): SimulationResourceNetworkScenario {
  return {
    activities: scenario.activities.map((activity) => {
      const delta = intervention.activityCapacityDeltas?.[activity.id] ?? 0;
      return {
        ...activity,
        capacity: activity.capacity + delta,
        capacitySchedule: activity.capacitySchedule?.map((amount) => amount + delta)
      };
    }),
    demands: (scenario.demands ?? []).map((demand) => ({
      ...demand,
      amount: demand.amount + (intervention.demandAmountDeltas?.[demand.id] ?? 0),
      amountSchedule: demand.amountSchedule?.map((amount) => amount + (intervention.demandAmountDeltas?.[demand.id] ?? 0))
    })),
    initialInventory: addInventoryDeltas(scenario.initialInventory, intervention.inventoryDeltas ?? {})
  };
}

export function compareSimulationResourceNetworkScenarios(
  baselineScenario: SimulationResourceNetworkScenario,
  candidateScenario: SimulationResourceNetworkScenario,
  options: SimulationResourceNetworkRunOptions
): SimulationResourceNetworkComparison {
  const baseline = runSimulationResourceNetwork(baselineScenario, options);
  const candidate = runSimulationResourceNetwork(candidateScenario, options);
  const baselineSummary = summarizeSimulationResourceNetworkRun(baseline);
  const candidateSummary = summarizeSimulationResourceNetworkRun(candidate);
  return {
    baseline,
    baselineSummary,
    candidate,
    candidateSummary,
    summaryDelta: {
      totalBlockedActivityCapacityDelta: candidateSummary.totalBlockedActivityCapacity - baselineSummary.totalBlockedActivityCapacity,
      totalProducedDelta: candidateSummary.totalProduced - baselineSummary.totalProduced,
      totalServedDelta: candidateSummary.totalServed - baselineSummary.totalServed,
      totalUnmetDemandDelta: candidateSummary.totalUnmetDemand - baselineSummary.totalUnmetDemand
    }
  };
}

export function rankSimulationResourceNetworkInterventions(
  baselineScenario: SimulationResourceNetworkScenario,
  interventions: SimulationResourceNetworkIntervention[],
  options: SimulationResourceNetworkRunOptions
): SimulationResourceNetworkInterventionScore[] {
  return interventions
    .map((intervention) => {
      const comparison = compareSimulationResourceNetworkScenarios(
        baselineScenario,
        applySimulationResourceNetworkIntervention(baselineScenario, intervention),
        options
      );
      return {
        comparison,
        id: intervention.id,
        label: intervention.label,
        totalBlockedReduction: normalizeZero(-comparison.summaryDelta.totalBlockedActivityCapacityDelta),
        totalServedIncrease: normalizeZero(comparison.summaryDelta.totalServedDelta),
        totalUnmetDemandReduction: normalizeZero(-comparison.summaryDelta.totalUnmetDemandDelta)
      };
    })
    .sort((left, right) =>
      right.totalUnmetDemandReduction - left.totalUnmetDemandReduction
      || right.totalBlockedReduction - left.totalBlockedReduction
      || right.totalServedIncrease - left.totalServedIncrease
      || left.id.localeCompare(right.id)
    );
}

export function recommendSimulationResourceNetworkInterventions(
  scenario: SimulationResourceNetworkScenario,
  options: SimulationResourceNetworkRecommendationOptions
): SimulationResourceNetworkInterventionScore[] {
  const baseline = runSimulationResourceNetwork(scenario, options);
  const diagnosis = diagnoseSimulationResourceNetworkRun(baseline);
  const interventions = [
    ...inputBottleneckInterventions(scenario, diagnosis),
    ...demandShortageInterventions(baseline)
  ];
  const ranked = rankSimulationResourceNetworkInterventions(scenario, dedupeInterventions(interventions), options);
  return typeof options.maxRecommendations === "number" ? ranked.slice(0, options.maxRecommendations) : ranked;
}

export function timelineSimulationResourceNetworkRun(
  run: SimulationResourceNetworkRun
): SimulationResourceNetworkTimelineFrame[] {
  return run.ticks.map((tick) => {
    const frame: SimulationResourceNetworkTimelineFrame = {
      activityBlocked: {},
      activityRuns: {},
      demandServed: {},
      demandUnmet: {},
      inventory: {},
      tickIndex: tick.state.tickIndex
    };
    for (const metric of tick.metrics) {
      assignMetric(frame.activityRuns, metric.key, "resource_network_activity.", ".runs", metric.value);
      assignMetric(frame.activityBlocked, metric.key, "resource_network_activity.", ".blocked", metric.value);
      assignMetric(frame.demandServed, metric.key, "resource_network_demand.", ".served", metric.value);
      assignMetric(frame.demandUnmet, metric.key, "resource_network_demand.", ".unmet", metric.value);
      assignMetric(frame.inventory, metric.key, "resource_network_inventory.", "", metric.value);
    }
    return frame;
  });
}

export function diagnoseSimulationResourceNetworkRun(
  run: SimulationResourceNetworkRun
): SimulationResourceNetworkBottleneckDiagnosis {
  const inputBottlenecks = run.finalState.data.inputBottlenecks;
  const totalMissingInputs = inputBottlenecks.reduce<SimulationResourceNetworkInventory>((totals, bottleneck) => {
    totals[bottleneck.resourceId] = (totals[bottleneck.resourceId] ?? 0) + bottleneck.missing;
    return totals;
  }, {});
  return {
    blockedActivityIds: Object.entries(run.finalState.data.activityTotals)
      .filter(([, total]) => total.blocked > 0)
      .sort((left, right) => right[1].blocked - left[1].blocked || left[0].localeCompare(right[0]))
      .map(([activityId]) => activityId),
    inputBottleneckResourceIds: Object.entries(totalMissingInputs)
      .sort((left, right) => right[1] - left[1] || left[0].localeCompare(right[0]))
      .map(([resourceId]) => resourceId),
    inputBottlenecks,
    totalMissingInputs
  };
}

export function analyzeSimulationResourceNetworkDemandFulfillment(
  run: SimulationResourceNetworkRun
): SimulationResourceNetworkDemandFulfillment[] {
  const totals = new Map<string, { served: number; unmet: number }>();
  for (const metric of run.metrics) {
    addDemandMetric(totals, metric.key, ".served", metric.value);
    addDemandMetric(totals, metric.key, ".unmet", metric.value);
  }
  return [...totals.entries()]
    .map(([demandId, total]) => ({
      demandId,
      fulfillmentRate: total.served + total.unmet === 0 ? 1 : total.served / (total.served + total.unmet),
      served: total.served,
      unmet: total.unmet
    }))
    .sort((left, right) => left.fulfillmentRate - right.fulfillmentRate || left.demandId.localeCompare(right.demandId));
}

export function analyzeSimulationResourceNetworkServiceQuality(
  run: SimulationResourceNetworkRun
): SimulationResourceNetworkServiceQuality {
  const fulfillment = analyzeSimulationResourceNetworkDemandFulfillment(run);
  const lowestFulfillmentRate = fulfillment.length === 0
    ? 1
    : Math.min(...fulfillment.map((item) => item.fulfillmentRate));
  return {
    averageFulfillmentRate: fulfillment.length === 0
      ? 1
      : fulfillment.reduce((total, item) => total + item.fulfillmentRate, 0) / fulfillment.length,
    demandCount: fulfillment.length,
    fullyUnmetDemandCount: fulfillment.filter((item) => item.served === 0 && item.unmet > 0).length,
    lowestFulfillmentDemandIds: fulfillment
      .filter((item) => item.fulfillmentRate === lowestFulfillmentRate)
      .map((item) => item.demandId),
    lowestFulfillmentRate
  };
}

export function scoreSimulationResourceNetworkRun(
  run: SimulationResourceNetworkRun
): SimulationResourceNetworkScorecard {
  const summary = summarizeSimulationResourceNetworkRun(run);
  const serviceQuality = analyzeSimulationResourceNetworkServiceQuality(run);
  return {
    blockedActivityCount: summary.blockedActivityIds.length,
    bottleneckResourceCount: summary.bottleneckResourceIds.length,
    serviceQuality,
    summary,
    viabilityScore: serviceQuality.averageFulfillmentRate * 100
      - summary.totalBlockedActivityCapacity
      - summary.totalUnmetDemand
  };
}

function addDemandMetric(
  totals: Map<string, { served: number; unmet: number }>,
  key: string,
  suffix: ".served" | ".unmet",
  value: number
): void {
  if (!key.startsWith("resource_network_demand.") || !key.endsWith(suffix)) return;
  const demandId = key.slice("resource_network_demand.".length, -suffix.length);
  const total = totals.get(demandId) ?? { served: 0, unmet: 0 };
  total[suffix === ".served" ? "served" : "unmet"] += value;
  totals.set(demandId, total);
}

function inputBottleneckInterventions(
  scenario: SimulationResourceNetworkScenario,
  diagnosis: SimulationResourceNetworkBottleneckDiagnosis
): SimulationResourceNetworkIntervention[] {
  return Object.entries(diagnosis.totalMissingInputs).flatMap(([resourceId, missing]) => [
    {
      id: `stock-${resourceId}`,
      inventoryDeltas: { [resourceId]: missing }
    },
    ...scenario.activities
      .filter((activity) => (activity.outputs?.[resourceId] ?? 0) > 0)
      .map((activity) => ({
        id: `boost-${activity.id}-for-${resourceId}`,
        activityCapacityDeltas: {
          [activity.id]: Math.ceil(missing / (activity.outputs?.[resourceId] ?? 1))
        }
      }))
  ]);
}

function demandShortageInterventions(
  run: SimulationResourceNetworkRun
): SimulationResourceNetworkIntervention[] {
  return Object.entries(run.finalState.data.resourceTotals)
    .filter(([, total]) => total.unmetDemand > 0)
    .map(([resourceId, total]) => ({
      id: `cover-demand-${resourceId}`,
      inventoryDeltas: { [resourceId]: total.unmetDemand }
    }));
}

function dedupeInterventions(
  interventions: SimulationResourceNetworkIntervention[]
): SimulationResourceNetworkIntervention[] {
  const byId = new Map<string, SimulationResourceNetworkIntervention>();
  for (const intervention of interventions) {
    byId.set(intervention.id, intervention);
  }
  return [...byId.values()];
}

function consumeInputs(
  inputs: SimulationResourceNetworkInventory,
  runs: number,
  data: SimulationResourceNetworkState
): void {
  for (const [resourceId, rate] of Object.entries(inputs)) {
    const amount = rate * runs;
    data.inventory[resourceId] = (data.inventory[resourceId] ?? 0) - amount;
    ensureResourceTotal(data, resourceId).consumed += amount;
  }
}

function produceOutputs(
  outputs: SimulationResourceNetworkInventory,
  runs: number,
  data: SimulationResourceNetworkState
): void {
  for (const [resourceId, rate] of Object.entries(outputs)) {
    const amount = rate * runs;
    data.inventory[resourceId] = (data.inventory[resourceId] ?? 0) + amount;
    ensureResourceTotal(data, resourceId).produced += amount;
  }
}

function availableRuns(
  planned: number,
  inputs: SimulationResourceNetworkInventory,
  inventory: SimulationResourceNetworkInventory
): number {
  return Object.entries(inputs).reduce(
    (limit, [resourceId, rate]) => rate <= 0 ? limit : Math.min(limit, (inventory[resourceId] ?? 0) / rate),
    planned
  );
}

function inputBottlenecksForActivity(
  activity: SimulationResourceNetworkActivity,
  planned: number,
  inventory: SimulationResourceNetworkInventory,
  tickIndex: number
): SimulationResourceNetworkInputBottleneck[] {
  return Object.entries(activity.inputs ?? {}).flatMap(([resourceId, rate]) => {
    const required = rate * planned;
    const available = inventory[resourceId] ?? 0;
    const missing = Math.max(0, required - available);
    return missing > 0
      ? [{ activityId: activity.id, available, missing, required, resourceId, tickIndex }]
      : [];
  });
}

function cloneNetworkData(data: SimulationResourceNetworkState): SimulationResourceNetworkState {
  return {
    activities: data.activities,
    activityTotals: Object.fromEntries(
      Object.entries(data.activityTotals).map(([id, total]) => [id, { ...total }])
    ),
    demands: data.demands,
    inputBottlenecks: data.inputBottlenecks.map((bottleneck) => ({ ...bottleneck })),
    inventory: { ...data.inventory },
    resourceTotals: Object.fromEntries(
      Object.entries(data.resourceTotals).map(([id, total]) => [id, { ...total }])
    )
  };
}

function inventoryMetrics(
  inventory: SimulationResourceNetworkInventory,
  tickIndex: number
) {
  return Object.entries(inventory).map(([resourceId, amount]) =>
    simulationKernelMetric(`resource_network_inventory.${resourceId}`, amount, tickIndex)
  );
}

function ensureResourceTotal(
  data: SimulationResourceNetworkState,
  resourceId: string
): SimulationResourceNetworkResourceTotal {
  data.resourceTotals[resourceId] ??= emptyResourceTotal();
  return data.resourceTotals[resourceId];
}

function normalizeActivity(activity: SimulationResourceNetworkActivity): SimulationResourceNetworkActivity {
  return {
    ...activity,
    capacity: normalizeAmount(activity.capacity),
    capacitySchedule: normalizeSchedule(activity.capacitySchedule),
    inputs: normalizeInventory(activity.inputs ?? {}),
    outputs: normalizeInventory(activity.outputs ?? {})
  };
}

function normalizeDemand(demand: SimulationResourceNetworkDemand): SimulationResourceNetworkDemand {
  return {
    ...demand,
    amount: normalizeAmount(demand.amount),
    amountSchedule: normalizeSchedule(demand.amountSchedule),
    priority: normalizePriority(demand.priority)
  };
}

function demandExecutionOrder(
  demands: SimulationResourceNetworkDemand[]
): SimulationResourceNetworkDemand[] {
  return demands
    .map((demand, index) => ({ demand, index }))
    .sort((left, right) =>
      (right.demand.priority ?? 0) - (left.demand.priority ?? 0)
      || left.index - right.index
    )
    .map((item) => item.demand);
}

function normalizeInventory(inventory: SimulationResourceNetworkInventory): SimulationResourceNetworkInventory {
  return Object.fromEntries(
    Object.entries(inventory).map(([resourceId, amount]) => [resourceId, normalizeAmount(amount)])
  );
}

function addInventoryDeltas(
  inventory: SimulationResourceNetworkInventory,
  deltas: SimulationResourceNetworkInventory
): SimulationResourceNetworkInventory {
  const resourceIds = new Set([...Object.keys(inventory), ...Object.keys(deltas)]);
  return Object.fromEntries(
    [...resourceIds].map((resourceId) => [resourceId, (inventory[resourceId] ?? 0) + (deltas[resourceId] ?? 0)])
  );
}

function assignMetric(
  target: Record<string, number>,
  key: string,
  prefix: string,
  suffix: string,
  value: number
): void {
  if (!key.startsWith(prefix) || (suffix.length > 0 && !key.endsWith(suffix))) return;
  const id = key.slice(prefix.length, suffix.length > 0 ? -suffix.length : undefined);
  target[id] = value;
}

function resourceIdsForScenario(
  activities: SimulationResourceNetworkActivity[],
  demands: SimulationResourceNetworkDemand[],
  initialInventory: SimulationResourceNetworkInventory
): string[] {
  return [...new Set([
    ...Object.keys(initialInventory),
    ...activities.flatMap((activity) => [
      ...Object.keys(activity.inputs ?? {}),
      ...Object.keys(activity.outputs ?? {})
    ]),
    ...demands.map((demand) => demand.resourceId)
  ])].sort((left, right) => left.localeCompare(right));
}

function emptyResourceTotal(): SimulationResourceNetworkResourceTotal {
  return {
    consumed: 0,
    produced: 0,
    served: 0,
    unmetDemand: 0
  };
}

function scheduledAmount(defaultValue: number, schedule: number[], tickIndex: number): number {
  return schedule[tickIndex - 1] ?? defaultValue;
}

function normalizeSchedule(schedule: number[] | undefined): number[] {
  return schedule?.map(normalizeAmount) ?? [];
}

function normalizeAmount(value: number): number {
  return Number.isFinite(value) ? Math.max(0, value) : 0;
}

function normalizePriority(value: number | undefined): number | undefined {
  return value === undefined || !Number.isFinite(value) ? value : Math.floor(value);
}

function normalizeTickCount(value: number): number {
  return Number.isFinite(value) ? Math.max(0, Math.floor(value)) : 0;
}

function normalizeZero(value: number): number {
  return Object.is(value, -0) ? 0 : value;
}

function sumValues<TValue>(record: Record<string, TValue>, select: (value: TValue) => number): number {
  return Object.values(record).reduce((total, value) => total + select(value), 0);
}
