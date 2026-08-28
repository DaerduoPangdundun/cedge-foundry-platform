import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import pg from "pg";
import {
  beginPostgresPipelineReplaySweep,
  completePostgresPipelineReplaySweep,
  stagePostgresPipelineReplayResource
} from "../domains/platform_persistence_postgres_pipeline_event_replay_sweep.js";

await loadDotEnv(new URL("../../../../../../../.env", import.meta.url));
const connectionString = process.env.FOUNDRY_MIGRATION_DATABASE_URL
  || process.env.FOUNDRY_DATABASE_URL
  || process.env.DATABASE_URL;
const enabled = process.env.FOUNDRY_PIPELINE_REPLAY_POSTGRES_SMOKE === "1";

test("Pipeline replay incremental sweep preserves failed resources and avoids unchanged rewrites", {
  skip: enabled && connectionString
    ? false
    : "Set FOUNDRY_PIPELINE_REPLAY_POSTGRES_SMOKE=1 with a PostgreSQL URL."
}, async () => {
  assert.ok(connectionString);
  const pool = new pg.Pool({ connectionString, max: 1 });
  const client = await pool.connect();
  const tenant = { organizationId: "org", spaceId: "space" };
  try {
    await createTemporaryTables(client);
    await seedCurrentState(client);
    await beginPostgresPipelineReplaySweep(client, tenant, "run-one", "2026-08-11T00:00:00Z");
    await stagePostgresPipelineReplayResource(client, tenant, {
      runId: "run-one",
      projectId: "project",
      resourceId: "successful",
      scanStatus: "completed",
      statuses: [
        { projectId: "project", resourceId: "successful", outputId: "unchanged", status: "active" },
        { projectId: "project", resourceId: "successful", outputId: "changed", status: "expired" },
        { projectId: "project", resourceId: "successful", outputId: "new", status: "expiring" }
      ],
      alerts: [{
        eventId: "alert-one",
        timestamp: "2026-08-11T00:01:00Z",
        action: "changed",
        projectId: "project",
        resourceId: "successful",
        outputId: "changed",
        previousStatus: "active",
        status: "expired",
        severity: "critical",
        blockers: ["licence_expired"]
      }]
    });
    await stagePostgresPipelineReplayResource(client, tenant, {
      runId: "run-one",
      projectId: "project",
      resourceId: "failed",
      scanStatus: "failed",
      statuses: [],
      alerts: []
    });
    await completePostgresPipelineReplaySweep(client, tenant, {
      runId: "run-one",
      startedAt: "2026-08-11T00:00:00Z",
      finishedAt: "2026-08-11T00:01:00Z",
      resourcesScanned: 2,
      scannedResources: [
        { projectId: "project", resourceId: "successful" },
        { projectId: "project", resourceId: "failed" }
      ],
      sourcesScanned: 3,
      alertsRecorded: 1,
      resourceFailures: 1,
      failures: [{ projectId: "project", resourceId: "failed", error: "unavailable" }],
      summary: { active: 1, expiring: 1, expired: 1, revoked: 0, invalid: 0 }
    });

    const statuses = await client.query(
      `select resource_id, output_id, status, updated_at
       from platform_pipeline_replay_statuses
       order by resource_id, output_id`
    );
    assert.deepEqual(statuses.rows.map(({ resource_id, output_id, status }) => [resource_id, output_id, status]), [
      ["failed", "preserved", "expired"],
      ["successful", "changed", "expired"],
      ["successful", "new", "expiring"],
      ["successful", "unchanged", "active"]
    ]);
    assert.equal(
      statuses.rows.find((row) => row.output_id === "unchanged")?.updated_at.toISOString(),
      "2026-08-10T00:00:00.000Z"
    );
    assert.equal((await client.query("select count(*)::integer as count from platform_pipeline_replay_alerts")).rows[0]?.count, 1);
    assert.equal((await client.query("select count(*)::integer as count from platform_pipeline_replay_runs")).rows[0]?.count, 1);
    assert.equal((await client.query("select count(*)::integer as count from platform_pipeline_replay_sweeps")).rows[0]?.count, 0);
  } finally {
    client.release();
    await pool.end();
  }
});

async function createTemporaryTables(client: pg.PoolClient) {
  await client.query(`create temporary table platform_pipeline_replay_statuses (
    organization_id text not null, space_id text not null, project_id text not null,
    resource_id text not null, output_id text not null, status text not null, updated_at timestamptz not null,
    primary key (organization_id, space_id, project_id, resource_id, output_id)
  )`);
  await client.query(`create temporary table platform_pipeline_replay_resources (
    organization_id text not null, space_id text not null, project_id text not null,
    resource_id text not null, updated_at timestamptz not null,
    primary key (organization_id, space_id, project_id, resource_id)
  )`);
  await client.query(`create temporary table platform_pipeline_replay_sweeps (
    organization_id text not null, space_id text not null, run_id text not null,
    started_at timestamptz not null, created_at timestamptz not null default now(),
    primary key (organization_id, space_id, run_id)
  )`);
  await client.query(`create temporary table platform_pipeline_replay_sweep_resources (
    organization_id text not null, space_id text not null, run_id text not null,
    project_id text not null, resource_id text not null, scan_status text not null,
    created_at timestamptz not null default now(),
    primary key (organization_id, space_id, run_id, project_id, resource_id),
    foreign key (organization_id, space_id, run_id)
      references platform_pipeline_replay_sweeps (organization_id, space_id, run_id) on delete cascade
  )`);
  await client.query(`create temporary table platform_pipeline_replay_sweep_statuses (
    organization_id text not null, space_id text not null, run_id text not null,
    project_id text not null, resource_id text not null, output_id text not null, status text not null,
    primary key (organization_id, space_id, run_id, project_id, resource_id, output_id),
    foreign key (organization_id, space_id, run_id, project_id, resource_id)
      references platform_pipeline_replay_sweep_resources
        (organization_id, space_id, run_id, project_id, resource_id) on delete cascade
  )`);
  await client.query(`create temporary table platform_pipeline_replay_sweep_alerts (
    organization_id text not null, space_id text not null, run_id text not null,
    project_id text not null, resource_id text not null, event_id text not null,
    occurred_at timestamptz not null, payload jsonb not null,
    primary key (organization_id, space_id, run_id, event_id),
    foreign key (organization_id, space_id, run_id)
      references platform_pipeline_replay_sweeps (organization_id, space_id, run_id) on delete cascade
  )`);
  await client.query(`create temporary table platform_pipeline_replay_alerts (
    organization_id text not null, space_id text not null, event_id text not null,
    occurred_at timestamptz not null, payload jsonb not null,
    primary key (organization_id, space_id, event_id)
  )`);
  await client.query(`create temporary table platform_pipeline_replay_runs (
    organization_id text not null, space_id text not null, run_id text not null,
    started_at timestamptz not null, finished_at timestamptz not null, payload jsonb not null,
    primary key (organization_id, space_id, run_id)
  )`);
}

async function seedCurrentState(client: pg.PoolClient) {
  await client.query(
    `insert into platform_pipeline_replay_resources
       (organization_id, space_id, project_id, resource_id, updated_at)
     values
       ('org', 'space', 'project', 'successful', '2026-08-10T00:00:00Z'),
       ('org', 'space', 'project', 'failed', '2026-08-10T00:00:00Z'),
       ('org', 'space', 'project', 'removed', '2026-08-10T00:00:00Z')`
  );
  await client.query(
    `insert into platform_pipeline_replay_statuses
       (organization_id, space_id, project_id, resource_id, output_id, status, updated_at)
     values
       ('org', 'space', 'project', 'successful', 'unchanged', 'active', '2026-08-10T00:00:00Z'),
       ('org', 'space', 'project', 'successful', 'changed', 'active', '2026-08-10T00:00:00Z'),
       ('org', 'space', 'project', 'successful', 'removed-output', 'revoked', '2026-08-10T00:00:00Z'),
       ('org', 'space', 'project', 'failed', 'preserved', 'expired', '2026-08-10T00:00:00Z'),
       ('org', 'space', 'project', 'removed', 'stale', 'invalid', '2026-08-10T00:00:00Z')`
  );
}

async function loadDotEnv(url: URL) {
  let source: string;
  try {
    source = await readFile(url, "utf8");
  } catch {
    return;
  }
  for (const line of source.split(/\r?\n/u)) {
    const match = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/u.exec(line);
    if (!match || process.env[match[1]!] !== undefined) continue;
    let value = match[2] ?? "";
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    process.env[match[1]!] = value;
  }
}
