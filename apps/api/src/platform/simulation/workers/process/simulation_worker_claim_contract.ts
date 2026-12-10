import {
  SIMULATION_WORKER_PROFILE_CAPABILITY_SCHEMA_VERSION,
  simulationWorkerProfileCapabilityKey,
  type SimulationWorkerClaimRequest,
  type SimulationWorkerProfileCapability
} from "#shared/simulation";
import type { SimulationWorkerJobClaimQuery } from "../../stores/simulation_worker_store.js";
import { SimulationServiceError } from "../../contracts/simulation_errors.js";

export type SimulationWorkerClaimRequestBody = Partial<SimulationWorkerClaimRequest>;

export interface NormalizeSimulationWorkerClaimRequestInput {
  body?: SimulationWorkerClaimRequestBody;
  defaultLeaseMs?: number;
  fallbackWorkerId?: string;
  maxLeaseMs?: number;
  minLeaseMs?: number;
}

export interface NormalizedSimulationWorkerClaimRequest {
  capabilities: SimulationWorkerProfileCapability[];
  leaseMs: number;
  query: SimulationWorkerJobClaimQuery;
  registrationLeaseId: string;
  workerId: string;
}

const DEFAULT_LEASE_MS = 30_000;
const MAX_LEASE_MS = 300_000;
const MIN_LEASE_MS = 1_000;

export function normalizeSimulationWorkerClaimRequest(
  input: NormalizeSimulationWorkerClaimRequestInput
): NormalizedSimulationWorkerClaimRequest {
  const body: SimulationWorkerClaimRequestBody = input.body ?? {};
  const workerId = optionalText(body.workerId) ?? optionalText(input.fallbackWorkerId);
  if (!workerId) {
    throw new SimulationServiceError("simulation worker claim workerId is required", 400);
  }
  const capabilities = normalizeSimulationWorkerProfileCapabilities(body.capabilities);
  const registrationLeaseId = optionalText(body.registrationLeaseId);
  if (!registrationLeaseId) {
    throw new SimulationServiceError("simulation worker claim registrationLeaseId is required", 400);
  }
  return {
    capabilities,
    leaseMs: boundedLeaseMs(body.leaseMs, {
      defaultLeaseMs: input.defaultLeaseMs ?? DEFAULT_LEASE_MS,
      maxLeaseMs: input.maxLeaseMs ?? MAX_LEASE_MS,
      minLeaseMs: input.minLeaseMs ?? MIN_LEASE_MS
    }),
    query: {
      ...(optionalText(body.runId) ? { runId: optionalText(body.runId) } : {}),
      ...(optionalText(body.scenarioId) ? { scenarioId: optionalText(body.scenarioId) } : {}),
      ...(body.tickIndex === undefined ? {} : { tickIndex: positiveInteger(body.tickIndex, "tickIndex") }),
      ...(capabilities.length > 0
        ? { capabilityKeys: capabilities.map(simulationWorkerProfileCapabilityKey) }
        : {})
    },
    registrationLeaseId,
    workerId
  };
}

export function normalizeSimulationWorkerProfileCapabilities(
  value: SimulationWorkerClaimRequest["capabilities"]
): SimulationWorkerProfileCapability[] {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length === 0) {
    throw new SimulationServiceError("simulation worker claim capabilities must be a non-empty array", 400);
  }
  const byKey = new Map<string, SimulationWorkerProfileCapability>();
  for (const candidate of value) {
    if (!candidate || typeof candidate !== "object" || Array.isArray(candidate)) {
      throw new SimulationServiceError("simulation worker claim capability must be an object", 400);
    }
    if (candidate.schemaVersion !== SIMULATION_WORKER_PROFILE_CAPABILITY_SCHEMA_VERSION) {
      throw new SimulationServiceError("simulation worker claim capability schemaVersion is unsupported", 400);
    }
    const capability: SimulationWorkerProfileCapability = {
      schemaVersion: SIMULATION_WORKER_PROFILE_CAPABILITY_SCHEMA_VERSION,
      profileId: requiredText(candidate.profileId, "profileId"),
      profileVersion: requiredText(candidate.profileVersion, "profileVersion"),
      manifestDigest: requiredText(candidate.manifestDigest, "manifestDigest"),
      executionInputSchemaVersion: requiredText(
        candidate.executionInputSchemaVersion,
        "executionInputSchemaVersion"
      ),
      exchangeInputSchemaVersion: requiredText(
        candidate.exchangeInputSchemaVersion,
        "exchangeInputSchemaVersion"
      ),
      projectionSchemaVersion: requiredText(candidate.projectionSchemaVersion, "projectionSchemaVersion"),
      rulePack: {
        id: requiredText(candidate.rulePack?.id, "rulePack.id"),
        version: requiredText(candidate.rulePack?.version, "rulePack.version")
      }
    };
    byKey.set(simulationWorkerProfileCapabilityKey(capability), capability);
  }
  return [...byKey.entries()].sort(([left], [right]) => left.localeCompare(right)).map(([, capability]) => capability);
}

function boundedLeaseMs(
  value: number | undefined,
  limits: { defaultLeaseMs: number; maxLeaseMs: number; minLeaseMs: number }
): number {
  if (value === undefined) return limits.defaultLeaseMs;
  if (!Number.isInteger(value) || value <= 0) {
    throw new SimulationServiceError("simulation worker claim leaseMs must be a positive integer", 400);
  }
  return Math.min(limits.maxLeaseMs, Math.max(limits.minLeaseMs, value));
}

function positiveInteger(value: number | string, field: string): number {
  const parsed = typeof value === "number" ? value : Number(value);
  if (!Number.isInteger(parsed) || parsed <= 0) {
    throw new SimulationServiceError(`simulation worker claim ${field} must be a positive integer`, 400);
  }
  return parsed;
}

function optionalText(value: string | undefined): string | undefined {
  return value?.trim() || undefined;
}

function requiredText(value: unknown, field: string): string {
  if (typeof value !== "string" || !value.trim()) {
    throw new SimulationServiceError(`simulation worker claim capability ${field} is required`, 400);
  }
  return value.trim();
}
