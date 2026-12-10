import type { ToolResultResponse, ToolRunResponse } from "#shared";
import { apiGet, apiPost } from "../../../shared/api";
import { runtimeAgentRequestScope, type RuntimeAgentResourceBinding } from "../model/resourceBinding";
import { recordValue, toolCadPreviewArtifacts, type CadPreviewArtifact } from "../editor/AgentRunToolResultModel";
import { cadDrawingFromToolCall } from "../model/currentCadDrawing";

export type AgentCadDrawing = { id: string; name: string; fileId?: string; sourceResourceId?: string; sourceSha256?: string;
  sessionId?: string; agentId?: string; preview?: CadPreviewArtifact };

/** Recover only this conversation's actual CAD reads, without discovery or a model call. */
export async function loadAgentCadDrawingSource(binding: RuntimeAgentResourceBinding, resultIds: readonly string[], signal?: AbortSignal): Promise<AgentCadDrawing | null> {
  const query = new URLSearchParams({projectId: binding.projectId, resourceId: binding.resourceId, resourceType: binding.resourceType});
  for (const resultId of resultIds) {
    signal?.throwIfAborted();
    const stored = await apiGet<ToolResultResponse>(`/api/tool-results/${encodeURIComponent(resultId)}?${query}`, {signal});
    const drawing = cadDrawingFromToolCall({name: "agent.cad", permission: "read", ok: true,
      resultSummary: "", resultPreview: stored.record.result});
    if (drawing) return drawing;
    const result = recordValue(stored.record.result);
    // An unavailable session drawing must not be replaced with an older project file.
    if (result.operation !== "list_drawings" && Object.keys(recordValue(result.drawing)).length) return null;
  }
  return null;
}

async function readCadResult(binding: RuntimeAgentResourceBinding, toolName: string, input: Record<string, unknown>, signal?: AbortSignal) {
  const query = new URLSearchParams({projectId: binding.projectId, resourceId: binding.resourceId, resourceType: binding.resourceType});
  const response = await apiPost<ToolRunResponse>(`/api/tools/run?${query}`, {
    name: toolName, input: {...runtimeAgentRequestScope(binding), sourceScope: "project_file", ...input}
  }, {signal});
  if (!response.ok) throw new Error(response.error ?? "The CAD preview tool failed.");
  if (!response.resultRef?.resultId) throw new Error("The CAD preview tool did not return a stored result.");
  const stored = await apiGet<ToolResultResponse>(`/api/tool-results/${encodeURIComponent(response.resultRef.resultId)}?${query}`, {signal});
  const result = stored.record?.result as Record<string, unknown> | undefined;
  if (!result || result.ok === false) {
    const errors = Array.isArray(result?.previewErrors) ? result.previewErrors as Array<{error?: string}> : [];
    throw new Error(errors[0]?.error ?? String(result?.error ?? "The CAD preview tool failed."));
  }
  return result;
}

/** Only the selected, source-bound drawing may generate a scene. */
export async function loadAgentCadDrawingPreview(binding: RuntimeAgentResourceBinding, toolName: string, drawing: AgentCadDrawing, signal?: AbortSignal): Promise<CadPreviewArtifact> {
  const result = drawing.sessionId && drawing.agentId ? await readSessionPreview(binding, drawing, signal) : await readCadResult(binding, toolName, {
    operation: "list_drawings", previewFirst: true, previewMode: "available_geometry", limit: 1,
    fileId: drawing.fileId ?? drawing.id,
    ...(drawing.sourceResourceId ? {sourceResourceId: drawing.sourceResourceId} : {}),
    ...(drawing.sourceSha256 ? {expectedSourceSha256: drawing.sourceSha256} : {})
  }, signal);
  const previews = toolCadPreviewArtifacts({name: toolName, permission: "read", ok: true, resultSummary: "Selected CAD preview", resultPreview: result});
  if (previews.length !== 1) throw new Error("The CAD preview tool did not return exactly one drawing scene.");
  const preview = previews[0];
  if (preview.drawingId !== drawing.id || drawing.sourceSha256 && preview.drawingSourceSha256 !== drawing.sourceSha256) throw new Error("CAD preview does not match the selected drawing.");
  return preview;
}

async function readSessionPreview(binding: RuntimeAgentResourceBinding, drawing: AgentCadDrawing, signal?: AbortSignal) {
  const query = new URLSearchParams({projectId:binding.projectId,resourceId:binding.resourceId,resourceType:binding.resourceType});
  const path = `/api/agents/${encodeURIComponent(drawing.agentId!)}/sessions/${encodeURIComponent(drawing.sessionId!)}/files/${encodeURIComponent(drawing.fileId ?? drawing.id)}/cad-preview?${query}`;
  const response = await apiPost<ToolRunResponse>(path, {}, {signal});
  if (!response.ok || !response.resultRef?.resultId) throw new Error(response.error ?? "Current drawing preview is unavailable.");
  const stored = await apiGet<ToolResultResponse>(`/api/tool-results/${encodeURIComponent(response.resultRef.resultId)}?${query}`, {signal});
  return stored.record.result as Record<string, unknown>;
}
