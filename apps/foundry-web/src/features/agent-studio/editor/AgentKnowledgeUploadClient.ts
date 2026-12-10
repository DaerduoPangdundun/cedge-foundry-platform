import type {
  PlatformAgentSessionFilesResponse,
  PlatformAgentSessionProjectFileSelection,
  PlatformAgentSessionResponse
} from "#shared/agents";
import { ApiError, apiDelete, apiFetch, apiPost } from "../../../shared/api";

export interface AgentKnowledgeSessionScope {
  agentId: string;
  projectId: string;
  resourceId: string;
  resourceType: "runtime-agent";
}

export async function createAgentKnowledgeSession(
  scope: AgentKnowledgeSessionScope,
  conversationId: string,
  ttlSeconds = 2 * 60 * 60
): Promise<PlatformAgentSessionResponse> {
  return apiPost<PlatformAgentSessionResponse>(sessionPath(scope), {
    ttlSeconds,
    metadata: {
      surface: "agent-studio",
      conversationId
    }
  });
}

export async function uploadAgentKnowledgeFiles(
  scope: AgentKnowledgeSessionScope,
  sessionId: string,
  files: File[]
): Promise<PlatformAgentSessionFilesResponse> {
  if (!files.length) throw new Error("Select at least one knowledge file.");
  if (files.some((file) => !isSupportedAgentKnowledgeUploadFile(file))) {
    throw new Error("Supported project files: DWG, DXF, Word, PowerPoint, and Excel.");
  }
  if (!scope.projectId.trim()) throw new Error("Select a project before uploading files.");
  const disableEmbedding = files.every(file => /\.(dwg|dxf)$/i.test(file.name));
  const path = sessionFilesPath(scope, sessionId);
  let latest: PlatformAgentSessionFilesResponse | undefined;
  for (const file of files) {
    const formData = new FormData();
    formData.append("file", file, file.name);
    if (disableEmbedding) formData.append("embed", "false");
    const response = await apiFetch(path, { method: "POST", body: formData });
    if (!response.ok) {
      const body = await parseUploadErrorBody(response);
      throw new ApiError(uploadErrorMessage(path, response.status, body), response.status, body);
    }
    latest = await response.json() as PlatformAgentSessionFilesResponse;
  }
  if (!latest) throw new Error("Agent knowledge file upload requires at least one file.");
  return latest;
}

export async function importAgentKnowledgeProjectFiles(
  scope: AgentKnowledgeSessionScope,
  sessionId: string,
  files: PlatformAgentSessionProjectFileSelection[]
): Promise<PlatformAgentSessionFilesResponse> {
  if (!files.length) throw new Error("Select at least one project file.");
  return apiPost<PlatformAgentSessionFilesResponse>(sessionProjectFilesPath(scope, sessionId), {
    files
  });
}

export async function closeAgentKnowledgeSession(
  scope: AgentKnowledgeSessionScope,
  sessionId: string
): Promise<PlatformAgentSessionResponse> {
  return apiDelete<PlatformAgentSessionResponse>(sessionDetailPath(scope, sessionId), {});
}

export function closeAgentKnowledgeSessionKeepalive(
  scope: AgentKnowledgeSessionScope,
  sessionId: string
): void {
  void apiFetch(sessionDetailPath(scope, sessionId), {
    method: "DELETE",
    keepalive: true,
    headers: { "Content-Type": "application/json" },
    body: "{}"
  });
}

export async function deleteLegacyAgentKnowledgeResource(
  projectId: string,
  resourceId: string
): Promise<void> {
  await apiDelete(`/api/projects/${encodeURIComponent(projectId)}/resources/${encodeURIComponent(resourceId)}`, {});
}

export function isSupportedAgentKnowledgeUploadFile(
  file: Pick<File, "name" | "type">
): boolean {
  // Storage acceptance is independent of parser support.
  return file.name.trim().length > 0;
}

export function agentKnowledgeSessionScopeQuery(scope: AgentKnowledgeSessionScope): string {
  return new URLSearchParams({
    projectId: scope.projectId,
    resourceId: scope.resourceId,
    resourceType: scope.resourceType
  }).toString();
}

function sessionPath(scope: AgentKnowledgeSessionScope): string {
  return `/api/agents/${encodeURIComponent(scope.agentId)}/sessions?${agentKnowledgeSessionScopeQuery(scope)}`;
}

function sessionDetailPath(scope: AgentKnowledgeSessionScope, sessionId: string): string {
  return `/api/agents/${encodeURIComponent(scope.agentId)}/sessions/${encodeURIComponent(sessionId)}?${agentKnowledgeSessionScopeQuery(scope)}`;
}

function sessionFilesPath(scope: AgentKnowledgeSessionScope, sessionId: string): string {
  return `/api/agents/${encodeURIComponent(scope.agentId)}/sessions/${encodeURIComponent(sessionId)}/files?${agentKnowledgeSessionScopeQuery(scope)}`;
}

function sessionProjectFilesPath(scope: AgentKnowledgeSessionScope, sessionId: string): string {
  return `/api/agents/${encodeURIComponent(scope.agentId)}/sessions/${encodeURIComponent(sessionId)}/project-files?${agentKnowledgeSessionScopeQuery(scope)}`;
}

async function parseUploadErrorBody(response: Response): Promise<unknown> {
  const contentType = response.headers.get("content-type") ?? "";
  try {
    return contentType.includes("application/json") ? await response.json() : await response.text();
  } catch {
    return undefined;
  }
}

function uploadErrorMessage(path: string, status: number, body: unknown): string {
  if (body && typeof body === "object" && !Array.isArray(body)) {
    const record = body as Record<string, unknown>;
    const message = typeof record.error === "string"
      ? record.error
      : typeof record.message === "string" ? record.message : "";
    if (message.trim()) return message;
  }
  if (typeof body === "string" && body.trim()) return body;
  return `${path} returned ${status}`;
}
