import { apiGet, apiPost } from "../../../../shared/api";
import type { CodeBranchesResponse, CodeCommitResponse, CodeCommitsResponse } from "../../../../shared/types";
import { withProjectQuery, type CodeProjectQueryContext } from "../../domain/codeUtils";
import { loadCodeDiff } from "../codeFileClient";

export function createCodeCommit(repoId: string, context: CodeProjectQueryContext, input: { message: string; files?: string[] }) {
  return apiPost<CodeCommitResponse>(
    withProjectQuery(`/api/code/repos/${encodeURIComponent(repoId)}/commits`, context.projectContext, context.defaultPortfolio),
    input
  );
}

export async function loadCodeCommitRefreshState(repoId: string, context: CodeProjectQueryContext) {
  const [branchResult, diffResult, commitsResult] = await Promise.all([
    apiGet<CodeBranchesResponse>(withProjectQuery(`/api/code/repos/${encodeURIComponent(repoId)}/branches`, context.projectContext, context.defaultPortfolio)),
    loadCodeDiff(repoId, context),
    apiGet<CodeCommitsResponse>(withProjectQuery(`/api/code/repos/${encodeURIComponent(repoId)}/commits?limit=20`, context.projectContext, context.defaultPortfolio))
  ]);
  return { branches: branchResult.branches, commits: commitsResult.commits, diff: diffResult.diff };
}
