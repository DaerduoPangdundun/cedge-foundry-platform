import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import type { SimulationWorkerResultEnvelope } from "#shared/simulation";
import type {
  PlatformObjectService,
  PlatformSimulationService
} from "../core/runtime/platform_runtime_services.js";
import type {
  PlatformAuthSessionResponse,
  PlatformAuthService,
  PlatformAuthUser
} from "../platform/identity/platform_auth.js";
import {
  DEFAULT_PLATFORM_ORGANIZATION_ID,
  DEFAULT_PLATFORM_SPACE_ID
} from "../platform/identity/platform_auth.js";
import type { SimulationWorkerRegistrationService } from "../platform/simulation/simulation_worker_registration_service.js";
import type {
  PlatformProjectRecord,
  PlatformProjectRole,
  PlatformProjectService
} from "../platform/projects/platform_project_contract.js";
import { createMemorySimulationWorkerStores } from "../platform/simulation/memory_simulation_worker_store.js";
import { createMemorySimulationWorkerOutputReplaySource } from "../platform/simulation/memory_simulation_worker_output_replay_source.js";
import { createPlatformSimulationService } from "../platform/simulation/platform_simulation.js";
import { createMemorySimulationStore } from "../platform/simulation/simulation_store.js";
import { createSimulationWorkerCallbackRuntimeHandler } from "../platform/simulation/simulation_worker_callback_runtime_handler.js";
import { createSimulationWorkerClaimRuntimeHandler } from "../platform/simulation/simulation_worker_claim_runtime_handler.js";
import { createSimulationWorkerJobEnqueueRuntimeHandler } from "../platform/simulation/simulation_worker_job_enqueue_runtime_handler.js";
import { createSimulationWorkerJobEnqueueService } from "../platform/simulation/simulation_worker_job_enqueue_service.js";
import { createSimulationWorkerJobQueryRuntimeHandler } from "../platform/simulation/simulation_worker_job_query_runtime_handler.js";
import { createSimulationWorkerJobQueryService } from "../platform/simulation/simulation_worker_job_query_service.js";
import {
  createSimulationWorkerOutputReplayQueryRuntimeHandler
} from "../platform/simulation/simulation_worker_output_replay_query_runtime_handler.js";
import { createSimulationWorkerResultQueryRuntimeHandler } from "../platform/simulation/simulation_worker_result_query_runtime_handler.js";
import { createSimulationWorkerResultQueryService } from "../platform/simulation/simulation_worker_result_query_service.js";
import {
  handleSimulationRoutes,
  type SimulationWorkerCallbackRouteService,
  type SimulationWorkerClaimRouteService,
  type SimulationWorkerJobEnqueueRouteService,
  type SimulationWorkerJobQueryRouteService,
  type SimulationWorkerOutputReplayQueryRouteService,
  type SimulationWorkerResultQueryRouteService
} from "./simulation.js";

export type JsonObject = Record<string, unknown>;

export interface ApiResponse {
  body: JsonObject;
  status: number;
}

export interface ApiRequestOptions {
  body?: unknown;
  headers?: Record<string, string>;
  method?: string;
}

export function closedLoopRuntimeFixture() {
  const ledger = createMemorySimulationStore();
  const workerStores = createMemorySimulationWorkerStores();
  const outputReplays = createMemorySimulationWorkerOutputReplaySource("closed-loop-output-replay");
  const simulation = createPlatformSimulationService({
    store: ledger,
    storePersistence: "memory"
  });
  const workerClaims = createSimulationWorkerClaimRuntimeHandler({
    tokenId: () => "lease-token",
    workerStores
  });
  return {
    ledger,
    outputReplayQueries: createSimulationWorkerOutputReplayQueryRuntimeHandler({
      ledger,
      results: workerStores.results,
      sources: [outputReplays]
    }),
    resultQueries: createSimulationWorkerResultQueryRuntimeHandler({
      ledger,
      queryService: createSimulationWorkerResultQueryService({
        results: workerStores.results
      })
    }),
    workerStores,
    routes: {
      simulation,
      workerCallbacks: createSimulationWorkerCallbackRuntimeHandler({
        ledger,
        outputReplays,
        workerStores
      }),
      workerClaims,
      workerRegistrations: workerClaims,
      workerJobEnqueues: createSimulationWorkerJobEnqueueRuntimeHandler({
        enqueueService: createSimulationWorkerJobEnqueueService({
          jobs: workerStores.jobs,
          now: () => "2026-06-25T00:00:00.000Z"
        }),
        ledger
      }),
      workerJobQueries: createSimulationWorkerJobQueryRuntimeHandler({
        ledger,
        queryService: createSimulationWorkerJobQueryService({
          jobs: workerStores.jobs
        })
      }),
      workerOutputReplayQueries: createSimulationWorkerOutputReplayQueryRuntimeHandler({
        ledger,
        results: workerStores.results,
        sources: [outputReplays]
      }),
      workerResultQueries: createSimulationWorkerResultQueryRuntimeHandler({
        ledger,
        queryService: createSimulationWorkerResultQueryService({
          results: workerStores.results
        })
      })
    }
  };
}

export async function withSimulationApi(
  run: (context: { request: (path: string, options?: ApiRequestOptions) => Promise<ApiResponse> }) => Promise<void>,
  services: {
    auth?: PlatformAuthService;
    objects?: Pick<PlatformObjectService, "getSavedObjectSet"> & Partial<Pick<PlatformObjectService, "get">>;
    projects?: PlatformProjectService;
    simulation: PlatformSimulationService;
    workerCallbacks?: SimulationWorkerCallbackRouteService;
    workerClaims?: SimulationWorkerClaimRouteService;
    workerRegistrations?: SimulationWorkerRegistrationService;
    workerJobEnqueues?: SimulationWorkerJobEnqueueRouteService;
    workerJobQueries?: SimulationWorkerJobQueryRouteService;
    workerOutputReplayQueries?: SimulationWorkerOutputReplayQueryRouteService;
    workerResultQueries?: SimulationWorkerResultQueryRouteService;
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
          body: await response.json() as JsonObject,
          status: response.status
        };
      }
    });
  } finally {
    await close(server);
  }
}

export async function createScenarioAndRun(
  request: (path: string, options?: ApiRequestOptions) => Promise<ApiResponse>,
  input: { runId: string; scenarioId: string }
): Promise<void> {
  const scenario = await request("/api/simulations/scenarios?projectId=project-one", {
    method: "POST",
    body: {
      name: input.scenarioId,
      profile: "throughput",
      scenarioId: input.scenarioId
    }
  });
  assert.equal(scenario.status, 200);

  const run = await request(`/api/simulations/scenarios/${input.scenarioId}/runs?projectId=project-one`, {
    method: "POST",
    body: {
      clockMode: "manual",
      runId: input.runId
    }
  });
  assert.equal(run.status, 200);
}

export function workerResultEnvelope(
  patch: Partial<SimulationWorkerResultEnvelope> = {}
): SimulationWorkerResultEnvelope {
  return {
    diagnostics: [],
    events: [{ eventType: "closed.loop.event", payload: { ok: true } }],
    jobId: "job-one",
    metrics: [{ metricKey: "closed.loop.metric", metricValue: 7 }],
    runId: "run-one",
    statePatches: [{
      objectId: "zone-one",
      objectTypeId: "city_zone",
      state: { value: 42 }
    }],
    status: "completed",
    tickIndex: 1,
    workerVersion: "minimal-closed-loop-test",
    ...patch
  };
}

export function simulationServiceSpy(delegate = createPlatformSimulationService()): {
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


export function authService(userId: string, permissions: string[] = []): PlatformAuthService {
  const user = authUser(userId);
  const session: PlatformAuthSessionResponse = {
    ok: true,
    authenticated: true,
    user: {
      ...user,
      permissions
    },
    session: {
      organizationId: DEFAULT_PLATFORM_ORGANIZATION_ID,
      spaceId: DEFAULT_PLATFORM_SPACE_ID,
      assurance: "multi_factor"
    } as PlatformAuthSessionResponse["session"],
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

export function projectService(role: PlatformProjectRole, memberUserId: string): PlatformProjectService {
  const unused = async (): Promise<never> => {
    throw new Error("not used");
  };
  return {
    listProjects: unused,
    getProject: async (projectId, options = {}) => ({
      ok: true,
      kind: "platform_project",
      generatedAt: "2026-06-05T00:00:00.000Z",
      project: options.unrestricted || options.actor === memberUserId
        ? projectRecord(projectId, memberUserId, role)
        : null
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
