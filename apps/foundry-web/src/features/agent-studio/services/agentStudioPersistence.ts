import type {
  PlatformAgentDraftResponse,
  PlatformAgentJobResponse,
  PlatformAgentInteractionMode,
  PlatformAgentLiteAccessResponse,
  PlatformAgentJobProgressResponse,
  PlatformAgentJobsResponse,
  PlatformAgentPublishSettings,
  PlatformAgentProviderUsageAlertsResponse,
  PlatformAgentProviderUsageSnapshotResponse,
  PlatformAgentSessionLogConfigurationResponse,
  PlatformAgentSessionLogConfigurationUpdateRequest,
  PlatformAgentParameterInputValue,
  PlatformAgentRunResponse,
  PlatformAgentSessionLogExportResponse,
  PlatformAgentConversationTurn,
  PlatformAgentRunnerHandoffRecordRequest,
  PlatformAgentRuntimeDynamicNodeQueueResponse,
  PlatformAgentTestRunResponse,
  PlatformAgentVoiceModeReadinessResponse
} from "#shared/agents";
import type { AipChatContentPart, AipSpeechSynthesisRequest } from "#shared/aip-control";

import { ApiError, apiFetch, apiGet, apiPost, apiPut } from "../../../shared/api";
import type {
  FileExplorerRecord,
  PlatformProjectResourceResponse
} from "../../../shared/types";
import {
  agentLocationPath,
  agentScopeQuery,
  type PersistedAgentEditorState
} from "../model/agentStudioModel";
import {
  RUNTIME_AGENT_RESOURCE_TYPE,
  runtimeAgentRequestScope,
  runtimeAgentResourceName,
  type RuntimeAgentResourceBinding
} from "../model/resourceBinding";

type RuntimeResourceRequest = {
  currentProject: FileExplorerRecord;
  currentProjectName: string;
  name: string;
  projectId: string;
};

export type AgentRunStreamProgressEvent = {
  phase:
    | "schema_context"
    | "retrieval_context"
    | "long_turn_memory"
    | "evidence"
    | "output_validation"
    | "model_turn"
    | "tool_call"
    | "post_query_command"
    | "final_answer"
    | "runtime_error";
  status: "running" | "completed" | "failed" | "skipped";
  message: string;
  turn?: number;
  toolName?: string;
  toolCallId?: string;
  error?: string;
  metadata?: Record<string, unknown>;
};

type AgentRunStreamEvent =
  | { event: "progress"; data: AgentRunStreamProgressEvent }
  | { event: "result"; data: PlatformAgentRunResponse | PlatformAgentTestRunResponse }
  | { event: "error"; data: { error?: string; message?: string; status?: number } };

type AgentRunStreamResponse = PlatformAgentRunResponse | PlatformAgentTestRunResponse;

export async function createRuntimeAgentResource({
  currentProject,
  currentProjectName,
  name,
  projectId
}: RuntimeResourceRequest): Promise<PlatformProjectResourceResponse> {
  return apiPost<PlatformProjectResourceResponse>(`/api/projects/${encodeURIComponent(projectId)}/resources`, {
    name: runtimeAgentResourceName(name, currentProjectName),
    kind: "workspace",
    resourceType: RUNTIME_AGENT_RESOURCE_TYPE,
    icon: "chat",
    status: "draft",
    section: "agentStudio",
    metadata: {
      projectName: currentProjectName,
      portfolio: currentProject.portfolio,
      source: "agent-studio"
    }
  });
}

export async function createAgentDraft({
  agentType,
  binding,
  currentProject,
  state
}: {
  agentType: string;
  binding: RuntimeAgentResourceBinding;
  currentProject: FileExplorerRecord | null;
  state: PersistedAgentEditorState;
}): Promise<PlatformAgentDraftResponse> {
  const scope = runtimeAgentRequestScope(binding);
  return apiPost<PlatformAgentDraftResponse>(`/api/agents?${agentScopeQuery(binding.projectId, binding)}`, {
    name: state.name,
    description: state.description,
    agentType,
    ...scope,
    locationPath: agentLocationPath(currentProject, binding),
    model: state.model,
    executionMode: state.executionMode ?? "tool_loop",
    outputContract: state.outputContract ?? null,
    speechModel: state.speechModel,
    instructions: state.instructions,
    publishSettings: state.publishSettings
  });
}

export async function putAgentDraft({
  agentId,
  binding,
  currentProject,
  state
}: {
  agentId: string;
  binding: RuntimeAgentResourceBinding;
  currentProject: FileExplorerRecord | null;
  state: PersistedAgentEditorState;
}): Promise<PlatformAgentDraftResponse> {
  return apiPut<PlatformAgentDraftResponse>(`/api/agents/${encodeURIComponent(agentId)}/draft?${agentScopeQuery(binding.projectId, binding)}`, {
    name: state.name,
    description: state.description,
    ...runtimeAgentRequestScope(binding),
    locationPath: agentLocationPath(currentProject, binding),
    model: state.model,
    executionMode: state.executionMode ?? "tool_loop",
    outputContract: state.outputContract ?? null,
    speechModel: state.speechModel,
    temperature: state.temperature,
    instructions: state.instructions,
    toolNames: state.toolNames,
    toolBindings: state.toolBindings,
    objectSetIds: state.objectSetIds,
    variables: state.variables,
    governance: state.governance,
    publishSettings: state.publishSettings
  });
}

export async function patchAgentDraft({
  agentId,
  binding,
  currentProject,
  state
}: {
  agentId: string;
  binding: RuntimeAgentResourceBinding;
  currentProject: FileExplorerRecord | null;
  state: PersistedAgentEditorState;
}): Promise<PlatformAgentDraftResponse> {
  return apiPut<PlatformAgentDraftResponse>(`/api/agents/${encodeURIComponent(agentId)}/draft?${agentScopeQuery(binding.projectId, binding)}`, {
    ...state,
    ...runtimeAgentRequestScope(binding),
    locationPath: agentLocationPath(currentProject, binding)
  });
}

export async function publishAgentDraft({
  agentId,
  binding,
  publishSettings
}: {
  agentId: string;
  binding: RuntimeAgentResourceBinding;
  publishSettings: PlatformAgentPublishSettings;
}): Promise<PlatformAgentDraftResponse> {
  return apiPost<PlatformAgentDraftResponse>(`/api/agents/${encodeURIComponent(agentId)}/publish?${agentScopeQuery(binding.projectId, binding)}`, {
    ...runtimeAgentRequestScope(binding),
    publishSettings
  });
}

export async function getAgentLiteAccess({
  agentId,
  binding
}: {
  agentId: string;
  binding: RuntimeAgentResourceBinding;
}): Promise<PlatformAgentLiteAccessResponse> {
  return apiGet<PlatformAgentLiteAccessResponse>(
    `/api/agents/${encodeURIComponent(agentId)}/lite-access?${agentScopeQuery(binding.projectId, binding)}`
  );
}

export async function getAgentDraft({
  agentId,
  binding
}: {
  agentId: string;
  binding: RuntimeAgentResourceBinding;
}): Promise<PlatformAgentDraftResponse> {
  return apiGet<PlatformAgentDraftResponse>(
    `/api/agents/${encodeURIComponent(agentId)}/draft?${agentScopeQuery(binding.projectId, binding)}`
  );
}

export async function exportAgentSessionLogs({
  agentId,
  binding,
  limit = 100,
  sessionRid
}: {
  agentId: string;
  binding: RuntimeAgentResourceBinding;
  limit?: number;
  sessionRid?: string;
}): Promise<PlatformAgentSessionLogExportResponse> {
  const params = new URLSearchParams(agentScopeQuery(binding.projectId, binding));
  params.set("limit", String(limit));
  if (sessionRid) params.set("sessionRid", sessionRid);
  return apiGet<PlatformAgentSessionLogExportResponse>(
    `/api/agents/${encodeURIComponent(agentId)}/session-logs?${params}`
  );
}

export async function getAgentSessionLogConfiguration({
  agentId,
  binding,
  signal
}: {
  agentId: string;
  binding: RuntimeAgentResourceBinding;
  signal?: AbortSignal;
}): Promise<PlatformAgentSessionLogConfigurationResponse> {
  return apiGet<PlatformAgentSessionLogConfigurationResponse>(
    `/api/agents/${encodeURIComponent(agentId)}/session-logs/config?${agentScopeQuery(binding.projectId, binding)}`,
    { signal }
  );
}

export async function updateAgentSessionLogConfiguration({
  agentId,
  binding,
  request
}: {
  agentId: string;
  binding: RuntimeAgentResourceBinding;
  request: PlatformAgentSessionLogConfigurationUpdateRequest;
}): Promise<PlatformAgentSessionLogConfigurationResponse> {
  return apiPut<PlatformAgentSessionLogConfigurationResponse>(
    `/api/agents/${encodeURIComponent(agentId)}/session-logs/config?${agentScopeQuery(binding.projectId, binding)}`,
    request
  );
}

export async function getAgentVoiceModeReadiness({
  agentId,
  binding
}: {
  agentId: string;
  binding: RuntimeAgentResourceBinding;
}): Promise<PlatformAgentVoiceModeReadinessResponse> {
  return apiPost<PlatformAgentVoiceModeReadinessResponse>(
    `/api/agents/${encodeURIComponent(agentId)}/voice-mode/readiness?${agentScopeQuery(binding.projectId, binding)}`,
    runtimeAgentRequestScope(binding)
  );
}

export async function getAgentVoiceMedia({
  agentId,
  binding,
  blobRef,
  contentType
}: {
  agentId: string;
  binding: RuntimeAgentResourceBinding;
  blobRef: string;
  contentType: string;
}): Promise<Blob> {
  const query = new URLSearchParams({
    projectId: binding.projectId,
    resourceId: binding.resourceId,
    resourceType: binding.resourceType,
    blobRef,
    contentType
  });
  const path = `/api/agents/${encodeURIComponent(agentId)}/voice-media?${query.toString()}`;
  const response = await apiFetch(path, { method: "GET" });
  if (!response.ok) {
    const body = await parseResponseErrorBody(response);
    throw new ApiError(responseErrorMessage(path, response.status, body), response.status, body);
  }
  return response.blob();
}

export async function runAgentDraft({
  agentId,
  binding,
  conversationId,
  conversationHistory,
  contentParts,
  input,
  interactionMode,
  published,
  speech,
  parameterInputs,
  variables
}: {
  agentId: string;
  binding: RuntimeAgentResourceBinding;
  conversationId?: string;
  contentParts?: AipChatContentPart[];
  input?: string;
  interactionMode?: PlatformAgentInteractionMode;
  published: boolean;
  speech?: AipSpeechSynthesisRequest;
  parameterInputs?: Record<string, PlatformAgentParameterInputValue>;
  variables?: Record<string, unknown>;
  conversationHistory?: PlatformAgentConversationTurn[];
}): Promise<PlatformAgentRunResponse | PlatformAgentTestRunResponse> {
  const runPath = published
    ? `/api/agents/${encodeURIComponent(agentId)}/runs?${agentScopeQuery(binding.projectId, binding)}`
    : `/api/agents/${encodeURIComponent(agentId)}/test-run?${agentScopeQuery(binding.projectId, binding)}`;
  return apiPost<PlatformAgentRunResponse | PlatformAgentTestRunResponse>(runPath, {
    ...runtimeAgentRequestScope(binding),
    ...(conversationId ? { conversationId } : {}),
    ...(conversationHistory?.length ? { conversationHistory } : {}),
    ...(input ? { input } : {}),
    ...(interactionMode ? { interactionMode } : {}),
    ...(contentParts?.length ? { contentParts } : {}),
    ...(speech ? { speech } : {}),
    ...(parameterInputs ? { parameterInputs } : {}),
    ...(variables ? { variables } : {})
  });
}

export async function runAgentDraftStream({
  agentId,
  binding,
  conversationId,
  conversationHistory,
  contentParts,
  input,
  interactionMode,
  onProgress,
  published,
  sessionId,
  speech,
  signal,
  parameterInputs,
  variables
}: {
  agentId: string;
  binding: RuntimeAgentResourceBinding;
  conversationId?: string;
  contentParts?: AipChatContentPart[];
  input?: string;
  interactionMode?: PlatformAgentInteractionMode;
  onProgress: (event: AgentRunStreamProgressEvent) => void;
  published: boolean;
  sessionId?: string;
  speech?: AipSpeechSynthesisRequest;
  signal?: AbortSignal;
  parameterInputs?: Record<string, PlatformAgentParameterInputValue>;
  variables?: Record<string, unknown>;
  conversationHistory?: PlatformAgentConversationTurn[];
}): Promise<PlatformAgentRunResponse | PlatformAgentTestRunResponse> {
  const runPath = sessionId
    ? `/api/agents/${encodeURIComponent(agentId)}/sessions/${encodeURIComponent(sessionId)}/runs/stream?${agentScopeQuery(binding.projectId, binding)}`
    : published
    ? `/api/agents/${encodeURIComponent(agentId)}/runs/stream?${agentScopeQuery(binding.projectId, binding)}`
    : `/api/agents/${encodeURIComponent(agentId)}/test-run/stream?${agentScopeQuery(binding.projectId, binding)}`;
  return runAgentResponseStream({
    path: runPath,
    body: {
      ...runtimeAgentRequestScope(binding),
      ...(conversationId ? { conversationId } : {}),
      ...(conversationHistory?.length ? { conversationHistory } : {}),
      ...(input ? { input } : {}),
      ...(interactionMode ? { interactionMode } : {}),
      ...(contentParts?.length ? { contentParts } : {}),
      ...(speech ? { speech } : {}),
      ...(parameterInputs ? { parameterInputs } : {}),
      ...(variables ? { variables } : {})
    },
    onProgress,
    signal
  });
}

export async function runAgentResponseStream<TResponse extends AgentRunStreamResponse = AgentRunStreamResponse>({
  body,
  onProgress,
  path,
  signal
}: {
  body: unknown;
  onProgress: (event: AgentRunStreamProgressEvent) => void;
  path: string;
  signal?: AbortSignal;
}): Promise<TResponse> {
  const response = await apiFetch(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal
  });
  if (!response.ok) {
    const body = await parseResponseErrorBody(response);
    throw new ApiError(responseErrorMessage(path, response.status, body), response.status, body);
  }
  if (!response.body) throw new Error("Agent run stream did not return a readable response body.");

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let result: AgentRunStreamResponse | null = null;
  let streamError: Error | null = null;

  while (true) {
    const { done, value } = await reader.read();
    buffer += decoder.decode(value ?? new Uint8Array(), { stream: !done });
    const parts = buffer.split(/\n\n/);
    buffer = parts.pop() ?? "";
    for (const part of parts) {
      const event = parseAgentRunStreamEvent(part);
      if (!event) continue;
      if (event.event === "progress") {
        onProgress(event.data);
      } else if (event.event === "result") {
        result = event.data;
      } else if (event.event === "error") {
        streamError = new Error(event.data.error ?? event.data.message ?? "Agent run stream failed.");
      }
    }
    if (done) break;
  }
  const trailing = parseAgentRunStreamEvent(buffer);
  if (trailing?.event === "progress") onProgress(trailing.data);
  if (trailing?.event === "result") result = trailing.data;
  if (trailing?.event === "error") {
    streamError = new Error(trailing.data.error ?? trailing.data.message ?? "Agent run stream failed.");
  }
  if (streamError) throw streamError;
  if (!result) throw new Error("Agent run stream ended before returning a result.");
  return result as TResponse;
}

function parseAgentRunStreamEvent(raw: string): AgentRunStreamEvent | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  let event = "message";
  const dataLines: string[] = [];
  for (const line of trimmed.split(/\n/)) {
    if (line.startsWith("event:")) {
      event = line.slice("event:".length).trim();
    } else if (line.startsWith("data:")) {
      dataLines.push(line.slice("data:".length).trimStart());
    }
  }
  if (!dataLines.length) return null;
  let data: unknown;
  try {
    data = JSON.parse(dataLines.join("\n"));
  } catch {
    return null;
  }
  if (event === "progress" && isAgentRunStreamProgressEvent(data)) {
    return { event, data };
  }
  if (event === "result" && data && typeof data === "object") {
    return { event, data: data as PlatformAgentRunResponse | PlatformAgentTestRunResponse };
  }
  if (event === "error" && data && typeof data === "object") {
    return { event, data: data as { error?: string; message?: string; status?: number } };
  }
  return null;
}

function isAgentRunStreamProgressEvent(value: unknown): value is AgentRunStreamProgressEvent {
  return Boolean(value)
    && typeof value === "object"
    && !Array.isArray(value)
    && typeof (value as { phase?: unknown }).phase === "string"
    && typeof (value as { status?: unknown }).status === "string"
    && typeof (value as { message?: unknown }).message === "string";
}

async function parseResponseErrorBody(response: Response): Promise<unknown> {
  const contentType = response.headers.get("content-type") ?? "";
  try {
    return contentType.includes("application/json")
      ? await response.json()
      : await response.text();
  } catch {
    return undefined;
  }
}

function responseErrorMessage(path: string, status: number, body: unknown): string {
  if (body && typeof body === "object" && !Array.isArray(body)) {
    const record = body as Record<string, unknown>;
    const message = typeof record.error === "string"
      ? record.error
      : typeof record.message === "string"
        ? record.message
        : "";
    if (message.trim()) return message;
  }
  if (typeof body === "string" && body.trim()) return body;
  return `${path} returned ${status}`;
}

export async function listAgentJobs({
  agentId,
  binding,
  limit = 20
}: {
  agentId: string;
  binding: RuntimeAgentResourceBinding;
  limit?: number;
}): Promise<PlatformAgentJobsResponse> {
  const params = new URLSearchParams(agentScopeQuery(binding.projectId, binding));
  params.set("limit", String(limit));
  return apiGet<PlatformAgentJobsResponse>(`/api/agents/${encodeURIComponent(agentId)}/jobs?${params}`);
}

export function agentJobDetailPath({
  agentId,
  binding,
  jobId
}: {
  agentId: string;
  binding: RuntimeAgentResourceBinding;
  jobId: string;
}): string {
  return `/api/agents/${encodeURIComponent(agentId)}/jobs/${encodeURIComponent(jobId)}?${agentScopeQuery(binding.projectId, binding)}`;
}

export function agentJobProgressPath({
  agentId,
  binding,
  jobId
}: {
  agentId: string;
  binding: RuntimeAgentResourceBinding;
  jobId: string;
}): string {
  return `/api/agents/${encodeURIComponent(agentId)}/jobs/${encodeURIComponent(jobId)}/progress?${agentScopeQuery(binding.projectId, binding)}`;
}

export function agentJobRunnerHandoffPath({
  agentId,
  binding,
  jobId
}: {
  agentId: string;
  binding: RuntimeAgentResourceBinding;
  jobId: string;
}): string {
  return `/api/agents/${encodeURIComponent(agentId)}/jobs/${encodeURIComponent(jobId)}/runner-handoff?${agentScopeQuery(binding.projectId, binding)}`;
}

export function agentJobRouteAnchor({
  agentId,
  binding,
  jobId,
  progress = false
}: {
  agentId: string;
  binding: RuntimeAgentResourceBinding;
  jobId: string;
  progress?: boolean;
}): string {
  const params = new URLSearchParams(agentScopeQuery(binding.projectId, binding));
  params.set("section", "agentStudio");
  params.set("agentId", agentId);
  params.set("jobId", jobId);
  if (progress) params.set("diagnosticView", "progress");
  return `?${params}`;
}

export function agentJobProgressStreamPath({
  afterEventId,
  agentId,
  binding,
  jobId,
  once = false
}: {
  afterEventId?: string;
  agentId: string;
  binding: RuntimeAgentResourceBinding;
  jobId: string;
  once?: boolean;
}): string {
  const params = new URLSearchParams(agentScopeQuery(binding.projectId, binding));
  if (once) params.set("once", "1");
  if (afterEventId) params.set("afterEventId", afterEventId);
  return `/api/agents/${encodeURIComponent(agentId)}/jobs/${encodeURIComponent(jobId)}/progress/stream?${params}`;
}

export async function getAgentJob({
  agentId,
  binding,
  jobId
}: {
  agentId: string;
  binding: RuntimeAgentResourceBinding;
  jobId: string;
}): Promise<PlatformAgentJobResponse> {
  return apiGet<PlatformAgentJobResponse>(agentJobDetailPath({ agentId, binding, jobId }));
}

export async function getAgentJobProgress({
  agentId,
  binding,
  jobId
}: {
  agentId: string;
  binding: RuntimeAgentResourceBinding;
  jobId: string;
}): Promise<PlatformAgentJobProgressResponse> {
  return apiGet<PlatformAgentJobProgressResponse>(agentJobProgressPath({ agentId, binding, jobId }));
}

export async function recordAgentJobRunnerHandoff({
  agentId,
  binding,
  jobId,
  runnerHandoff
}: {
  agentId: string;
  binding: RuntimeAgentResourceBinding;
  jobId: string;
  runnerHandoff: PlatformAgentRunnerHandoffRecordRequest["runnerHandoff"];
}): Promise<PlatformAgentJobResponse> {
  return apiPost<PlatformAgentJobResponse>(agentJobRunnerHandoffPath({ agentId, binding, jobId }), {
    ...runtimeAgentRequestScope(binding),
    runnerHandoff
  });
}

export async function getAgentProviderUsageSnapshot({
  agentId,
  binding
}: {
  agentId: string;
  binding: RuntimeAgentResourceBinding;
}): Promise<PlatformAgentProviderUsageSnapshotResponse> {
  return apiGet<PlatformAgentProviderUsageSnapshotResponse>(
    `/api/agents/${encodeURIComponent(agentId)}/provider-usage?${agentScopeQuery(binding.projectId, binding)}`
  );
}

export async function listAgentProviderUsageAlerts({
  agentId,
  binding,
  limit = 20
}: {
  agentId: string;
  binding: RuntimeAgentResourceBinding;
  limit?: number;
}): Promise<PlatformAgentProviderUsageAlertsResponse> {
  return apiGet<PlatformAgentProviderUsageAlertsResponse>(agentProviderUsageAlertsPath({ agentId, binding, limit }));
}

export function agentProviderUsageAlertsPath({
  agentId,
  binding,
  limit = 20
}: {
  agentId: string;
  binding: RuntimeAgentResourceBinding;
  limit?: number;
}): string {
  const params = new URLSearchParams(agentScopeQuery(binding.projectId, binding));
  params.set("limit", String(limit));
  return `/api/agents/${encodeURIComponent(agentId)}/provider-usage/alerts?${params}`;
}

export async function listAgentRuntimeDynamicNodeQueue({
  binding,
  limit = 50
}: {
  binding: RuntimeAgentResourceBinding;
  limit?: number;
}): Promise<PlatformAgentRuntimeDynamicNodeQueueResponse> {
  return apiGet<PlatformAgentRuntimeDynamicNodeQueueResponse>(
    agentRuntimeDynamicNodeQueuePath({ binding, limit })
  );
}

export function agentRuntimeDynamicNodeQueuePath({
  binding,
  limit = 50
}: {
  binding: RuntimeAgentResourceBinding;
  limit?: number;
}): string {
  const params = new URLSearchParams(agentScopeQuery(binding.projectId, binding));
  params.set("limit", String(limit));
  return `/api/agents/runtime-dynamic-node-queue?${params}`;
}

export function agentRuntimeDynamicNodeArtifactBodyPath({
  artifactUri,
  binding,
  queueItemId
}: {
  artifactUri?: string;
  binding: RuntimeAgentResourceBinding;
  queueItemId: string;
}): string {
  const params = new URLSearchParams(agentScopeQuery(binding.projectId, binding));
  if (artifactUri) params.set("artifactUri", artifactUri);
  return `/api/agents/runtime-dynamic-node-queue/artifacts/${encodeURIComponent(queueItemId)}?${params}`;
}
