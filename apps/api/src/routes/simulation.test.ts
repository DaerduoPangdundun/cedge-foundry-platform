import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { describe, it } from "node:test";
import type {
  PlatformObjectService,
  PlatformSimulationService
} from "../core/runtime/platform_runtime_services.js";
import type { SimulationSnapshotMaterializeInput } from "../platform/simulation/simulation_adapters.js";
import type {
  PlatformAuthSessionResponse,
  PlatformAuthService,
  PlatformAuthUser
} from "../platform/identity/platform_auth.js";
import {
  DEFAULT_PLATFORM_ORGANIZATION_ID,
  DEFAULT_PLATFORM_SPACE_ID
} from "../platform/identity/platform_auth.js";
import type {
  PlatformProjectRecord,
  PlatformProjectRole,
  PlatformProjectService
} from "../platform/projects/platform_project_contract.js";
import { createPlatformSimulationService } from "../platform/simulation/platform_simulation.js";
import { createTownResourceNetworkTickRunner } from "../platform/simulation/rule-runners/town_resource_network_tick_runner.js";
import {
  handleSimulationRoutes,
  type SimulationWorkerJobEnqueueRouteService,
  type SimulationWorkerJobQueryRouteService
} from "./simulation.js";

type JsonObject = Record<string, unknown>;

interface ApiResponse {
  status: number;
  body: JsonObject;
}

interface ApiRequestOptions {
  body?: unknown;
  headers?: Record<string, string>;
  method?: string;
}

type ProjectAccessRead = {
  operation: "getProject";
  projectId: string;
  actor?: string;
  unrestricted?: boolean;
};

describe("simulation routes", () => {
  it("exposes detached capabilities without project access", async () => {
    await withSimulationApi(async ({ request }) => {
      const response = await request("/api/simulations/capabilities");

      assert.equal(response.status, 200);
      assert.equal(response.body.kind, "simulation_capabilities");
      assert.equal((response.body.adapters as JsonObject).persistence, "memory");
      assert.equal((response.body.adapters as JsonObject).snapshotMaterializer, "none");
      assert.equal((response.body.isolation as JsonObject).externalWrites, "proposal_only");
      const readiness = response.body.readiness as JsonObject;
      assert.equal((readiness.store as JsonObject).status, "ready");
      assert.equal((readiness.store as JsonObject).mode, "memory");
      assert.equal((readiness.schema as JsonObject).status, "not_configured");
      assert.equal((readiness.migrations as JsonObject).status, "not_configured");
      const surfaces = response.body.surfaces as JsonObject;
      const proposals = surfaces.proposals as JsonObject;
      assert.equal(proposals.status, "ready");
      assert.equal(proposals.mode, "read_only_evidence_bundle");
    }, {
      simulation: createPlatformSimulationService()
    });
  });

  it("requires a project scope before mutating authenticated ledgers", async () => {
    const simulation = createPlatformSimulationService({
      adapters: {
        tickRunner: createTownResourceNetworkTickRunner()
      }
    });
    await withSimulationApi(async ({ request }) => {
      const response = await request("/api/simulations/scenarios", {
        method: "POST",
        body: {
          name: "Missing project"
        }
      });

      assert.equal(response.status, 400);
      assert.equal(response.body.error, "simulation write access requires projectId");

      const scenarios = await simulation.listScenarios(10, { projectId: "project-one" });
      assert.equal(scenarios.scenarios.length, 0);
    }, {
      simulation,
      auth: authService("member_user"),
      projects: projectService("member", "member_user")
    });
  });

  it("checks project membership and write role before scoped ledgers", async () => {
    const outsiderReads: ProjectAccessRead[] = [];
    const outsiderSimulation = createPlatformSimulationService();

    await withSimulationApi(async ({ request }) => {
      const response = await request("/api/simulations/scenarios?projectId=project-one");

      assert.equal(response.status, 403);
      assert.equal(response.body.error, "simulation project access is forbidden");
      assert.deepEqual(outsiderReads, [{
        operation: "getProject",
        projectId: "project-one",
        actor: "outsider_user"
      }]);
    }, {
      simulation: outsiderSimulation,
      auth: authService("outsider_user"),
      projects: projectService("member", "member_user", outsiderReads)
    });

    const viewerSimulation = createPlatformSimulationService();
    await withSimulationApi(async ({ request }) => {
      const response = await request("/api/simulations/scenarios?projectId=project-one", {
        method: "POST",
        body: {
          name: "Viewer write"
        }
      });

      assert.equal(response.status, 403);
      assert.equal(response.body.error, "simulation project write access is forbidden");

      const scenarios = await viewerSimulation.listScenarios(10, { projectId: "project-one" });
      assert.equal(scenarios.scenarios.length, 0);
    }, {
      simulation: viewerSimulation,
      auth: authService("member_user"),
      projects: projectService("viewer", "member_user")
    });
  });

  it("does not call the simulation service when route access checks fail", async () => {
    const missingScopeSpy = simulationServiceSpy();
    await withSimulationApi(async ({ request }) => {
      let response = await request("/api/simulations/scenarios");
      assert.equal(response.status, 400);
      assert.equal(response.body.error, "simulation read access requires projectId");

      response = await request("/api/simulations/scenarios", {
        method: "POST",
        body: {
          name: "Missing project"
        }
      });
      assert.equal(response.status, 400);
      assert.equal(response.body.error, "simulation write access requires projectId");

      response = await request(
        "/api/simulation-runs/run-one/metrics/rollup?metricKey=queue.backlog_rows&aggregation=sum&bucketSizeTicks=1"
      );
      assert.equal(response.status, 400);
      assert.equal(response.body.error, "simulation read access requires projectId");

      response = await request(
        "/api/simulation-runs/run-one/metric-series?metricKey=queue.backlog_rows&aggregation=sum&bucketSizeTicks=1"
      );
      assert.equal(response.status, 400);
      assert.equal(response.body.error, "simulation read access requires projectId");

      response = await request("/api/simulation-runs/run-one/spatial/regions/north/members");
      assert.equal(response.status, 400);
      assert.equal(response.body.error, "simulation read access requires projectId");

      response = await request("/api/simulation-runs/run-one/proposal-evidence");
      assert.equal(response.status, 400);
      assert.equal(response.body.error, "simulation read access requires projectId");
      assert.deepEqual(missingScopeSpy.calls, []);
    }, {
      simulation: missingScopeSpy.service,
      auth: authService("member_user"),
      projects: projectService("member", "member_user")
    });

    const outsiderSpy = simulationServiceSpy();
    await withSimulationApi(async ({ request }) => {
      let response = await request("/api/simulations/scenarios?projectId=project-one");
      assert.equal(response.status, 403);
      assert.equal(response.body.error, "simulation project access is forbidden");

      response = await request("/api/simulation-runs/run-one/ticks?projectId=project-one", {
        method: "POST",
        body: {}
      });
      assert.equal(response.status, 403);
      assert.equal(response.body.error, "simulation project access is forbidden");
      assert.deepEqual(outsiderSpy.calls, []);
    }, {
      simulation: outsiderSpy.service,
      auth: authService("outsider_user"),
      projects: projectService("member", "member_user")
    });

    const viewerSpy = simulationServiceSpy();
    await withSimulationApi(async ({ request }) => {
      const response = await request("/api/simulations/scenarios?projectId=project-one", {
        method: "POST",
        body: {
          name: "Viewer write"
        }
      });

      assert.equal(response.status, 403);
      assert.equal(response.body.error, "simulation project write access is forbidden");
      assert.deepEqual(viewerSpy.calls, []);
    }, {
      simulation: viewerSpy.service,
      auth: authService("member_user"),
      projects: projectService("viewer", "member_user")
    });

  });

  it("runs a scoped scenario ledger through the route boundary", async () => {
    const simulation = createPlatformSimulationService({
      adapters: {
        tickRunner: createTownResourceNetworkTickRunner()
      }
    });
    await withSimulationApi(async ({ request }) => {
      const createdScenario = await request("/api/simulations/scenarios?projectId=project-one", {
        method: "POST",
        body: {
          scenarioId: "scenario-route",
          name: "Route throughput sandbox",
          profile: "throughput",
          createdBy: "spoofed-scenario-actor",
          parameters: {
            inputRatePerSecond: 1000
          }
        }
      });

      assert.equal(createdScenario.status, 200);
      assert.equal(createdScenario.body.kind, "simulation_scenario");
      const scenario = createdScenario.body.scenario as JsonObject;
      assert.equal(scenario.scenarioId, "scenario-route");
      assert.equal(scenario.projectId, "project-one");
      assert.equal(scenario.createdBy, "member_user");

      const scenarioList = await request("/api/simulations/scenarios?projectId=project-one");
      assert.equal(scenarioList.status, 200);
      assert.equal((scenarioList.body.scenarios as unknown[]).length, 1);

      const createdRun = await request("/api/simulations/scenarios/scenario-route/runs?projectId=project-one", {
        method: "POST",
        body: {
          runId: "run-route",
          createdBy: "spoofed-run-actor",
          clockMode: "manual",
          snapshot: {
            objectCount: 2,
            linkCount: 1,
            frozenAt: "2026-06-25T00:00:00.000Z"
          }
        }
      });

      assert.equal(createdRun.status, 200);
      assert.equal(createdRun.body.kind, "simulation_run");
      const run = createdRun.body.run as JsonObject;
      assert.equal(run.currentTick, 0);
      assert.equal(run.createdBy, "member_user");
      assert.equal((run.ledger as JsonObject).committedTicks, 0);

      const tick = await request("/api/simulation-runs/run-route/ticks?projectId=project-one", {
        method: "POST",
        body: {
          simTime: "2026-06-25T00:00:01.000Z",
          events: [{
            eventType: "pipeline.queue.backlog_changed",
            subjectObjectTypeId: "pipeline_node",
            subjectObjectId: "embedding-node",
            payload: {
              backlogRows: 25000
            }
          }],
          metrics: [{
            metricKey: "queue.backlog_rows",
            metricValue: 25000,
            scopeType: "node",
            scopeId: "embedding-node",
            unit: "rows"
          }],
          statePatches: [{
            objectTypeId: "pipeline_node",
            objectId: "embedding-node",
            state: {
              queueDepth: 25000,
              regionId: "north",
              zoneId: "zone-north"
            },
            derivedMetrics: {
              utilization: 0.98
            }
          }]
        }
      });

      assert.equal(tick.status, 200);
      assert.equal(tick.body.kind, "simulation_tick");
      assert.equal(((tick.body.run as JsonObject).currentTick), 1);
      assert.equal((((tick.body.run as JsonObject).ledger as JsonObject).authority), "backend_ledger");
      assert.equal((((tick.body.run as JsonObject).ledger as JsonObject).committedTicks), 1);
      assert.equal((((tick.body.run as JsonObject).ledger as JsonObject).lastCommittedTick), 1);

      const events = await request("/api/simulation-runs/run-route/events?projectId=project-one&eventType=pipeline.queue.backlog_changed");
      assert.equal(events.status, 200);
      assert.equal((events.body.items as JsonObject[])[0]?.eventType, "pipeline.queue.backlog_changed");

      const metrics = await request("/api/simulation-runs/run-route/metrics?projectId=project-one&metricKey=queue.backlog_rows");
      assert.equal(metrics.status, 200);
      assert.equal((metrics.body.items as JsonObject[])[0]?.metricValue, 25000);

      const invalidMetricRange = await request("/api/simulation-runs/run-route/metrics?projectId=project-one&fromTick=5&toTick=2");
      assert.equal(invalidMetricRange.status, 400);
      assert.equal(invalidMetricRange.body.error, "simulation metrics fromTick cannot be greater than toTick");

      const invalidMetricScope = await request("/api/simulation-runs/run-route/metrics?projectId=project-one&scopeId=node-one");
      assert.equal(invalidMetricScope.status, 400);
      assert.equal(invalidMetricScope.body.error, "simulation metrics scopeType is required when scopeId is provided");

      const rollup = await request(
        "/api/simulation-runs/run-route/metrics/rollup?projectId=project-one&metricKey=queue.backlog_rows&aggregation=sum&bucketSizeTicks=1&scopeType=node&scopeId=embedding-node"
      );
      assert.equal(rollup.status, 200);
      assert.equal(rollup.body.kind, "simulation_metric_rollup");
      assert.equal((rollup.body.points as JsonObject[])[0]?.value, 25000);
      assert.equal(rollup.body.sourceMetricCount, 1);
      assert.equal(rollup.body.sourceTruncated, false);

      const series = await request(
        "/api/simulation-runs/run-route/metric-series?projectId=project-one&metricKey=queue.backlog_rows&aggregation=latest&bucketSizeTicks=1&scopeType=node&scopeId=embedding-node"
      );
      assert.equal(series.status, 200);
      assert.equal(series.body.kind, "simulation_metric_series");
      assert.equal((series.body.points as JsonObject[])[0]?.value, 25000);
      assert.equal(series.body.sourceMetricCount, 1);
      assert.equal(series.body.sourceTruncated, false);

      const invalidSeriesScope = await request(
        "/api/simulation-runs/run-route/metric-series?projectId=project-one&metricKey=queue.backlog_rows&aggregation=sum&bucketSizeTicks=1&scopeId=embedding-node"
      );
      assert.equal(invalidSeriesScope.status, 400);
      assert.equal(invalidSeriesScope.body.error, "simulation metric series scopeType is required when scopeId is provided");

      const invalidRollupScope = await request(
        "/api/simulation-runs/run-route/metrics/rollup?projectId=project-one&metricKey=queue.backlog_rows&aggregation=sum&bucketSizeTicks=1&scopeId=embedding-node"
      );
      assert.equal(invalidRollupScope.status, 400);
      assert.equal(invalidRollupScope.body.error, "simulation metric rollup scopeType is required when scopeId is provided");

      const state = await request("/api/simulation-runs/run-route/state?projectId=project-one&objectTypeId=pipeline_node");
      assert.equal(state.status, 200);
      const stateRows = state.body.items as JsonObject[];
      assert.equal(stateRows[0]?.objectId, "embedding-node");
      assert.equal((stateRows[0]?.derivedMetrics as JsonObject).utilization, 0.98);

      const spatialRegions = await request(
        "/api/simulation-runs/run-route/spatial/regions?projectId=project-one&objectTypeId=pipeline_node"
      );
      assert.equal(spatialRegions.status, 200);
      assert.equal(spatialRegions.body.kind, "simulation_spatial_regions");
      assert.equal(spatialRegions.body.sourceStateCount, 1);
      assert.equal(spatialRegions.body.sourceTruncated, false);
      const regions = spatialRegions.body.regions as JsonObject[];
      assert.equal(regions[0]?.regionId, "north");
      assert.equal(regions[0]?.memberCount, 1);
      assert.deepEqual(regions[0]?.zoneIds, ["zone-north"]);

      const spatial = await request(
        "/api/simulation-runs/run-route/spatial/regions/north/members?projectId=project-one&objectTypeId=pipeline_node"
      );
      assert.equal(spatial.status, 200);
      assert.equal(spatial.body.kind, "simulation_spatial_region_membership");
      assert.equal(spatial.body.sourceStateCount, 1);
      assert.equal(spatial.body.sourceTruncated, false);
      const members = spatial.body.members as JsonObject[];
      assert.equal(members[0]?.objectId, "embedding-node");
      assert.equal(members[0]?.regionId, "north");
      assert.equal(members[0]?.zoneId, "zone-north");

      const proposalEvidence = await request(
        "/api/simulation-runs/run-route/proposal-evidence?projectId=project-one&eventType=pipeline.queue.backlog_changed&metricKey=queue.backlog_rows&objectTypeId=pipeline_node"
      );
      assert.equal(proposalEvidence.status, 200);
      assert.equal(proposalEvidence.body.kind, "simulation_proposal_evidence");
      const evidence = proposalEvidence.body.evidence as JsonObject;
      assert.equal(evidence.runId, "run-route");
      assert.equal(evidence.scenarioId, "scenario-route");
      assert.equal((evidence.eventIds as unknown[]).length, 1);
      assert.equal((evidence.metricIds as unknown[]).length, 1);
      assert.equal((evidence.objectStateRefs as unknown[]).length, 1);
    }, {
      simulation,
      auth: authService("member_user"),
      projects: projectService("member", "member_user")
    });
  });

  it("passes ObjectSet use access into run snapshot materialization after project write access", async () => {
    const materializeCalls: SimulationSnapshotMaterializeInput[] = [];
    const simulation = createPlatformSimulationService({
      adapters: {
        snapshotMaterializer: {
          mode: "object_set",
          async materialize(input) {
            materializeCalls.push(input);
            return {
              snapshotId: "snapshot-route-object-set",
              sourceSavedObjectSetId: input.scenario.savedObjectSetId,
              objectCount: 1,
              linkCount: 0,
              frozenAt: "2026-06-25T00:00:00.000Z"
            };
          }
        }
      }
    });
    await simulation.createScenario({
      scenarioId: "scenario-object-access",
      name: "Object access",
      savedObjectSetId: "saved-set-one"
    }, {
      projectId: "project-one",
      organizationId: DEFAULT_PLATFORM_ORGANIZATION_ID,
      spaceId: DEFAULT_PLATFORM_SPACE_ID
    });

    await withSimulationApi(async ({ request }) => {
      const createdRun = await request("/api/simulations/scenarios/scenario-object-access/runs?projectId=project-one", {
        method: "POST",
        body: {
          runId: "run-object-access"
        }
      });

      assert.equal(createdRun.status, 200);
      assert.equal(materializeCalls.length, 1);
      assert.equal(materializeCalls[0]?.objectSetAccess?.mode, "use");
      assert.equal(materializeCalls[0]?.objectSetAccess?.projectId, "project-one");
      assert.equal(materializeCalls[0]?.objectSetAccess?.principal?.id, "member_user");
      assert.deepEqual(materializeCalls[0]?.objectSetAccess?.principal?.permissions, ["object-set:use"]);
    }, {
      simulation,
      auth: authService("member_user", ["object-set:use"]),
      projects: projectService("member", "member_user")
    });
  });
});

function simulationServiceSpy(delegate = createPlatformSimulationService()): {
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

async function withSimulationApi(
  run: (context: { request: (path: string, options?: ApiRequestOptions) => Promise<ApiResponse> }) => Promise<void>,
  services: {
    auth?: PlatformAuthService;
    objects?: Pick<PlatformObjectService, "getSavedObjectSet">;
    projects?: PlatformProjectService;
    simulation: PlatformSimulationService;
    workerJobEnqueues?: SimulationWorkerJobEnqueueRouteService;
    workerJobQueries?: SimulationWorkerJobQueryRouteService;
  }
) {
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
        const headers = {
          ...(options.body === undefined ? {} : { "Content-Type": "application/json" }),
          ...(options.headers ?? {})
        };
        const response = await fetch(`http://127.0.0.1:${port}${path}`, {
          method: options.method ?? "GET",
          headers,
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

function authService(userId: string, permissions: string[] = []): PlatformAuthService {
  const user = authUser(userId);
  const session: PlatformAuthSessionResponse = {
    ok: true,
    authenticated: true,
    user: {
      ...user,
      permissions
    },
    principal: {
      id: user.userId,
      displayName: user.displayName,
      roles: user.roles,
      groups: user.groups,
      permissions,
      source: "verified_session"
    },
    auth: {
      ok: true
    }
  } as PlatformAuthSessionResponse;
  return {
    currentSession: async () => session
  } as unknown as PlatformAuthService;
}

function authUser(userId: string): PlatformAuthUser {
  return {
    userId,
    username: userId,
    displayName: userId,
    organizationId: DEFAULT_PLATFORM_ORGANIZATION_ID,
    defaultSpaceId: DEFAULT_PLATFORM_SPACE_ID,
    status: "active",
    roles: [],
    groups: [],
    permissions: [],
    createdAt: "2026-06-05T00:00:00.000Z",
    updatedAt: "2026-06-05T00:00:00.000Z"
  };
}

function projectService(
  role: PlatformProjectRole,
  memberUserId: string,
  reads: ProjectAccessRead[] = []
): PlatformProjectService {
  const unused = async (): Promise<never> => {
    throw new Error("not used");
  };
  return {
    listProjects: unused,
    getProject: async (projectId, options = {}) => {
      reads.push({
        operation: "getProject",
        projectId,
        ...(options.actor ? { actor: options.actor } : {}),
        ...(options.unrestricted ? { unrestricted: true } : {})
      });
      return {
        ok: true,
        kind: "platform_project",
        generatedAt: "2026-06-05T00:00:00.000Z",
        project: options.unrestricted || options.actor === memberUserId
          ? projectRecord(projectId, memberUserId, role)
          : null
      };
    },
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

function projectRecord(projectId: string, memberUserId: string, role: PlatformProjectRole): PlatformProjectRecord {
  return {
    projectId,
    name: "Project One",
    portfolio: "Tests",
    role: "owner",
    status: "active",
    icon: "folder-close",
    createdAt: "2026-06-05T00:00:00.000Z",
    createdBy: "owner_user",
    updatedAt: "2026-06-05T00:00:00.000Z",
    updatedBy: "owner_user",
    tags: [],
    members: [{
      principalId: memberUserId,
      role,
      addedAt: "2026-06-05T00:00:00.000Z",
      addedBy: "owner_user"
    }]
  };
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
