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
import type { PlatformPersistenceService } from "../../../core/persistence/platform_persistence_service.js";
import type {
  PlatformAgentProviderUsageAlert,
  PlatformAgentSessionFileBufferUploadRequest
} from "../platform_agent_contract.js";
import type { PlatformAgentPersistence } from "./platform_agent_persistence.js";
import { platformAgentSessionMemoryDatasetId } from "../sessions/platform_agent_session_store.js";
import {
  normalizeAgentResourceType,
  PlatformAgentError
} from "../models/platform_agent_model.js";

export const DEFAULT_AGENT_CONTEXT_COMPACTION_INLINE_MAX_BYTES = 64 * 1024;
export const PLATFORM_AGENT_RUNTIME_DEFAULT_MODEL = "runtime-default";
const DEFAULT_AGENT_PLAN_MAX_PARALLEL_NODES = 2;

export type PlatformAgentOwnedSessionRequest =
  | PlatformAgentRunRequest
  | PlatformAgentSessionCloseRequest
  | PlatformAgentSessionFileUploadRequest
  | PlatformAgentSessionFileBufferUploadRequest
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
  const hasProjectFileReferences = visibleFiles.some((file) => file.sourceOrigin?.kind === "project_file");
  const header = [
    "Agent conversation session context.",
    "The conversation and its derived session index are private and temporary.",
    ...(hasProjectFileReferences ? [
      "Files marked sourceOrigin=project_file are governed project files referenced by this session, not temporary uploaded copies. Their bytes are re-read from the authorized project source and SHA256-checked on every access. sourceScope=session describes the verified access route, not file ownership or persistence."
    ] : []),
    `sessionId: ${session.sessionId}`,
    `datasetId: ${platformAgentSessionMemoryDatasetId(session)}`,
    `indexId: ${session.indexId}`,
    "The manifest below lists files attached to this session. Each line states whether it is a session upload or an authorized project-file reference.",
    "The Agent Studio tool and knowledge configuration remains active. This manifest adds current-session uploads; it does not replace configured capabilities. Tools execute with the verified caller's permissions, not the publisher's identity.",
    "For uploaded DWG/DXF evidence, use the configured agent.cad tool with fileId from this manifest. The same CAD tool supports inspect, query_evidence, measure and boq_candidates with complete source-bound pagination. Use agent.calculate_price for monetary calculations if configured. Upload text is only a bounded preview, not the full CAD capability.",
    "For file order, count, status, or size questions, call agent.list_session_files. The numbered manifest is top-to-bottom order; bottom-to-top means reverse that order, so the bottom file is the highest numbered file.",
    "For plain text uploads such as TXT or Markdown, call agent.read_session_file and answer from textPreview. This reader is scoped only to files in the current temporary session.",
    "For spreadsheet rows, call agent.inspect_session_excel with mode=head/range/tail and columns; for file overviews and comparisons, omit rowCount so parsed rows are returned. Use rowCount only when the user asks for a sample or a specific row position. Answer from rowWindowRows when present.",
    "For PDF value checks, call agent.inspect_session_pdf with queries containing concrete invoice descriptions, type codes, amounts, or field labels; answer from queryMatches when present.",
    "For multi-file comparisons, inspect each named file once, then answer. If a value is absent from inspect results, write that it was not read/found instead of repeating broad searches or raw reads.",
    "Do not perform raw text rereads after a spreadsheet/PDF inspect result is present.",
    "Never substitute a project file for an uploaded file based on its name. Keep fileId and SHA256 provenance. Use sourceScope=project only when intentionally querying an authorized project source. Preview truncation does not prove the source lacks evidence."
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
    `sourceOrigin=${file.sourceOrigin?.kind ?? "session_upload"}`,
    ...(file.sourceOrigin?.kind === "project_file" ? [
      `sourceResourceId=${JSON.stringify(file.sourceOrigin.resourceId)}`,
      `sourceFileId=${JSON.stringify(file.sourceOrigin.fileId)}`
    ] : []),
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
