import {
  SimulationCapacityProviderError,
  type SimulationCapacityApplyResult,
  type SimulationCapacityObservedState,
  type SimulationCapacityProviderAdapter
} from "./simulation_worker_fleet_capacity_provider.js";

const OBSERVATION_SCHEMA = "platform.simulation-capacity-provider-observation/v1";
const OPERATION_SCHEMA = "platform.simulation-capacity-provider-operation/v1";

export function createHttpSimulationCapacityProviderAdapter(options: {
  endpoint: string;
  apiToken: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}): SimulationCapacityProviderAdapter {
  const endpoint = providerEndpoint(options.endpoint);
  const token = required(options.apiToken, "capacity provider API token");
  const fetchImpl = options.fetchImpl ?? fetch;
  const timeoutMs = boundedInteger(options.timeoutMs, 1_000, 120_000, 15_000);
  async function request(path: string, init: RequestInit): Promise<Record<string, unknown>> {
    const timeout = AbortSignal.timeout(timeoutMs);
    const signal = init.signal ? AbortSignal.any([init.signal, timeout]) : timeout;
    let response: Response;
    try {
      response = await fetchImpl(new URL(path, endpoint), {
        ...init,
        signal,
        headers: {
          Accept: "application/json",
          Authorization: `Bearer ${token}`,
          ...init.headers
        }
      });
    } catch (error) {
      throw new SimulationCapacityProviderError(`capacity provider transport failed: ${message(error)}`, true);
    }
    const payload = await response.json().catch(() => ({})) as Record<string, unknown>;
    if (!response.ok) {
      const retryable = response.status === 408 || response.status === 409 || response.status === 425 || response.status === 429 || response.status >= 500;
      throw new SimulationCapacityProviderError(
        `capacity provider HTTP ${response.status}: ${typeof payload.error === "string" ? payload.error : response.statusText}`,
        retryable
      );
    }
    return payload;
  }
  return {
    name: `http:${endpoint.host}`,
    async observe({ projectId, signal }) {
      const payload = await request(`/v1/fleets/${encodeURIComponent(required(projectId, "projectId"))}/capacity`, {
        method: "GET",
        signal
      });
      if (payload.schemaVersion !== OBSERVATION_SCHEMA) throw new SimulationCapacityProviderError("capacity provider observation schema is not supported", false);
      return observedState(payload);
    },
    async applyDesiredCapacity(input): Promise<SimulationCapacityApplyResult> {
      const clientToken = required(input.clientToken, "capacity provider client token");
      const payload = await request(`/v1/fleets/${encodeURIComponent(required(input.projectId, "projectId"))}/capacity`, {
        method: "PUT",
        signal: input.signal,
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": clientToken,
          "If-Match": required(input.expectedRevision, "capacity provider expected revision")
        },
        body: JSON.stringify({
          schemaVersion: "platform.simulation-capacity-provider-command/v1",
          clientToken,
          expectedObservedSlots: slots(input.expectedObservedSlots, "expectedObservedSlots"),
          desiredSlots: slots(input.desiredSlots, "desiredSlots")
        })
      });
      if (payload.schemaVersion !== OPERATION_SCHEMA) throw new SimulationCapacityProviderError("capacity provider operation schema is not supported", false);
      return {
        operationId: required(payload.operationId, "capacity provider operationId"),
        acceptedAt: iso(payload.acceptedAt, "capacity provider acceptedAt"),
        ...(typeof payload.providerRequestId === "string" && payload.providerRequestId.trim()
          ? { providerRequestId: payload.providerRequestId.trim() }
          : {})
      };
    }
  };
}

function observedState(payload: Record<string, unknown>): SimulationCapacityObservedState {
  return {
    observedSlots: slots(payload.observedSlots, "capacity provider observedSlots"),
    observedAt: iso(payload.observedAt, "capacity provider observedAt"),
    revision: required(payload.revision, "capacity provider revision"),
    ...(payload.readySlots !== undefined ? { readySlots: slots(payload.readySlots, "capacity provider readySlots") } : {})
  };
}

function providerEndpoint(value: string): URL {
  const url = new URL(value);
  const privateHttpHost = ["127.0.0.1", "localhost", "::1", "simulation-capacity-provider"].includes(url.hostname);
  if (url.protocol !== "https:" && !(url.protocol === "http:" && privateHttpHost)) {
    throw new Error("capacity provider endpoint requires HTTPS outside loopback or its private Compose service name");
  }
  if (url.username || url.password || url.search || url.hash) throw new Error("capacity provider endpoint must not embed credentials, query, or fragment");
  return new URL(`${url.origin}${url.pathname.replace(/\/$/, "")}/`);
}

function required(value: unknown, label: string): string {
  if (typeof value !== "string" || !value.trim()) throw new SimulationCapacityProviderError(`${label} is required`, false);
  return value.trim();
}

function slots(value: unknown, label: string): number {
  if (!Number.isInteger(value) || Number(value) < 0 || Number(value) > 10_000) {
    throw new SimulationCapacityProviderError(`${label} must be an integer between 0 and 10000`, false);
  }
  return Number(value);
}

function iso(value: unknown, label: string): string {
  const text = required(value, label);
  if (!Number.isFinite(Date.parse(text))) throw new SimulationCapacityProviderError(`${label} must be an RFC 3339 timestamp`, false);
  return new Date(Date.parse(text)).toISOString();
}

function boundedInteger(value: number | undefined, min: number, max: number, fallback: number): number {
  if (value === undefined) return fallback;
  if (!Number.isInteger(value) || value < min || value > max) throw new Error(`value must be an integer between ${min} and ${max}`);
  return value;
}

function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
