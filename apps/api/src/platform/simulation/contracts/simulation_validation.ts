import { SimulationServiceError } from "./simulation_errors.js";
import { nowIso } from "../runtime/simulation_runtime_helpers.js";

export function cleanId(value: unknown, field: string): string | undefined {
  if (value === undefined || value === null || value === "") return undefined;
  if (typeof value !== "string" || !/^[A-Za-z0-9_.:-]+$/.test(value)) {
    throw new SimulationServiceError(`${field} must contain only letters, numbers, underscores, dots, colons, or dashes`, 400);
  }
  return value;
}

export function requiredString(value: unknown, field: string): string {
  if (typeof value !== "string" || !value.trim()) {
    throw new SimulationServiceError(`${field} is required`, 400);
  }
  return value.trim();
}

export function optionalString(value: unknown, field: string): string | undefined {
  if (value === undefined || value === null || value === "") return undefined;
  if (typeof value !== "string") {
    throw new SimulationServiceError(`${field} must be a string`, 400);
  }
  return value.trim();
}

export function optionalNumber(value: unknown, field: string): number | undefined {
  if (value === undefined || value === null || value === "") return undefined;
  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw new SimulationServiceError(`${field} must be a finite number`, 400);
  }
  return value;
}

export function optionalPositiveInteger(value: unknown, field: string): number | undefined {
  const parsed = optionalNumber(value, field);
  if (parsed === undefined) return undefined;
  if (!Number.isInteger(parsed) || parsed <= 0) {
    throw new SimulationServiceError(`${field} must be a positive integer`, 400);
  }
  return parsed;
}

export function optionalRecord(value: unknown, field: string): Record<string, unknown> {
  if (value === undefined || value === null) return {};
  if (typeof value !== "object" || Array.isArray(value)) {
    throw new SimulationServiceError(`${field} must be an object`, 400);
  }
  return { ...(value as Record<string, unknown>) };
}

export function optionalStringList(value: unknown, field: string): string[] {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) {
    throw new SimulationServiceError(`${field} must be an array`, 400);
  }
  return Array.from(new Set(value.map((item, index) => requiredString(item, `${field}[${index}]`))));
}

export function metricDimensions(value: unknown): Record<string, string | number | boolean> {
  if (value === undefined || value === null) return {};
  if (typeof value !== "object" || Array.isArray(value)) {
    throw new SimulationServiceError("metric dimensions must be an object", 400);
  }
  const dimensions: Record<string, string | number | boolean> = {};
  for (const [key, raw] of Object.entries(value as Record<string, unknown>)) {
    if (typeof raw === "string" || typeof raw === "number" || typeof raw === "boolean") {
      dimensions[key] = raw;
    }
  }
  return dimensions;
}

export function parseTickTime(value: string | undefined): string {
  if (!value) return nowIso();
  const parsed = new Date(value);
  if (Number.isNaN(parsed.valueOf())) {
    throw new SimulationServiceError("simTime must be a valid ISO timestamp", 400);
  }
  return parsed.toISOString();
}
