import assert from "node:assert/strict";
import { after, describe, it } from "node:test";
import type pg from "pg";
import type { SimulationWorkerResultEnvelope } from "#shared/simulation";
import {
  platformDatabaseUrl,
  PostgresPlatformPersistenceService
} from "../../core/persistence/postgres/platform_persistence_postgres.js";
import { queryPostgresTenant } from "../../core/persistence/postgres/platform_persistence_postgres_tenant.js";
import {
  createPostgresSimulationWorkerOutputReplaySource
} from "./postgres_simulation_output_replay_source.js";

const RUN_POSTGRES_INTEGRATION = process.env.FOUNDRY_SIMULATION_POSTGRES_TEST === "1";
const INTEGRATION_SCOPE = {
  organizationId: "simulation-output-replay-postgres-org",
  spaceId: "simulation-output-replay-postgres-space"
};

let persistence: PostgresPlatformPersistenceService | undefined;

describe("postgres simulation worker output replay source", {
  skip: RUN_POSTGRES_INTEGRATION
    ? false
    : "Set FOUNDRY_SIMULATION_POSTGRES_TEST=1 with FOUNDRY_DATABASE_URL or DATABASE_URL to run this PostgreSQL output replay gate."
}, () => {
  it("stores and loads replay output by result evidence", async () => {
    const service = await postgresPersistence();
    const pool = postgresPool(service);
    await cleanupReplays(pool);
    const source = createPostgresSimulationWorkerOutputReplaySource({
      pool,
      ready: () => service.ready(),
      scope: INTEGRATION_SCOPE,
      sourceId: "postgres-test-source"
    });

    const saved = await source.putWorkerOutputReplay({
      receivedAt: "2026-06-25T00:00:00.000Z",
      replayedResult: replayedResultFixture(),
      resultId: "result-one"
    });
    saved.events[0].payload = { mutated: true };

    const loaded = await source.loadWorkerOutput({
      jobId: "job-one",
      outputHash: saved.outputHash,
      resultId: "result-one",
      runId: "run-one",
      tickIndex: 1
    });

    assert.equal(loaded.kind, "found");
    assert.equal(loaded.sourceId, "postgres-test-source");
    assert.deepEqual(loaded.kind === "found" ? loaded.replayedResult.events[0].payload : {}, { ok: true });

    assert.deepEqual(await source.loadWorkerOutput({
      jobId: "job-one",
      outputHash: "sha256:missing",
      resultId: "result-one",
      runId: "run-one",
      tickIndex: 1
    }), {
      kind: "not_found",
      sourceId: "postgres-test-source"
    });
  });
});

after(async () => {
  if (persistence) {
    await postgresPool(persistence).end();
    persistence = undefined;
  }
});

async function postgresPersistence(): Promise<PostgresPlatformPersistenceService> {
  if (!persistence) {
    const connectionString = platformDatabaseUrl();
    assert.ok(
      connectionString,
      "FOUNDRY_DATABASE_URL or DATABASE_URL is required for the simulation output replay PostgreSQL gate."
    );
    persistence = new PostgresPlatformPersistenceService(process.cwd(), connectionString);
    await persistence.ready();
  }
  return persistence;
}

function postgresPool(service: PostgresPlatformPersistenceService): pg.Pool {
  return (service as unknown as { pool: pg.Pool }).pool;
}

async function cleanupReplays(pool: pg.Pool): Promise<void> {
  await queryPostgresTenant(pool, INTEGRATION_SCOPE, cleanupReplaysSql(), [
    INTEGRATION_SCOPE.organizationId,
    INTEGRATION_SCOPE.spaceId
  ]);
}

function cleanupReplaysSql(): string {
  return `delete from platform_simulation_worker_output_replays
          where organization_id = $1 and space_id = $2`;
}

function replayedResultFixture(): SimulationWorkerResultEnvelope {
  return {
    diagnostics: [],
    events: [{ eventType: "worker.event", payload: { ok: true } }],
    jobId: "job-one",
    metrics: [{ metricKey: "worker.metric", metricValue: 1 }],
    runId: "run-one",
    statePatches: [{
      objectId: "zone-one",
      objectTypeId: "city_zone",
      state: { value: 1 }
    }],
    status: "completed",
    tickIndex: 1,
    workerVersion: "worker-test"
  };
}
