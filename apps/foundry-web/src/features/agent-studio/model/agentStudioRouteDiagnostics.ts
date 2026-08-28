import {
  RUNTIME_AGENT_RESOURCE_TYPE,
  type RuntimeAgentResourceBinding
} from "./resourceBinding";
import {
  parseAgentDiagnosticProgressActionExecutionPacket,
  parseAgentDiagnosticProgressActionRunnerFollowUpPacket,
  parseAgentDiagnosticProgressActionRunnerResultPacket,
  parseAgentDiagnosticStreamHandoffPacket,
  type AgentStudioDiagnosticProgressActionExecutionPacket,
  type AgentStudioDiagnosticProgressActionRunnerFollowUpPacket,
  type AgentStudioDiagnosticProgressActionRunnerResultPacket,
  type AgentStudioDiagnosticStreamHandoffPacket
} from "../../../shared/agent-studio-diagnostic-focus";

export type AgentStudioRouteDiagnosticTarget = {
  agentId: string;
  binding: RuntimeAgentResourceBinding;
  diagnosticView: "job" | "progress";
  progressExecutionPacket?: AgentStudioDiagnosticProgressActionExecutionPacket;
  progressRunnerFollowUpPacket?: AgentStudioDiagnosticProgressActionRunnerFollowUpPacket;
  progressRunnerResultPacket?: AgentStudioDiagnosticProgressActionRunnerResultPacket;
  jobId: string;
  streamHandoffPacket?: AgentStudioDiagnosticStreamHandoffPacket;
};

export function agentStudioRouteDiagnosticTargetFromUrl(
  href: string,
  currentProjectId: string | null
): AgentStudioRouteDiagnosticTarget | null {
  if (!currentProjectId) return null;
  const params = new URL(href).searchParams;
  if (params.get("section") !== "agentStudio") return null;
  const agentId = params.get("agentId")?.trim();
  const jobId = params.get("jobId")?.trim();
  const projectId = params.get("projectId")?.trim();
  const resourceId = params.get("resourceId")?.trim();
  const resourceType = params.get("resourceType")?.trim();
  if (!agentId || !jobId || !projectId || !resourceId || resourceType !== RUNTIME_AGENT_RESOURCE_TYPE) return null;
  if (projectId !== currentProjectId) return null;
  const streamHandoffPacket = agentStudioRouteStreamHandoffPacket(params, jobId);
  if (params.has("diagnosticStreamHandoff") && !streamHandoffPacket) return null;
  const progressExecutionPacket = agentStudioRouteProgressExecutionPacket(params, jobId);
  if (params.has("diagnosticProgressExecution") && !progressExecutionPacket) return null;
  const progressRunnerResultPacket = agentStudioRouteProgressRunnerResultPacket(params, jobId);
  if (params.has("diagnosticProgressRunnerResult") && !progressRunnerResultPacket) return null;
  const progressRunnerFollowUpPacket = agentStudioRouteProgressRunnerFollowUpPacket(params, jobId);
  if (params.has("diagnosticProgressRunnerFollowUp") && !progressRunnerFollowUpPacket) return null;
  const effectiveProgressRunnerResultPacket = progressRunnerResultPacket ?? progressRunnerFollowUpPacket?.resultPacket;
  const effectiveProgressExecutionPacket = progressExecutionPacket ?? effectiveProgressRunnerResultPacket?.auditPacket.executionPacket;
  return {
    agentId,
    binding: {
      projectId,
      resourceId,
      resourceType: RUNTIME_AGENT_RESOURCE_TYPE
    },
    diagnosticView: streamHandoffPacket || effectiveProgressExecutionPacket || effectiveProgressRunnerResultPacket || progressRunnerFollowUpPacket || params.get("diagnosticView") === "progress" ? "progress" : "job",
    jobId,
    ...(effectiveProgressExecutionPacket ? { progressExecutionPacket: effectiveProgressExecutionPacket } : {}),
    ...(effectiveProgressRunnerResultPacket ? { progressRunnerResultPacket: effectiveProgressRunnerResultPacket } : {}),
    ...(progressRunnerFollowUpPacket ? { progressRunnerFollowUpPacket } : {}),
    ...(streamHandoffPacket ? { streamHandoffPacket } : {})
  };
}

export function agentStudioRouteDiagnosticTarget(
  currentProjectId: string | null
): AgentStudioRouteDiagnosticTarget | null {
  return typeof window === "undefined"
    ? null
    : agentStudioRouteDiagnosticTargetFromUrl(window.location.href, currentProjectId);
}

function agentStudioRouteStreamHandoffPacket(
  params: URLSearchParams,
  jobId: string
): AgentStudioDiagnosticStreamHandoffPacket | undefined {
  const raw = params.get("diagnosticStreamHandoff");
  if (!raw) return undefined;
  const validation = parseAgentDiagnosticStreamHandoffPacket(raw);
  if (!validation.ok || !validation.packet) return undefined;
  return validation.packet.focus.id === jobId ? validation.packet : undefined;
}

function agentStudioRouteProgressExecutionPacket(
  params: URLSearchParams,
  jobId: string
): AgentStudioDiagnosticProgressActionExecutionPacket | undefined {
  const raw = params.get("diagnosticProgressExecution");
  if (!raw) return undefined;
  const validation = parseAgentDiagnosticProgressActionExecutionPacket(raw);
  if (!validation.ok || !validation.packet) return undefined;
  return validation.packet.focus.id === jobId ? validation.packet : undefined;
}

function agentStudioRouteProgressRunnerResultPacket(
  params: URLSearchParams,
  jobId: string
): AgentStudioDiagnosticProgressActionRunnerResultPacket | undefined {
  const raw = params.get("diagnosticProgressRunnerResult");
  if (!raw) return undefined;
  const validation = parseAgentDiagnosticProgressActionRunnerResultPacket(raw);
  if (!validation.ok || !validation.packet) return undefined;
  return validation.packet.auditPacket.executionPacket.focus.id === jobId ? validation.packet : undefined;
}

function agentStudioRouteProgressRunnerFollowUpPacket(
  params: URLSearchParams,
  jobId: string
): AgentStudioDiagnosticProgressActionRunnerFollowUpPacket | undefined {
  const raw = params.get("diagnosticProgressRunnerFollowUp");
  if (!raw) return undefined;
  const validation = parseAgentDiagnosticProgressActionRunnerFollowUpPacket(raw);
  if (!validation.ok || !validation.packet) return undefined;
  return validation.packet.resultPacket.auditPacket.executionPacket.focus.id === jobId ? validation.packet : undefined;
}
