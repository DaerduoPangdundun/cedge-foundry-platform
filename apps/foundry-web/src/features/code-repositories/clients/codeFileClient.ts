import { apiGet, apiPost, apiPut } from "../../../shared/api";
import type { CodeDirectoryMutationResult, CodeRepositoryResponse } from "#shared/code";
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
    withProjectQuery(`/api/code/repos/${encodeURIComponent(repoId)}/file`, context.projectContext),
    input
  );
}

export function saveCodeFile(
  repoId: string,
  context: CodeProjectQueryContext,
  input: { path: string; content: string; expectedModifiedAt: string }
) {
  return apiPut<CodeFileSaveResult>(
    withProjectQuery(`/api/code/repos/${encodeURIComponent(repoId)}/file`, context.projectContext),
    input
  );
}

export function loadCodeFile(repoId: string, context: CodeProjectQueryContext, path: string) {
  return apiGet<CodeFileResponse>(withProjectQuery(
    `/api/code/repos/${encodeURIComponent(repoId)}/file?path=${encodeURIComponent(path)}`,
    context.projectContext
  ));
}

export function loadCodeDiff(repoId: string, context: CodeProjectQueryContext, path?: string) {
  const suffix = path ? `?path=${encodeURIComponent(path)}` : "";
  return apiGet<CodeDiffResponse>(withProjectQuery(
    `/api/code/repos/${encodeURIComponent(repoId)}/diff${suffix}`,
    context.projectContext
  ));
}

export function discardCodeFile(repoId: string, context: CodeProjectQueryContext, path: string) {
  return apiPost<FoundryCodeFileDiscardResult>(
    withProjectQuery(`/api/code/repos/${encodeURIComponent(repoId)}/file/discard`, context.projectContext),
    { path }
  );
}

export function renameCodeFile(
  repoId: string,
  context: CodeProjectQueryContext,
  input: { path: string; newPath: string }
) {
  return apiPost<FoundryCodeFileRenameResult>(
    withProjectQuery(`/api/code/repos/${encodeURIComponent(repoId)}/file/rename`, context.projectContext),
    input
  );
}

export function deleteCodeFile(repoId: string, context: CodeProjectQueryContext, path: string) {
  return apiPost<FoundryCodeFileDeleteResult>(
    withProjectQuery(`/api/code/repos/${encodeURIComponent(repoId)}/file/delete`, context.projectContext),
    { path }
  );
}

async function mutateCodeDirectory(repoId: string, context: CodeProjectQueryContext, input: { path: string; newPath?: string }) {
  const repository = await apiGet<CodeRepositoryResponse>(withProjectQuery(`/api/code/repos/${encodeURIComponent(repoId)}`, context.projectContext), { dedupe: false, retry: false });
  return apiPost<CodeDirectoryMutationResult>(withProjectQuery(`/api/code/repos/${encodeURIComponent(repoId)}/directory/${input.newPath === undefined ? "delete" : "rename"}`, context.projectContext),
    { ...input, expectedUpdatedAt: repository.repo.updatedAt });
}
export function renameCodeDirectory(repoId: string, context: CodeProjectQueryContext, input: { path: string; newPath: string }) {
  return mutateCodeDirectory(repoId, context, input);
}
export function deleteCodeDirectory(repoId: string, context: CodeProjectQueryContext, path: string) {
  return mutateCodeDirectory(repoId, context, { path });
}

export function loadCodeFileTree(repoId: string, context: CodeProjectQueryContext) {
  return apiGet<CodeTreeResponse>(withProjectQuery(
    `/api/code/repos/${encodeURIComponent(repoId)}/tree?recursive=false`,
    context.projectContext
  ));
}

export function loadCodeFileLineage(repoId: string, context: CodeProjectQueryContext) {
  return apiGet<FoundryCodeLineage>(withProjectQuery(
    `/api/code/repos/${encodeURIComponent(repoId)}/lineage`,
    context.projectContext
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
