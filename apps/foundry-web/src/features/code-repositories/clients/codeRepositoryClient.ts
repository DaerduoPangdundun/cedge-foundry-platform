import type {
  CodeResourceImportsResponse,
  CodeResourceImportsUpdateRequest
} from "#shared/code";
import { apiDelete, apiFetch, apiGet, apiPatch, apiPost, apiPut } from "../../../shared/api";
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

export async function downloadCodeRepositoryArchive(
  repoId: string,
  context: CodeProjectQueryContext
): Promise<void> {
  const path = withProjectQuery(
    `/api/code/repos/${encodeURIComponent(repoId)}/archive`,
    context.projectContext
  );
  const response = await apiFetch(path, { headers: { Accept: "application/zip" } });
  if (!response.ok) throw new Error(`Repository export returned ${response.status}.`);
  const blob = await response.blob();
  const disposition = response.headers.get("content-disposition") ?? "";
  const filename = disposition.match(/filename="([^"]+)"/i)?.[1] ?? `${repoId}.zip`;
  const url = URL.createObjectURL(blob);
  try {
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = filename;
    anchor.rel = "noopener";
    anchor.click();
  } finally {
    window.setTimeout(() => URL.revokeObjectURL(url), 0);
  }
}

export async function loadCodeDirectoryTree(repoId: string, context: CodeProjectQueryContext, path?: string) {
  const suffix = path ? `?path=${encodeURIComponent(path)}&recursive=false` : "?recursive=false";
  return apiGet<CodeTreeResponse>(
    withProjectQuery(`/api/code/repos/${encodeURIComponent(repoId)}/tree${suffix}`, context.projectContext)
  );
}

export function loadCodeRepositoryBranches(repoId: string, context: CodeProjectQueryContext) {
  return apiGet<CodeBranchesResponse>(withProjectQuery(`/api/code/repos/${encodeURIComponent(repoId)}/branches`, context.projectContext));
}

export async function loadCodeRepositoryReviewState(repoId: string, context: CodeProjectQueryContext) {
  const [checksResult, changesResult, diffResult, commitsResult] = await Promise.all([
    codeRequest("checks", apiGet<CodeChecksResponse>(withProjectQuery(`/api/code/repos/${encodeURIComponent(repoId)}/checks`, context.projectContext))),
    codeRequest("changes", apiGet<CodeChangeSummaryResponse>(withProjectQuery(`/api/code/repos/${encodeURIComponent(repoId)}/changes`, context.projectContext))),
    codeRequest("diff", apiGet<CodeDiffResponse>(withProjectQuery(`/api/code/repos/${encodeURIComponent(repoId)}/diff`, context.projectContext))),
    codeRequest("commits", apiGet<CodeCommitsResponse>(withProjectQuery(`/api/code/repos/${encodeURIComponent(repoId)}/commits?limit=20`, context.projectContext)))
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
    proposalsResult,
    reviewState
  ] = await Promise.all([
    codeRequest("repository", apiGet<CodeRepositoryResponse>(withProjectQuery(`/api/code/repos/${encodeURIComponent(repoId)}`, context.projectContext))),
    codeRequest("branches", loadCodeRepositoryBranches(repoId, context)),
    codeRequest("tree", loadCodeDirectoryTree(repoId, context)),
    codeRequest("builds", apiGet<CodeBuildsResponse>(withProjectQuery(`/api/code/builds?repoId=${encodeURIComponent(repoId)}`, context.projectContext))),
    codeRequest("lineage", apiGet<FoundryCodeLineage>(withProjectQuery(`/api/code/repos/${encodeURIComponent(repoId)}/lineage`, context.projectContext))),
    codeRequest("pull requests", loadCodeRepositoryProposals(repoId, context)),
    codeRequest("review state", loadCodeRepositoryReviewState(repoId, context))
  ]);
  return {
    branches: branchResult.branches,
    builds: buildsResult.builds,
    lineage: lineageResult,
    preview: null,
    proposals: proposalsResult.proposals,
    repo: repoResult.repo,
    tree: treeResult.root,
    ...reviewState
  };
}

export async function loadCodeWorkspaceCatalog(context: CodeProjectQueryContext) {
  const [workspaceResult, repoResult, templateResult, proposalsResult] = await Promise.all([
    apiGet<FoundryCodeWorkspaceResponse>(withProjectQuery("/api/code/workspaces", context.projectContext)),
    apiGet<CodeRepositoriesResponse>(withProjectQuery("/api/code/repos", context.projectContext)),
    apiGet<CodeRepositoryTemplatesResponse>("/api/code/repository-templates"),
    apiGet<CodeProposalsResponse>(withProjectQuery("/api/code/proposals?limit=500", context.projectContext))
  ]);
  return {
    proposals: proposalsResult.proposals,
    repos: repoResult.repos,
    templates: templateResult.templates,
    workspace: workspaceResult
  };
}

export function loadCodeRepositoryProposals(repoId: string, context: CodeProjectQueryContext) {
  return apiGet<CodeProposalsResponse>(
    withProjectQuery(`/api/code/repos/${encodeURIComponent(repoId)}/proposals?limit=100`, context.projectContext)
  );
}

export function searchCodeRepositoryFiles(repoId: string, query: string, context: CodeProjectQueryContext, limit = 60) {
  return apiGet<FoundryCodeFileSearchResult>(
    withProjectQuery(
      `/api/code/repos/${encodeURIComponent(repoId)}/search?q=${encodeURIComponent(query)}&limit=${limit}`,
      context.projectContext
    )
  );
}

export function loadCodeResourceImports(repoId: string, context: CodeProjectQueryContext) {
  return apiGet<CodeResourceImportsResponse>(
    withProjectQuery(
      `/api/code/repos/${encodeURIComponent(repoId)}/resource-imports`,
      context.projectContext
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
      context.projectContext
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
