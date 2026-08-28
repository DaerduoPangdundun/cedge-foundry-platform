import type {
  PlatformAgentLiteAppResponse,
  PlatformAgentLiteRunResponse,
  PlatformAgentLiteSessionFilesResponse,
  PlatformAgentLiteSessionIngestJobResponse,
  PlatformAgentLiteSessionResponse,
  PlatformAgentPublishedAppResponse,
  PlatformAgentRunResponse,
  PlatformAgentSessionFileUploadInput,
  PlatformAgentSessionFilesResponse,
  PlatformAgentSessionIngestJobResponse,
  PlatformAgentSessionResponse
} from "#shared/agents";
import { ApiError, apiDelete, apiFetch, apiGet, apiPost } from "../../shared/api";
import type { AgentLiteRouteParams } from "./agentLiteRoute";

export type AgentRunStreamProgressEvent = {
  phase:
    | "schema_context"
    | "long_turn_memory"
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
  | { event: "result"; data: AgentLiteRunResponse }
  | { event: "error"; data: { error?: string; message?: string; status?: number } };

export type AgentLiteSessionResponse = PlatformAgentLiteSessionResponse | PlatformAgentSessionResponse;
export type AgentLiteSessionFilesResponse = PlatformAgentLiteSessionFilesResponse | PlatformAgentSessionFilesResponse;
export type AgentLiteSessionIngestJobResponse =
  | PlatformAgentLiteSessionIngestJobResponse
  | PlatformAgentSessionIngestJobResponse;
export type AgentLiteRunResponse = PlatformAgentLiteRunResponse | PlatformAgentRunResponse;

export function agentLiteScopeQuery(route: AgentLiteRouteParams): string {
  const params = new URLSearchParams({
    projectId: route.projectId,
    resourceId: route.resourceId,
    resourceType: route.resourceType
  });
  if (route.organizationId) params.set("organizationId", route.organizationId);
  if (route.spaceId) params.set("spaceId", route.spaceId);
  return params.toString();
}

function publicAgentLiteBase(route: AgentLiteRouteParams): string | null {
  return route.accessToken
    ? `/api/public/agent-lite/${encodeURIComponent(route.agentId)}`
    : null;
}

function randomVisitorToken(): string {
  if (typeof crypto.randomUUID === "function") {
    return `${crypto.randomUUID().replaceAll("-", "")}${crypto.randomUUID().replaceAll("-", "")}`;
  }
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return Array.from(bytes, (value) => value.toString(16).padStart(2, "0")).join("");
}

function agentLiteVisitorToken(route: AgentLiteRouteParams): string {
  if (!route.accessToken) return "";
  const key = `agent-lite-visitor:${route.agentId}:${route.accessToken}`;
  const existing = window.sessionStorage.getItem(key)?.trim();
  if (existing) return existing;
  const created = randomVisitorToken();
  window.sessionStorage.setItem(key, created);
  return created;
}

function agentLitePublicHeaders(route: AgentLiteRouteParams, includeVisitor = true): Record<string, string> {
  if (!route.accessToken) return {};
  return {
    "X-Agent-Lite-Access-Token": route.accessToken,
    ...(includeVisitor ? { "X-Agent-Lite-Visitor-Token": agentLiteVisitorToken(route) } : {})
  };
}

function sessionPath(route: AgentLiteRouteParams, sessionId?: string): string {
  const base = `${publicAgentLiteBase(route) ?? `/api/agents/${encodeURIComponent(route.agentId)}`}/sessions`;
  return `${sessionId ? `${base}/${encodeURIComponent(sessionId)}` : base}?${agentLiteScopeQuery(route)}`;
}

function sessionRunStreamPath(route: AgentLiteRouteParams, sessionId: string): string {
  return `${publicAgentLiteBase(route) ?? `/api/agents/${encodeURIComponent(route.agentId)}`}/sessions/${encodeURIComponent(sessionId)}/runs/stream?${agentLiteScopeQuery(route)}`;
}

function sessionHeartbeatPath(route: AgentLiteRouteParams, sessionId: string): string {
  return `${publicAgentLiteBase(route) ?? `/api/agents/${encodeURIComponent(route.agentId)}`}/sessions/${encodeURIComponent(sessionId)}/heartbeat?${agentLiteScopeQuery(route)}`;
}

function sessionFilesPath(route: AgentLiteRouteParams, sessionId: string): string {
  return `${publicAgentLiteBase(route) ?? `/api/agents/${encodeURIComponent(route.agentId)}`}/sessions/${encodeURIComponent(sessionId)}/files?${agentLiteScopeQuery(route)}`;
}

function sessionIngestJobPath(route: AgentLiteRouteParams, sessionId: string, jobId: string): string {
  return `${publicAgentLiteBase(route) ?? `/api/agents/${encodeURIComponent(route.agentId)}`}/sessions/${encodeURIComponent(sessionId)}/ingest-jobs/${encodeURIComponent(jobId)}?${agentLiteScopeQuery(route)}`;
}

export async function loadAgentLitePublishedApp(
  route: AgentLiteRouteParams
): Promise<PlatformAgentLiteAppResponse | PlatformAgentPublishedAppResponse> {
  const publicBase = publicAgentLiteBase(route);
  return apiGet<PlatformAgentLiteAppResponse | PlatformAgentPublishedAppResponse>(
    `${publicBase ? `${publicBase}/app` : `/api/agents/apps/${encodeURIComponent(route.agentId)}`}?${agentLiteScopeQuery(route)}`,
    { headers: agentLitePublicHeaders(route, false), suppressAuthRequired: Boolean(publicBase) }
  );
}

export async function createAgentLiteSession(
  route: AgentLiteRouteParams,
  ttlSeconds: number
): Promise<AgentLiteSessionResponse> {
  return apiPost<AgentLiteSessionResponse>(
    sessionPath(route),
    { ttlSeconds },
    { headers: agentLitePublicHeaders(route) }
  );
}

export async function heartbeatAgentLiteSession(
  route: AgentLiteRouteParams,
  sessionId: string,
  ttlSeconds: number,
  signal?: AbortSignal
): Promise<AgentLiteSessionResponse> {
  return apiPost<AgentLiteSessionResponse>(
    sessionHeartbeatPath(route, sessionId),
    { extendTtlSeconds: ttlSeconds },
    { headers: agentLitePublicHeaders(route), signal }
  );
}

export async function pollAgentLiteIngestJob(
  route: AgentLiteRouteParams,
  sessionId: string,
  jobId: string,
  signal?: AbortSignal
): Promise<AgentLiteSessionIngestJobResponse> {
  return apiGet<AgentLiteSessionIngestJobResponse>(
    sessionIngestJobPath(route, sessionId, jobId),
    { headers: agentLitePublicHeaders(route), signal, suppressAuthRequired: Boolean(route.accessToken) }
  );
}

export function closeAgentLiteSessionKeepalive(route: AgentLiteRouteParams, sessionId: string): void {
  void apiFetch(sessionPath(route, sessionId), {
    method: "DELETE",
    keepalive: true,
    headers: { "Content-Type": "application/json", ...agentLitePublicHeaders(route) },
    body: "{}"
  });
}

export async function closeAgentLiteSession(
  route: AgentLiteRouteParams,
  sessionId: string
): Promise<AgentLiteSessionResponse> {
  return apiDelete<AgentLiteSessionResponse>(
    sessionPath(route, sessionId),
    {},
    { headers: agentLitePublicHeaders(route) }
  );
}

export async function uploadAgentLiteSessionFiles(
  route: AgentLiteRouteParams,
  sessionId: string,
  files: PlatformAgentSessionFileUploadInput[]
): Promise<AgentLiteSessionFilesResponse> {
  return apiPost<AgentLiteSessionFilesResponse>(
    sessionFilesPath(route, sessionId),
    { files },
    { headers: agentLitePublicHeaders(route) }
  );
}

export async function runAgentLiteSession({
  input,
  onProgress,
  route,
  sessionId
}: {
  input: string;
  onProgress: (event: AgentRunStreamProgressEvent) => void;
  route: AgentLiteRouteParams;
  sessionId: string;
}): Promise<AgentLiteRunResponse> {
  const path = sessionRunStreamPath(route, sessionId);
  const response = await apiFetch(path, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...agentLitePublicHeaders(route) },
    body: JSON.stringify({ input })
  });
  if (!response.ok) {
    const body = await parseResponseErrorBody(response);
    throw new ApiError(responseErrorMessage(path, response.status, body), response.status, body);
  }
  if (!response.body) throw new Error("Agent Lite run stream did not return a readable response body.");

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let result: AgentLiteRunResponse | null = null;
  let streamError: Error | null = null;

  while (true) {
    const { done, value } = await reader.read();
    buffer += decoder.decode(value ?? new Uint8Array(), { stream: !done });
    const parts = buffer.split(/\r?\n\r?\n/);
    buffer = parts.pop() ?? "";
    for (const part of parts) {
      const event = parseAgentRunStreamEvent(part);
      if (!event) continue;
      if (event.event === "progress") {
        onProgress(event.data);
      } else if (event.event === "result") {
        result = event.data;
      } else if (event.event === "error") {
        streamError = new Error(event.data.error ?? event.data.message ?? "Agent Lite run stream failed.");
      }
    }
    if (done) break;
  }

  const trailing = parseAgentRunStreamEvent(buffer);
  if (trailing?.event === "progress") onProgress(trailing.data);
  if (trailing?.event === "result") result = trailing.data;
  if (trailing?.event === "error") {
    streamError = new Error(trailing.data.error ?? trailing.data.message ?? "Agent Lite run stream failed.");
  }
  if (streamError) throw streamError;
  if (!result) throw new Error("Agent Lite run stream ended before returning a result.");
  return result;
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
  if (event === "progress" && isAgentRunStreamProgressEvent(data)) return { event, data };
  if (event === "result" && data && typeof data === "object") return { event, data: data as AgentLiteRunResponse };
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
