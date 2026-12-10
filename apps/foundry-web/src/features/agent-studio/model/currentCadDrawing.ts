import type {AgentKnowledgeSessionState} from "../hooks/useAgentKnowledgeSessions";
import type {AgentRunTranscriptTurn} from "./types";
import type {AgentCadDrawing} from "../services/agentCadPreview";
import {cadPreviewArtifact, recordValue, toolCadPreviewArtifacts} from "../editor/AgentRunToolResultModel";
import type {AgentToolCallPreview} from "../editor/AgentRunToolResultModel";

function sessionCadDrawing(session: AgentKnowledgeSessionState, file: AgentKnowledgeSessionState["files"][number]): AgentCadDrawing {
  const preview = cadPreviewArtifact(file.cadPreview);
  return {id:file.fileId, fileId:file.fileId, name:file.fileName, sourceSha256:file.sha256,
    sessionId:session.session.sessionId, agentId:session.session.agentId,
    ...(preview?.drawingId === file.fileId && preview.drawingSourceSha256 === file.sha256 ? {preview} : {})};
}

export function cadDrawingFromToolCall(call: AgentToolCallPreview, session?: AgentKnowledgeSessionState | null): AgentCadDrawing | null {
  if (call.name !== "agent.cad" || !call.ok) return null;
  const result = recordValue(call.resultPreview), drawing = recordValue(result.drawing);
  // A directory listing does not establish which drawing the Agent read.
  if (result.ok === false || result.operation === "list_drawings"
    || typeof drawing.fileId !== "string" || !drawing.fileId
    || typeof drawing.name !== "string" || !drawing.name
    || typeof drawing.sourceSha256 !== "string" || !/^[a-f0-9]{64}$/iu.test(drawing.sourceSha256)) return null;
  if (drawing.sourceScope === "session") {
    const file = session?.files.find(item => item.status !== "deleted" && item.fileId === drawing.fileId && item.sha256 === drawing.sourceSha256);
    if (session && file) return sessionCadDrawing(session, file);
    // Uploaded project files outlive the temporary reading session. Restore
    // their server-issued project reference, without reviving that session.
    if (drawing.sourceOrigin === "project_file" && typeof drawing.sourceFileId === "string" && drawing.sourceFileId
      && typeof drawing.sourceResourceId === "string" && drawing.sourceResourceId) {
      return {id:drawing.sourceFileId, fileId:drawing.sourceFileId, name:drawing.name,
        sourceResourceId:drawing.sourceResourceId, sourceSha256:drawing.sourceSha256};
    }
    return null;
  }
  if (drawing.sourceScope !== "project_file") return null;
  const id = typeof drawing.id === "string" ? drawing.id : drawing.fileId;
  const preview = toolCadPreviewArtifacts(call).find(item => item.drawingId === id && item.drawingSourceSha256 === drawing.sourceSha256);
  return {id, fileId: drawing.fileId, name: drawing.name, sourceSha256: drawing.sourceSha256,
    ...(typeof drawing.sourceResourceId === "string" ? {sourceResourceId: drawing.sourceResourceId} : {}), ...(preview ? {preview} : {})};
}

/** History keeps sealed result references instead of large tool previews. */
function belongsToCadConversation(turn: AgentRunTranscriptTurn, conversationId?: string, session?: AgentKnowledgeSessionState | null): boolean {
  const runConversationId = turn.run?.conversationId;
  return !conversationId || !runConversationId || runConversationId === conversationId
    || Boolean(session?.conversationId === conversationId && runConversationId === `agent-session:${session.session.sessionId}`);
}

export function currentCadDrawingResultIds(turns: AgentRunTranscriptTurn[], conversationId?: string, session?: AgentKnowledgeSessionState | null): string[] {
  return [...new Set([...turns].reverse().filter(turn => belongsToCadConversation(turn, conversationId, session))
    .flatMap(turn => [...(turn.run?.toolCalls ?? [])].reverse())
    .filter(call => call.name === "agent.cad" && call.ok && recordValue(call.resultPreview).operation !== "list_drawings")
    .flatMap(call => call.resultRef?.resultId ? [call.resultRef.resultId] : []))];
}

/** Only current-conversation uploads or CAD reads can own the preview. */
export function currentCadDrawing(conversationId: string, session: AgentKnowledgeSessionState | null | undefined, turns: AgentRunTranscriptTurn[]): AgentCadDrawing | null {
  const currentSession = session?.conversationId === conversationId ? session : null;
  const file = currentSession?.files.map((file,index)=>({file,index}))
      .filter(({file})=>file.status !== "deleted" && /\.(dwg|dxf)$/iu.test(file.fileName))
      .sort((a,b)=>(Date.parse(b.file.createdAt)||0)-(Date.parse(a.file.createdAt)||0)||b.index-a.index)[0]?.file;
  const uploaded = currentSession && file ? sessionCadDrawing(currentSession, file) : null;
  for (const turn of [...turns].reverse()) {
    if (!belongsToCadConversation(turn, conversationId, currentSession)) continue;
    for (const call of [...(turn.run?.toolCalls ?? [])].reverse()) {
      // A new upload becomes current before the next Agent run has started.
      if (uploaded && file && Date.parse(file.createdAt) > Date.parse(turn.run?.generatedAt ?? "")) return uploaded;
      const drawing = cadDrawingFromToolCall(call, currentSession);
      if (drawing) return drawing;
      const result = recordValue(call.resultPreview);
      if (call.name === "agent.cad" && call.ok && result.operation !== "list_drawings" && Object.keys(recordValue(result.drawing)).length) return null;
    }
  }
  return uploaded;
}
