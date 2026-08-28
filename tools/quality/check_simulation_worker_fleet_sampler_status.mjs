import path from "node:path";
import process from "node:process";
import { fileURLToPath, pathToFileURL } from "node:url";
import {
  platformDatabaseUrl,
  PostgresPlatformPersistenceService
} from "../../apps/api/src/core/persistence/postgres/platform_persistence_postgres.ts";
import { createPostgresSimulationWorkerFleetSamplerCoordinator } from "../../apps/api/src/platform/simulation/postgres_simulation_worker_fleet_sampler_coordinator.ts";
import { simulationWorkerFleetSamplerHealth } from "../../apps/api/src/platform/simulation/simulation_worker_fleet_sampler_health.ts";
import { loadPlatformDotEnv } from "../lib/platform_authenticated_api.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");

export function publicFleetSamplerStatus(health) {
  const state = health.state;
  return {
    status: health.status,
    reason: health.reason,
    intervalMs: health.intervalMs,
    ...(health.ageMs !== undefined ? { ageMs: health.ageMs } : {}),
    ...(state ? {
      state: {
        schemaVersion: state.schemaVersion,
        ownerId: state.ownerId,
        ...(state.consecutiveFailures !== undefined ? { consecutiveFailures: state.consecutiveFailures } : {}),
        inProgress: state.inProgress,
        leaseAcquiredAt: state.leaseAcquiredAt,
        leaseExpiresAt: state.leaseExpiresAt,
        ...(state.lastCompletedAt ? { lastCompletedAt: state.lastCompletedAt } : {}),
        ...(state.lastError ? { lastError: state.lastError } : {}),
        ...(state.lastFailedProjectCount !== undefined ? { lastFailedProjectCount: state.lastFailedProjectCount } : {}),
        ...(state.lastSampledProjectCount !== undefined ? { lastSampledProjectCount: state.lastSampledProjectCount } : {}),
        ...(state.nextEligibleAt ? { nextEligibleAt: state.nextEligibleAt } : {}),
        updatedAt: state.updatedAt
      }
    } : {})
  };
}

async function main() {
  await loadPlatformDotEnv(path.join(root, ".env"));
  const connectionString = platformDatabaseUrl();
  if (!connectionString) throw new Error("FOUNDRY_DATABASE_URL or DATABASE_URL is required");
  const fallbackIntervalMs = Number(process.argv.find((value) => value.startsWith("--interval-ms="))?.split("=")[1] ?? "60000");
  const persistence = new PostgresPlatformPersistenceService(root, connectionString);
  await persistence.ready();
  const pool = persistence.postgresPoolForInternalAdapters();
  try {
    const coordinator = createPostgresSimulationWorkerFleetSamplerCoordinator({
      pool,
      ready: () => persistence.ready(),
      schedulerKey: "worker_fleet_telemetry_sampler"
    });
    const health = simulationWorkerFleetSamplerHealth({
      intervalMs: fallbackIntervalMs,
      now: new Date().toISOString(),
      state: await coordinator.read()
    });
    const result = publicFleetSamplerStatus(health);
    process.stdout.write(`${JSON.stringify({ ok: result.status !== "critical", kind: "simulation_worker_fleet_sampler_status", ...result }, null, 2)}\n`);
    if (result.status === "critical") process.exitCode = 1;
  } finally {
    await pool.end();
  }
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  main().catch((error) => {
    process.stderr.write(`${error instanceof Error ? error.stack : String(error)}\n`);
    process.exitCode = 1;
  });
}
