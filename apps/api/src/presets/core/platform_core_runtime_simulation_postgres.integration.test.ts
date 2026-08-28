import assert from "node:assert/strict";
import { after, describe, it } from "node:test";
import type pg from "pg";
import type { PlatformRuntimeServices } from "../../core/runtime/platform_runtime_services.js";
import {
  createPlatformCoreRuntimeServicesAsync,
  PLATFORM_PERSISTENCE_MODE_ENV,
  PLATFORM_SIMULATION_PERSISTENCE_MODE_ENV
} from "./platform_core_runtime_services.js";

const RUN_POSTGRES_INTEGRATION = process.env.FOUNDRY_SIMULATION_POSTGRES_TEST === "1";

let services: PlatformRuntimeServices | undefined;

describe("platform core runtime services with PostgreSQL simulation", {
  skip: RUN_POSTGRES_INTEGRATION
    ? false
    : "Set FOUNDRY_SIMULATION_POSTGRES_TEST=1 with FOUNDRY_DATABASE_URL or DATABASE_URL to run this core runtime PostgreSQL simulation gate."
}, () => {
  it("wires the explicit simulation persistence switch into runtime capabilities", async () => {
    const originalPersistenceMode = process.env[PLATFORM_PERSISTENCE_MODE_ENV];
    const originalSimulationPersistenceMode = process.env[PLATFORM_SIMULATION_PERSISTENCE_MODE_ENV];
    try {
      delete process.env[PLATFORM_PERSISTENCE_MODE_ENV];
      process.env[PLATFORM_SIMULATION_PERSISTENCE_MODE_ENV] = "postgres";
      services = await createPlatformCoreRuntimeServicesAsync(process.cwd(), {
        runtimeId: "simulation-postgres-runtime-gate",
        sourceConnector: "none",
        sourceSystem: "local-platform",
        presetEnvHint: "PLATFORM_SIMULATION_PERSISTENCE_MODE=postgres",
        logicVersion: "simulation-postgres-runtime-gate-logic-v1",
        enableFoundryCoreServices: true
      });
    } finally {
      restoreEnv(PLATFORM_PERSISTENCE_MODE_ENV, originalPersistenceMode);
      restoreEnv(PLATFORM_SIMULATION_PERSISTENCE_MODE_ENV, originalSimulationPersistenceMode);
    }

    assert.equal(services.persistence?.status().backend, "postgres");
    assert.equal(services.persistence?.status().state, "ready");
    const capabilities = services.simulation?.capabilities();
    assert.equal(capabilities?.adapters.persistence, "external");
    assert.equal(capabilities?.readiness.store.status, "ready");
    assert.equal(capabilities?.readiness.store.mode, "postgres");
    assert.equal(capabilities?.readiness.schema.status, "ready");
    assert.equal(capabilities?.readiness.migrations.status, "ready");
    assert.equal(services.simulationPendingRecoveryScheduler?.status().state, "disabled");
  });
});

after(async () => {
  const pool = (services?.persistence as { postgresPoolForInternalAdapters?: () => pg.Pool } | undefined)
    ?.postgresPoolForInternalAdapters?.();
  await pool?.end();
  services = undefined;
});

function restoreEnv(name: string, value: string | undefined): void {
  if (value === undefined) {
    delete process.env[name];
  } else {
    process.env[name] = value;
  }
}
