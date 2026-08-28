import { randomUUID } from "node:crypto";
import type {
  PlatformAgentProviderUsageAlertRecord,
  PlatformAgentRunRequest,
  PlatformAgentSessionCloseRequest,
  PlatformAgentSessionFileRecord,
  PlatformAgentSessionFileUploadRequest,
  PlatformAgentSessionFilesListRequest,
  PlatformAgentSessionGetRequest,
  PlatformAgentSessionHeartbeatRequest,
  PlatformAgentSessionRecord
} from "#shared/agents";
import type { PlatformPersistenceService } from "../../core/persistence/platform_persistence_service.js";
import type { PlatformAgentProviderUsageAlert } from "./platform_agent_contract.js";
import type { PlatformAgentPersistence } from "./platform_agent_persistence.js";
import {
  PLATFORM_AGENT_LIST_PROJECT_RESOURCES_TOOL_NAME,
  PLATFORM_AGENT_READ_RESOURCE_FILE_TOOL_NAME,
  PLATFORM_AGENT_SEARCH_CONTEXT_TOOL_NAME,
  PLATFORM_AGENT_SEARCH_LONG_TURN_MEMORY_TOOL_NAME
} from "./platform_agent_awareness_tool_names.js";
import { platformAgentSessionMemoryDatasetId } from "./platform_agent_session_store.js";
import {
  normalizeAgentResourceType,
  PlatformAgentError
} from "./platform_agent_model.js";

export const AGENT_LITE_SESSION_DISABLED_TOOL_NAMES = [
  PLATFORM_AGENT_LIST_PROJECT_RESOURCES_TOOL_NAME,
  PLATFORM_AGENT_READ_RESOURCE_FILE_TOOL_NAME,
  PLATFORM_AGENT_SEARCH_CONTEXT_TOOL_NAME,
  PLATFORM_AGENT_SEARCH_LONG_TURN_MEMORY_TOOL_NAME
];

export const DEFAULT_AGENT_CONTEXT_COMPACTION_INLINE_MAX_BYTES = 64 * 1024;
export const PLATFORM_AGENT_RUNTIME_DEFAULT_MODEL = "runtime-default";
const DEFAULT_AGENT_PLAN_MAX_PARALLEL_NODES = 2;

export type PlatformAgentOwnedSessionRequest =
  | PlatformAgentRunRequest
  | PlatformAgentSessionCloseRequest
  | PlatformAgentSessionFileUploadRequest
  | PlatformAgentSessionFilesListRequest
  | PlatformAgentSessionGetRequest
  | PlatformAgentSessionHeartbeatRequest;

export function agentErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function agentLiteSessionRuntimeContext(
  session: PlatformAgentSessionRecord,
  files: PlatformAgentSessionFileRecord[],
  ingestJobStatuses: Map<string, string> = new Map()
): string {
  const visibleFiles = files.filter((file) => file.status !== "deleted");
  const header = [
    "Agent Lite temporary session context.",
    "This run is scoped to a private, temporary conversation knowledge base.",
    `sessionId: ${session.sessionId}`,
    `datasetId: ${platformAgentSessionMemoryDatasetId(session)}`,
    `indexId: ${session.indexId}`,
    "The manifest below lists files uploaded into this session only. It does not include project-authorized files.",
    "Use this manifest to answer which files are available. For document content and field values, use only Lite session tools. Prefer agent.inspect_session_excel and agent.inspect_session_pdf for structured parsing.",
    "For file order, count, status, or size questions, call agent.list_session_files. The numbered manifest is top-to-bottom order; bottom-to-top means reverse that order, so the bottom file is the highest numbered file.",
    "For plain text uploads such as TXT or Markdown, call agent.read_session_file and answer from textPreview. This reader is scoped only to files in the current temporary session.",
    "For spreadsheet rows, call agent.inspect_session_excel with mode=head/range/tail and columns; for file overviews and comparisons, omit rowCount so parsed rows are returned. Use rowCount only when the user asks for a sample or a specific row position. Answer from rowWindowRows when present.",
    "For PDF value checks, call agent.inspect_session_pdf with queries containing concrete invoice descriptions, type codes, amounts, or field labels; answer from queryMatches when present.",
    "For multi-file comparisons, inspect each named file once, then answer. If a value is absent from inspect results, write that it was not read/found instead of repeating broad searches or raw reads.",
    "Do not perform raw text rereads after a spreadsheet/PDF inspect result is present.",
    "Do not use project-resource tools for this Lite session. Session tools read only temporary uploads from this conversation."
  ];
  if (!visibleFiles.length) {
    return [
      ...header,
      "Session file manifest: no files are currently uploaded in this temporary session."
    ].join("\n");
  }
  return [
    ...header,
    "Session file manifest:",
    ...visibleFiles.map((file, index) => `${index + 1}. ${sessionFileManifestLine(file, ingestJobStatuses)}`),
    "If the manifest lists files, do not answer that no session files were uploaded."
  ].join("\n");
}

function sessionFileManifestLine(file: PlatformAgentSessionFileRecord, ingestJobStatuses: Map<string, string>): string {
  return [
    `fileName=${JSON.stringify(file.fileName)}`,
    `knowledgeStatus=${sessionFileKnowledgeStatus(file, ingestJobStatuses)}`,
    `uploadStatus=${file.status}`,
    `sizeBytes=${file.sizeBytes}`,
    ...(file.mimeType ? [`mimeType=${file.mimeType}`] : []),
    ...(file.documentId ? [`documentId=${file.documentId}`] : []),
    ...(file.ingestJobId ? [`ingestJobId=${file.ingestJobId}`] : []),
    ...(typeof file.textChars === "number" ? [`textChars=${file.textChars}`] : []),
    ...(file.skippedReason ? [`skippedReason=${JSON.stringify(file.skippedReason)}`] : [])
  ].join(", ");
}

function sessionFileKnowledgeStatus(file: PlatformAgentSessionFileRecord, ingestJobStatuses: Map<string, string>): string {
  if (file.status !== "queued") return file.status;
  const jobStatus = file.ingestJobId ? ingestJobStatuses.get(file.ingestJobId) : undefined;
  if (jobStatus === "completed") return "indexed";
  if (jobStatus === "failed") return "failed";
  if (jobStatus === "running") return "indexing";
  return "queued";
}

export function requireAgentDedicatedPersistence(
  persistence: PlatformPersistenceService
): PlatformAgentPersistence {
  if (!persistence.agents) {
    throw new PlatformAgentError("PostgreSQL dedicated Agent persistence is required", 503);
  }
  return persistence.agents;
}

export function boundedAgentPlanMaxParallelNodes(value: number | undefined): number {
  if (!Number.isFinite(value)) return DEFAULT_AGENT_PLAN_MAX_PARALLEL_NODES;
  return Math.max(1, Math.min(Math.floor(value ?? DEFAULT_AGENT_PLAN_MAX_PARALLEL_NODES), 20));
}

export function providerUsageAlertRecord(alert: PlatformAgentProviderUsageAlert): PlatformAgentProviderUsageAlertRecord {
  return {
    alertId: randomUUID(),
    generatedAt: alert.generatedAt,
    reason: alert.reason,
    used: alert.used,
    limit: alert.limit,
    usageRatio: alert.usageRatio,
    ...(alert.windowSeconds !== undefined ? { windowSeconds: alert.windowSeconds } : {}),
    ...(alert.resetAt ? { resetAt: alert.resetAt } : {}),
    namespace: alert.scope.namespace,
    projectId: alert.scope.projectId,
    resourceId: alert.scope.resourceId,
    resourceType: normalizeAgentResourceType(alert.scope.resourceType),
    ...(alert.scope.organizationId ? { organizationId: alert.scope.organizationId } : {}),
    ...(alert.scope.spaceId ? { spaceId: alert.scope.spaceId } : {}),
    ...(alert.scope.userId ? { userId: alert.scope.userId } : {}),
    ...(alert.scope.teamId ? { teamId: alert.scope.teamId } : {}),
    agentId: alert.scope.agentId,
    ...(alert.scope.runId ? { runId: alert.scope.runId } : {}),
    provider: alert.scope.provider,
    model: alert.scope.model
  };
}
