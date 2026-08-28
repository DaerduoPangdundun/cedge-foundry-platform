import {
  SIMULATION_WORKER_CLAIM_ROUTE,
  SIMULATION_WORKER_OWNER_HEADER,
  SIMULATION_WORKER_REGISTRATIONS_ROUTE,
  SIMULATION_WORKER_TOKEN_HEADER,
  isSimulationWorkerCallbackResponse,
  isSimulationWorkerClaimResponse,
  type SimulationWorkerHeartbeatResponse,
  type SimulationWorkerRegistrationResponse
} from "#shared/simulation";
import type { PlatformAuthSessionResponse } from "#shared/identity";
import {
  simulationWorkerHeartbeatBody,
  simulationWorkerRegistrationBody,
  SimulationWorkerProcessClientError,
  type SimulationWorkerProcessClient
} from "./simulation_worker_process_contract.js";

const EXECUTE_PERMISSION = "simulation.worker-runtime.execute";

export function createHttpSimulationWorkerProcessClient(input: {
  apiBase: string;
  apiKey: string;
  projectId: string;
  requestTimeoutMs?: number;
}): SimulationWorkerProcessClient {
  const requestTimeoutMs = input.requestTimeoutMs ?? 15_000;
  const scope = new URLSearchParams({ projectId: input.projectId }).toString();
  const request = async (path: string, init: RequestInit = {}): Promise<unknown> => {
    const response = await fetch(`${input.apiBase}${path}`, {
      ...init,
      headers: {
        accept: "application/json",
        authorization: `Bearer ${input.apiKey}`,
        "content-type": "application/json",
        "x-requested-with": "XMLHttpRequest",
        ...init.headers
      },
      redirect: "error",
      signal: AbortSignal.timeout(requestTimeoutMs)
    });
    const body = await response.json().catch(() => ({ error: "non-JSON response" })) as Record<string, unknown>;
    if (!response.ok) throw simulationWorkerProcessHttpFailure(response.status, body);
    return body;
  };
  return {
    async verifyMachineIdentity() {
      const session = await request("/api/auth/session") as PlatformAuthSessionResponse;
      return verifySimulationWorkerMachineIdentity(session);
    },
    async register(registration) {
      const body = await request(`${SIMULATION_WORKER_REGISTRATIONS_ROUTE}?${scope}`, {
        method: "POST",
        body: JSON.stringify(simulationWorkerRegistrationBody(registration))
      }) as SimulationWorkerRegistrationResponse;
      if (body.kind !== "simulation_worker_registration" || !body.registration?.lease?.leaseId) {
        throw new Error("simulation worker registration response is invalid");
      }
      return body;
    },
    async heartbeat(heartbeat) {
      const body = await request(`/api/simulation-workers/${encodeURIComponent(heartbeat.workerId)}/heartbeat?${scope}`, {
        method: "POST",
        body: JSON.stringify(simulationWorkerHeartbeatBody(heartbeat))
      }) as SimulationWorkerHeartbeatResponse;
      if (body.kind !== "simulation_worker_heartbeat") throw new Error("simulation worker heartbeat response is invalid");
      return body;
    },
    async claim(claim) {
      const body = await request(`${SIMULATION_WORKER_CLAIM_ROUTE}?${scope}`, {
        method: "POST",
        body: JSON.stringify(claim)
      });
      if (!isSimulationWorkerClaimResponse(body)) throw new Error("simulation worker claim response is invalid");
      return body;
    },
    async callback(callback) {
      const { runId, jobId, tickIndex } = callback.envelope;
      const body = await request(`/api/simulation-runs/${encodeURIComponent(runId)}/worker-jobs/${encodeURIComponent(jobId)}/ticks/${tickIndex}/result?${scope}`, {
        method: "POST",
        headers: {
          [SIMULATION_WORKER_OWNER_HEADER]: callback.workerId,
          [SIMULATION_WORKER_TOKEN_HEADER]: callback.leaseToken
        },
        body: JSON.stringify(callback.envelope)
      });
      if (!isSimulationWorkerCallbackResponse(body)) throw new Error("simulation worker callback response is invalid");
    }
  };
}

export function verifySimulationWorkerMachineIdentity(
  session: PlatformAuthSessionResponse
): { principalId: string } {
  const principal = session.authenticated ? session.principal : undefined;
  if (!principal || principal.source !== "api_key") {
    throw new Error("simulation worker requires an API-key authenticated machine identity");
  }
  if (!principal.id?.trim()) throw new Error("simulation worker API-key identity has no principal id");
  const actual = [...new Set((principal.permissions ?? []).map((permission) => permission.trim()).filter(Boolean))].sort();
  const expected = [EXECUTE_PERMISSION];
  if (actual.length !== expected.length || actual.some((permission, index) => permission !== expected[index])) {
    throw new Error(`simulation worker service identity permissions must be exactly ${expected.join(", ")}`);
  }
  return { principalId: principal.id.trim() };
}

export function simulationWorkerProcessHttpFailure(
  status: number,
  body: Record<string, unknown>
): SimulationWorkerProcessClientError {
  const detail = typeof body.error === "string" ? body.error : JSON.stringify(body);
  const message = `simulation worker API ${status}: ${detail}`;
  if (status === 400) {
    return new SimulationWorkerProcessClientError(message, "configuration", status);
  }
  if (status === 401 || status === 403) {
    return new SimulationWorkerProcessClientError(message, "authorization", status);
  }
  if (status === 409 && /registration (?:lease does not match|changed concurrently)|registered to a different principal/u.test(detail)) {
    return new SimulationWorkerProcessClientError(message, "identity_conflict", status);
  }
  return new SimulationWorkerProcessClientError(message, "retryable", status);
}
