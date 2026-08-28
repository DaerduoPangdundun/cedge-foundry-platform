import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import type pg from "pg";
import {
  platformDatabaseUrl,
  PostgresPlatformPersistenceService
} from "../../core/persistence/postgres/platform_persistence_postgres.js";
import { queryPostgresTenant } from "../../core/persistence/postgres/platform_persistence_postgres_tenant.js";
import { createPostgresSimulationWorkerFleetSamplerCoordinator } from "./postgres_simulation_worker_fleet_sampler_coordinator.js";

const enabled = process.env.FOUNDRY_SIMULATION_POSTGRES_TEST === "1";
const scope = { organizationId: "fleet-sampler-coordinator-org", spaceId: "fleet-sampler-coordinator-space" };
const schedulerKey = "worker_fleet_telemetry_sampler_integration";
let persistence: PostgresPlatformPersistenceService | undefined;

describe("postgres simulation worker fleet sampler coordinator", { skip: enabled ? false : "Set FOUNDRY_SIMULATION_POSTGRES_TEST=1 to run." }, () => {
  before(async () => {
    const service = await postgresPersistence();
    await queryPostgresTenant(postgresPool(service), scope,
      "delete from platform_simulation_scheduler_state where organization_id = $1 and space_id = $2 and scheduler_key = $3",
      [scope.organizationId, scope.spaceId, schedulerKey]);
  });

  it("elects one database owner, permits expiry takeover, and fences the stale token", async () => {
    const service = await postgresPersistence();
    const options = { pool: postgresPool(service), ready: () => service.ready(), schedulerKey, scope };
    const nodeA = createPostgresSimulationWorkerFleetSamplerCoordinator(options);
    const nodeB = createPostgresSimulationWorkerFleetSamplerCoordinator(options);
    const [first, competing] = await Promise.all([
      nodeA.acquire({ ownerId: "node-a", now: "2026-07-23T02:00:00.000Z", intervalMs: 60_000, leaseMs: 60_000 }),
      nodeB.acquire({ ownerId: "node-b", now: "2026-07-23T02:00:00.000Z", intervalMs: 60_000, leaseMs: 60_000 })
    ]);
    assert.equal(Number(first.acquired) + Number(competing.acquired), 1);
    const winner = first.acquired ? first : competing;
    if (!winner.acquired) assert.fail("no sampler coordinator owner was elected");
    const takeoverOwner = first.acquired ? nodeB : nodeA;
    const takeover = await takeoverOwner.acquire({ ownerId: "takeover", now: "2026-07-23T02:01:01.000Z", intervalMs: 60_000, leaseMs: 60_000 });
    assert.equal(takeover.acquired, true);
    assert.equal(await nodeA.complete({
      completedAt: "2026-07-23T02:01:02.000Z",
      failedProjectCount: 0,
      leaseToken: winner.state!.leaseToken,
      sampledProjectCount: 1
    }), undefined);
    const completed = await takeoverOwner.complete({
      completedAt: "2026-07-23T02:01:03.000Z",
      failedProjectCount: 0,
      leaseToken: takeover.state!.leaseToken,
      sampledProjectCount: 2
    });
    assert.equal(completed?.inProgress, false);
    assert.equal(completed?.lastSampledProjectCount, 2);
    assert.equal(completed?.lastCompletedAt, "2026-07-23T02:01:03.000Z");
    assert.equal(completed?.updatedAt, "2026-07-23T02:01:03.000Z");

    const partialLease = await nodeA.acquire({ ownerId: "node-a", now: "2026-07-23T02:02:00.000Z", intervalMs: 60_000, leaseMs: 60_000 });
    assert.equal(partialLease.acquired, true);
    if (!partialLease.acquired) assert.fail("partial-failure probe did not acquire the sampler lease");
    const partial = await nodeA.complete({
      completedAt: "2026-07-23T02:02:01.000Z",
      failedProjectCount: 1,
      leaseToken: partialLease.state!.leaseToken,
      sampledProjectCount: 1
    });
    assert.equal(partial?.nextEligibleAt, "2026-07-23T02:03:01.000Z");
    const backoff = await nodeB.acquire({ ownerId: "node-b", now: "2026-07-23T02:02:30.000Z", intervalMs: 60_000, leaseMs: 60_000 });
    assert.equal(backoff.acquired, false);
    assert.equal(backoff.reason, "backoff");
    const retry = await nodeB.acquire({ ownerId: "node-b", now: "2026-07-23T02:03:01.000Z", intervalMs: 60_000, leaseMs: 60_000 });
    assert.equal(retry.acquired, true);
    assert.equal(retry.state?.consecutiveFailures, 1);
  });
});

after(async () => {
  if (persistence) await postgresPool(persistence).end();
});

async function postgresPersistence(): Promise<PostgresPlatformPersistenceService> {
  if (!persistence) {
    const connectionString = platformDatabaseUrl();
    assert.ok(connectionString, "FOUNDRY_DATABASE_URL or DATABASE_URL is required");
    persistence = new PostgresPlatformPersistenceService(process.cwd(), connectionString);
    await persistence.ready();
  }
  return persistence;
}

function postgresPool(service: PostgresPlatformPersistenceService): pg.Pool {
  return (service as unknown as { pool: pg.Pool }).pool;
}
