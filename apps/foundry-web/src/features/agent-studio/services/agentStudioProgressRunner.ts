import { apiFetch, platformApiPath } from "../../../shared/api";
import {
  agentDiagnosticProgressActionRunnerFollowUpPacket,
  agentDiagnosticProgressActionRunnerResultPacket,
  parseAgentDiagnosticProgressActionRunnerAuditPacket,
  type AgentStudioDiagnosticProgressActionRunnerAuditPacket,
  type AgentStudioDiagnosticProgressActionRunnerResultPacket
} from "../../../shared/agent-studio-diagnostic-focus";
import type { RuntimeAgentResourceBinding } from "../model/resourceBinding";
import { recordAgentJobRunnerHandoff } from "./agentStudioPersistence";

export type AgentStudioProgressHttpRunnerResult =
  | {
      status: "invalid_audit";
      reasons: string[];
    }
  | {
      status: "recorded";
      resultPacket: AgentStudioDiagnosticProgressActionRunnerResultPacket;
    };

export type AgentStudioProgressRunnerResult = AgentStudioProgressHttpRunnerResult;

export async function executeAgentProgressRunnerHandoff({
  agentId,
  auditPacket,
  binding,
  eventSourceFactory = defaultEventSourceFactory,
  jobId,
  routeNavigator = defaultRouteNavigator,
  sseTimeoutMs = 5000
}: {
  agentId: string;
  auditPacket: unknown;
  binding: RuntimeAgentResourceBinding;
  eventSourceFactory?: (targetPath: string) => EventSource;
  jobId: string;
  routeNavigator?: (routeAnchor: string) => void | Promise<void>;
  sseTimeoutMs?: number;
}): Promise<AgentStudioProgressRunnerResult> {
  const audit = parseAgentDiagnosticProgressActionRunnerAuditPacket(auditPacket);
  if (!audit.ok || !audit.packet) {
    return {
      status: "invalid_audit",
      reasons: audit.reasons
    };
  }

  await recordAgentJobRunnerHandoff({
    agentId,
    binding,
    jobId,
    runnerHandoff: {
      source: "runner",
      executionPacket: audit.packet.executionPacket,
      auditPacket: audit.packet
    }
  });

  const resultPacket = await executeAuditedProgressRequest(audit.packet, { eventSourceFactory, routeNavigator, sseTimeoutMs });
  const followUpPacket = agentDiagnosticProgressActionRunnerFollowUpPacket(resultPacket);
  await recordAgentJobRunnerHandoff({
    agentId,
    binding,
    jobId,
    runnerHandoff: {
      source: "runner",
      executionPacket: audit.packet.executionPacket,
      auditPacket: audit.packet,
      resultPacket,
      followUpPacket
    }
  });

  return {
    status: "recorded",
    resultPacket
  };
}

export async function executeAgentProgressHttpRunnerHandoff(
  input: Parameters<typeof executeAgentProgressRunnerHandoff>[0]
): Promise<AgentStudioProgressRunnerResult> {
  return executeAgentProgressRunnerHandoff(input);
}

async function executeAuditedProgressRequest(
  auditPacket: AgentStudioDiagnosticProgressActionRunnerAuditPacket,
  options: {
    eventSourceFactory: (targetPath: string) => EventSource;
    routeNavigator: (routeAnchor: string) => void | Promise<void>;
    sseTimeoutMs: number;
  }
): Promise<AgentStudioDiagnosticProgressActionRunnerResultPacket> {
  if (auditPacket.plan.kind === "sse_subscribe") {
    return executeAuditedSseProgressSubscription(auditPacket, options);
  }
  if (auditPacket.plan.kind === "route_navigation") {
    return executeAuditedRouteNavigation(auditPacket, options.routeNavigator);
  }
  return executeAuditedHttpProgressRequest(auditPacket);
}

async function executeAuditedHttpProgressRequest(
  auditPacket: AgentStudioDiagnosticProgressActionRunnerAuditPacket
): Promise<AgentStudioDiagnosticProgressActionRunnerResultPacket> {
  const plan = auditPacket.plan;
  if (!auditPacket.runnable || plan.kind === "blocked") {
    return agentDiagnosticProgressActionRunnerResultPacket(auditPacket);
  }
  if (plan.kind !== "http_request") {
    return agentDiagnosticProgressActionRunnerResultPacket(auditPacket, {
      status: "failed",
      planKind: plan.kind,
      error: "unsupported_runner_plan"
    });
  }
  try {
    const response = await apiFetch(plan.targetPath, { method: "GET" });
    const body = await readResponseBody(response);
    if (!response.ok) {
      return agentDiagnosticProgressActionRunnerResultPacket(auditPacket, {
        status: "failed",
        planKind: "http_request",
        error: responseErrorMessage(body, response),
        statusCode: response.status
      });
    }
    return agentDiagnosticProgressActionRunnerResultPacket(auditPacket, {
      status: "completed",
      planKind: "http_request",
      eventId: lastProgressEventId(body),
      statusCode: response.status
    });
  } catch (error) {
    return agentDiagnosticProgressActionRunnerResultPacket(auditPacket, {
      status: "failed",
      planKind: "http_request",
      error: error instanceof Error && error.message ? error.message : "request_failed"
    });
  }
}

async function executeAuditedSseProgressSubscription(
  auditPacket: AgentStudioDiagnosticProgressActionRunnerAuditPacket,
  {
    eventSourceFactory,
    sseTimeoutMs
  }: {
    eventSourceFactory: (targetPath: string) => EventSource;
    sseTimeoutMs: number;
  }
): Promise<AgentStudioDiagnosticProgressActionRunnerResultPacket> {
  const plan = auditPacket.plan;
  if (!auditPacket.runnable || plan.kind === "blocked") {
    return agentDiagnosticProgressActionRunnerResultPacket(auditPacket);
  }
  if (plan.kind !== "sse_subscribe") {
    return agentDiagnosticProgressActionRunnerResultPacket(auditPacket, {
      status: "failed",
      planKind: plan.kind,
      error: "unsupported_runner_plan"
    });
  }
  if (!eventSourceFactory) {
    return agentDiagnosticProgressActionRunnerResultPacket(auditPacket, {
      status: "failed",
      planKind: "sse_subscribe",
      error: "event_source_unavailable"
    });
  }

  return new Promise((resolve) => {
    let source: EventSource | undefined;
    let settled = false;
    const finish = (packet: AgentStudioDiagnosticProgressActionRunnerResultPacket) => {
      if (settled) return;
      settled = true;
      globalThis.clearTimeout(timeoutId);
      source?.close();
      resolve(packet);
    };
    const timeoutId = globalThis.setTimeout(() => {
      finish(agentDiagnosticProgressActionRunnerResultPacket(auditPacket, {
        status: "failed",
        planKind: "sse_subscribe",
        error: "sse_timeout"
      }));
    }, Math.max(1, sseTimeoutMs));

    try {
      source = eventSourceFactory(plan.targetPath);
    } catch (error) {
      finish(agentDiagnosticProgressActionRunnerResultPacket(auditPacket, {
        status: "failed",
        planKind: "sse_subscribe",
        error: error instanceof Error && error.message ? error.message : "sse_open_failed"
      }));
      return;
    }

    source.onmessage = (event) => {
      finish(agentDiagnosticProgressActionRunnerResultPacket(auditPacket, {
        status: "completed",
        planKind: "sse_subscribe",
        eventId: event.lastEventId || lastProgressEventId(parseEventData(event.data))
      }));
    };
    source.onerror = () => {
      finish(agentDiagnosticProgressActionRunnerResultPacket(auditPacket, {
        status: "failed",
        planKind: "sse_subscribe",
        error: "sse_error"
      }));
    };
  });
}

async function executeAuditedRouteNavigation(
  auditPacket: AgentStudioDiagnosticProgressActionRunnerAuditPacket,
  routeNavigator: (routeAnchor: string) => void | Promise<void>
): Promise<AgentStudioDiagnosticProgressActionRunnerResultPacket> {
  const plan = auditPacket.plan;
  if (!auditPacket.runnable || plan.kind === "blocked") {
    return agentDiagnosticProgressActionRunnerResultPacket(auditPacket);
  }
  if (plan.kind !== "route_navigation") {
    return agentDiagnosticProgressActionRunnerResultPacket(auditPacket, {
      status: "failed",
      planKind: plan.kind,
      error: "unsupported_runner_plan"
    });
  }
  try {
    await routeNavigator(plan.routeAnchor);
    return agentDiagnosticProgressActionRunnerResultPacket(auditPacket, {
      status: "completed",
      planKind: "route_navigation",
      routeAnchor: plan.routeAnchor
    });
  } catch (error) {
    return agentDiagnosticProgressActionRunnerResultPacket(auditPacket, {
      status: "failed",
      planKind: "route_navigation",
      error: error instanceof Error && error.message ? error.message : "route_navigation_failed"
    });
  }
}

async function readResponseBody(response: Response): Promise<unknown> {
  const contentType = response.headers.get("content-type") ?? "";
  try {
    return contentType.includes("application/json") ? await response.json() : await response.text();
  } catch {
    return undefined;
  }
}

function responseErrorMessage(body: unknown, response: Response): string {
  if (body && typeof body === "object" && !Array.isArray(body)) {
    const record = body as Record<string, unknown>;
    if (typeof record.error === "string" && record.error.trim()) return record.error;
    if (typeof record.message === "string" && record.message.trim()) return record.message;
  }
  if (typeof body === "string" && body.trim()) return body;
  return response.statusText || "request_failed";
}

function lastProgressEventId(body: unknown): string | undefined {
  if (!body || typeof body !== "object" || Array.isArray(body)) return undefined;
  const record = body as Record<string, unknown>;
  const cursor = record.cursor;
  if (!cursor || typeof cursor !== "object" || Array.isArray(cursor)) return undefined;
  const lastEventId = (cursor as Record<string, unknown>).lastEventId;
  return typeof lastEventId === "string" && lastEventId.trim() ? lastEventId : undefined;
}

function parseEventData(data: string): unknown {
  try {
    return JSON.parse(data);
  } catch {
    return undefined;
  }
}

function defaultEventSourceFactory(targetPath: string): EventSource {
  return new EventSource(platformApiPath(targetPath));
}

function defaultRouteNavigator(routeAnchor: string): void {
  if (typeof window === "undefined") return;
  window.history.pushState({}, "", routeAnchor);
  window.dispatchEvent(new PopStateEvent("popstate"));
}
