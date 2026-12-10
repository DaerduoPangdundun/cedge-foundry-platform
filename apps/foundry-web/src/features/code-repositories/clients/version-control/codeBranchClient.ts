import { apiDelete, apiGet, apiPost } from "../../../../shared/api";
import type {
  CodeBranchComparisonResponse,
  CodeBranchDeleteResult,
  CodeBranchResponse,
  CodeTagResponse,
  CodeTagsResponse,
  FoundryCodeBranchMergeResult
} from "../../../../shared/types";
import { withProjectQuery, type CodeProjectQueryContext } from "../../domain/codeUtils";
import { selectCodeWorkspaceBranch } from "../../domain/codeWorkspaceBranch";

export async function checkoutCodeBranch(repoId: string, context: CodeProjectQueryContext, name: string) {
  const result = await apiPost<CodeBranchResponse>(
    withProjectQuery(`/api/code/repos/${encodeURIComponent(repoId)}/branches/checkout`, context.projectContext),
    { name }
  );
  selectCodeWorkspaceBranch(repoId, result.branch.name);
  return result;
}

export async function createCodeBranch(repoId: string, context: CodeProjectQueryContext, name: string, checkout: boolean) {
  const result = await apiPost<CodeBranchResponse>(
    withProjectQuery(`/api/code/repos/${encodeURIComponent(repoId)}/branches`, context.projectContext),
    { name, checkout }
  );
  if (checkout) selectCodeWorkspaceBranch(repoId, result.branch.name);
  return result;
}

export function deleteCodeBranch(repoId: string, context: CodeProjectQueryContext, name: string) {
  return apiDelete<CodeBranchDeleteResult>(
    withProjectQuery(`/api/code/repos/${encodeURIComponent(repoId)}/branches`, context.projectContext),
    { name }
  );
}

export function loadCodeTags(repoId: string, context: CodeProjectQueryContext) {
  return apiGet<CodeTagsResponse>(
    withProjectQuery(`/api/code/repos/${encodeURIComponent(repoId)}/tags`, context.projectContext)
  );
}

export function createCodeTag(
  repoId: string,
  context: CodeProjectQueryContext,
  input: { name: string; sourceBranch: string; commitHash?: string }
) {
  return apiPost<CodeTagResponse>(
    withProjectQuery(`/api/code/repos/${encodeURIComponent(repoId)}/tags`, context.projectContext),
    input
  );
}

export function deleteCodeTag(repoId: string, context: CodeProjectQueryContext, name: string) {
  return apiDelete<{ ok: true; repoId: string; tag: string; tags: CodeTagsResponse["tags"] }>(
    withProjectQuery(`/api/code/repos/${encodeURIComponent(repoId)}/tags`, context.projectContext),
    { name }
  );
}

export function compareCodeBranches(repoId: string, context: CodeProjectQueryContext, base: string, head: string) {
  return apiGet<CodeBranchComparisonResponse>(
    withProjectQuery(
      `/api/code/repos/${encodeURIComponent(repoId)}/branches/compare?base=${encodeURIComponent(base)}&head=${encodeURIComponent(head)}`,
      context.projectContext
    )
  );
}

export function mergeCodeBranch(
  repoId: string,
  context: CodeProjectQueryContext,
  input: { source: string; target: string; dryRun: boolean; message?: string }
) {
  return apiPost<FoundryCodeBranchMergeResult>(
    withProjectQuery(`/api/code/repos/${encodeURIComponent(repoId)}/branches/merge`, context.projectContext),
    input
  );
}
