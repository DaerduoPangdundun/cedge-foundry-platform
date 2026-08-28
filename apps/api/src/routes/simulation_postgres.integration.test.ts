import assert from "node:assert/strict";
import { after, describe, it } from "node:test";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import type pg from "pg";
import {
  platformDatabaseUrl,
  PostgresPlatformPersistenceService
} from "../core/persistence/postgres/platform_persistence_postgres.js";
import { queryPostgresTenant } from "../core/persistence/postgres/platform_persistence_postgres_tenant.js";
import type {
  PlatformAuthSessionResponse,
  PlatformAuthService,
  PlatformAuthUser
} from "../platform/identity/platform_auth.js";
import type {
  PlatformProjectRecord,
  PlatformProjectService
} from "../platform/projects/platform_project_contract.js";
import type { PlatformSimulationService } from "../core/runtime/platform_runtime_services.js";
import { createConfiguredPostgresSimulationService } from "../platform/simulation/postgres_simulation_runtime.js";
import { handleSimulationRoutes } from "./simulation.js";

type JsonObject = Record<string, unknown>;

interface ApiResponse {
  status: number;
  body: JsonObject;
}

interface ApiRequestOptions {
  body?: unknown;
  method?: string;
}

const RUN_POSTGRES_INTEGRATION = process.env.FOUNDRY_SIMULATION_POSTGRES_TEST === "1";
const INTEGRATION_SCOPE = {
  organizationId: "simulation-postgres-route-org",
  spaceId: "simulation-postgres-route-space"
};
const INTEGRATION_NAMESPACE = "foundry-platform";

let persistence: PostgresPlatformPersistenceService | undefined;

describe("simulation routes with PostgreSQL store", {
  skip: RUN_POSTGRES_INTEGRATION
    ? false
    : "Set FOUNDRY_SIMULATION_POSTGRES_TEST=1 with FOUNDRY_DATABASE_URL or DATABASE_URL to run this PostgreSQL route gate."
}, () => {
  it("runs a scoped route ledger through PostgresSimulationStore", async () => {
    const service = await postgresPersistence();
    await cleanupPostgresSimulationRows(service);
    const pool = postgresPool(service);
    await ensureIntegrationProject(pool);
    const simulation = await createConfiguredPostgresSimulationService({
      namespace: INTEGRATION_NAMESPACE,
      pool,
      ready: () => service.ready(),
      status: () => service.status()
    });

    await withSimulationApi(async ({ request }) => {
      const capability = await request("/api/simulations/capabilities");
      assert.equal(capability.status, 200);
      assert.equal((capability.body.adapters as JsonObject).persistence, "external");
      const capabilityReadiness = capability.body.readiness as JsonObject;
      assert.equal((capabilityReadiness.store as JsonObject).status, "ready");
      assert.equal((capabilityReadiness.store as JsonObject).mode, "postgres");
      assert.equal((capabilityReadiness.schema as JsonObject).status, "ready");
      assert.equal((capabilityReadiness.migrations as JsonObject).status, "ready");

      const createdScenario = await request("/api/simulations/scenarios?projectId=project-postgres", {
        method: "POST",
        body: {
          scenarioId: "scenario-postgres-route",
          name: "PostgreSQL route sandbox",
          profile: "throughput"
        }
      });
      assert.equal(createdScenario.status, 200);
      assert.equal((createdScenario.body.scenario as JsonObject).organizationId, INTEGRATION_SCOPE.organizationId);
      assert.equal((createdScenario.body.scenario as JsonObject).spaceId, INTEGRATION_SCOPE.spaceId);

      const createdRun = await request("/api/simulations/scenarios/scenario-postgres-route/runs?projectId=project-postgres", {
        method: "POST",
        body: {
          runId: "run-postgres-route",
          clockMode: "manual"
        }
      });
      assert.equal(createdRun.status, 200);
      assert.equal((createdRun.body.run as JsonObject).currentTick, 0);

      const tick = await request("/api/simulation-runs/run-postgres-route/ticks?projectId=project-postgres", {
        method: "POST",
        body: {
          simTime: "2026-06-25T00:00:01.000Z",
          events: [{
            eventType: "postgres.route.backlog",
            subjectObjectTypeId: "pipeline_node",
            subjectObjectId: "node-postgres",
            payload: {
              backlogRows: 1200
            }
          }],
          metrics: [{
            metricKey: "queue.backlog_rows",
            metricValue: 1200,
            scopeType: "node",
            scopeId: "node-postgres"
          }],
          statePatches: [{
            objectTypeId: "pipeline_node",
            objectId: "node-postgres",
            state: {
              queueDepth: 1200
            }
          }]
        }
      });
      assert.equal(tick.status, 200);
      assert.equal((tick.body.run as JsonObject).currentTick, 1);

      const events = await request("/api/simulation-runs/run-postgres-route/events?projectId=project-postgres&eventType=postgres.route.backlog");
      assert.equal(events.status, 200);
      assert.equal((events.body.events as JsonObject[])[0]?.eventType, "postgres.route.backlog");

      const metrics = await request("/api/simulation-runs/run-postgres-route/metrics?projectId=project-postgres&metricKey=queue.backlog_rows");
      assert.equal(metrics.status, 200);
      assert.equal((metrics.body.metrics as JsonObject[])[0]?.metricValue, 1200);

      const state = await request("/api/simulation-runs/run-postgres-route/state?projectId=project-postgres&objectId=node-postgres");
      assert.equal(state.status, 200);
      assert.equal((state.body.states as JsonObject[])[0]?.objectTypeId, "pipeline_node");
    }, {
      simulation,
      auth: authService("postgres_route_user"),
      projects: projectService("postgres_route_user")
    });
  });

  it("does not call the Postgres-backed service when project access fails", async () => {
    const service = await postgresPersistence();
    const pool = postgresPool(service);
    const postgresBacked = await createConfiguredPostgresSimulationService({
      namespace: INTEGRATION_NAMESPACE,
      pool,
      ready: () => service.ready(),
      status: () => service.status()
    });
    const simulation = simulationServiceSpy(postgresBacked);

    await withSimulationApi(async ({ request }) => {
      let response = await request("/api/simulations/scenarios?projectId=project-postgres");
      assert.equal(response.status, 403);
      assert.equal(response.body.error, "simulation project access is forbidden");

      response = await request("/api/simulation-runs/run-postgres-route/ticks?projectId=project-postgres", {
        method: "POST",
        body: {}
      });
      assert.equal(response.status, 403);
      assert.equal(response.body.error, "simulation project access is forbidden");
      assert.deepEqual(simulation.calls, []);
    }, {
      simulation: simulation.service,
      auth: authService("postgres_route_outsider"),
      projects: projectService("postgres_route_user")
    });
  });
});

after(async () => {
  if (persistence) {
    await cleanupPostgresSimulationRows(persistence);
    await postgresPool(persistence).end();
    persistence = undefined;
  }
});

async function postgresPersistence(): Promise<PostgresPlatformPersistenceService> {
  if (!persistence) {
    const connectionString = platformDatabaseUrl();
    assert.ok(connectionString, "FOUNDRY_DATABASE_URL or DATABASE_URL is required for the simulation PostgreSQL route gate.");
    persistence = new PostgresPlatformPersistenceService(process.cwd(), connectionString);
    await persistence.ready();
  }
  return persistence;
}

async function cleanupPostgresSimulationRows(service: PostgresPlatformPersistenceService): Promise<void> {
  const pool = postgresPool(service);
  await queryPostgresTenant(pool, INTEGRATION_SCOPE, `delete from platform_executions
    where organization_id = $1 and space_id = $2 and namespace = 'foundry-platform'
      and kind_id = 'platform.simulation.run'`, [
    INTEGRATION_SCOPE.organizationId,
    INTEGRATION_SCOPE.spaceId
  ]);
  await queryPostgresTenant(pool, INTEGRATION_SCOPE, `delete from platform_simulation_scenarios where organization_id = $1 and space_id = $2`, [
    INTEGRATION_SCOPE.organizationId,
    INTEGRATION_SCOPE.spaceId
  ]);
}

async function ensureIntegrationProject(pool: pg.Pool): Promise<void> {
  await queryPostgresTenant(
    pool,
    INTEGRATION_SCOPE,
    `insert into platform_projects
      (organization_id, space_id, namespace, project_id, name, status, icon, tags, members,
       payload, created_at, created_by, updated_at, updated_by)
     values ($1, $2, $3, 'project-postgres', 'project-postgres', 'active', 'folder-close',
             '[]'::jsonb, '[]'::jsonb, jsonb_build_object('id', 'project-postgres', 'name', 'project-postgres'),
             now(), 'simulation-test', now(), 'simulation-test')
     on conflict (organization_id, space_id, namespace, project_id) do nothing`,
    [INTEGRATION_SCOPE.organizationId, INTEGRATION_SCOPE.spaceId, INTEGRATION_NAMESPACE]
  );
}

function postgresPool(service: PostgresPlatformPersistenceService): pg.Pool {
  return (service as unknown as { pool: pg.Pool }).pool;
}

async function withSimulationApi(
  run: (context: { request: (path: string, options?: ApiRequestOptions) => Promise<ApiResponse> }) => Promise<void>,
  services: {
    auth: PlatformAuthService;
    projects: PlatformProjectService;
    simulation: PlatformSimulationService;
  }
): Promise<void> {
  const server = createServer((request, response) => {
    void (async () => {
      const handled = await handleSimulationRoutes(
        request,
        response,
        new URL(request.url ?? "/", "http://127.0.0.1"),
        services
      );
      if (!handled) {
        response.writeHead(404, { "Content-Type": "application/json; charset=utf-8" });
        response.end(JSON.stringify({ error: "not found" }));
      }
    })().catch((error: unknown) => {
      response.writeHead(500, { "Content-Type": "application/json; charset=utf-8" });
      response.end(JSON.stringify({ error: error instanceof Error ? error.message : String(error) }));
    });
  });

  try {
    await listen(server);
    const { port } = server.address() as AddressInfo;
    await run({
      request: async (path, options = {}) => {
        const response = await fetch(`http://127.0.0.1:${port}${path}`, {
          method: options.method ?? "GET",
          headers: options.body === undefined ? {} : { "Content-Type": "application/json" },
          ...(options.body === undefined ? {} : { body: JSON.stringify(options.body) })
        });
        return {
          status: response.status,
          body: await response.json() as JsonObject
        };
      }
    });
  } finally {
    await close(server);
  }
}

function authService(userId: string): PlatformAuthService {
  const user = authUser(userId);
  const session: PlatformAuthSessionResponse = {
    ok: true,
    authenticated: true,
    user,
    principal: {
      id: user.userId,
      displayName: user.displayName,
      roles: user.roles,
      groups: user.groups,
      permissions: [],
      source: "verified_session"
    },
    auth: {
      ok: true
    }
  } as unknown as PlatformAuthSessionResponse;
  return {
    currentSession: async () => session
  } as unknown as PlatformAuthService;
}

function authUser(userId: string): PlatformAuthUser {
  return {
    userId,
    username: userId,
    displayName: userId,
    organizationId: INTEGRATION_SCOPE.organizationId,
    defaultSpaceId: INTEGRATION_SCOPE.spaceId,
    status: "active",
    roles: [],
    groups: [],
    permissions: [],
    createdAt: "2026-06-25T00:00:00.000Z",
    updatedAt: "2026-06-25T00:00:00.000Z"
  };
}

function projectService(memberUserId: string): PlatformProjectService {
  const unused = async (): Promise<never> => {
    throw new Error("not used");
  };
  return {
    listProjects: unused,
    getProject: async (projectId, options = {}) => ({
      ok: true,
      kind: "platform_project",
      generatedAt: "2026-06-25T00:00:00.000Z",
      project: options.actor === memberUserId ? projectRecord(projectId, memberUserId) : null
    }),
    createProject: unused,
    listProjectMembers: unused,
    updateProjectMember: unused,
    removeProjectMember: unused,
    listResourceTypes: unused,
    listResources: unused,
    createResource: unused,
    updateResource: unused,
    archiveResource: unused,
    listResourceFiles: unused,
    readResourceFile: unused
  };
}

function projectRecord(projectId: string, memberUserId: string): PlatformProjectRecord {
  return {
    projectId,
    name: "PostgreSQL Route Project",
    portfolio: "Simulation",
    role: "owner",
    status: "active",
    icon: "folder-close",
    createdAt: "2026-06-25T00:00:00.000Z",
    createdBy: memberUserId,
    updatedAt: "2026-06-25T00:00:00.000Z",
    updatedBy: memberUserId,
    tags: [],
    members: [{
      principalId: memberUserId,
      role: "member",
      addedAt: "2026-06-25T00:00:00.000Z",
      addedBy: memberUserId
    }]
  };
}

function simulationServiceSpy(delegate: PlatformSimulationService): {
  calls: string[];
  service: PlatformSimulationService;
} {
  const calls: string[] = [];
  const service = new Proxy(delegate, {
    get(target, property, receiver) {
      const value = Reflect.get(target, property, receiver) as unknown;
      if (typeof value !== "function") return value;
      return (...args: unknown[]) => {
        calls.push(String(property));
        return (value as (...callArgs: unknown[]) => unknown).apply(target, args);
      };
    }
  }) as PlatformSimulationService;
  return { calls, service };
}

function listen(server: Server): Promise<void> {
  return new Promise((resolve, reject) => {
    server.listen(0, "127.0.0.1", () => resolve());
    server.once("error", reject);
  });
}

function close(server: Server): Promise<void> {
  return new Promise((resolve, reject) => {
    server.close((error) => error ? reject(error) : resolve());
  });
}
