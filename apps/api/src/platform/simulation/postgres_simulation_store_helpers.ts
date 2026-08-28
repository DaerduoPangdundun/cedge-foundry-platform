import type { SimulationProjectScope } from "#shared/simulation";
import type { SimulationLedgerCounts } from "./simulation_store.js";

export function scopedProjectWhere(scope: SimulationProjectScope, params: unknown[]): string[] {
  const where = ["organization_id = $1", "space_id = $2"];
  appendProjectFilters(where, params, scope);
  return where;
}

export function appendProjectFilters(where: string[], params: unknown[], scope: SimulationProjectScope): void {
  if (scope.projectId) {
    params.push(scope.projectId);
    where.push(`project_id = $${params.length}`);
  }
  if (scope.resourceId) {
    params.push(scope.resourceId);
    where.push(`resource_id = $${params.length}`);
  }
  if (scope.resourceType) {
    params.push(scope.resourceType);
    where.push(`resource_type = $${params.length}`);
  }
}

export function appendTickFilters(
  where: string[],
  params: unknown[],
  query: { fromTick?: number; toTick?: number }
): void {
  if (query.fromTick !== undefined) {
    params.push(query.fromTick);
    where.push(`tick_index >= $${params.length}`);
  }
  if (query.toTick !== undefined) {
    params.push(query.toTick);
    where.push(`tick_index <= $${params.length}`);
  }
}

export function emptyLedgerCounts(): SimulationLedgerCounts {
  return {
    ticks: 0,
    intents: 0,
    events: 0,
    metrics: 0,
    states: 0
  };
}

export function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}
