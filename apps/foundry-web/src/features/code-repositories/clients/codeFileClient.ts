import { apiGet, apiPost, apiPut } from "../../../shared/api";
import type {
  CodeFileSaveResult,
  CodeFileResponse,
  CodeDiffResponse,
  CodeTreeResponse,
  FoundryCodeFileDeleteResult,
  FoundryCodeFileDiscardResult,
  FoundryCodeFileRenameResult,
  FoundryCodeLineage
} from "../../../shared/types";
import { withProjectQuery, type CodeProjectQueryContext } from "../domain/codeUtils";

export function createCodeFile(
  repoId: string,
  context: CodeProjectQueryContext,
  input: { path: string; content: string; createOnly?: boolean }
) {
  return apiPut<CodeFileSaveResult>(
    withProjectQuery(`/api/code/repos/${encodeURIComponent(repoId)}/file`, context.projectContext, context.defaultPortfolio),
    input
  );
}

export function saveCodeFile(repoId: string, context: CodeProjectQueryContext, input: { path: string; content: string }) {
  return apiPut<CodeFileSaveResult>(
    withProjectQuery(`/api/code/repos/${encodeURIComponent(repoId)}/file`, context.projectContext, context.defaultPortfolio),
    input
  );
}

export function loadCodeFile(repoId: string, context: CodeProjectQueryContext, path: string) {
  return apiGet<CodeFileResponse>(withProjectQuery(
    `/api/code/repos/${encodeURIComponent(repoId)}/file?path=${encodeURIComponent(path)}`,
    context.projectContext,
    context.defaultPortfolio
  ));
}

export function loadCodeDiff(repoId: string, context: CodeProjectQueryContext, path?: string) {
  const suffix = path ? `?path=${encodeURIComponent(path)}` : "";
  return apiGet<CodeDiffResponse>(withProjectQuery(
    `/api/code/repos/${encodeURIComponent(repoId)}/diff${suffix}`,
    context.projectContext,
    context.defaultPortfolio
  ));
}

export function discardCodeFile(repoId: string, context: CodeProjectQueryContext, path: string) {
  return apiPost<FoundryCodeFileDiscardResult>(
    withProjectQuery(`/api/code/repos/${encodeURIComponent(repoId)}/file/discard`, context.projectContext, context.defaultPortfolio),
    { path }
  );
}

export function renameCodeFile(
  repoId: string,
  context: CodeProjectQueryContext,
  input: { path: string; newPath: string }
) {
  return apiPost<FoundryCodeFileRenameResult>(
    withProjectQuery(`/api/code/repos/${encodeURIComponent(repoId)}/file/rename`, context.projectContext, context.defaultPortfolio),
    input
  );
}

export function deleteCodeFile(repoId: string, context: CodeProjectQueryContext, path: string) {
  return apiPost<FoundryCodeFileDeleteResult>(
    withProjectQuery(`/api/code/repos/${encodeURIComponent(repoId)}/file/delete`, context.projectContext, context.defaultPortfolio),
    { path }
  );
}

export function loadCodeFileTree(repoId: string, context: CodeProjectQueryContext) {
  return apiGet<CodeTreeResponse>(withProjectQuery(
    `/api/code/repos/${encodeURIComponent(repoId)}/tree?recursive=false`,
    context.projectContext,
    context.defaultPortfolio
  ));
}

export function loadCodeFileLineage(repoId: string, context: CodeProjectQueryContext) {
  return apiGet<FoundryCodeLineage>(withProjectQuery(
    `/api/code/repos/${encodeURIComponent(repoId)}/lineage`,
    context.projectContext,
    context.defaultPortfolio
  ));
}

export async function loadCodeFileWorkspaceState(repoId: string, context: CodeProjectQueryContext) {
  const [treeResult, lineageResult] = await Promise.all([
    loadCodeFileTree(repoId, context),
    loadCodeFileLineage(repoId, context)
  ]);
  return {
    lineage: lineageResult,
    tree: treeResult.root
  };
}
