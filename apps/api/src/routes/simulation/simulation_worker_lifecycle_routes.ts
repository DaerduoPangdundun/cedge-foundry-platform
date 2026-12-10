import type { IncomingMessage, ServerResponse } from "node:http";
import { z } from "zod";
import type {
  SimulationWorkerCallbackResponse,
  SimulationWorkerClaimRequest,
  SimulationWorkerClaimResponse,
  SimulationWorkerHeartbeatRequest,
  SimulationWorkerJobEnqueueRequest,
  SimulationWorkerJobEnqueueResponse,
  SimulationWorkerJobListResponse,
  SimulationWorkerJobResponse,
  SimulationWorkerRegistrationRequest,
  SimulationWorkerResultEnvelope
} from "#shared/simulation";
import {
  SIMULATION_WORKER_HEARTBEAT_ROUTE,
  SIMULATION_WORKER_OWNER_HEADER,
  SIMULATION_WORKER_REGISTRATIONS_ROUTE,
  SIMULATION_WORKER_TOKEN_HEADER
} from "#shared/simulation";
import type { SimulationWorkerJobStatus } from "../../platform/simulation/workers/contracts/simulation_worker_job_lifecycle.js";
import { sendJson } from "../../http/http.js";
import {
  HttpRouteError,
  matchRoutePath,
  readJsonBodyWithSchema,
  readOptionalPositiveIntegerQueryParam,
  readPositiveIntegerQueryParam,
  sendRouteError
} from "../../http/route_helpers.js";
import {
  requestIdSchema,
  requestIsoTimestampSchema,
  requestNonNegativeIntegerSchema,
  requestPositiveIntegerSchema,
  requestRequiredTextSchema,
  requestStrictObject
} from "../../http/request_schema.js";
import {
  PLATFORM_PERMISSION_SIMULATION_WORKER_EXECUTE,
  type PlatformAuthService
} from "../../platform/identity/platform_auth.js";
import {
  normalizeSimulationWorkerCallbackRequest,
  type NormalizedSimulationWorkerCallbackRequest
} from "../../platform/simulation/workers/process/simulation_worker_callback_contract.js";
import {
  normalizeSimulationWorkerClaimRequest,
  type NormalizedSimulationWorkerClaimRequest
} from "../../platform/simulation/workers/process/simulation_worker_claim_contract.js";
import type { SimulationWorkerRegistrationService } from "../../platform/simulation/workers/services/simulation_worker_registration_service.js";
import type { PlatformProjectAccessOptions } from "../../platform/projects/platform_project_contract.js";
import {
  projectContextFiltersFromUrl,
  type PlatformProjectContextFilters
} from "../../platform/projects/access/project_context_filtering.js";
import type { PlatformTenantScope } from "../../platform/tenancy/platform_tenant_scope.js";
import {
  requireRoutePermission
} from "../route_auth.js";
import {
  type RouteProjectAccessMode,
  type RouteProjectAccessResult
} from "../access/route_project_access.js";
import { matchSimulationWorkerCallbackRoute } from "./simulation_worker_callback_route_contract.js";
import { matchSimulationWorkerClaimRoute } from "./simulation_worker_claim_route_contract.js";
import { matchSimulationWorkerJobEnqueueRoute } from "./simulation_worker_job_enqueue_route_contract.js";
import { matchSimulationWorkerJobQueryRoute } from "./simulation_worker_job_query_route_contract.js";
import { matchSimulationWorkerOutputReplayQueryRoute } from "./simulation_worker_output_replay_query_route_contract.js";
import { matchSimulationWorkerResultQueryRoute } from "./simulation_worker_result_query_route_contract.js";

export type SimulationWorkerRouteScope =
  PlatformProjectContextFilters & PlatformProjectAccessOptions & PlatformTenantScope;

const simulationWorkerCapabilitySchema = requestStrictObject({
  schemaVersion: z.literal("platform.simulation-worker-profile-capability/v1"),
  profileId: requestIdSchema,
  profileVersion: requestRequiredTextSchema,
  manifestDigest: requestRequiredTextSchema,
  executionInputSchemaVersion: requestRequiredTextSchema,
  exchangeInputSchemaVersion: requestRequiredTextSchema,
  projectionSchemaVersion: requestRequiredTextSchema,
  rulePack: requestStrictObject({ id: requestIdSchema, version: requestRequiredTextSchema })
});

const simulationWorkerJobEnqueueRequestSchema: z.ZodType<SimulationWorkerJobEnqueueRequest> = requestStrictObject({
  inputHash: requestRequiredTextSchema.optional(),
  jobId: requestIdSchema.optional(),
  maxAttempts: requestPositiveIntegerSchema.max(100).optional(),
  rulePackId: requestIdSchema.optional(),
  tickIndex: requestPositiveIntegerSchema.optional()
});

const simulationWorkerRegistrationRequestSchema: z.ZodType<SimulationWorkerRegistrationRequest> = requestStrictObject({
  schemaVersion: z.literal("platform.simulation-worker-registration/v1"),
  workerId: requestIdSchema,
  workerVersion: requestRequiredTextSchema,
  capabilities: z.array(simulationWorkerCapabilitySchema).max(10_000),
  labels: z.record(z.string(), z.string().max(4_096)).refine((value) => Object.keys(value).length <= 1_000, "too many labels").optional(),
  maxConcurrency: requestPositiveIntegerSchema.max(100_000).optional(),
  poolId: requestIdSchema.optional()
});

const simulationWorkerHeartbeatRequestSchema: z.ZodType<SimulationWorkerHeartbeatRequest> = requestStrictObject({
  schemaVersion: z.literal("platform.simulation-worker-heartbeat/v1"),
  leaseId: requestIdSchema,
  status: z.enum(["ready", "draining", "blocked"]),
  capabilityKeys: z.array(requestRequiredTextSchema).max(10_000)
});

const simulationWorkerClaimRequestSchema: z.ZodType<SimulationWorkerClaimRequest> = requestStrictObject({
  capabilities: z.array(simulationWorkerCapabilitySchema).max(10_000).optional(),
  leaseMs: requestPositiveIntegerSchema.max(300_000).optional(),
  registrationLeaseId: requestIdSchema.optional(),
  runId: requestIdSchema.optional(),
  scenarioId: requestIdSchema.optional(),
  tickIndex: z.union([requestPositiveIntegerSchema, z.string().trim().regex(/^[1-9]\d*$/).max(32)]).optional(),
  workerId: requestIdSchema.optional()
});

const simulationWorkerResultEnvelopeSchema = requestStrictObject({
  jobId: requestIdSchema,
  runId: requestIdSchema,
  tickIndex: requestPositiveIntegerSchema,
  status: z.enum(["completed", "failed"]),
  workerVersion: requestRequiredTextSchema,
  events: z.array(z.record(z.string(), z.json())).max(100_000).optional(),
  metrics: z.array(z.record(z.string(), z.json())).max(100_000).optional(),
  statePatches: z.array(z.record(z.string(), z.json())).max(100_000).optional(),
  diagnostics: z.array(z.union([
    z.string().max(4_096),
    z.record(z.string(), z.json())
  ])).max(100_000).optional(),
  inputHash: requestRequiredTextSchema.optional(),
  outputHash: requestRequiredTextSchema.optional(),
  durationMs: requestNonNegativeIntegerSchema.optional(),
  completedAt: requestIsoTimestampSchema.optional()
});

export interface SimulationWorkerCallbackRouteService {
  handleCallback(input: {
    actor?: string;
    callback: NormalizedSimulationWorkerCallbackRequest;
    scope: SimulationWorkerRouteScope;
  }): Promise<SimulationWorkerCallbackResponse>;
}

export interface SimulationWorkerClaimRouteService {
  claimNextJob(input: {
    actor?: string;
    request: NormalizedSimulationWorkerClaimRequest;
    scope: SimulationWorkerRouteScope;
  }): Promise<SimulationWorkerClaimResponse>;
}

export interface SimulationWorkerJobEnqueueRouteService {
  enqueueNextTickJob(input: {
    actor?: string;
    runId: string;
    scope: SimulationWorkerRouteScope;
    body: SimulationWorkerJobEnqueueRequest;
  }): Promise<SimulationWorkerJobEnqueueResponse>;
}

export interface SimulationWorkerJobQueryRouteService {
  getJob(input: {
    actor?: string;
    jobId: string;
    runId: string;
    scope: SimulationWorkerRouteScope;
  }): Promise<SimulationWorkerJobResponse>;
  listRunJobs(input: {
    actor?: string;
    limit?: number;
    runId: string;
    scope: SimulationWorkerRouteScope;
    status?: SimulationWorkerJobStatus | SimulationWorkerJobStatus[];
    tickIndex?: number;
  }): Promise<SimulationWorkerJobListResponse>;
}

export interface SimulationWorkerResultQueryRouteService {
  getResult(input: {
    actor?: string;
    jobId?: string;
    resultId: string;
    runId: string;
    scope: SimulationWorkerRouteScope;
  }): Promise<unknown>;
  listJobResults(input: {
    actor?: string;
    jobId: string;
    limit?: number;
    runId: string;
    scope: SimulationWorkerRouteScope;
  }): Promise<unknown>;
  listTickResults(input: {
    actor?: string;
    limit?: number;
    runId: string;
    scope: SimulationWorkerRouteScope;
    tickIndex: number;
  }): Promise<unknown>;
}

export interface SimulationWorkerOutputReplayQueryRouteService {
  resolveResultReplay(input: {
    actor?: string;
    resultId: string;
    runId: string;
    scope: SimulationWorkerRouteScope;
  }): Promise<unknown>;
}

export interface SimulationWorkerLifecycleRouteContext {
  auth?: PlatformAuthService;
  workerCallbacks?: SimulationWorkerCallbackRouteService;
  workerClaims?: SimulationWorkerClaimRouteService;
  workerRegistrations?: SimulationWorkerRegistrationService;
  workerJobEnqueues?: SimulationWorkerJobEnqueueRouteService;
  workerJobQueries?: SimulationWorkerJobQueryRouteService;
  workerOutputReplayQueries?: SimulationWorkerOutputReplayQueryRouteService;
  workerResultQueries?: SimulationWorkerResultQueryRouteService;
}

export interface SimulationWorkerLifecycleRouteDependencies {
  requireProjectAccess: (
    request: IncomingMessage,
    url: URL,
    mode: RouteProjectAccessMode
  ) => Promise<RouteProjectAccessResult>;
}

export async function handleSimulationWorkerLifecycleRoutes(
  request: IncomingMessage,
  response: ServerResponse,
  url: URL,
  context: SimulationWorkerLifecycleRouteContext,
  dependencies: SimulationWorkerLifecycleRouteDependencies
): Promise<boolean> {
  let workerOutputReplayQueryMatch: ReturnType<typeof matchSimulationWorkerOutputReplayQueryRoute> | null = null;
  try {
    workerOutputReplayQueryMatch = matchSimulationWorkerOutputReplayQueryRoute(request.method ?? "", url);
  } catch (error) {
    sendRouteError(response, error);
    return true;
  }
  if (workerOutputReplayQueryMatch) {
    try {
      const access = await dependencies.requireProjectAccess(request, url, "read");
      if (!context.workerOutputReplayQueries) {
        throw publicRouteError("simulation worker output replay query handler is not configured", 501);
      }
      sendJson(response, await context.workerOutputReplayQueries.resolveResultReplay({
        actor: access.actor,
        resultId: workerOutputReplayQueryMatch.params.resultId,
        runId: workerOutputReplayQueryMatch.params.runId,
        scope: {
          ...workerOutputReplayQueryMatch.scope,
          ...access.accessOptions
        }
      }));
    } catch (error) {
      sendRouteError(response, error);
    }
    return true;
  }

  let workerResultQueryMatch: ReturnType<typeof matchSimulationWorkerResultQueryRoute> | null = null;
  try {
    workerResultQueryMatch = matchSimulationWorkerResultQueryRoute(request.method ?? "", url);
  } catch (error) {
    sendRouteError(response, error);
    return true;
  }
  if (workerResultQueryMatch) {
    try {
      const access = await dependencies.requireProjectAccess(request, url, "read");
      if (!context.workerResultQueries) {
        throw publicRouteError("simulation worker result query handler is not configured", 501);
      }
      const scope = {
        ...workerResultQueryMatch.scope,
        ...access.accessOptions
      };
      if (workerResultQueryMatch.kind === "get") {
        sendJson(response, await context.workerResultQueries.getResult({
          actor: access.actor,
          resultId: workerResultQueryMatch.params.resultId!,
          runId: workerResultQueryMatch.params.runId,
          scope
        }));
      } else if (workerResultQueryMatch.kind === "list_job") {
        sendJson(response, await context.workerResultQueries.listJobResults({
          actor: access.actor,
          jobId: workerResultQueryMatch.params.jobId!,
          limit: readPositiveIntegerQueryParam(url, "limit", 50),
          runId: workerResultQueryMatch.params.runId,
          scope
        }));
      } else {
        sendJson(response, await context.workerResultQueries.listTickResults({
          actor: access.actor,
          limit: readPositiveIntegerQueryParam(url, "limit", 50),
          runId: workerResultQueryMatch.params.runId,
          scope,
          tickIndex: workerResultQueryMatch.params.tickIndex!
        }));
      }
    } catch (error) {
      sendRouteError(response, error);
    }
    return true;
  }

  let workerJobQueryMatch: ReturnType<typeof matchSimulationWorkerJobQueryRoute> | null = null;
  try {
    workerJobQueryMatch = matchSimulationWorkerJobQueryRoute(request.method ?? "", url);
  } catch (error) {
    sendRouteError(response, error);
    return true;
  }
  if (workerJobQueryMatch) {
    try {
      const access = await dependencies.requireProjectAccess(request, url, "read");
      if (!context.workerJobQueries) {
        throw publicRouteError("simulation worker job query handler is not configured", 501);
      }
      const scope = {
        ...workerJobQueryMatch.scope,
        ...access.accessOptions
      };
      if (workerJobQueryMatch.kind === "get") {
        sendJson(response, await context.workerJobQueries.getJob({
          actor: access.actor,
          jobId: workerJobQueryMatch.params.jobId!,
          runId: workerJobQueryMatch.params.runId,
          scope
        }));
      } else {
        sendJson(response, await context.workerJobQueries.listRunJobs({
          actor: access.actor,
          limit: readPositiveIntegerQueryParam(url, "limit", 50),
          runId: workerJobQueryMatch.params.runId,
          scope,
          status: workerJobStatusFilter(url),
          tickIndex: optionalNonNegativeInteger(url, "tickIndex")
        }));
      }
    } catch (error) {
      sendRouteError(response, error);
    }
    return true;
  }

  let enqueueMatch: ReturnType<typeof matchSimulationWorkerJobEnqueueRoute> | null = null;
  try {
    enqueueMatch = matchSimulationWorkerJobEnqueueRoute(request.method ?? "", url);
  } catch (error) {
    sendRouteError(response, error);
    return true;
  }
  if (enqueueMatch) {
    try {
      const access = await dependencies.requireProjectAccess(request, url, "write");
      if (!context.workerJobEnqueues) {
        throw publicRouteError("simulation worker job enqueue handler is not configured", 501);
      }
      const body = await readJsonBodyWithSchema(request, simulationWorkerJobEnqueueRequestSchema);
      sendJson(response, await context.workerJobEnqueues.enqueueNextTickJob({
        actor: access.actor,
        body,
        runId: enqueueMatch.params.runId,
        scope: {
          ...enqueueMatch.scope,
          ...access.accessOptions
        }
      }));
    } catch (error) {
      sendRouteError(response, error);
    }
    return true;
  }

  if (url.pathname === SIMULATION_WORKER_REGISTRATIONS_ROUTE) {
    try {
      const mode = request.method === "GET" ? "read" : "write";
      if (request.method !== "GET" && request.method !== "POST") {
        throw new HttpRouteError("simulation worker registrations require GET or POST", 405);
      }
      const access = await dependencies.requireProjectAccess(request, url, mode);
      if (request.method === "POST") {
        await requireRoutePermission(
          request,
          context.auth,
          PLATFORM_PERMISSION_SIMULATION_WORKER_EXECUTE,
          "simulation worker runtime execute permission is required"
        );
      }
      if (!context.workerRegistrations) {
        throw publicRouteError("simulation worker registry is not configured", 501);
      }
      const scope = { ...projectContextFiltersFromUrl(url), ...access.accessOptions };
      if (request.method === "GET") {
        sendJson(response, await context.workerRegistrations.list({
          afterWorkerId: optionalStringParam(url, "afterWorkerId"),
          limit: readOptionalPositiveIntegerQueryParam(url, "limit"),
          scope
        }));
      } else {
        const body = await readJsonBodyWithSchema(request, simulationWorkerRegistrationRequestSchema);
        sendJson(response, await context.workerRegistrations.register({
          actor: access.actor,
          request: body,
          scope
        }));
      }
    } catch (error) {
      sendRouteError(response, error);
    }
    return true;
  }

  const heartbeatMatch = matchRoutePath(url, SIMULATION_WORKER_HEARTBEAT_ROUTE);
  if (heartbeatMatch) {
    try {
      if (request.method !== "POST") {
        throw new HttpRouteError("simulation worker heartbeat requires POST", 405);
      }
      const access = await dependencies.requireProjectAccess(request, url, "write");
      await requireRoutePermission(
        request,
        context.auth,
        PLATFORM_PERMISSION_SIMULATION_WORKER_EXECUTE,
        "simulation worker runtime execute permission is required"
      );
      if (!context.workerRegistrations) {
        throw publicRouteError("simulation worker registry is not configured", 501);
      }
      const body = await readJsonBodyWithSchema(request, simulationWorkerHeartbeatRequestSchema);
      sendJson(response, await context.workerRegistrations.heartbeat({
        actor: access.actor,
        workerId: heartbeatMatch.workerId,
        request: body,
        scope: { ...projectContextFiltersFromUrl(url), ...access.accessOptions }
      }));
    } catch (error) {
      sendRouteError(response, error);
    }
    return true;
  }

  let claimMatch: ReturnType<typeof matchSimulationWorkerClaimRoute> | null = null;
  try {
    claimMatch = matchSimulationWorkerClaimRoute(request.method ?? "", url);
  } catch (error) {
    sendRouteError(response, error);
    return true;
  }
  if (claimMatch) {
    try {
      const access = await dependencies.requireProjectAccess(request, url, "write");
      await requireRoutePermission(
        request,
        context.auth,
        PLATFORM_PERMISSION_SIMULATION_WORKER_EXECUTE,
        "simulation worker runtime execute permission is required"
      );
      if (!context.workerClaims) {
        throw publicRouteError("simulation worker claim handler is not configured", 501);
      }
      const body = await readJsonBodyWithSchema(request, simulationWorkerClaimRequestSchema);
      const claim = normalizeSimulationWorkerClaimRequest({
        body,
        fallbackWorkerId: body.workerId ?? headerText(request, SIMULATION_WORKER_OWNER_HEADER) ?? access.actor
      });
      sendJson(response, await context.workerClaims.claimNextJob({
        actor: access.actor,
        request: claim,
        scope: {
          ...claimMatch.scope,
          ...access.accessOptions
        }
      }));
    } catch (error) {
      sendRouteError(response, error);
    }
    return true;
  }

  let callbackMatch: ReturnType<typeof matchSimulationWorkerCallbackRoute> | null = null;
  try {
    callbackMatch = matchSimulationWorkerCallbackRoute(request.method ?? "", url);
  } catch (error) {
    sendRouteError(response, error);
    return true;
  }
  if (callbackMatch) {
    try {
      const access = await dependencies.requireProjectAccess(request, url, "write");
      await requireRoutePermission(
        request,
        context.auth,
        PLATFORM_PERMISSION_SIMULATION_WORKER_EXECUTE,
        "simulation worker runtime execute permission is required"
      );
      if (!context.workerCallbacks) {
        throw publicRouteError("simulation worker callback handler is not configured", 501);
      }
      const body = await readJsonBodyWithSchema(request, simulationWorkerResultEnvelopeSchema) as SimulationWorkerResultEnvelope;
      const callback = normalizeSimulationWorkerCallbackRequest({
        actor: access.actor,
        body,
        leaseOwner: headerText(request, SIMULATION_WORKER_OWNER_HEADER),
        leaseToken: headerText(request, SIMULATION_WORKER_TOKEN_HEADER),
        params: callbackMatch.params,
        receivedAt: new Date().toISOString()
      });
      sendJson(response, await context.workerCallbacks.handleCallback({
        actor: access.actor,
        callback,
        scope: {
          ...callbackMatch.scope,
          ...access.accessOptions
        }
      }));
    } catch (error) {
      sendRouteError(response, error);
    }
    return true;
  }

  return false;
}

function publicRouteError(message: string, status: number): HttpRouteError & { publicMessage: string } {
  return Object.assign(new HttpRouteError(message, status), { publicMessage: message });
}

function optionalNonNegativeInteger(url: URL, name: string): number | undefined {
  const value = url.searchParams.get(name);
  if (value === null || value.trim() === "") return undefined;
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 0) {
    throw new HttpRouteError(`${name} must be a non-negative integer`, 400);
  }
  return parsed;
}

function optionalStringParam(url: URL, name: string): string | undefined {
  const value = url.searchParams.get(name);
  return value?.trim() || undefined;
}

function headerText(request: IncomingMessage, name: string): string | undefined {
  const value = request.headers[name];
  const text = Array.isArray(value) ? value[0] : value;
  return text?.trim() || undefined;
}

const SIMULATION_WORKER_JOB_STATUSES = new Set<SimulationWorkerJobStatus>([
  "cancelled",
  "conflict",
  "expired",
  "failed",
  "leased",
  "queued",
  "retry_wait",
  "succeeded"
]);

function workerJobStatusFilter(url: URL): SimulationWorkerJobStatus | SimulationWorkerJobStatus[] | undefined {
  const statuses = url.searchParams.getAll("status")
    .flatMap((value) => value.split(","))
    .map((value) => value.trim())
    .filter(Boolean);
  if (!statuses.length) return undefined;
  const normalized = Array.from(new Set(statuses.map((status) => {
    if (!SIMULATION_WORKER_JOB_STATUSES.has(status as SimulationWorkerJobStatus)) {
      throw new HttpRouteError("simulation worker job status is invalid", 400);
    }
    return status as SimulationWorkerJobStatus;
  })));
  return normalized.length === 1 ? normalized[0] : normalized;
}
