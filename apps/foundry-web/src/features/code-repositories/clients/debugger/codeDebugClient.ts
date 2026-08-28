import { apiGet, apiPost } from "../../../../shared/api";
import type {
  CodeDebugCommand,
  CodeDebugEvaluateResponse,
  CodeDebugSession,
  CodeDebugStartRequest
} from "../../../../shared/types";
import { withProjectQuery, type CodeProjectQueryContext } from "../../domain/codeUtils";

export function startCodeDebugSession(
  repoId: string,
  context: CodeProjectQueryContext,
  request: CodeDebugStartRequest
) {
  return apiPost<CodeDebugSession>(
    withProjectQuery(`/api/code/repos/${encodeURIComponent(repoId)}/debug-sessions`, context.projectContext, context.defaultPortfolio),
    request
  );
}

export function loadCodeDebugSession(
  sessionId: string,
  context: CodeProjectQueryContext,
  signal?: AbortSignal
) {
  const path = withProjectQuery(
    `/api/code/debug-sessions/${encodeURIComponent(sessionId)}`,
    context.projectContext,
    context.defaultPortfolio
  );
  return signal ? apiGet<CodeDebugSession>(path, { signal }) : apiGet<CodeDebugSession>(path);
}

export function commandCodeDebugSession(
  sessionId: string,
  context: CodeProjectQueryContext,
  command: CodeDebugCommand
) {
  return apiPost<CodeDebugSession>(
    withProjectQuery(`/api/code/debug-sessions/${encodeURIComponent(sessionId)}/commands`, context.projectContext, context.defaultPortfolio),
    { command }
  );
}

export function evaluateCodeDebugSession(
  sessionId: string,
  context: CodeProjectQueryContext,
  expression: string,
  frameId?: string
) {
  return apiPost<CodeDebugEvaluateResponse>(
    withProjectQuery(`/api/code/debug-sessions/${encodeURIComponent(sessionId)}/evaluate`, context.projectContext, context.defaultPortfolio),
    { expression, frameId }
  );
}
