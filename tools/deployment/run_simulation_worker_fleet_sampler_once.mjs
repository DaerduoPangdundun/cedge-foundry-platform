import os from "node:os";
import path from "node:path";
import process from "node:process";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createHttpSimulationWorkerFleetSamplerCoordinator } from "../../apps/api/src/platform/simulation/http_simulation_worker_fleet_sampler_coordinator.ts";
import { runSimulationWorkerFleetSamplerOnce } from "../../apps/api/src/platform/simulation/simulation_worker_fleet_sampler.ts";
import { createPrometheusSimulationWorkerFleetMetricsSink } from "../../apps/api/src/platform/simulation/simulation_worker_fleet_metrics_sink.ts";
import {
  loadPlatformDotEnv
} from "../lib/platform_authenticated_api.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");

export function parseFleetSamplerArgs(argv) {
  const values = new Map();
  for (const argument of argv) {
    const [key, ...rest] = argument.replace(/^--/, "").split("=");
    values.set(key, rest.join("="));
  }
  const projectIds = (values.get("projects") ?? "").split(",").map((value) => value.trim()).filter(Boolean);
  if (!projectIds.length) throw new Error("--projects=<project-a,project-b> is required");
  const coordinationProjectId = values.get("coordination-project")?.trim();
  if (!coordinationProjectId) throw new Error("--coordination-project=<project-id> is required");
  if (!projectIds.includes(coordinationProjectId)) throw new Error("--coordination-project must be included in --projects");
  const metricsEndpoint = values.get("metrics-endpoint")?.trim();
  const metricsAllowedOrigins = (values.get("metrics-allowed-origins") ?? "").split(",").map((value) => value.trim()).filter(Boolean);
  if (metricsEndpoint && !metricsAllowedOrigins.length) {
    throw new Error("--metrics-allowed-origins is required with --metrics-endpoint");
  }
  return {
    api: (values.get("api") ?? "http://127.0.0.1:8790").replace(/\/+$/, ""),
    coordinationProjectId,
    intervalMs: positiveInteger(values.get("interval-ms") ?? "60000", "interval-ms"),
    leaseMs: positiveInteger(values.get("lease-ms") ?? "120000", "lease-ms"),
    ownerId: values.get("owner")?.trim() || `${os.hostname()}:${process.pid}`,
    projectIds,
    ...(metricsEndpoint ? { metricsEndpoint, metricsAllowedOrigins } : {})
  };
}

async function main() {
  await loadPlatformDotEnv(path.join(root, ".env"));
  const args = parseFleetSamplerArgs(process.argv.slice(2));
  const context = await createFleetSamplerRunContext(args);
  try {
    const outcome = await context.run(new Date().toISOString());
    process.stdout.write(`${JSON.stringify({ ok: true, kind: "simulation_worker_fleet_sampler_once", outcome }, null, 2)}\n`);
  } finally {
    await context.close();
  }
}

export async function createFleetSamplerRunContext(args) {
  const apiKey = process.env.PLATFORM_SIMULATION_FLEET_SAMPLER_API_KEY?.trim();
  if (!apiKey) throw new Error("PLATFORM_SIMULATION_FLEET_SAMPLER_API_KEY is required");
  const coordinator = createHttpSimulationWorkerFleetSamplerCoordinator({
    apiBase: args.api,
    apiKey,
    projectId: args.coordinationProjectId
  });
  const sink = args.metricsEndpoint ? createPrometheusSimulationWorkerFleetMetricsSink({
    endpoint: args.metricsEndpoint,
    allowedOrigins: args.metricsAllowedOrigins,
    ...(process.env.PLATFORM_SIMULATION_FLEET_METRICS_BEARER_TOKEN
      ? { bearerToken: process.env.PLATFORM_SIMULATION_FLEET_METRICS_BEARER_TOKEN }
      : {})
  }) : undefined;
  return {
    coordinator,
    async run(now) {
      return runSimulationWorkerFleetSamplerOnce({
      coordinator,
      intervalMs: args.intervalMs,
      leaseMs: args.leaseMs,
      listProjectIds: async () => args.projectIds,
      now,
      ownerId: args.ownerId,
      ...(sink ? { sink } : {}),
      telemetry: {
        async record(input) {
          const projectId = input.scope?.projectId;
          if (!projectId) throw new Error("fleet sampler projectId is required");
          const response = await fetch(
            `${args.api}/api/simulation-workers/telemetry/observations?${new URLSearchParams({ projectId })}`,
            {
              method: "POST",
              headers: {
                accept: "application/json",
                authorization: `Bearer ${apiKey}`,
                "content-type": "application/json",
                "idempotency-key": input.idempotencyKey,
                "x-requested-with": "XMLHttpRequest"
              },
              body: "{}",
              redirect: "error",
              signal: AbortSignal.timeout(15_000)
            }
          );
          const body = await response.json();
          if (!response.ok) throw new Error(`fleet observation HTTP ${response.status}: ${JSON.stringify(body)}`);
          return body;
        }
      }
      });
    },
    close: async () => undefined
  };
}

function positiveInteger(value, name) {
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed <= 0) throw new Error(`--${name} must be a positive integer`);
  return parsed;
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  main().catch((error) => {
    process.stderr.write(`${error instanceof Error ? error.stack : String(error)}\n`);
    process.exitCode = 1;
  });
}
