import assert from "node:assert/strict";
import test from "node:test";
import type { SimulationScenario } from "#shared/simulation";
import {
  deletePostgresSimulationScenario,
  upsertPostgresSimulationScenario
} from "../domains/platform_persistence_postgres_simulation.js";

test("Simulation scenario persistence writes the existing tenant-scoped scenario table", async () => {
  const queries: Array<{ sql: string; params?: unknown[] }> = [];
  const client = {
    query: async (sql: string, params?: unknown[]) => {
      queries.push({ sql, params });
      return { rows: [], rowCount: 1 };
    }
  };
  const scenario = simulationScenario();

  await upsertPostgresSimulationScenario(client as never, {
    kind: "simulation-scenario.upsert",
    namespace: "foundry-platform",
    organizationId: "org-simulation",
    spaceId: "space-simulation",
    scenario
  });

  const upsert = queries.find((query) => query.sql.includes("insert into platform_simulation_scenarios"));
  assert.ok(upsert);
  assert.equal(upsert.params?.[0], "org-simulation");
  assert.equal(upsert.params?.[1], "space-simulation");
  assert.equal(upsert.params?.[2], scenario.scenarioId);
  assert.equal(upsert.params?.[3], scenario.projectId);
  assert.equal(upsert.params?.[5], scenario.resourceType);
  assert.equal(upsert.params?.[8], JSON.stringify(scenario));
});

test("Simulation scenario deletion remains scoped to tenant, project, and optional resource identity", async () => {
  const queries: Array<{ sql: string; params?: unknown[] }> = [];
  const client = {
    query: async (sql: string, params?: unknown[]) => {
      queries.push({ sql, params });
      return { rows: [], rowCount: 1 };
    }
  };

  await deletePostgresSimulationScenario(client as never, {
    kind: "simulation-scenario.delete",
    namespace: "foundry-platform",
    organizationId: "org-simulation",
    spaceId: "space-simulation",
    scenarioId: "scenario-one",
    projectId: "project-one",
    resourceId: "resource-one",
    resourceType: "runtime-simulation-scenario"
  });

  const deletion = queries.find((query) => query.sql.includes("delete from platform_simulation_scenarios"));
  assert.ok(deletion);
  assert.match(deletion.sql, /organization_id = \$1/);
  assert.match(deletion.sql, /space_id = \$2/);
  assert.match(deletion.sql, /project_id = \$4/);
  assert.match(deletion.sql, /resource_id = \$5/);
  assert.match(deletion.sql, /resource_type = \$6/);
  assert.deepEqual(deletion.params, [
    "org-simulation",
    "space-simulation",
    "scenario-one",
    "project-one",
    "resource-one",
    "runtime-simulation-scenario"
  ]);
});

function simulationScenario(): SimulationScenario {
  return {
    scenarioId: "scenario-one",
    name: "Scenario one",
    profile: "throughput",
    status: "draft",
    allowedActionTypeIds: [],
    parameters: { horizonMinutes: 30 },
    isolation: {
      mode: "detached",
      externalWrites: "proposal_only",
      snapshotPolicy: "none"
    },
    projectId: "project-one",
    resourceId: "resource-one",
    resourceType: "runtime-simulation-scenario",
    organizationId: "org-simulation",
    spaceId: "space-simulation",
    createdAt: "2026-08-07T00:00:00.000Z",
    updatedAt: "2026-08-07T00:00:00.000Z"
  };
}
