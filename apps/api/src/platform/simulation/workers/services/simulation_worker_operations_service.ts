import type {
  SimulationProjectScope,
  SimulationWorkerOperationsResponse
} from "#shared/simulation";
import { SimulationServiceError } from "../../contracts/simulation_errors.js";
import type { SimulationWorkerOperationsStore } from "../../stores/simulation_worker_store.js";

const DEFAULT_PAGE_LIMIT = 50;
const MAX_PAGE_LIMIT = 200;

export interface SimulationWorkerOperationsService {
  operations(input: {
    afterWorkerId?: string;
    limit?: number;
    scope?: SimulationProjectScope;
  }): Promise<SimulationWorkerOperationsResponse>;
}

export function createSimulationWorkerOperationsService(options: {
  now?: () => string;
  operations: SimulationWorkerOperationsStore;
}): SimulationWorkerOperationsService {
  const now = options.now ?? (() => new Date().toISOString());
  return {
    async operations(input) {
      const generatedAt = now();
      const limit = boundedLimit(input.limit);
      const snapshot = await options.operations.snapshot({
        ...(optionalText(input.afterWorkerId) ? { afterWorkerId: optionalText(input.afterWorkerId) } : {}),
        limit,
        now: generatedAt
      }, input.scope);
      return {
        ok: true,
        kind: "simulation_worker_operations",
        generatedAt,
        ...snapshot
      };
    }
  };
}

function boundedLimit(value: number | undefined): number {
  if (value === undefined) return DEFAULT_PAGE_LIMIT;
  if (!Number.isInteger(value) || value < 1 || value > MAX_PAGE_LIMIT) {
    throw new SimulationServiceError(`simulation worker operations limit must be between 1 and ${MAX_PAGE_LIMIT}`, 400);
  }
  return value;
}

function optionalText(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}
