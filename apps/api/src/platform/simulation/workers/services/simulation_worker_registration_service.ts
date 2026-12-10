import {
  SIMULATION_WORKER_HEARTBEAT_SCHEMA_VERSION,
  SIMULATION_WORKER_REGISTRATION_SCHEMA_VERSION,
  simulationWorkerProfileCapabilityKey,
  type SimulationProjectScope,
  type SimulationWorkerHeartbeatRequest,
  type SimulationWorkerHeartbeatResponse,
  type SimulationWorkerRegistrationRecord,
  type SimulationWorkerRegistrationRequest,
  type SimulationWorkerRegistrationResponse,
  type SimulationWorkerRegistrationsResponse
} from "#shared/simulation";
import { SimulationServiceError } from "../../contracts/simulation_errors.js";
import { normalizeSimulationWorkerProfileCapabilities } from "../process/simulation_worker_claim_contract.js";
import { generatedId } from "../../runtime/simulation_runtime_helpers.js";
import type { SimulationWorkerRegistrationStore } from "../../stores/simulation_worker_store.js";

const DEFAULT_HEARTBEAT_INTERVAL_SECONDS = 30;
const REGISTRATION_LEASE_SECONDS = 90;
const DEFAULT_PAGE_LIMIT = 50;
const MAX_PAGE_LIMIT = 200;

export interface SimulationWorkerRegistrationServiceOptions {
  registrations: SimulationWorkerRegistrationStore;
  now?: () => string;
  leaseId?: () => string;
}

export interface SimulationWorkerRegistrationService {
  register(input: {
    actor?: string;
    request: SimulationWorkerRegistrationRequest;
    scope?: SimulationProjectScope;
  }): Promise<SimulationWorkerRegistrationResponse>;
  heartbeat(input: {
    actor?: string;
    request: SimulationWorkerHeartbeatRequest;
    scope?: SimulationProjectScope;
    workerId: string;
  }): Promise<SimulationWorkerHeartbeatResponse>;
  list(input: {
    afterWorkerId?: string;
    limit?: number;
    scope?: SimulationProjectScope;
  }): Promise<SimulationWorkerRegistrationsResponse>;
  requireClaimRegistration(input: {
    actor?: string;
    capabilityKeys: string[];
    leaseId?: string;
    scope?: SimulationProjectScope;
    workerId: string;
  }): Promise<SimulationWorkerRegistrationRecord>;
  requireExecutionPrincipal(input: {
    actor?: string;
    scope?: SimulationProjectScope;
    workerId: string;
  }): Promise<SimulationWorkerRegistrationRecord>;
}

export function createSimulationWorkerRegistrationService(
  options: SimulationWorkerRegistrationServiceOptions
): SimulationWorkerRegistrationService {
  const now = options.now ?? (() => new Date().toISOString());
  const leaseId = options.leaseId ?? (() => generatedId("simulation-worker-registration-lease"));
  return {
    async register(input) {
      const generatedAt = now();
      const actor = requiredText(input.actor, "authenticated principal");
      const projectId = requiredProjectId(input.scope);
      const request = normalizeRegistrationRequest(input.request);
      const current = await options.registrations.getRegistration(request.workerId, input.scope);
      if (current && current.principalId !== actor) {
        throw new SimulationServiceError("simulation worker is registered to a different principal", 403);
      }
      const capabilityKeys = request.capabilities.map(simulationWorkerProfileCapabilityKey);
      const registration: SimulationWorkerRegistrationRecord = {
        schemaVersion: SIMULATION_WORKER_REGISTRATION_SCHEMA_VERSION,
        workerId: request.workerId,
        workerVersion: request.workerVersion,
        principalId: actor,
        projectId,
        status: "ready",
        capabilities: request.capabilities,
        capabilityKeys,
        lease: {
          leaseId: leaseId(),
          expiresAt: plusSeconds(generatedAt, REGISTRATION_LEASE_SECONDS),
          heartbeatIntervalSeconds: DEFAULT_HEARTBEAT_INTERVAL_SECONDS
        },
        labels: request.labels,
        pool: {
          poolId: request.poolId,
          ownerPrincipalId: actor
        },
        maxConcurrency: request.maxConcurrency,
        registeredAt: current?.registeredAt ?? generatedAt,
        updatedAt: generatedAt,
        lastHeartbeatAt: generatedAt
      };
      return {
        ok: true,
        kind: "simulation_worker_registration",
        generatedAt,
        registration: await options.registrations.putRegistration(
          registration,
          current?.updatedAt,
          input.scope
        )
      };
    },

    async heartbeat(input) {
      const generatedAt = now();
      const actor = requiredText(input.actor, "authenticated principal");
      const workerId = requiredText(input.workerId, "workerId");
      const request = normalizeHeartbeatRequest(input.request);
      const current = await requiredRegistration(options.registrations, workerId, input.scope);
      assertRegistrationOwner(current, actor);
      if (current.lease.leaseId !== request.leaseId) {
        throw new SimulationServiceError("simulation worker registration lease does not match", 409);
      }
      if (current.lease.expiresAt <= generatedAt) {
        throw new SimulationServiceError("simulation worker registration lease has expired", 409);
      }
      assertSameKeys(current.capabilityKeys, request.capabilityKeys);
      const registration: SimulationWorkerRegistrationRecord = {
        ...current,
        status: request.status,
        lease: {
          ...current.lease,
          expiresAt: plusSeconds(generatedAt, REGISTRATION_LEASE_SECONDS)
        },
        lastHeartbeatAt: generatedAt,
        updatedAt: generatedAt
      };
      return {
        ok: true,
        accepted: true,
        kind: "simulation_worker_heartbeat",
        generatedAt,
        registration: await options.registrations.putRegistration(
          registration,
          current.updatedAt,
          input.scope
        )
      };
    },

    async list(input) {
      const generatedAt = now();
      const limit = boundedLimit(input.limit);
      const rows = await options.registrations.listRegistrationPage({
        ...(optionalText(input.afterWorkerId) ? { afterWorkerId: optionalText(input.afterWorkerId) } : {}),
        limit: limit + 1
      }, input.scope);
      const hasMore = rows.length > limit;
      const registrations = rows.slice(0, limit).map((record) => registrationAt(record, generatedAt));
      return {
        ok: true,
        kind: "simulation_worker_registrations",
        generatedAt,
        items: registrations,
        page: {
          limit,
          nextCursor: hasMore && registrations.length > 0
            ? { workerId: registrations[registrations.length - 1]!.workerId }
            : null
        },
        summary: await options.registrations.summarizeRegistrations(generatedAt, input.scope)
      };
    },

    async requireClaimRegistration(input) {
      if (!input.leaseId) {
        throw new SimulationServiceError("simulation worker claim requires registrationLeaseId", 409);
      }
      const generatedAt = now();
      const current = await requiredRegistration(options.registrations, input.workerId, input.scope);
      assertRegistrationOwner(current, requiredText(input.actor, "authenticated principal"));
      if (current.lease.leaseId !== input.leaseId) {
        throw new SimulationServiceError("simulation worker registration lease does not match", 409);
      }
      if (current.lease.expiresAt <= generatedAt) {
        throw new SimulationServiceError("simulation worker registration lease has expired", 409);
      }
      if (current.status !== "ready") {
        throw new SimulationServiceError(`simulation worker registration is ${current.status}`, 409);
      }
      if (input.capabilityKeys.length > 0) assertSameKeys(current.capabilityKeys, input.capabilityKeys);
      return current;
    },

    async requireExecutionPrincipal(input) {
      const generatedAt = now();
      const current = await requiredRegistration(options.registrations, input.workerId, input.scope);
      assertRegistrationOwner(current, requiredText(input.actor, "authenticated principal"));
      if (current.lease.expiresAt <= generatedAt) {
        throw new SimulationServiceError("simulation worker registration lease has expired", 409);
      }
      if (current.status !== "ready" && current.status !== "draining") {
        throw new SimulationServiceError(`simulation worker registration is ${current.status}`, 409);
      }
      return current;
    }
  };
}

function normalizeRegistrationRequest(
  request: SimulationWorkerRegistrationRequest
): Required<SimulationWorkerRegistrationRequest> {
  if (request?.schemaVersion !== SIMULATION_WORKER_REGISTRATION_SCHEMA_VERSION) {
    throw new SimulationServiceError("simulation worker registration schemaVersion is unsupported", 400);
  }
  const capabilities = normalizeSimulationWorkerProfileCapabilities(request.capabilities);
  if (capabilities.length === 0) {
    throw new SimulationServiceError("simulation worker registration capabilities are required", 400);
  }
  const labels: Record<string, string> = {};
  for (const [key, value] of Object.entries(request.labels ?? {})) {
    labels[boundedText(key, "label key", 64)] = boundedText(value, "label value", 200);
  }
  return {
    schemaVersion: SIMULATION_WORKER_REGISTRATION_SCHEMA_VERSION,
    workerId: boundedText(request.workerId, "workerId", 200),
    workerVersion: boundedText(request.workerVersion, "workerVersion", 100),
    capabilities,
    labels,
    maxConcurrency: boundedInteger(request.maxConcurrency ?? 1, "maxConcurrency", 1, 64),
    poolId: boundedText(request.poolId ?? "default", "poolId", 100)
  };
}

function normalizeHeartbeatRequest(request: SimulationWorkerHeartbeatRequest): SimulationWorkerHeartbeatRequest {
  if (request?.schemaVersion !== SIMULATION_WORKER_HEARTBEAT_SCHEMA_VERSION) {
    throw new SimulationServiceError("simulation worker heartbeat schemaVersion is unsupported", 400);
  }
  if (!("ready" === request.status || "draining" === request.status || "blocked" === request.status)) {
    throw new SimulationServiceError("simulation worker heartbeat status is invalid", 400);
  }
  const capabilityKeys = [...new Set((request.capabilityKeys ?? [])
    .map((key) => boundedText(key, "capabilityKey", 2_000)))].sort();
  if (capabilityKeys.length === 0) {
    throw new SimulationServiceError("simulation worker heartbeat capabilityKeys are required", 400);
  }
  return {
    schemaVersion: SIMULATION_WORKER_HEARTBEAT_SCHEMA_VERSION,
    leaseId: boundedText(request.leaseId, "leaseId", 300),
    status: request.status,
    capabilityKeys
  };
}

async function requiredRegistration(
  store: SimulationWorkerRegistrationStore,
  workerId: string,
  scope?: SimulationProjectScope
): Promise<SimulationWorkerRegistrationRecord> {
  const current = await store.getRegistration(workerId, scope);
  if (!current) throw new SimulationServiceError("simulation worker registration not found", 404);
  return current;
}

function assertRegistrationOwner(registration: SimulationWorkerRegistrationRecord, actor: string): void {
  if (registration.principalId !== actor) {
    throw new SimulationServiceError("simulation worker is registered to a different principal", 403);
  }
}

function assertSameKeys(expected: readonly string[], actual: readonly string[]): void {
  if ([...expected].sort().join("\0") !== [...actual].sort().join("\0")) {
    throw new SimulationServiceError("simulation worker capabilities diverge from its registration", 409);
  }
}

function registrationAt(
  registration: SimulationWorkerRegistrationRecord,
  now: string
): SimulationWorkerRegistrationRecord {
  return registration.lease.expiresAt <= now
    ? { ...registration, status: "expired" }
    : registration;
}

function requiredProjectId(scope?: SimulationProjectScope): string {
  return boundedText(scope?.projectId, "projectId", 300);
}

function boundedLimit(value: number | undefined): number {
  if (value === undefined) return DEFAULT_PAGE_LIMIT;
  return boundedInteger(value, "limit", 1, MAX_PAGE_LIMIT);
}

function boundedInteger(value: number, field: string, min: number, max: number): number {
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new SimulationServiceError(`simulation worker ${field} must be between ${min} and ${max}`, 400);
  }
  return value;
}

function boundedText(value: unknown, field: string, maxLength: number): string {
  const text = requiredText(value, field);
  if (text.length > maxLength) {
    throw new SimulationServiceError(`simulation worker ${field} exceeds ${maxLength} characters`, 400);
  }
  return text;
}

function requiredText(value: unknown, field: string): string {
  if (typeof value !== "string" || !value.trim()) {
    throw new SimulationServiceError(`simulation worker ${field} is required`, 400);
  }
  return value.trim();
}

function optionalText(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function plusSeconds(value: string, seconds: number): string {
  return new Date(new Date(value).valueOf() + seconds * 1_000).toISOString();
}
