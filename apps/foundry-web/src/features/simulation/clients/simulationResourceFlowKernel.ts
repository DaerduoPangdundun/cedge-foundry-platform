import {
  createSimulationKernelState,
  runSimulationKernel,
  simulationKernelEvent,
  simulationKernelMetric,
  type SimulationKernelRule,
  type SimulationKernelRunResult
} from "./simulationKernel";

export interface SimulationResourceFlowScenario {
  capacity: number;
  capacitySchedule?: number[];
  demand: number;
  demandSchedule?: number[];
  initialInventory: number;
}

export interface SimulationResourceFlowState {
  capacity: number;
  capacitySchedule: number[];
  demand: number;
  demandSchedule: number[];
  inventory: number;
  totalProduced: number;
  totalServed: number;
  totalUnmetDemand: number;
}

export interface SimulationResourceFlowRunOptions {
  tickCount: number;
}

export type SimulationResourceFlowRun = SimulationKernelRunResult<SimulationResourceFlowState>;

export interface SimulationResourceFlowResourceScenario extends SimulationResourceFlowScenario {
  id: string;
  label?: string;
}

export interface SimulationResourceFlowPortfolioScenario {
  resources: SimulationResourceFlowResourceScenario[];
}

export interface SimulationResourceFlowResourceRun {
  finalInventory: number;
  id: string;
  label?: string;
  run: SimulationResourceFlowRun;
  shortageRate: number;
  totalProduced: number;
  totalServed: number;
  totalUnmetDemand: number;
}

export interface SimulationResourceFlowPortfolioSummary {
  bottleneckResourceIds: string[];
  resourceCount: number;
  totalInventory: number;
  totalProduced: number;
  totalServed: number;
  totalUnmetDemand: number;
}

export interface SimulationResourceFlowPortfolioRun {
  resources: SimulationResourceFlowResourceRun[];
  summary: SimulationResourceFlowPortfolioSummary;
  tickCount: number;
}

export interface SimulationResourceFlowResourceDelta {
  finalInventoryDelta: number;
  id: string;
  shortageRateDelta: number;
  totalProducedDelta: number;
  totalServedDelta: number;
  totalUnmetDemandDelta: number;
}

export interface SimulationResourceFlowPortfolioSummaryDelta {
  totalInventoryDelta: number;
  totalProducedDelta: number;
  totalServedDelta: number;
  totalUnmetDemandDelta: number;
}

export interface SimulationResourceFlowPortfolioComparison {
  baseline: SimulationResourceFlowPortfolioRun;
  candidate: SimulationResourceFlowPortfolioRun;
  improvedResourceIds: string[];
  resourceDeltas: SimulationResourceFlowResourceDelta[];
  summaryDelta: SimulationResourceFlowPortfolioSummaryDelta;
  tickCount: number;
  worsenedResourceIds: string[];
}

export interface SimulationResourceFlowPortfolioCandidate {
  id: string;
  label?: string;
  scenario: SimulationResourceFlowPortfolioScenario;
}

export interface SimulationResourceFlowPortfolioCandidateScore {
  comparison: SimulationResourceFlowPortfolioComparison;
  id: string;
  label?: string;
  totalInventoryDelta: number;
  totalServedIncrease: number;
  totalUnmetDemandReduction: number;
}

export interface SimulationResourceFlowResourceIntervention {
  capacityDelta?: number;
  demandDelta?: number;
  id: string;
  inventoryDelta?: number;
  label?: string;
  resourceId: string;
}

export function createSimulationResourceFlowState(
  scenario: SimulationResourceFlowScenario
): SimulationResourceFlowState {
  return {
    capacity: normalizeAmount(scenario.capacity),
    capacitySchedule: normalizeSchedule(scenario.capacitySchedule),
    demand: normalizeAmount(scenario.demand),
    demandSchedule: normalizeSchedule(scenario.demandSchedule),
    inventory: normalizeAmount(scenario.initialInventory),
    totalProduced: 0,
    totalServed: 0,
    totalUnmetDemand: 0
  };
}

export function simulationResourceFlowRules(): Array<SimulationKernelRule<SimulationResourceFlowState>> {
  return [
    simulationResourceFlowPlanningRule(),
    simulationResourceFlowProductionRule(),
    simulationResourceFlowDemandRule()
  ];
}

export function simulationResourceFlowPlanningRule(): SimulationKernelRule<SimulationResourceFlowState> {
  return {
    apply: (state) => {
      const capacity = scheduledAmount(state.data.capacity, state.data.capacitySchedule, state.tickIndex);
      const demand = scheduledAmount(state.data.demand, state.data.demandSchedule, state.tickIndex);
      return {
        events: [
          simulationKernelEvent(
            "resource_flow_plan",
            `planned capacity ${capacity} and demand ${demand}`,
            state.tickIndex
          )
        ],
        metrics: [
          simulationKernelMetric("resource_flow_capacity", capacity, state.tickIndex),
          simulationKernelMetric("resource_flow_demand", demand, state.tickIndex)
        ],
        state: {
          ...state,
          data: {
            ...state.data,
            capacity,
            demand
          }
        }
      };
    },
    kind: "resource_flow_planning"
  };
}

export function simulationResourceFlowProductionRule(): SimulationKernelRule<SimulationResourceFlowState> {
  return {
    apply: (state) => {
      const produced = state.data.capacity;
      const inventory = state.data.inventory + produced;
      const totalProduced = state.data.totalProduced + produced;
      return {
        events: [
          simulationKernelEvent("resource_flow_production", `produced ${produced} units`, state.tickIndex)
        ],
        metrics: [
          simulationKernelMetric("resource_flow_produced", produced, state.tickIndex),
          simulationKernelMetric("resource_flow_inventory_after_production", inventory, state.tickIndex),
          simulationKernelMetric("resource_flow_total_produced", totalProduced, state.tickIndex)
        ],
        state: {
          ...state,
          data: {
            ...state.data,
            inventory,
            totalProduced
          }
        }
      };
    },
    kind: "resource_flow_production"
  };
}

export function simulationResourceFlowDemandRule(): SimulationKernelRule<SimulationResourceFlowState> {
  return {
    apply: (state) => {
      const served = Math.min(state.data.inventory, state.data.demand);
      const unmetDemand = state.data.demand - served;
      const inventory = state.data.inventory - served;
      const totalServed = state.data.totalServed + served;
      const totalUnmetDemand = state.data.totalUnmetDemand + unmetDemand;
      return {
        events: [
          simulationKernelEvent("resource_flow_demand", `served ${served} demand units`, state.tickIndex),
          ...(
            unmetDemand > 0
              ? [simulationKernelEvent("resource_flow_shortage", `${unmetDemand} demand units unmet`, state.tickIndex)]
              : []
          )
        ],
        metrics: [
          simulationKernelMetric("resource_flow_served_demand", served, state.tickIndex),
          simulationKernelMetric("resource_flow_unmet_demand", unmetDemand, state.tickIndex),
          simulationKernelMetric("resource_flow_inventory_after_demand", inventory, state.tickIndex),
          simulationKernelMetric("resource_flow_total_served", totalServed, state.tickIndex),
          simulationKernelMetric("resource_flow_total_unmet_demand", totalUnmetDemand, state.tickIndex)
        ],
        state: {
          ...state,
          data: {
            ...state.data,
            inventory,
            totalServed,
            totalUnmetDemand
          }
        }
      };
    },
    kind: "resource_flow_demand"
  };
}

export function runSimulationResourceFlow(
  scenario: SimulationResourceFlowScenario,
  options: SimulationResourceFlowRunOptions
): SimulationResourceFlowRun {
  return runSimulationKernel(
    createSimulationKernelState(createSimulationResourceFlowState(scenario)),
    simulationResourceFlowRules(),
    normalizeTickCount(options.tickCount)
  );
}

export function runSimulationResourceFlowPortfolio(
  scenario: SimulationResourceFlowPortfolioScenario,
  options: SimulationResourceFlowRunOptions
): SimulationResourceFlowPortfolioRun {
  const tickCount = normalizeTickCount(options.tickCount);
  const resources = scenario.resources.map((resource) => {
    const run = runSimulationResourceFlow(resource, { tickCount });
    const totalDemand = run.finalState.data.totalServed + run.finalState.data.totalUnmetDemand;
    return {
      finalInventory: run.finalState.data.inventory,
      id: resource.id,
      label: resource.label,
      run,
      shortageRate: totalDemand === 0 ? 0 : run.finalState.data.totalUnmetDemand / totalDemand,
      totalProduced: run.finalState.data.totalProduced,
      totalServed: run.finalState.data.totalServed,
      totalUnmetDemand: run.finalState.data.totalUnmetDemand
    };
  });
  return {
    resources,
    summary: summarizeResourceFlowPortfolio(resources),
    tickCount
  };
}

export function compareSimulationResourceFlowPortfolios(
  baselineScenario: SimulationResourceFlowPortfolioScenario,
  candidateScenario: SimulationResourceFlowPortfolioScenario,
  options: SimulationResourceFlowRunOptions
): SimulationResourceFlowPortfolioComparison {
  const baseline = runSimulationResourceFlowPortfolio(baselineScenario, options);
  const candidate = runSimulationResourceFlowPortfolio(candidateScenario, options);
  const baselineById = new Map(baseline.resources.map((resource) => [resource.id, resource]));
  const resourceDeltas = candidate.resources.map((resource) => {
    const before = baselineById.get(resource.id);
    return {
      finalInventoryDelta: resource.finalInventory - (before?.finalInventory ?? 0),
      id: resource.id,
      shortageRateDelta: resource.shortageRate - (before?.shortageRate ?? 0),
      totalProducedDelta: resource.totalProduced - (before?.totalProduced ?? 0),
      totalServedDelta: resource.totalServed - (before?.totalServed ?? 0),
      totalUnmetDemandDelta: resource.totalUnmetDemand - (before?.totalUnmetDemand ?? 0)
    };
  });
  return {
    baseline,
    candidate,
    improvedResourceIds: resourceDeltas
      .filter((delta) => delta.totalUnmetDemandDelta < 0)
      .map((delta) => delta.id),
    resourceDeltas,
    summaryDelta: {
      totalInventoryDelta: candidate.summary.totalInventory - baseline.summary.totalInventory,
      totalProducedDelta: candidate.summary.totalProduced - baseline.summary.totalProduced,
      totalServedDelta: candidate.summary.totalServed - baseline.summary.totalServed,
      totalUnmetDemandDelta: candidate.summary.totalUnmetDemand - baseline.summary.totalUnmetDemand
    },
    tickCount: candidate.tickCount,
    worsenedResourceIds: resourceDeltas
      .filter((delta) => delta.totalUnmetDemandDelta > 0)
      .map((delta) => delta.id)
  };
}

export function rankSimulationResourceFlowPortfolioCandidates(
  baselineScenario: SimulationResourceFlowPortfolioScenario,
  candidates: SimulationResourceFlowPortfolioCandidate[],
  options: SimulationResourceFlowRunOptions
): SimulationResourceFlowPortfolioCandidateScore[] {
  return candidates
    .map((candidate) => {
      const comparison = compareSimulationResourceFlowPortfolios(
        baselineScenario,
        candidate.scenario,
        options
      );
      return {
        comparison,
        id: candidate.id,
        label: candidate.label,
        totalInventoryDelta: comparison.summaryDelta.totalInventoryDelta,
        totalServedIncrease: comparison.summaryDelta.totalServedDelta,
        totalUnmetDemandReduction: -comparison.summaryDelta.totalUnmetDemandDelta
      };
    })
    .sort(
      (left, right) =>
        right.totalUnmetDemandReduction - left.totalUnmetDemandReduction
        || right.totalServedIncrease - left.totalServedIncrease
        || left.id.localeCompare(right.id)
    );
}

export function applySimulationResourceFlowIntervention(
  scenario: SimulationResourceFlowPortfolioScenario,
  intervention: SimulationResourceFlowResourceIntervention
): SimulationResourceFlowPortfolioScenario {
  return {
    resources: scenario.resources.map((resource) =>
      resource.id === intervention.resourceId
        ? {
          ...resource,
          capacity: resource.capacity + (intervention.capacityDelta ?? 0),
          demand: resource.demand + (intervention.demandDelta ?? 0),
          initialInventory: resource.initialInventory + (intervention.inventoryDelta ?? 0)
        }
        : resource
    )
  };
}

export function rankSimulationResourceFlowPortfolioInterventions(
  baselineScenario: SimulationResourceFlowPortfolioScenario,
  interventions: SimulationResourceFlowResourceIntervention[],
  options: SimulationResourceFlowRunOptions
): SimulationResourceFlowPortfolioCandidateScore[] {
  return rankSimulationResourceFlowPortfolioCandidates(
    baselineScenario,
    interventions.map((intervention) => ({
      id: intervention.id,
      label: intervention.label,
      scenario: applySimulationResourceFlowIntervention(baselineScenario, intervention)
    })),
    options
  );
}

function summarizeResourceFlowPortfolio(
  resources: SimulationResourceFlowResourceRun[]
): SimulationResourceFlowPortfolioSummary {
  return {
    bottleneckResourceIds: resources
      .filter((resource) => resource.totalUnmetDemand > 0)
      .sort((left, right) => right.totalUnmetDemand - left.totalUnmetDemand || left.id.localeCompare(right.id))
      .map((resource) => resource.id),
    resourceCount: resources.length,
    totalInventory: sum(resources, (resource) => resource.finalInventory),
    totalProduced: sum(resources, (resource) => resource.totalProduced),
    totalServed: sum(resources, (resource) => resource.totalServed),
    totalUnmetDemand: sum(resources, (resource) => resource.totalUnmetDemand)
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

function normalizeTickCount(value: number): number {
  return Number.isFinite(value) ? Math.max(0, Math.floor(value)) : 0;
}

function sum<TItem>(items: TItem[], select: (item: TItem) => number): number {
  return items.reduce((total, item) => total + select(item), 0);
}
