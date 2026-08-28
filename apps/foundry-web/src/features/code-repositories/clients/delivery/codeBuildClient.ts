import { apiGet, apiPost } from "../../../../shared/api";
import type {
  CodeBuildExecutionResponse,
  CodeBuildResponse,
  CodeChecksRunRequest,
  CodeRunChecksResponse,
  FoundryCodePreview
} from "../../../../shared/types";
import { withProjectQuery, type CodeProjectQueryContext } from "../../domain/codeUtils";

export function runCodeBuild(repoId: string, context: CodeProjectQueryContext) {
  return apiPost<CodeBuildResponse>(
    withProjectQuery(`/api/code/repos/${encodeURIComponent(repoId)}/builds`, context.projectContext, context.defaultPortfolio)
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
    withProjectQuery(`/api/code/repos/${encodeURIComponent(repoId)}/checks`, context.projectContext, context.defaultPortfolio),
    selection
  );
}

export function loadCodePreview(repoId: string, context: CodeProjectQueryContext, dataset?: string) {
  const suffix = dataset ? `?dataset=${encodeURIComponent(dataset)}` : "";
  const path = `/api/code/repos/${encodeURIComponent(repoId)}/preview${suffix}`;
  return apiGet<FoundryCodePreview>(withProjectQuery(path, context.projectContext, context.defaultPortfolio));
}
