import type {
  CodeResourceImportsResponse,
  CodeResourceImportsUpdateRequest
} from "#shared/code";
import { apiDelete, apiGet, apiPatch, apiPost, apiPut } from "../../../shared/api";
import type {
  CodeBranchesResponse,
  CodeBuildsResponse,
  CodeChangeSummaryResponse,
  CodeChecksResponse,
  CodeCommitsResponse,
  CodeDiffResponse,
  CodeProposalsResponse,
  CodeRepositoriesResponse,
  CodeRepositoryResponse,
  CodeRepositoryTemplatesResponse,
  CodeTreeResponse,
  FoundryCodeFileSearchResult,
  FoundryCodeLineage,
  FoundryCodePreview,
  FoundryCodeProjectContext,
  FoundryCodeRepo,
  FoundryCodeRepositoryCreateResult,
  FoundryCodeRepositoryDeleteResult,
  FoundryCodeRepositoryUpdateResult,
  FoundryCodeWorkspaceResponse
} from "../../../shared/types";
import { withProjectQuery, type CodeProjectQueryContext } from "../domain/codeUtils";

function codeRequest<T>(label: string, request: Promise<T>): Promise<T> {
  return request.catch((error: unknown) => {
    const message = error instanceof Error ? error.message : "request failed";
    throw new Error(`${label}: ${message}`, { cause: error });
  });
}

export async function loadCodeDirectoryTree(repoId: string, context: CodeProjectQueryContext, path?: string) {
  const suffix = path ? `?path=${encodeURIComponent(path)}&recursive=false` : "?recursive=false";
  return apiGet<CodeTreeResponse>(
    withProjectQuery(`/api/code/repos/${encodeURIComponent(repoId)}/tree${suffix}`, context.projectContext, context.defaultPortfolio)
  );
}

export async function loadCodeRepositoryReviewState(repoId: string, context: CodeProjectQueryContext) {
  const [checksResult, changesResult, diffResult, commitsResult] = await Promise.all([
    codeRequest("checks", apiGet<CodeChecksResponse>(withProjectQuery(`/api/code/repos/${encodeURIComponent(repoId)}/checks`, context.projectContext, context.defaultPortfolio))),
    codeRequest("changes", apiGet<CodeChangeSummaryResponse>(withProjectQuery(`/api/code/repos/${encodeURIComponent(repoId)}/changes`, context.projectContext, context.defaultPortfolio))),
    codeRequest("diff", apiGet<CodeDiffResponse>(withProjectQuery(`/api/code/repos/${encodeURIComponent(repoId)}/diff`, context.projectContext, context.defaultPortfolio))),
    codeRequest("commits", apiGet<CodeCommitsResponse>(withProjectQuery(`/api/code/repos/${encodeURIComponent(repoId)}/commits?limit=20`, context.projectContext, context.defaultPortfolio)))
  ]);
  return {
    changes: changesResult.changes,
    checks: checksResult.checks,
    commits: commitsResult.commits,
    diff: diffResult.diff
  };
}

export async function loadCodeRepositoryRuntime(repoId: string, context: CodeProjectQueryContext) {
  const [
    repoResult,
    branchResult,
    treeResult,
    buildsResult,
    lineageResult,
    previewResult,
    proposalsResult,
    reviewState
  ] = await Promise.all([
    codeRequest("repository", apiGet<CodeRepositoryResponse>(withProjectQuery(`/api/code/repos/${encodeURIComponent(repoId)}`, context.projectContext, context.defaultPortfolio))),
    codeRequest("branches", apiGet<CodeBranchesResponse>(withProjectQuery(`/api/code/repos/${encodeURIComponent(repoId)}/branches`, context.projectContext, context.defaultPortfolio))),
    codeRequest("tree", loadCodeDirectoryTree(repoId, context)),
    codeRequest("builds", apiGet<CodeBuildsResponse>(withProjectQuery(`/api/code/builds?repoId=${encodeURIComponent(repoId)}`, context.projectContext, context.defaultPortfolio))),
    codeRequest("lineage", apiGet<FoundryCodeLineage>(withProjectQuery(`/api/code/repos/${encodeURIComponent(repoId)}/lineage`, context.projectContext, context.defaultPortfolio))),
    codeRequest("preview", apiGet<FoundryCodePreview>(withProjectQuery(`/api/code/repos/${encodeURIComponent(repoId)}/preview`, context.projectContext, context.defaultPortfolio))),
    codeRequest("pull requests", loadCodeRepositoryProposals(repoId, context)),
    codeRequest("review state", loadCodeRepositoryReviewState(repoId, context))
  ]);
  return {
    branches: branchResult.branches,
    builds: buildsResult.builds,
    lineage: lineageResult,
    preview: previewResult,
    proposals: proposalsResult.proposals,
    repo: repoResult.repo,
    tree: treeResult.root,
    ...reviewState
  };
}

export async function loadCodeWorkspaceCatalog(context: CodeProjectQueryContext) {
  const [workspaceResult, repoResult, templateResult] = await Promise.all([
    apiGet<FoundryCodeWorkspaceResponse>(withProjectQuery("/api/code/workspaces", context.projectContext, context.defaultPortfolio)),
    apiGet<CodeRepositoriesResponse>(withProjectQuery("/api/code/repos", context.projectContext, context.defaultPortfolio)),
    apiGet<CodeRepositoryTemplatesResponse>("/api/code/repository-templates")
  ]);
  const proposals = (await Promise.all(repoResult.repos.map((repo) => (
    codeRequest(`pull requests for ${repo.name}`, loadCodeRepositoryProposals(repo.repoId, context))
  )))).flatMap((result) => result.proposals);
  return {
    proposals,
    repos: repoResult.repos,
    templates: templateResult.templates,
    workspace: workspaceResult
  };
}

export function loadCodeRepositoryProposals(repoId: string, context: CodeProjectQueryContext) {
  return apiGet<CodeProposalsResponse>(
    withProjectQuery(`/api/code/repos/${encodeURIComponent(repoId)}/proposals?limit=100`, context.projectContext, context.defaultPortfolio)
  );
}

export function searchCodeRepositoryFiles(repoId: string, query: string, context: CodeProjectQueryContext, limit = 60) {
  return apiGet<FoundryCodeFileSearchResult>(
    withProjectQuery(
      `/api/code/repos/${encodeURIComponent(repoId)}/search?q=${encodeURIComponent(query)}&limit=${limit}`,
      context.projectContext,
      context.defaultPortfolio
    )
  );
}

export function loadCodeResourceImports(repoId: string, context: CodeProjectQueryContext) {
  return apiGet<CodeResourceImportsResponse>(
    withProjectQuery(
      `/api/code/repos/${encodeURIComponent(repoId)}/resource-imports`,
      context.projectContext,
      context.defaultPortfolio
    )
  );
}

export function updateCodeResourceImports(
  repoId: string,
  input: CodeResourceImportsUpdateRequest,
  context: CodeProjectQueryContext
) {
  return apiPut<CodeResourceImportsResponse>(
    withProjectQuery(
      `/api/code/repos/${encodeURIComponent(repoId)}/resource-imports`,
      context.projectContext,
      context.defaultPortfolio
    ),
    input
  );
}

export function createCodeRepository(input: {
  kind: string;
  name: string;
  projectContext?: FoundryCodeProjectContext;
  templateId: string;
}) {
  return apiPost<FoundryCodeRepositoryCreateResult>("/api/code/repos", input);
}

export function deleteCodeRepository(repoId: string, projectContext?: FoundryCodeProjectContext) {
  return apiDelete<FoundryCodeRepositoryDeleteResult>(
    `/api/code/repos/${encodeURIComponent(repoId)}`,
    { projectContext }
  );
}

export function updateCodeRepository(
  repoId: string,
  input: {
    name: string;
    description: string;
    settings?: FoundryCodeRepo["settings"];
    projectContext?: FoundryCodeProjectContext;
  }
) {
  return apiPatch<FoundryCodeRepositoryUpdateResult>(
    `/api/code/repos/${encodeURIComponent(repoId)}`,
    input
  );
}
