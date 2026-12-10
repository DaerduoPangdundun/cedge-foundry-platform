import { apiPost } from "../../../../shared/api";
import type {
  CodeBuildExecutionResponse,
  CodeBuildResponse,
  CodeChecksRunRequest,
  CodeRunChecksResponse,
  CodePreviewRequest,
  FoundryCodePreview
} from "../../../../shared/types";
import { withProjectQuery, type CodeProjectQueryContext } from "../../domain/codeUtils";

export function runCodeBuild(repoId: string, context: CodeProjectQueryContext) {
  return apiPost<CodeBuildResponse>(
    withProjectQuery(`/api/code/repos/${encodeURIComponent(repoId)}/builds`, context.projectContext)
  );
}

export function executeCodeBuild(
  buildId: string,
  input: { entrypoint?: string; input?: unknown; timeoutMs?: number }
) {
  return apiPost<CodeBuildExecutionResponse>(`/api/code/builds/${encodeURIComponent(buildId)}/execute`, input);
}

export function runCodeChecks(
  repoId: string,
  context: CodeProjectQueryContext,
  selection: Partial<Pick<CodeChecksRunRequest, "testPath" | "testName">> = {}
) {
  return apiPost<CodeRunChecksResponse>(
    withProjectQuery(`/api/code/repos/${encodeURIComponent(repoId)}/checks`, context.projectContext),
    selection
  );
}

export function runCodePreview(
  repoId: string,
  context: CodeProjectQueryContext,
  request: CodePreviewRequest = {}
) {
  return apiPost<FoundryCodePreview>(withProjectQuery(
    `/api/code/repos/${encodeURIComponent(repoId)}/preview`,
    context.projectContext
  ), request);
}
