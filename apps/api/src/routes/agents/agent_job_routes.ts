import type { IncomingMessage, ServerResponse } from "node:http";
import { z } from "zod";
import type {
  PlatformAgentContextCompactionReadiness,
  PlatformAgentJobCancelRequest,
  PlatformAgentJobListCursor,
  PlatformAgentJobProgressCursor,
  PlatformAgentJobProgressResponse,
  PlatformAgentJobResponse,
  PlatformAgentJobsDiagnostics,
  PlatformAgentJobsResponse,
  PlatformAgentJobRuntimeContinuationExecution,
  PlatformAgentJobRuntimeContinuationSnapshot,
  PlatformAgentResumeRecoveryPolicy,
  PlatformAgentRunnerHandoffIntegrity,
  PlatformAgentRunnerHandoffRecordRequest,
  PlatformAgentRuntimeDynamicNodeQueueItem
} from "#shared/agents";
import {
  platformAgentResumeRecoveryPolicy,
  platformAgentRunnerHandoffIntegrity
} from "#shared/agents";
import type {
  PlatformAgentJobProgressPublication,
  PlatformAgentJobProgressSubscription
} from "../../platform/agents/platform_agent_contract.js";
import {
  platformAgentJobRuntimeContinuationExecution,
  platformAgentJobRuntimeContinuationSnapshot
} from "../../platform/agents/runtime/platform_agent_runtime_continuation.js";
import {
  platformAgentContextCompactionReadiness
} from "../../platform/agents/context/platform_agent_context_compaction.js";
import {
  platformAgentJobRuntimeDynamicNodeQueueItems,
  platformAgentJobsRuntimeDynamicNodeQueueItems,
  platformAgentJobRuntimeDynamicSubplanSnapshot,
  platformAgentJobRuntimeDynamicSubplanSnapshots
} from "../../platform/agents/runtime/platform_agent_runtime_dynamic_subplan.js";
import {
  HttpRouteError,
  matchRoutePath,
  readJsonBodyWithSchema,
  readPositiveIntegerQueryParam
} from "../../http/route_helpers.js";
import { requestIdSchema, requestStrictObject, requestTextSchema } from "../../http/request_schema.js";
import { sendJson } from "../../http/http.js";
import { requireRouteUser } from "../route_auth.js";
import {
  applyAgentResourceScope,
  currentAgentObjectSecurityContext,
  currentAgentReadFilters,
  type AgentRouteContext,
  requireAgentProjectAccess,
  requireAgentResourceScope,
  withVerifiedAgentProjectAccess,
  withCurrentAgentActor
} from "./agent_route_common.js";
import { agentRequestBodyScopeShape } from "./agent_request_schemas.js";

const agentRunnerHandoffRecordRequestSchema = requestStrictObject({
  ...agentRequestBodyScopeShape,
  actor: requestIdSchema.optional(),
  runnerHandoff: z.record(z.string(), z.json())
});

const agentJobCancelRequestSchema = requestStrictObject({
  ...agentRequestBodyScopeShape,
  actor: requestIdSchema.optional(),
  reason: requestTextSchema.optional()
});

const AGENT_JOB_TERMINAL_STATUSES = new Set(["completed", "failed", "canceled"]);
const AGENT_JOB_PROGRESS_EVENT_HISTORY_LIMIT = 100;

function readAgentJobListCursor(url: URL): PlatformAgentJobListCursor | undefined {
  const updatedAt = url.searchParams.get("cursorUpdatedAt")?.trim() || undefined;
  const jobId = url.searchParams.get("cursorJobId")?.trim() || undefined;
  if (!updatedAt && !jobId) return undefined;
  if (!updatedAt || !jobId || Number.isNaN(Date.parse(updatedAt))) {
    throw new HttpRouteError("agent job list cursor requires cursorUpdatedAt and cursorJobId", 400);
  }
  return { updatedAt, jobId };
}

function recordValue(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {};
}

function readBooleanQueryParam(url: URL, name: string): boolean {
  const value = url.searchParams.get(name)?.trim().toLowerCase();
  return value === "1" || value === "true" || value === "yes";
}

function agentJobProgressCursor(
  events: Array<{ eventId: string }> | undefined,
  afterEventId?: string
): PlatformAgentJobProgressCursor {
  const eventCount = events?.length ?? 0;
  const eventHistoryCapped = eventCount >= AGENT_JOB_PROGRESS_EVENT_HISTORY_LIMIT;
  const afterEventIdFound = afterEventId
    ? Boolean(events?.some((event) => event.eventId === afterEventId))
    : undefined;
  return {
    ...(events?.[0]?.eventId ? { firstEventId: events[0].eventId } : {}),
    ...(events?.at(-1)?.eventId ? { lastEventId: events.at(-1)?.eventId } : {}),
    eventCount,
    eventHistoryLimit: AGENT_JOB_PROGRESS_EVENT_HISTORY_LIMIT,
    eventHistoryCapped,
    ...(afterEventId ? {
      afterEventId,
      afterEventIdFound,
      replayGap: eventHistoryCapped && !afterEventIdFound
    } : {})
  };
}

function agentJobProgressEventsAfter<T extends { eventId: string }>(
  events: T[] | undefined,
  afterEventId?: string
): T[] {
  if (!events?.length) return [];
  if (!afterEventId) return events;
  const afterIndex = events.findIndex((event) => event.eventId === afterEventId);
  return afterIndex >= 0 ? events.slice(afterIndex + 1) : events;
}

function agentJobRuntimeContinuationSnapshots(
  jobs: Array<{ jobId: string; progress?: PlatformAgentJobProgressResponse["progress"] }>
): Record<string, PlatformAgentJobRuntimeContinuationSnapshot> | undefined {
  const snapshots: Record<string, PlatformAgentJobRuntimeContinuationSnapshot> = {};
  for (const job of jobs) {
    const snapshot = platformAgentJobRuntimeContinuationSnapshot(job.progress);
    if (snapshot) snapshots[job.jobId] = snapshot;
  }
  return Object.keys(snapshots).length ? snapshots : undefined;
}

function agentJobContextCompactionReadinessForResponse(
  job: { progress?: PlatformAgentJobProgressResponse["progress"] } | null | undefined
): PlatformAgentContextCompactionReadiness | undefined {
  const compaction = job?.progress?.contextCompaction;
  return compaction ? platformAgentContextCompactionReadiness(compaction) : undefined;
}

function agentJobContextCompactionReadiness(
  jobs: Array<{ jobId: string; progress?: PlatformAgentJobProgressResponse["progress"] }>
): Record<string, PlatformAgentContextCompactionReadiness> | undefined {
  const readiness: Record<string, PlatformAgentContextCompactionReadiness> = {};
  for (const job of jobs) {
    const snapshot = agentJobContextCompactionReadinessForResponse(job);
    if (snapshot) readiness[job.jobId] = snapshot;
  }
  return Object.keys(readiness).length ? readiness : undefined;
}

function agentJobRunnerHandoffIntegrityForResponse(
  job: { progress?: PlatformAgentJobProgressResponse["progress"] } | null | undefined,
  options: { resumeRecovery?: PlatformAgentResumeRecoveryPolicy } = {}
): PlatformAgentRunnerHandoffIntegrity | undefined {
  const handoff = job?.progress?.runnerHandoff;
  if (!handoff) return undefined;
  return platformAgentRunnerHandoffIntegrity(handoff, {
    resumeRecovery: options.resumeRecovery
  });
}

function agentJobRunnerHandoffIntegrity(
  jobs: Array<{ jobId: string; progress?: PlatformAgentJobProgressResponse["progress"] }>,
  contextCompactionReadiness?: Record<string, PlatformAgentContextCompactionReadiness>
): Record<string, PlatformAgentRunnerHandoffIntegrity> | undefined {
  const integrity: Record<string, PlatformAgentRunnerHandoffIntegrity> = {};
  for (const job of jobs) {
    const resumeRecovery = agentJobResumeRecoveryForResponse(job, {
      contextCompactionReadiness: contextCompactionReadiness?.[job.jobId]
    });
    const snapshot = agentJobRunnerHandoffIntegrityForResponse(job, { resumeRecovery });
    if (snapshot) integrity[job.jobId] = snapshot;
  }
  return Object.keys(integrity).length ? integrity : undefined;
}

function agentJobRuntimeContinuationExecutionForResponse(
  job: { progress?: PlatformAgentJobProgressResponse["progress"] } | null | undefined
): PlatformAgentJobRuntimeContinuationExecution | undefined {
  const execution = platformAgentJobRuntimeContinuationExecution(job);
  return execution.consumed ? execution : undefined;
}

function agentJobRuntimeContinuationExecutions(
  jobs: Array<{ jobId: string; progress?: PlatformAgentJobProgressResponse["progress"] }>
): Record<string, PlatformAgentJobRuntimeContinuationExecution> | undefined {
  const executions: Record<string, PlatformAgentJobRuntimeContinuationExecution> = {};
  for (const job of jobs) {
    const execution = agentJobRuntimeContinuationExecutionForResponse(job);
    if (execution) executions[job.jobId] = execution;
  }
  return Object.keys(executions).length ? executions : undefined;
}

function agentJobResumeRecoveryForResponse(
  job: { progress?: PlatformAgentJobProgressResponse["progress"] } | null | undefined,
  options: {
    cursor?: PlatformAgentJobProgressCursor;
    snapshotRequired?: boolean;
    contextCompactionReadiness?: PlatformAgentContextCompactionReadiness;
  } = {}
): PlatformAgentResumeRecoveryPolicy | undefined {
  const progress = job?.progress;
  if (!progress) return undefined;
  const readiness = recordValue(progress.plan?.readiness);
  const resumeHint = recordValue(progress.plan?.resumeHint);
  const cursor = options.cursor;
  return platformAgentResumeRecoveryPolicy({
    diagnosticPayloadPresent: true,
    snapshotRequired: options.snapshotRequired,
    replayGap: cursor?.replayGap,
    eventHistoryCapped: cursor?.eventHistoryCapped,
    afterEventIdFound: cursor?.afterEventIdFound,
    progressPresent: true,
    cursorPresent: Boolean(cursor),
    resumeRetryable: typeof resumeHint.retryable === "boolean" ? resumeHint.retryable : undefined,
    failedPlanNodeCount: Array.isArray(readiness.failedNodeIds) ? readiness.failedNodeIds.length : undefined,
    blockedPlanNodeCount: Array.isArray(readiness.blockedNodeIds) ? readiness.blockedNodeIds.length : undefined,
    contextCompactionReadiness: options.contextCompactionReadiness
  });
}

function agentJobsDiagnostics(
  jobs: PlatformAgentJobsResponse["jobs"],
  contextCompactionReadiness: Record<string, PlatformAgentContextCompactionReadiness> | undefined,
  runtimeContinuations: Record<string, PlatformAgentJobRuntimeContinuationSnapshot> | undefined,
  runtimeContinuationExecutions: Record<string, PlatformAgentJobRuntimeContinuationExecution> | undefined,
  runtimeDynamicSubplans: PlatformAgentJobsResponse["runtimeDynamicSubplans"] | undefined,
  runtimeDynamicNodeQueueItems: PlatformAgentRuntimeDynamicNodeQueueItem[]
): PlatformAgentJobsDiagnostics | undefined {
  if (!jobs.length) return undefined;
  const readinessValues = Object.values(contextCompactionReadiness ?? {});
  const runtimeContinuationJobs = Object.keys(runtimeContinuations ?? {}).length;
  const consumedRuntimeContinuationJobs = Object.keys(runtimeContinuationExecutions ?? {}).length;
  const dynamicSubplanJobs = Object.keys(runtimeDynamicSubplans ?? {}).length;
  const queuedJobs = jobs.filter((job) => job.status === "queued").length;
  const runningJobs = jobs.filter((job) => job.status === "running" || job.status === "cancel_requested").length;
  const terminalJobs = jobs.filter((job) => AGENT_JOB_TERMINAL_STATUSES.has(job.status)).length;
  const referenceOnlyCompactionPackets = readinessValues.filter((readiness) => readiness.referenceOnly).length;
  const nonRenderableCompactionPackets = readinessValues.filter((readiness) =>
    readiness.present && !readiness.modelRenderable
  ).length;
  const payloadMissingDynamicQueueItems = runtimeDynamicNodeQueueItems.filter((item) =>
    item.reason === "requires_model_tool_call_payload" ||
    item.standaloneExecution.reason === "requires_model_tool_call_payload"
  ).length;
  const reasons: string[] = [];
  if (queuedJobs > 0 || runningJobs > 0) reasons.push("active_jobs");
  if (runtimeContinuationJobs > 0) reasons.push("runtime_continuations");
  if (dynamicSubplanJobs > 0 || runtimeDynamicNodeQueueItems.length > 0) reasons.push("runtime_dynamic_subplans");
  if (payloadMissingDynamicQueueItems > 0) reasons.push("payload_missing_dynamic_nodes");
  if (referenceOnlyCompactionPackets > 0) reasons.push("reference_only_compaction_packets");
  const invalidCompactionPackets = readinessValues.filter((readiness) =>
    readiness.reason === "unsupported_version" || readiness.reason === "missing_summary"
  ).length;
  if (invalidCompactionPackets > 0) reasons.push("invalid_compaction_packets");
  if (terminalJobs === jobs.length && !reasons.length) reasons.push("terminal_jobs");
  const status = invalidCompactionPackets > 0
    ? "critical"
    : payloadMissingDynamicQueueItems > 0 || referenceOnlyCompactionPackets > 0
    ? "warning"
    : reasons.some((reason) => reason !== "terminal_jobs")
    ? "active"
    : "idle";
  return {
    status,
    reasons,
    totalJobs: jobs.length,
    queuedJobs,
    runningJobs,
    terminalJobs,
    compactionPackets: readinessValues.filter((readiness) => readiness.present).length,
    usableCompactionPackets: readinessValues.filter((readiness) => readiness.usable).length,
    referenceOnlyCompactionPackets,
    nonRenderableCompactionPackets,
    runtimeContinuationJobs,
    consumedRuntimeContinuationJobs,
    dynamicSubplanJobs,
    dynamicQueueItems: runtimeDynamicNodeQueueItems.length,
    executableDynamicQueueItems: runtimeDynamicNodeQueueItems.filter((item) => item.executable).length,
    claimedDynamicQueueItems: runtimeDynamicNodeQueueItems.filter((item) => item.claimed).length,
    payloadMissingDynamicQueueItems
  };
}

async function streamAgentJobProgress(
  request: IncomingMessage,
  response: ServerResponse,
  url: URL,
  context: AgentRouteContext,
  agentId: string,
  jobId: string,
  filters: import("../../platform/projects/access/project_context_filtering.js").PlatformProjectContextFilters
): Promise<void> {
  const authority = await currentAgentObjectSecurityContext(request, url, context);
  const intervalMs = Math.max(250, readPositiveIntegerQueryParam(url, "intervalMs", 1000, 10_000));
  const once = url.searchParams.get("once") === "1" || url.searchParams.get("once") === "true";
  const afterEventId = url.searchParams.get("afterEventId")?.trim() ||
    request.headers["last-event-id"]?.toString().trim();
  let closed = false;
  let resumeCursorApplied = false;
  let wroteSnapshot = false;
  const seenEventIds = new Set<string>();
  let progressSubscription: PlatformAgentJobProgressSubscription | null = null;
  let notified = false;
  let notifyWaiter: (() => void) | undefined;
  const notifyProgress = (): void => {
    notified = true;
    notifyWaiter?.();
    notifyWaiter = undefined;
  };
  const close = () => {
    closed = true;
    notifyProgress();
  };
  response.on("close", close);
  response.writeHead(200, {
    "Content-Type": "text/event-stream; charset=utf-8",
    "Cache-Control": "no-cache, no-transform",
    "Connection": "keep-alive",
    "X-Accel-Buffering": "no"
  });

  const writeEvent = (event: string, data: unknown, id?: string): void => {
    if (closed || response.destroyed) return;
    if (id) response.write(`id: ${id}\n`);
    response.write(`event: ${event}\n`);
    response.write(`data: ${JSON.stringify(data)}\n\n`);
  };

  const waitForProgressOrInterval = async (): Promise<void> => {
    if (notified) {
      notified = false;
      return;
    }
    await new Promise<void>((resolve) => {
      const timeout = setTimeout(() => {
        notifyWaiter = undefined;
        resolve();
      }, intervalMs);
      notifyWaiter = () => {
        clearTimeout(timeout);
        notified = false;
        resolve();
      };
    });
  };

  try {
    progressSubscription = await context.agents.subscribeJobProgress?.(
      agentId,
      jobId,
      filters,
      (publication: PlatformAgentJobProgressPublication) => {
        if (publication.job.agentId === agentId) notifyProgress();
      },
      authority
    ) ?? null;
    while (!closed && !response.destroyed) {
      const job = await context.agents.getJob(agentId, jobId, filters, authority);
      if (!job) {
        writeEvent("error", { error: "agent job not found" });
        break;
      }
      const events = job.progress?.events ?? [];
      const cursor = agentJobProgressCursor(events, afterEventId);
      const runtimeContinuation = platformAgentJobRuntimeContinuationSnapshot(job.progress);
      const contextCompactionReadiness = agentJobContextCompactionReadinessForResponse(job);
      const resumeRecovery = agentJobResumeRecoveryForResponse(job, {
        cursor,
        contextCompactionReadiness
      });
      const runtimeDynamicSubplan = platformAgentJobRuntimeDynamicSubplanSnapshot(job.progress);
      const runtimeDynamicNodeQueueItems = platformAgentJobRuntimeDynamicNodeQueueItems(job);
      if (!resumeCursorApplied && afterEventId) {
        const cursorIndex = events.findIndex((event) => event.eventId === afterEventId);
        if (cursorIndex >= 0) {
          for (const event of events.slice(0, cursorIndex + 1)) seenEventIds.add(event.eventId);
        }
        resumeCursorApplied = true;
      }
      const newEvents = events.filter((event) => !seenEventIds.has(event.eventId));
      const runtimeContinuationExecution = agentJobRuntimeContinuationExecutionForResponse(job);
      for (const event of newEvents) {
        seenEventIds.add(event.eventId);
        writeEvent("progress", {
          jobId: job.jobId,
          agentId: job.agentId,
          status: job.status,
          cursor,
          progress: job.progress,
          ...(contextCompactionReadiness ? { contextCompactionReadiness } : {}),
          ...(resumeRecovery ? { resumeRecovery } : {}),
          ...(runtimeContinuation ? { runtimeContinuation } : {}),
          ...(runtimeContinuationExecution ? { runtimeContinuationExecution } : {}),
          ...(runtimeDynamicSubplan ? { runtimeDynamicSubplan } : {}),
          ...(runtimeDynamicNodeQueueItems.length ? { runtimeDynamicNodeQueueItems } : {}),
          event
        }, event.eventId);
      }
      const terminal = AGENT_JOB_TERMINAL_STATUSES.has(job.status);
      if (!newEvents.length) {
        if (terminal || (!afterEventId && !wroteSnapshot)) {
          writeEvent("progress", {
            jobId: job.jobId,
            agentId: job.agentId,
            status: job.status,
            cursor,
            progress: job.progress,
            ...(contextCompactionReadiness ? { contextCompactionReadiness } : {}),
            ...(resumeRecovery ? { resumeRecovery } : {}),
            ...(runtimeContinuation ? { runtimeContinuation } : {}),
            ...(runtimeContinuationExecution ? { runtimeContinuationExecution } : {}),
            ...(runtimeDynamicSubplan ? { runtimeDynamicSubplan } : {}),
            ...(runtimeDynamicNodeQueueItems.length ? { runtimeDynamicNodeQueueItems } : {})
          });
          wroteSnapshot = true;
        } else {
          writeEvent("heartbeat", {
            jobId: job.jobId,
            agentId: job.agentId,
            status: job.status,
            updatedAt: job.updatedAt,
            progressUpdatedAt: job.progress?.updatedAt,
            cursor,
            ...(contextCompactionReadiness ? { contextCompactionReadiness } : {}),
            ...(resumeRecovery ? { resumeRecovery } : {}),
            ...(runtimeContinuation ? { runtimeContinuation } : {}),
            ...(runtimeContinuationExecution ? { runtimeContinuationExecution } : {}),
            ...(runtimeDynamicSubplan ? { runtimeDynamicSubplan } : {}),
            ...(runtimeDynamicNodeQueueItems.length ? { runtimeDynamicNodeQueueItems } : {})
          });
        }
      }
      if (once || terminal) break;
      await waitForProgressOrInterval();
    }
  } catch (error) {
    const message = error instanceof HttpRouteError
      ? error.publicMessage
      : "agent job progress stream failed";
    writeEvent("error", { error: message });
  } finally {
    progressSubscription?.unsubscribe();
    response.off("close", close);
    closed = true;
    if (!response.destroyed) response.end();
  }
}

export async function handleAgentJobRoutes(
  request: IncomingMessage,
  response: ServerResponse,
  url: URL,
  context: AgentRouteContext
): Promise<boolean> {
  const lookupRoute = matchRoutePath(url, "/api/agents/:agentId/jobs/by-key/:key");
  if (lookupRoute && request.method === "GET") {
    await requireRouteUser(request, context.auth);
    const filters = requireAgentResourceScope(await currentAgentReadFilters(request, context.auth, url));
    const access = await requireAgentProjectAccess(request, context, filters, "read");
    if (!context.agents.getJobByEnqueueKey) throw new HttpRouteError("Agent job lookup unavailable", 501);
    const job = await context.agents.getJobByEnqueueKey(lookupRoute.agentId, lookupRoute.key,
      withVerifiedAgentProjectAccess(filters, access.accessOptions), undefined, await currentAgentObjectSecurityContext(request, url, context));
    if (!job) throw new HttpRouteError("Agent job not found", 404);
    sendJson(response, { ok: true, kind: "agent_job", job });
    return true;
  }
  const jobProgressRoute = matchRoutePath(url, "/api/agents/:agentId/jobs/:jobId/progress");
  const jobProgressStreamRoute = matchRoutePath(url, "/api/agents/:agentId/jobs/:jobId/progress/stream");
  const jobRunnerHandoffRoute = matchRoutePath(url, "/api/agents/:agentId/jobs/:jobId/runner-handoff");
  const jobDetailRoute = matchRoutePath(url, "/api/agents/:agentId/jobs/:jobId");
  const jobReviewRoute = matchRoutePath(url, "/api/agents/:agentId/jobs/:jobId/attention-review");
  const jobCancelRoute = matchRoutePath(url, "/api/agents/:agentId/jobs/:jobId/cancel");
  const jobsRoute = matchRoutePath(url, "/api/agents/:agentId/jobs");
  if (!jobReviewRoute && !jobProgressRoute && !jobProgressStreamRoute && !jobRunnerHandoffRoute && !jobDetailRoute && !jobCancelRoute && !jobsRoute) {
    return false;
  }

  if (jobReviewRoute && (request.method === "GET" || request.method === "POST")) {
    const user = await requireRouteUser(request,context.auth);
    const filters = requireAgentResourceScope(await currentAgentReadFilters(request,context.auth,url));
    const access = await requireAgentProjectAccess(request,context,filters,request.method === "POST" ? "write" : "read");
    const job = await context.agents.getJob(jobReviewRoute.agentId,jobReviewRoute.jobId,withVerifiedAgentProjectAccess(filters,access.accessOptions),await currentAgentObjectSecurityContext(request,url,context));
    if (!job) throw new HttpRouteError("Agent job not found",404);
    if (!context.agentJobReviews || !access.accessOptions.organizationId || !access.accessOptions.spaceId || !filters.projectId || !filters.resourceId) throw new HttpRouteError("Agent exception review service unavailable",503);
    const scope={organizationId:access.accessOptions.organizationId,spaceId:access.accessOptions.spaceId,projectId:filters.projectId,resourceId:filters.resourceId};
    if (request.method === "GET") {
      sendJson(response,{review:await context.agentJobReviews.get(scope,job.agentId,job.jobId)}); return true;
    }
    const body = await readJsonBodyWithSchema(request,requestStrictObject({status:z.enum(["claimed","resolved"]),note:z.string().trim().min(1).max(4000),
      expectedRevision:z.number().int().nonnegative(),expectedJobUpdatedAt:z.string().datetime()}));
    if (!context.auth?.resolveHumanObjectSecurityPrincipal) throw new HttpRouteError("Human operator verification unavailable",503);
    const principal = await context.auth.resolveHumanObjectSecurityPrincipal(user.userId,scope);
    if (!principal?.id) throw new HttpRouteError("Exception handling requires an active human operator",403);
    sendJson(response,{review:await context.agentJobReviews.update(scope,job,{id:principal.id,admin:principal.permissions?.includes("platform.admin") === true},body)});
    return true;
  }

  if (jobRunnerHandoffRoute && request.method === "POST") {
    const body = await readJsonBodyWithSchema(request, agentRunnerHandoffRecordRequestSchema) as PlatformAgentRunnerHandoffRecordRequest;
    const routedBody = await withCurrentAgentActor(request, context.auth, body);
    const scopedBody = applyAgentResourceScope(url, routedBody);
    const access = await requireAgentProjectAccess(request, context, scopedBody, "write");
    if (!context.agents.recordJobRunnerHandoff) {
      throw new HttpRouteError("agent runner handoff recorder is not available", 501);
    }
    const responseBody: PlatformAgentJobResponse = await context.agents.recordJobRunnerHandoff(
      jobRunnerHandoffRoute.agentId,
      jobRunnerHandoffRoute.jobId,
      withVerifiedAgentProjectAccess(scopedBody, access.accessOptions),
      await currentAgentObjectSecurityContext(request, url, context)
    );
    sendJson(response, responseBody);
    return true;
  }

  if (jobCancelRoute && request.method === "POST") {
    const body = await readJsonBodyWithSchema(request, agentJobCancelRequestSchema) as PlatformAgentJobCancelRequest;
    const routedBody = await withCurrentAgentActor(request, context.auth, body);
    const scopedBody = applyAgentResourceScope(url, routedBody);
    const access = await requireAgentProjectAccess(request, context, scopedBody, "write");
    const responseBody: PlatformAgentJobResponse = await context.agents.cancelJob(
      jobCancelRoute.agentId,
      jobCancelRoute.jobId,
      withVerifiedAgentProjectAccess(scopedBody, access.accessOptions),
      await currentAgentObjectSecurityContext(request, url, context)
    );
    sendJson(response, responseBody);
    return true;
  }

  if (jobProgressStreamRoute && request.method === "GET") {
    await requireRouteUser(request, context.auth);
    const filters = requireAgentResourceScope(await currentAgentReadFilters(request, context.auth, url));
    const access = await requireAgentProjectAccess(request, context, filters, "read");
    await streamAgentJobProgress(
      request,
      response,
      url,
      context,
      jobProgressStreamRoute.agentId,
      jobProgressStreamRoute.jobId,
      withVerifiedAgentProjectAccess(filters, access.accessOptions)
    );
    return true;
  }

  if (jobProgressRoute && request.method === "GET") {
    await requireRouteUser(request, context.auth);
    const filters = requireAgentResourceScope(await currentAgentReadFilters(request, context.auth, url));
    const access = await requireAgentProjectAccess(request, context, filters, "read");
    const job = await context.agents.getJob(
      jobProgressRoute.agentId,
      jobProgressRoute.jobId,
      withVerifiedAgentProjectAccess(filters, access.accessOptions),
      await currentAgentObjectSecurityContext(request, url, context)
    );
    if (!job) throw new HttpRouteError("agent job not found", 404);
    const afterEventId = url.searchParams.get("afterEventId")?.trim() ||
      request.headers["last-event-id"]?.toString().trim();
    const events = job.progress?.events ?? [];
    const cursor = agentJobProgressCursor(events, afterEventId);
    const deltaEvents = agentJobProgressEventsAfter(events, afterEventId);
    const eventsOnly = readBooleanQueryParam(url, "eventsOnly");
    const snapshotRequired = Boolean(cursor.replayGap);
    const runtimeContinuation = platformAgentJobRuntimeContinuationSnapshot(job.progress);
    const runtimeContinuationExecution = agentJobRuntimeContinuationExecutionForResponse(job);
    const contextCompactionReadiness = agentJobContextCompactionReadinessForResponse(job);
    const resumeRecovery = agentJobResumeRecoveryForResponse(job, {
      cursor,
      snapshotRequired,
      contextCompactionReadiness
    });
    const runnerHandoffIntegrity = agentJobRunnerHandoffIntegrityForResponse(job, { resumeRecovery });
    const runtimeDynamicSubplan = platformAgentJobRuntimeDynamicSubplanSnapshot(job.progress);
    const runtimeDynamicNodeQueueItems = platformAgentJobRuntimeDynamicNodeQueueItems(job);
    sendJson(response, {
      ok: true,
      kind: "agent_job_progress",
      generatedAt: new Date().toISOString(),
      jobId: job.jobId,
      agentId: job.agentId,
      status: job.status,
      cursor,
      ...(afterEventId ? { events: deltaEvents } : {}),
      ...(snapshotRequired ? { snapshotRequired } : {}),
      ...(contextCompactionReadiness ? { contextCompactionReadiness } : {}),
      ...(runnerHandoffIntegrity ? { runnerHandoffIntegrity } : {}),
      ...(resumeRecovery ? { resumeRecovery } : {}),
      ...(runtimeContinuation ? { runtimeContinuation } : {}),
      ...(runtimeContinuationExecution ? { runtimeContinuationExecution } : {}),
      ...(runtimeDynamicSubplan ? { runtimeDynamicSubplan } : {}),
      ...(runtimeDynamicNodeQueueItems.length ? { runtimeDynamicNodeQueueItems } : {}),
      ...(job.progress && (!eventsOnly || snapshotRequired) ? { progress: job.progress } : {})
    } satisfies PlatformAgentJobProgressResponse);
    return true;
  }

  if (jobDetailRoute && request.method === "GET") {
    await requireRouteUser(request, context.auth);
    const filters = requireAgentResourceScope(await currentAgentReadFilters(request, context.auth, url));
    const access = await requireAgentProjectAccess(request, context, filters, "read");
    const job = await context.agents.getJob(
      jobDetailRoute.agentId,
      jobDetailRoute.jobId,
      withVerifiedAgentProjectAccess(filters, access.accessOptions),
      await currentAgentObjectSecurityContext(request, url, context)
    );
    if (!job) throw new HttpRouteError("agent job not found", 404);
    const runtimeContinuation = platformAgentJobRuntimeContinuationSnapshot(job.progress);
    const runtimeContinuationExecution = agentJobRuntimeContinuationExecutionForResponse(job);
    const contextCompactionReadiness = agentJobContextCompactionReadinessForResponse(job);
    const resumeRecovery = agentJobResumeRecoveryForResponse(job, { contextCompactionReadiness });
    const runnerHandoffIntegrity = agentJobRunnerHandoffIntegrityForResponse(job, { resumeRecovery });
    const runtimeDynamicSubplan = platformAgentJobRuntimeDynamicSubplanSnapshot(job.progress);
    const runtimeDynamicNodeQueueItems = platformAgentJobRuntimeDynamicNodeQueueItems(job);
    sendJson(response, {
      ok: true,
      kind: "agent_job",
      generatedAt: new Date().toISOString(),
      job,
      ...(contextCompactionReadiness ? { contextCompactionReadiness } : {}),
      ...(runnerHandoffIntegrity ? { runnerHandoffIntegrity } : {}),
      ...(resumeRecovery ? { resumeRecovery } : {}),
      ...(runtimeContinuation ? { runtimeContinuation } : {}),
      ...(runtimeContinuationExecution ? { runtimeContinuationExecution } : {}),
      ...(runtimeDynamicSubplan ? { runtimeDynamicSubplan } : {}),
      ...(runtimeDynamicNodeQueueItems.length ? { runtimeDynamicNodeQueueItems } : {})
    } satisfies PlatformAgentJobResponse);
    return true;
  }

  if (jobsRoute && request.method === "GET") {
    await requireRouteUser(request, context.auth);
    const filters = requireAgentResourceScope(await currentAgentReadFilters(request, context.auth, url));
    const cursor = readAgentJobListCursor(url);
    if (cursor) Object.assign(filters, { jobCursor: cursor });
    const jobStatus = url.searchParams.get("status");
    if (jobStatus !== null) {
      if (!["queued", "running", "cancel_requested", "completed", "failed", "canceled"].includes(jobStatus))
        throw new HttpRouteError("Invalid agent job status", 400);
      Object.assign(filters, { jobStatus });
    }
    const access = await requireAgentProjectAccess(request, context, filters, "read");
    const responseBody: PlatformAgentJobsResponse = await context.agents.listJobs(
      jobsRoute.agentId,
      readPositiveIntegerQueryParam(url, "limit", 20),
      withVerifiedAgentProjectAccess(filters, access.accessOptions),
      await currentAgentObjectSecurityContext(request, url, context)
    );
    const contextCompactionReadiness = agentJobContextCompactionReadiness(responseBody.jobs);
    const runnerHandoffIntegrity = agentJobRunnerHandoffIntegrity(responseBody.jobs, contextCompactionReadiness);
    const runtimeContinuations = agentJobRuntimeContinuationSnapshots(responseBody.jobs);
    const runtimeContinuationExecutions = agentJobRuntimeContinuationExecutions(responseBody.jobs);
    const runtimeDynamicSubplans = platformAgentJobRuntimeDynamicSubplanSnapshots(responseBody.jobs);
    const runtimeDynamicNodeQueueItems = platformAgentJobsRuntimeDynamicNodeQueueItems(responseBody.jobs);
    const diagnostics = agentJobsDiagnostics(
      responseBody.jobs,
      contextCompactionReadiness,
      runtimeContinuations,
      runtimeContinuationExecutions,
      runtimeDynamicSubplans,
      runtimeDynamicNodeQueueItems
    );
    sendJson(response, {
      ...responseBody,
      ...(diagnostics ? { diagnostics } : {}),
      ...(contextCompactionReadiness ? { contextCompactionReadiness } : {}),
      ...(runnerHandoffIntegrity ? { runnerHandoffIntegrity } : {}),
      ...(runtimeContinuations ? { runtimeContinuations } : {}),
      ...(runtimeContinuationExecutions ? { runtimeContinuationExecutions } : {}),
      ...(runtimeDynamicSubplans ? { runtimeDynamicSubplans } : {}),
      ...(runtimeDynamicNodeQueueItems.length ? { runtimeDynamicNodeQueueItems } : {})
    } satisfies PlatformAgentJobsResponse);
    return true;
  }

  return false;
}
