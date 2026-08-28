import type {
  PlatformAgentResourceScope,
  PlatformAgentRunnerHandoffAuditPacket,
  PlatformAgentRunnerHandoffEvidence,
  PlatformAgentRunnerHandoffFollowUpPacket,
  PlatformAgentRunnerHandoffResultPacket
} from "#shared/agents";
import {
  parsePlatformAgentRunnerHandoffAuditPacket,
  platformAgentRunnerHandoffFollowUpPacket,
  platformAgentRunnerHandoffResultPacket
} from "#shared/agents";
import type {
  PlatformAgentStudioService
} from "./platform_agent_contract.js";

export type PlatformAgentProgressHttpRunnerResponse =
  | {
      status: "invalid_audit";
      reasons: string[];
    }
  | {
      status: "recorded";
      resultPacket: PlatformAgentRunnerHandoffResultPacket;
      followUpPacket: PlatformAgentRunnerHandoffFollowUpPacket;
    };

export interface PlatformAgentProgressHttpRunnerHttpResponse {
  ok: boolean;
  status: number;
  statusText?: string;
  body?: unknown;
}

export type PlatformAgentProgressSseRunnerResponse = PlatformAgentProgressHttpRunnerResponse;

export interface PlatformAgentProgressSseRunnerStreamResponse {
  ok: boolean;
  status?: number;
  statusText?: string;
  eventId?: string;
  error?: string;
}

export interface PlatformAgentProgressHttpRunnerOptions {
  actor: string;
  agentId: string;
  auditPacket: unknown;
  filters: PlatformAgentResourceScope;
  httpGet: (targetPath: string) => Promise<PlatformAgentProgressHttpRunnerHttpResponse>;
  jobId: string;
  service: PlatformAgentStudioService;
}

export interface PlatformAgentProgressSseRunnerOptions {
  actor: string;
  agentId: string;
  auditPacket: unknown;
  filters: PlatformAgentResourceScope;
  jobId: string;
  service: PlatformAgentStudioService;
  sseSubscribe: (targetPath: string) => Promise<PlatformAgentProgressSseRunnerStreamResponse>;
}

export async function executePlatformAgentProgressHttpRunnerHandoff({
  actor,
  agentId,
  auditPacket,
  filters,
  httpGet,
  jobId,
  service
}: PlatformAgentProgressHttpRunnerOptions): Promise<PlatformAgentProgressHttpRunnerResponse> {
  const audit = parsePlatformAgentRunnerHandoffAuditPacket(auditPacket);
  if (!audit.ok || !audit.packet) {
    return {
      status: "invalid_audit",
      reasons: audit.reasons
    };
  }
  if (audit.packet.plan.kind === "http_request" && !isScopedProgressSnapshotTarget(audit.packet.plan.targetPath, { agentId, jobId })) {
    return {
      status: "invalid_audit",
      reasons: ["invalid_http_target"]
    };
  }
  if (!service.recordJobRunnerHandoff) {
    throw new Error("agent runner handoff recorder is not available");
  }

  await service.recordJobRunnerHandoff(agentId, jobId, {
    ...filters,
    actor,
    runnerHandoff: {
      source: "runner",
      executionPacket: audit.packet.executionPacket,
      auditPacket: audit.packet
    }
  });

  const resultPacket = await executeAuditedHttpRequest(audit.packet, httpGet);
  const followUpPacket = platformAgentRunnerHandoffFollowUpPacket(resultPacket);
  await service.recordJobRunnerHandoff(agentId, jobId, {
    ...filters,
    actor,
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
    resultPacket,
    followUpPacket
  };
}

export async function executePlatformAgentProgressSseRunnerHandoff({
  actor,
  agentId,
  auditPacket,
  filters,
  jobId,
  service,
  sseSubscribe
}: PlatformAgentProgressSseRunnerOptions): Promise<PlatformAgentProgressSseRunnerResponse> {
  const audit = parsePlatformAgentRunnerHandoffAuditPacket(auditPacket);
  if (!audit.ok || !audit.packet) {
    return {
      status: "invalid_audit",
      reasons: audit.reasons
    };
  }
  if (audit.packet.plan.kind === "sse_subscribe" && !isScopedProgressStreamTarget(audit.packet.plan.targetPath, { agentId, jobId })) {
    return {
      status: "invalid_audit",
      reasons: ["invalid_sse_target"]
    };
  }
  if (!service.recordJobRunnerHandoff) {
    throw new Error("agent runner handoff recorder is not available");
  }

  await service.recordJobRunnerHandoff(agentId, jobId, {
    ...filters,
    actor,
    runnerHandoff: {
      source: "runner",
      executionPacket: audit.packet.executionPacket,
      auditPacket: audit.packet
    }
  });

  const resultPacket = await executeAuditedSseSubscription(audit.packet, sseSubscribe);
  const followUpPacket = platformAgentRunnerHandoffFollowUpPacket(resultPacket);
  await service.recordJobRunnerHandoff(agentId, jobId, {
    ...filters,
    actor,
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
    resultPacket,
    followUpPacket
  };
}

async function executeAuditedHttpRequest(
  auditPacket: PlatformAgentRunnerHandoffAuditPacket,
  httpGet: (targetPath: string) => Promise<PlatformAgentProgressHttpRunnerHttpResponse>
): Promise<PlatformAgentRunnerHandoffResultPacket> {
  const plan = auditPacket.plan;
  if (!auditPacket.runnable || plan.kind === "blocked") {
    return platformAgentRunnerHandoffResultPacket(auditPacket, {
      status: "blocked",
      planKind: "blocked",
      reasons: plan.kind === "blocked" && Array.isArray(plan.reasons) ? plan.reasons : ["not_runnable"]
    });
  }
  if (plan.kind !== "http_request") {
    return platformAgentRunnerHandoffResultPacket(auditPacket, {
      status: "failed",
      planKind: plan.kind,
      error: "unsupported_runner_plan"
    });
  }
  try {
    const response = await httpGet(plan.targetPath);
    if (!response.ok) {
      return platformAgentRunnerHandoffResultPacket(auditPacket, {
        status: "failed",
        planKind: "http_request",
        error: responseErrorMessage(response),
        statusCode: response.status
      });
    }
    return platformAgentRunnerHandoffResultPacket(auditPacket, {
      status: "completed",
      planKind: "http_request",
      eventId: lastProgressEventId(response.body),
      statusCode: response.status
    });
  } catch (error) {
    return platformAgentRunnerHandoffResultPacket(auditPacket, {
      status: "failed",
      planKind: "http_request",
      error: error instanceof Error && error.message ? error.message : "request_failed"
    });
  }
}

async function executeAuditedSseSubscription(
  auditPacket: PlatformAgentRunnerHandoffAuditPacket,
  sseSubscribe: (targetPath: string) => Promise<PlatformAgentProgressSseRunnerStreamResponse>
): Promise<PlatformAgentRunnerHandoffResultPacket> {
  const plan = auditPacket.plan;
  if (!auditPacket.runnable || plan.kind === "blocked") {
    return platformAgentRunnerHandoffResultPacket(auditPacket, {
      status: "blocked",
      planKind: "blocked",
      reasons: plan.kind === "blocked" && Array.isArray(plan.reasons) ? plan.reasons : ["not_runnable"]
    });
  }
  if (plan.kind !== "sse_subscribe") {
    return platformAgentRunnerHandoffResultPacket(auditPacket, {
      status: "failed",
      planKind: plan.kind,
      error: "unsupported_runner_plan"
    });
  }
  try {
    const response = await sseSubscribe(plan.targetPath);
    if (!response.ok) {
      return platformAgentRunnerHandoffResultPacket(auditPacket, {
        status: "failed",
        planKind: "sse_subscribe",
        error: response.error || response.statusText || "stream_failed",
        statusCode: response.status
      });
    }
    return platformAgentRunnerHandoffResultPacket(auditPacket, {
      status: "completed",
      planKind: "sse_subscribe",
      eventId: response.eventId,
      statusCode: response.status
    });
  } catch (error) {
    return platformAgentRunnerHandoffResultPacket(auditPacket, {
      status: "failed",
      planKind: "sse_subscribe",
      error: error instanceof Error && error.message ? error.message : "stream_failed"
    });
  }
}

function responseErrorMessage(response: PlatformAgentProgressHttpRunnerHttpResponse): string {
  const body = response.body;
  if (body && typeof body === "object" && !Array.isArray(body)) {
    const record = body as Record<string, unknown>;
    const error = stringValue(record.error) ?? stringValue(record.message);
    if (error) return error;
  }
  if (typeof body === "string" && body.trim()) return body;
  return response.statusText || "request_failed";
}

function lastProgressEventId(body: unknown): string | undefined {
  const bodyRecord = recordValue(body);
  const cursor = recordValue(bodyRecord?.cursor);
  return stringValue(cursor?.lastEventId);
}

function isScopedProgressSnapshotTarget(targetPath: string, scope: { agentId: string; jobId: string }): boolean {
  try {
    const url = new URL(targetPath, "http://agent-runner.local");
    return url.pathname === `/api/agents/${scope.agentId}/jobs/${scope.jobId}/progress`;
  } catch {
    return false;
  }
}

function isScopedProgressStreamTarget(targetPath: string, scope: { agentId: string; jobId: string }): boolean {
  try {
    const url = new URL(targetPath, "http://agent-runner.local");
    return url.pathname === `/api/agents/${scope.agentId}/jobs/${scope.jobId}/progress/stream`;
  } catch {
    return false;
  }
}

function recordValue(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : undefined;
}

function stringValue(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value : undefined;
}

export function platformAgentRunnerHandoffEvidenceFromResult(
  result: Extract<PlatformAgentProgressHttpRunnerResponse, { status: "recorded" }>
): Omit<PlatformAgentRunnerHandoffEvidence, "updatedAt"> {
  return {
    source: "runner",
    executionPacket: result.resultPacket.auditPacket.executionPacket,
    auditPacket: result.resultPacket.auditPacket,
    resultPacket: result.resultPacket,
    followUpPacket: result.followUpPacket
  };
}
