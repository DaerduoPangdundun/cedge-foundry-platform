import {
  PLATFORM_AGENT_RUNTIME_SESSION_SCHEMA_VERSION,
  PLATFORM_AGENT_RUN_HISTORY_STORAGE_CAPABILITIES,
  type PlatformAgentRunHistoryStorageCapabilities,
  type PlatformAgentRunFeedback,
  type PlatformAgentRunRecord,
  type PlatformAgentRunResponse,
  type PlatformAgentRuntimeSessionEvent,
  type PlatformAgentRuntimeSessionSnapshot
} from "#shared/agents";
import type {
  PlatformDatasetKernelActiveView,
  PlatformExecutionHistoryDatasetKernelReadDiagnostic
} from "#shared/platform-dataset-kernel";
import type {
  PlatformPersistenceService,
  PlatformPersistenceWriteOperation
} from "../../../core/persistence/platform_persistence_service.js";
import type { DataConnectionStreamKernel } from "../../../data_connection/streaming/stream_kernel.js";
import { type PlatformTenantScope, type ResolvedPlatformTenantScope } from "../../tenancy/platform_tenant_scope.js";
import { requireAgentTenantScope as platformTenantScope } from "../access/platform_agent_tenant_scope.js";
import { projectContextMatches } from "../../projects/access/project_context_filtering.js";
import { logPlatformHttpError } from "../../../http/platform_http_observability.js";
import { encodePersistenceEventCursor } from "../../../core/persistence/platform_persistence_helpers.js";
import type { PlatformAgentProjectResourceFilters } from "../platform_agent_contract.js";
import type { PlatformAgentPersistence } from "../support/platform_agent_persistence.js";
import { PlatformAgentError, boundedLimit, stringValue } from "../models/platform_agent_model.js";
import { appendAgentSessionLogEvents } from "../sessions/platform_agent_session_log_export.js";
import { restorePlatformAgentRuntimeSession } from "../runtime/platform_agent_runtime_session.js";

const AGENT_RUNTIME_SESSION_EVENT_TYPE = "agents.runtime.session.v1";

export interface PlatformAgentRunStore {
  readonly capabilities: PlatformAgentRunHistoryStorageCapabilities;
  saveRun(run: PlatformAgentRunRecord, tenantScope?: PlatformTenantScope): Promise<PlatformAgentRunRecord>;
  loadRunRecord(runId: string, tenantScope?: PlatformTenantScope): Promise<PlatformAgentRunRecord | null>;
  loadRuntimeSession(
    runId: string,
    tenantScope?: PlatformTenantScope
  ): Promise<PlatformAgentRuntimeSessionSnapshot | null>;
  deleteTestRunRecord(runId: string, filters?: PlatformAgentProjectResourceFilters): Promise<PlatformAgentRunRecord>;
  deleteConversationRunRecords(
    agentId: string,
    conversationId: string,
    filters?: PlatformAgentProjectResourceFilters
  ): Promise<PlatformAgentRunRecord[]>;
  listRunRecords(
    agentId: string,
    limit: number,
    filters?: PlatformAgentProjectResourceFilters
  ): Promise<PlatformAgentRunRecord[]>;
  listConversationRunRecords(
    agentId: string,
    conversationId: string,
    limit: number,
    filters?: PlatformAgentProjectResourceFilters
  ): Promise<PlatformAgentRunRecord[]>;
  runHistoryActiveView(
    agentId: string,
    filters?: PlatformAgentProjectResourceFilters
  ): Promise<PlatformDatasetKernelActiveView | undefined>;
  runHistoryKernelRead(
    agentId: string,
    filters?: PlatformAgentProjectResourceFilters
  ): Promise<PlatformAgentRunHistoryKernelRead | undefined>;
  saveRunFeedback(
    run: PlatformAgentRunRecord,
    feedback: PlatformAgentRunFeedback,
    tenantScope?: PlatformTenantScope
  ): Promise<PlatformAgentRunRecord>;
  agentRunResponseFromRecord(saved: PlatformAgentRunRecord): PlatformAgentRunResponse;
}

export interface PlatformAgentRunStoreOptions {
  area: string;
  namespace: string;
  persistence?: PlatformPersistenceService;
  dataConnectionStreamKernel?: DataConnectionStreamKernel;
}

export interface PlatformAgentRunHistoryKernelRead {
  activeView?: PlatformDatasetKernelActiveView;
  kernelRead: PlatformExecutionHistoryDatasetKernelReadDiagnostic;
}

const AGENT_RUN_HISTORY_INPUT_TEXT_LIMIT = 2_000;
const AGENT_RUN_HISTORY_ANSWER_TEXT_LIMIT = 16_000;
const AGENT_RUN_HISTORY_TOOL_TEXT_LIMIT = 2_000;

export function createPlatformAgentRunStore(options: PlatformAgentRunStoreOptions): PlatformAgentRunStore {
  const fallbackRuns = new Map<string, PlatformAgentRunRecord>();
  const fallbackRuntimeSessions = new Map<string, PlatformAgentRuntimeSessionSnapshot>();

  function runKey(runId: string, tenantScope: PlatformTenantScope = {}): string {
    const tenant = platformTenantScope(tenantScope);
    return `${tenant.organizationId}\0${tenant.spaceId}\0${runId}`;
  }

  function fallbackRunsForTenant(tenantScope: PlatformTenantScope = {}): PlatformAgentRunRecord[] {
    const tenant = platformTenantScope(tenantScope);
    const prefix = `${tenant.organizationId}\0${tenant.spaceId}\0`;
    return Array.from(fallbackRuns.entries())
      .filter(([key]) => key.startsWith(prefix))
      .map(([, run]) => run);
  }

  function dedicatedPersistence(): PlatformAgentPersistence {
    if (!options.persistence?.agents) {
      throw new PlatformAgentError("PostgreSQL dedicated Agent persistence is required", 503);
    }
    return options.persistence.agents;
  }

  function projectFilters(filters: PlatformAgentProjectResourceFilters = {}): PlatformAgentProjectResourceFilters {
    return {
      ...(stringValue(filters.projectId, "") ? { projectId: stringValue(filters.projectId, "") } : {}),
      ...(stringValue(filters.resourceId, "") ? { resourceId: stringValue(filters.resourceId, "") } : {}),
      ...(stringValue(filters.resourceType, "") ? { resourceType: stringValue(filters.resourceType, "") } : {})
    };
  }

  async function saveRun(
    run: PlatformAgentRunRecord,
    tenantScope: PlatformTenantScope = {}
  ): Promise<PlatformAgentRunRecord> {
    const historyRun = compactAgentRunForHistory(run);
    if (options.persistence) {
      const tenant = platformTenantScope(tenantScope);
      await writeRunHistoryAndSessionLogs(historyRun, run, tenant, {
        runId: run.runId,
        agentId: run.agentId,
        projectId: run.projectId,
        resourceId: run.resourceId,
        resourceType: run.resourceType,
        actor: run.audit.actor,
        generatedAt: run.generatedAt,
        inputLength: run.input.length,
        toolCalls: run.audit.toolCalls,
        llmUsed: run.llm.used,
        llmModel: run.llm.model,
        historyStorage: "agent_run_record_only",
        historyInputTextLimit: AGENT_RUN_HISTORY_INPUT_TEXT_LIMIT,
        historyAnswerTextLimit: AGENT_RUN_HISTORY_ANSWER_TEXT_LIMIT
      });
    } else {
      fallbackRuns.set(runKey(historyRun.runId, tenantScope), historyRun);
      if (run.runtimeSession) {
        fallbackRuntimeSessions.set(runKey(run.runId, tenantScope), structuredClone(run.runtimeSession));
      }
    }
    return run;
  }

  async function writeRunHistoryAndSessionLogs(
    historyRun: PlatformAgentRunRecord,
    fullRun: PlatformAgentRunRecord,
    tenant: ResolvedPlatformTenantScope,
    eventPayload: Record<string, unknown>
  ): Promise<void> {
    if (!options.persistence) return;
    await options.persistence.writeBatch([
      {
        kind: "agent-run.upsert",
        namespace: options.namespace,
        run: historyRun,
        updatedAt: historyRun.generatedAt,
        ...tenant
      },
      {
        kind: "event.append",
        event: {
          namespace: options.namespace,
          area: options.area,
          ...tenant,
          eventType: "agents.agent.run.completed",
          recordId: fullRun.agentId,
          payload: eventPayload
        }
      },
      ...runtimeSessionEventOperations(fullRun, options.namespace, options.area, tenant)
    ]);
    if (options.dataConnectionStreamKernel) {
      try {
        await appendAgentSessionLogEvents({
          persistence: options.persistence,
          streamKernel: options.dataConnectionStreamKernel,
          namespace: options.namespace,
          tenant,
          run: fullRun
        });
      } catch (error) {
        await options.persistence
          .writeBatch([
            {
              kind: "event.append",
              event: {
                namespace: options.namespace,
                area: options.area,
                ...tenant,
                eventType: "agents.session.log.export_error",
                recordId: fullRun.runId,
                payload: {
                  agentId: fullRun.agentId,
                  projectId: fullRun.projectId,
                  resourceId: fullRun.resourceId,
                  runId: fullRun.runId,
                  error: error instanceof Error ? error.message : String(error)
                }
              }
            }
          ])
          .catch((persistError) => {
            // The compensation audit event itself failed; leave at least a
            // server-side trace of the original export failure.
            logPlatformHttpError(persistError, {
              event: "agent_session_log_export_error_persist_failed",
              runId: fullRun.runId,
              originalError: error instanceof Error ? error.message : String(error)
            });
          });
      }
    }
  }

  async function writeLightweightRunHistory(
    run: PlatformAgentRunRecord,
    updatedAt: string,
    tenant: PlatformTenantScope,
    eventType: string,
    eventPayload: Record<string, unknown>
  ): Promise<void> {
    if (!options.persistence) return;
    await options.persistence.writeBatch([
      {
        kind: "agent-run.upsert",
        namespace: options.namespace,
        run,
        updatedAt,
        ...tenant
      },
      {
        kind: "event.append",
        event: {
          namespace: options.namespace,
          area: options.area,
          ...tenant,
          eventType,
          recordId: run.agentId,
          payload: eventPayload
        }
      }
    ]);
  }

  async function loadRunRecord(
    runId: string,
    tenantScope: PlatformTenantScope = {}
  ): Promise<PlatformAgentRunRecord | null> {
    if (options.persistence) {
      return await dedicatedPersistence().getAgentRun(options.namespace, runId, platformTenantScope(tenantScope));
    }
    return fallbackRuns.get(runKey(runId, tenantScope)) ?? null;
  }

  async function loadRuntimeSession(
    runId: string,
    tenantScope: PlatformTenantScope = {}
  ): Promise<PlatformAgentRuntimeSessionSnapshot | null> {
    if (!options.persistence) {
      const snapshot = fallbackRuntimeSessions.get(runKey(runId, tenantScope));
      return snapshot ? structuredClone(snapshot) : null;
    }
    if (!options.persistence.listEvents) {
      throw new PlatformAgentError("Agent runtime session event persistence is unavailable", 503);
    }
    const tenant = platformTenantScope(tenantScope);
    const storedEvents = [];
    let cursor: string | undefined;
    for (let pageIndex = 0; pageIndex < 40; pageIndex += 1) {
      const page = await options.persistence.listEvents({
        namespace: options.namespace,
        area: options.area,
        ...tenant,
        eventTypes: [AGENT_RUNTIME_SESSION_EVENT_TYPE],
        recordId: runId,
        limit: 500,
        ...(cursor ? { cursor } : {})
      });
      storedEvents.push(...page);
      if (page.length < 500) break;
      const last = page.at(-1);
      if (!last || pageIndex === 39) {
        throw new PlatformAgentError("Agent runtime session event history exceeds the replay limit", 409);
      }
      cursor = encodePersistenceEventCursor({ createdAt: last.createdAt, eventId: last.eventId });
    }
    if (!storedEvents.length) return null;
    const sessionIds = new Set<string>();
    const eventsBySequence = new Map<number, PlatformAgentRuntimeSessionEvent>();
    for (const stored of storedEvents) {
      const sessionId = stored.payload.sessionId;
      const runtimeSessionEvent = stored.payload.runtimeSessionEvent;
      if (
        stored.payload.runId !== runId ||
        typeof sessionId !== "string" ||
        !sessionId.trim() ||
        !runtimeSessionEvent ||
        typeof runtimeSessionEvent !== "object"
      ) {
        throw new PlatformAgentError("Agent runtime session event history is malformed", 409);
      }
      sessionIds.add(sessionId);
      const candidate = structuredClone(runtimeSessionEvent) as PlatformAgentRuntimeSessionEvent;
      const existing = eventsBySequence.get(candidate.seq);
      if (existing && JSON.stringify(existing) !== JSON.stringify(candidate)) {
        throw new PlatformAgentError(`Agent runtime session sequence ${candidate.seq} has conflicting events`, 409);
      }
      eventsBySequence.set(candidate.seq, candidate);
    }
    const events = [...eventsBySequence.values()].sort((left, right) => left.seq - right.seq);
    if (sessionIds.size !== 1) {
      throw new PlatformAgentError("Agent runtime session event history contains multiple sessions", 409);
    }
    const sessionId = sessionIds.values().next().value;
    if (!sessionId) return null;
    try {
      return restorePlatformAgentRuntimeSession({
        schemaVersion: PLATFORM_AGENT_RUNTIME_SESSION_SCHEMA_VERSION,
        sessionId,
        events
      }).snapshot();
    } catch (error) {
      throw new PlatformAgentError(
        `Agent runtime session event history failed replay validation: ${error instanceof Error ? error.message : String(error)}`,
        409
      );
    }
  }

  async function deleteTestRunRecord(
    runId: string,
    filters: PlatformAgentProjectResourceFilters = {}
  ): Promise<PlatformAgentRunRecord> {
    const tenant = platformTenantScope(filters);
    const run = await loadRunRecord(runId, tenant);
    if (!run || run.historyStatus === "deleted" || !projectContextMatches(run, projectFilters(filters))) {
      throw new PlatformAgentError("agent test run not found in requested project scope", 404);
    }
    if (run.runMode !== "test") {
      throw new PlatformAgentError("only Agent Studio test runs can be deleted", 409);
    }
    const deletedAt = new Date().toISOString();
    const tombstone: PlatformAgentRunRecord = {
      ...run,
      historyStatus: "deleted",
      historyDeletedAt: deletedAt
    };
    if (options.persistence) {
      await writeLightweightRunHistory(tombstone, deletedAt, tenant, "agents.test_run.deleted", {
        runId: run.runId,
        agentId: run.agentId,
        projectId: run.projectId,
        resourceId: run.resourceId,
        resourceType: run.resourceType,
        runMode: run.runMode,
        actor: run.audit.actor,
        deletedAt
      });
    } else {
      fallbackRuns.set(runKey(runId, tenant), tombstone);
    }
    return run;
  }

  async function deleteConversationRunRecords(
    agentId: string,
    conversationId: string,
    filters: PlatformAgentProjectResourceFilters = {}
  ): Promise<PlatformAgentRunRecord[]> {
    const tenant = platformTenantScope(filters);
    const scopedFilters = projectFilters(filters);
    const deleted: PlatformAgentRunRecord[] = [];
    while (true) {
    const records = options.persistence
      ? await dedicatedPersistence().listAgentRuns(options.namespace, agentId, 300, {
          ...scopedFilters,
          ...tenant,
          excludeDeleted: true,
          conversationId
        })
      : fallbackRunsForTenant(filters);
    const active = records.filter(
      (run) =>
        run.agentId === agentId &&
        run.conversationId === conversationId &&
        run.historyStatus !== "deleted" &&
        projectContextMatches(run, scopedFilters)
    );
    if (!active.length) return deleted;
    const deletedAt = new Date().toISOString();
    for (const run of active) {
      const tombstone: PlatformAgentRunRecord = {
        ...run,
        historyStatus: "deleted",
        historyDeletedAt: deletedAt
      };
      if (options.persistence) {
        await writeLightweightRunHistory(tombstone, deletedAt, tenant, "agents.conversation.deleted", {
          runId: run.runId,
          agentId: run.agentId,
          conversationId,
          projectId: run.projectId,
          resourceId: run.resourceId,
          resourceType: run.resourceType,
          runMode: run.runMode,
          actor: run.audit.actor,
          deletedAt
        });
      } else {
        fallbackRuns.set(runKey(run.runId, tenant), tombstone);
      }
    }
    deleted.push(...active);
    }
  }

  async function listRunRecords(
    agentId: string,
    limit: number,
    filters: PlatformAgentProjectResourceFilters = {}
  ): Promise<PlatformAgentRunRecord[]> {
    const cappedLimit = boundedLimit(limit);
    const scopedFilters = projectFilters(filters);
    const tenant = platformTenantScope(filters);
    const records = options.persistence
      ? await dedicatedPersistence().listAgentRuns(options.namespace, agentId, Math.min(cappedLimit * 3, 300), {
          ...scopedFilters,
          ...tenant,
          excludeDeleted: true,
          ...(filters.conversationId ? { conversationId: filters.conversationId } : {})
        })
      : fallbackRunsForTenant(filters);
    return records
      .filter((run) => run.agentId === agentId)
      .filter((run) => !filters.conversationId || run.conversationId === filters.conversationId)
      .filter((run) => run.historyStatus !== "deleted")
      .filter((run) => projectContextMatches(run, scopedFilters))
      .sort((left, right) => right.generatedAt.localeCompare(left.generatedAt))
      .slice(0, cappedLimit);
  }

  async function listConversationRunRecords(
    agentId: string,
    conversationId: string,
    limit: number,
    filters: PlatformAgentProjectResourceFilters = {}
  ): Promise<PlatformAgentRunRecord[]> {
    const cappedLimit = boundedLimit(limit);
    const scopedFilters = projectFilters(filters);
    const tenant = platformTenantScope(filters);
    const records = options.persistence
      ? await dedicatedPersistence().listAgentRuns(options.namespace, agentId, cappedLimit, {
          ...scopedFilters,
          ...tenant,
          conversationId
        })
      : fallbackRunsForTenant(filters);
    return records
      .filter((run) => run.agentId === agentId && run.conversationId === conversationId)
      .filter((run) => projectContextMatches(run, scopedFilters))
      .sort((left, right) => left.generatedAt.localeCompare(right.generatedAt))
      .slice(-cappedLimit);
  }

  async function runHistoryKernelRead(
    agentId: string,
    filters: PlatformAgentProjectResourceFilters = {}
  ): Promise<PlatformAgentRunHistoryKernelRead | undefined> {
    void agentId;
    void filters;
    return undefined;
  }

  async function runHistoryActiveView(
    agentId: string,
    filters: PlatformAgentProjectResourceFilters = {}
  ): Promise<PlatformDatasetKernelActiveView | undefined> {
    return (await runHistoryKernelRead(agentId, filters))?.activeView;
  }

  async function saveRunFeedback(
    run: PlatformAgentRunRecord,
    feedback: PlatformAgentRunFeedback,
    tenantScope: PlatformTenantScope = {}
  ): Promise<PlatformAgentRunRecord> {
    const updated: PlatformAgentRunRecord = {
      ...run,
      feedback,
      generatedAt: run.generatedAt
    };
    const historyRun = compactAgentRunForHistory(updated);
    if (options.persistence) {
      const tenant = platformTenantScope(tenantScope);
      await writeLightweightRunHistory(historyRun, feedback.createdAt, tenant, "agents.agent.run.feedback", {
        agentId: updated.agentId,
        runId: updated.runId,
        projectId: updated.projectId,
        resourceId: updated.resourceId,
        resourceType: updated.resourceType,
        rating: feedback.rating,
        actor: feedback.actor,
        createdAt: feedback.createdAt,
        historyStorage: "agent_run_record_only",
        historyInputTextLimit: AGENT_RUN_HISTORY_INPUT_TEXT_LIMIT,
        historyAnswerTextLimit: AGENT_RUN_HISTORY_ANSWER_TEXT_LIMIT
      });
    } else {
      fallbackRuns.set(runKey(historyRun.runId, tenantScope), historyRun);
    }
    return updated;
  }

  function agentRunResponseFromRecord(saved: PlatformAgentRunRecord): PlatformAgentRunResponse {
    return {
      ok: true,
      kind: "agent_run",
      generatedAt: saved.generatedAt,
      runId: saved.runId,
      ...(saved.conversationId ? { conversationId: saved.conversationId } : {}),
      ...(saved.runMode ? { runMode: saved.runMode } : {}),
      agentId: saved.agentId,
      projectId: saved.projectId,
      resourceId: saved.resourceId,
      resourceType: saved.resourceType,
      projectBinding: saved.projectBinding,
      status: saved.status,
      input: saved.input,
      answer: saved.answer,
      ...(saved.structuredOutput ? { structuredOutput: saved.structuredOutput } : {}),
      ...(saved.outputValidation ? { outputValidation: saved.outputValidation } : {}),
      ...(saved.inputImageUrls ? { inputImageUrls: saved.inputImageUrls } : {}),
      ...(saved.parameterUpdates ? { parameterUpdates: saved.parameterUpdates } : {}),
      ...(saved.mediaOutputs ? { mediaOutputs: saved.mediaOutputs } : {}),
      toolCalls: saved.toolCalls,
      trace: saved.trace,
      validation: saved.validation,
      llm: saved.llm,
      ...(saved.feedback ? { feedback: saved.feedback } : {}),
      ...(saved.sessionLogEvents ? { sessionLogEvents: saved.sessionLogEvents } : {}),
      audit: saved.audit
    };
  }

  return {
    saveRun,
    loadRunRecord,
    loadRuntimeSession,
    deleteTestRunRecord,
    deleteConversationRunRecords,
    listRunRecords,
    listConversationRunRecords,
    runHistoryActiveView,
    capabilities: PLATFORM_AGENT_RUN_HISTORY_STORAGE_CAPABILITIES,
    runHistoryKernelRead,
    saveRunFeedback,
    agentRunResponseFromRecord
  };
}

function runtimeSessionEventOperations(
  run: PlatformAgentRunRecord,
  namespace: string,
  area: string,
  tenant: ResolvedPlatformTenantScope
): PlatformPersistenceWriteOperation[] {
  if (!run.runtimeSession) return [];
  return run.runtimeSession.events.map((runtimeSessionEvent) => ({
    kind: "event.append" as const,
    event: {
      namespace,
      area,
      ...tenant,
      eventType: AGENT_RUNTIME_SESSION_EVENT_TYPE,
      recordId: run.runId,
      payload: {
        runId: run.runId,
        agentId: run.agentId,
        projectId: run.projectId,
        resourceId: run.resourceId,
        resourceType: run.resourceType,
        sessionId: run.runtimeSession!.sessionId,
        runtimeSessionEvent
      }
    }
  }));
}

function compactAgentRunForHistory(run: PlatformAgentRunRecord): PlatformAgentRunRecord {
  const { runtimeSession: _runtimeSession, ...historyRun } = run;
  return {
    ...historyRun,
    input: compactHistoryText(run.input, AGENT_RUN_HISTORY_INPUT_TEXT_LIMIT),
    answer: compactHistoryText(run.answer, AGENT_RUN_HISTORY_ANSWER_TEXT_LIMIT),
    toolCalls: run.toolCalls.map((call) => ({
      name: call.name,
      permission: call.permission,
      ...(call.ok !== undefined ? { ok: call.ok } : {}),
      resultSummary: compactHistoryText(call.resultSummary, AGENT_RUN_HISTORY_TOOL_TEXT_LIMIT),
      ...(call.resultRef ? { resultRef: call.resultRef } : {}),
      ...(call.error
        ? {
            error: compactHistoryText(call.error, AGENT_RUN_HISTORY_TOOL_TEXT_LIMIT)
          }
        : {})
    })),
    trace: compactAgentTraceForHistory(run.trace),
    validation: {
      ...run.validation,
      issues: []
    },
    llm: {
      used: run.llm.used,
      dryRun: run.llm.dryRun,
      model: run.llm.model,
      ...(run.llm.provider ? { provider: run.llm.provider } : {}),
      ...(run.llm.error
        ? {
            error: compactHistoryText(run.llm.error, AGENT_RUN_HISTORY_INPUT_TEXT_LIMIT)
          }
        : {}),
      ...(run.llm.providerCalls !== undefined ? { providerCalls: run.llm.providerCalls } : {}),
      ...(run.llm.usage ? { usage: run.llm.usage } : {}),
      ...(run.llm.cost ? { cost: run.llm.cost } : {})
    },
    audit: {
      ...run.audit,
      resultRefs: []
    }
  };
}

const AGENT_RUN_HISTORY_TRACE_LIMIT = 120;

function compactAgentTraceForHistory(
  trace: PlatformAgentRunRecord["trace"]
): PlatformAgentRunRecord["trace"] {
  const bounded = trace.length <= AGENT_RUN_HISTORY_TRACE_LIMIT
    ? trace
    : [...trace.slice(0, 20), ...trace.slice(-(AGENT_RUN_HISTORY_TRACE_LIMIT - 20))];
  return bounded.map((event) => ({
    id: event.id,
    type: event.type,
    createdAt: event.createdAt,
    title: compactHistoryText(event.title, AGENT_RUN_HISTORY_TOOL_TEXT_LIMIT),
    ...(event.status ? { status: event.status } : {}),
    ...(event.toolName ? { toolName: event.toolName } : {}),
    ...(event.providerToolName ? { providerToolName: event.providerToolName } : {}),
    ...(event.resultRef ? { resultRef: event.resultRef } : {}),
    ...(event.durationMs !== undefined ? { durationMs: event.durationMs } : {}),
    ...(event.error
      ? { error: compactHistoryText(event.error, AGENT_RUN_HISTORY_TOOL_TEXT_LIMIT) }
      : {}),
    ...(event.metadata ? { metadata: compactAgentTraceMetadata(event.metadata) } : {})
  }));
}

function compactAgentTraceMetadata(
  metadata: Record<string, unknown>
): Record<string, unknown> {
  const retainedKeys = [
    "turn",
    "phase",
    "toolName",
    "toolCallCount",
    "finishReason",
    "required",
    "reusedConversationEvidence",
    "sourceRunId",
    "requiredToolResults",
    "missingToolResults"
  ];
  const retained = Object.fromEntries(
    retainedKeys.flatMap((key) => key in metadata ? [[key, metadata[key]]] : [])
  );
  const shared = sharedModelBudgetForHistory(metadata.sharedModelBudget);
  return { ...retained, ...(shared ? { sharedModelBudget: shared } : {}) };
}

function sharedModelBudgetForHistory(value: unknown): Record<string, unknown> | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const source = value as Record<string, unknown>;
  if (source.coverage !== "shared_sdk_clients" || typeof source.mediaTextEstimateOnly !== "boolean") return undefined;
  const result: Record<string, unknown> = { coverage: source.coverage, mediaTextEstimateOnly: source.mediaTextEstimateOnly };
  for (const key of ["logicalCalls", "httpAttempts", "responsesWithUsage", "responsesWithoutUsage"]) {
    if (!Number.isSafeInteger(source[key]) || (source[key] as number) < 0) return undefined;
    result[key] = source[key];
  }
  for (const key of ["usage", "pendingAllowance", "unconfirmedAllowance"]) {
    const raw = source[key];
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return undefined;
    const usage = raw as Record<string, unknown>, selected: Record<string, number> = {};
    for (const field of ["inputTokens", "outputTokens", "totalTokens"]) {
      if (!Number.isSafeInteger(usage[field]) || (usage[field] as number) < 0) return undefined;
      selected[field] = usage[field] as number;
    }
    result[key] = selected;
  }
  return result;
}

function compactHistoryText(value: string, limit: number): string {
  const characters = Array.from(value);
  if (characters.length <= limit) {
    return value;
  }
  return characters.slice(0, limit).join("");
}
