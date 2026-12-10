import type { SimulationWorkerFleetObservation } from "#shared/simulation";
import { fleetMetricsResponse } from "../services/simulation_worker_metrics_service.js";
import {
  SIMULATION_WORKER_OPENMETRICS_CONTENT_TYPE,
  simulationWorkerFleetOpenMetrics
} from "./simulation_worker_fleet_openmetrics.js";

export interface SimulationWorkerFleetMetricsSink {
  publish(observation: SimulationWorkerFleetObservation): Promise<void>;
}

export function createPrometheusSimulationWorkerFleetMetricsSink(options: {
  allowedOrigins: string[];
  bearerToken?: string;
  endpoint: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}): SimulationWorkerFleetMetricsSink {
  const endpoint = governedEndpoint(options.endpoint, options.allowedOrigins);
  const fetchImpl = options.fetchImpl ?? fetch;
  const timeoutMs = options.timeoutMs ?? 5_000;
  if (!Number.isInteger(timeoutMs) || timeoutMs < 100 || timeoutMs > 30_000) {
    throw new Error("fleet metrics sink timeoutMs must be between 100 and 30000");
  }
  return {
    async publish(observation) {
      const response = await fetchImpl(endpoint, {
        method: "POST",
        body: prometheusFleetMetricsText(observation),
        headers: {
          "content-type": SIMULATION_WORKER_OPENMETRICS_CONTENT_TYPE,
          ...(options.bearerToken ? { authorization: `Bearer ${options.bearerToken}` } : {})
        },
        redirect: "error",
        signal: AbortSignal.timeout(timeoutMs)
      });
      if (!response.ok) throw new Error(`fleet metrics sink returned HTTP ${response.status}`);
    }
  };
}

export function prometheusFleetMetricsText(observation: SimulationWorkerFleetObservation): string {
  const projected = fleetMetricsResponse({
    ok: true,
    kind: "simulation_worker_operations",
    generatedAt: observation.observedAt,
    projectId: observation.projectId,
    items: [],
    page: { limit: 1, nextCursor: null },
    summary: observation.summary
  }, observation.policy.thresholds);
  return simulationWorkerFleetOpenMetrics({
    ...projected,
    policy: observation.policy,
    alerts: observation.alerts,
    summary: {
      warning: observation.alerts.filter((alert) => alert.severity === "warning").length,
      critical: observation.alerts.filter((alert) => alert.severity === "critical").length
    }
  });
}

function governedEndpoint(value: string, allowedOrigins: string[]): URL {
  const endpoint = new URL(value);
  const loopback = endpoint.hostname === "127.0.0.1" || endpoint.hostname === "localhost" || endpoint.hostname === "::1";
  if (endpoint.protocol !== "https:" && !(loopback && endpoint.protocol === "http:")) {
    throw new Error("fleet metrics sink requires HTTPS except for loopback development");
  }
  const origins = new Set(allowedOrigins.map((origin) => new URL(origin).origin));
  if (!origins.has(endpoint.origin)) throw new Error("fleet metrics sink origin is not allowlisted");
  if (endpoint.username || endpoint.password) throw new Error("fleet metrics sink credentials must not be embedded in the URL");
  return endpoint;
}
