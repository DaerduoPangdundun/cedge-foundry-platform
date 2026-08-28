import type {
  PlatformAgentSessionFileUploadInput,
  PlatformAgentSessionFilesResponse,
  PlatformAgentSessionProjectFileSelection,
  PlatformAgentSessionResponse
} from "#shared/agents";
import { apiDelete, apiFetch, apiPost } from "../../../shared/api";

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
    throw new Error("Only Word, PowerPoint, and Excel files can be added to agent knowledge.");
  }
  const payloadFiles = await Promise.all(files.map(readAgentKnowledgeUploadFile));
  return apiPost<PlatformAgentSessionFilesResponse>(sessionFilesPath(scope, sessionId), {
    files: payloadFiles
  });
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
  const extension = file.name.trim().toLowerCase().split(".").pop() ?? "";
  if (extension === "docx" || extension === "pptx" || extension === "xlsx") return true;
  return [
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
  ].includes(file.type.trim().toLowerCase());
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

async function readAgentKnowledgeUploadFile(file: File): Promise<PlatformAgentSessionFileUploadInput> {
  const contentBase64 = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(reader.error ?? new Error(`Failed to read ${file.name}.`));
    reader.onload = () => {
      const value = typeof reader.result === "string" ? reader.result : "";
      resolve(value.includes(",") ? value.slice(value.indexOf(",") + 1) : value);
    };
    reader.readAsDataURL(file);
  });
  return {
    contentBase64,
    fileName: file.name,
    ...(file.type ? { mimeType: file.type } : {})
  };
}
