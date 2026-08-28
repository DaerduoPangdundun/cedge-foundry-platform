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

export function checkoutCodeBranch(repoId: string, context: CodeProjectQueryContext, name: string) {
  return apiPost<CodeBranchResponse>(
    withProjectQuery(`/api/code/repos/${encodeURIComponent(repoId)}/branches/checkout`, context.projectContext, context.defaultPortfolio),
    { name }
  );
}

export function createCodeBranch(repoId: string, context: CodeProjectQueryContext, name: string, checkout: boolean) {
  return apiPost<CodeBranchResponse>(
    withProjectQuery(`/api/code/repos/${encodeURIComponent(repoId)}/branches`, context.projectContext, context.defaultPortfolio),
    { name, checkout }
  );
}

export function deleteCodeBranch(repoId: string, context: CodeProjectQueryContext, name: string) {
  return apiDelete<CodeBranchDeleteResult>(
    withProjectQuery(`/api/code/repos/${encodeURIComponent(repoId)}/branches`, context.projectContext, context.defaultPortfolio),
    { name }
  );
}

export function loadCodeTags(repoId: string, context: CodeProjectQueryContext) {
  return apiGet<CodeTagsResponse>(
    withProjectQuery(`/api/code/repos/${encodeURIComponent(repoId)}/tags`, context.projectContext, context.defaultPortfolio)
  );
}

export function createCodeTag(
  repoId: string,
  context: CodeProjectQueryContext,
  input: { name: string; sourceBranch: string; commitHash?: string }
) {
  return apiPost<CodeTagResponse>(
    withProjectQuery(`/api/code/repos/${encodeURIComponent(repoId)}/tags`, context.projectContext, context.defaultPortfolio),
    input
  );
}

export function deleteCodeTag(repoId: string, context: CodeProjectQueryContext, name: string) {
  return apiDelete<{ ok: true; repoId: string; tag: string; tags: CodeTagsResponse["tags"] }>(
    withProjectQuery(`/api/code/repos/${encodeURIComponent(repoId)}/tags`, context.projectContext, context.defaultPortfolio),
    { name }
  );
}

export function compareCodeBranches(repoId: string, context: CodeProjectQueryContext, base: string, head: string) {
  return apiGet<CodeBranchComparisonResponse>(
    withProjectQuery(
      `/api/code/repos/${encodeURIComponent(repoId)}/branches/compare?base=${encodeURIComponent(base)}&head=${encodeURIComponent(head)}`,
      context.projectContext,
      context.defaultPortfolio
    )
  );
}

export function mergeCodeBranch(
  repoId: string,
  context: CodeProjectQueryContext,
  input: { source: string; target: string; dryRun: boolean; message?: string }
) {
  return apiPost<FoundryCodeBranchMergeResult>(
    withProjectQuery(`/api/code/repos/${encodeURIComponent(repoId)}/branches/merge`, context.projectContext, context.defaultPortfolio),
    input
  );
}
