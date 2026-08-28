import type { PlatformToolRun } from "../../core/runtime/platform_runtime_services.js";
import type { PlatformProjectRecord } from "../../platform/projects/platform_project_contract.js";
import type {
  CodeBranch,
  CodeBuildRecord,
  CodeChangeSummary,
  CodeCheck,
  CodeLineage,
  CodeProjectContext,
  CodeRepository
} from "#shared/code";
import { PLATFORM_AGENT_LIST_CODE_TOOL } from "./platform_core_runtime_seed.js";
import type { PlatformCoreToolRunOptions, PlatformCoreToolServiceDependencies } from "./platform_core_runtime_tool_types.js";
import {
  booleanValue,
  firstStringValue,
  numberLimit,
  projectAccessFromAgentInput,
  projectIdFromAgentInput,
  projectIdsFromAgentInput,
  recordValue,
  resourceTypeFromAgentInput,
  stringValue,
  throwIfAborted,
  toolCall
} from "./platform_core_runtime_tool_helpers.js";
import {
  mapPlatformCoreDetailFanout,
  settlePlatformCoreCatalogFanout
} from "./platform_core_runtime_concurrency.js";

function codeProjectContextFromProject(project: PlatformProjectRecord): CodeProjectContext {
  const portfolio = project.portfolio || "Runtime Workspace";
  const name = project.name || project.projectId;
  return {
    projectId: project.projectId,
    name,
    portfolio,
    location: `/${portfolio}/${name}`,
    pathSegments: [portfolio, name]
  };
}

function fallbackCodeProjectContext(projectId: string): CodeProjectContext {
  return {
    projectId,
    name: projectId,
    portfolio: "Runtime Workspace",
    location: `/Runtime Workspace/${projectId}`,
    pathSegments: ["Runtime Workspace", projectId]
  };
}

interface PlatformCoreCodeRepositoryRow {
  repo: CodeRepository;
  projectContext?: CodeProjectContext;
  branches: CodeBranch[];
  checks: CodeCheck[];
  builds: CodeBuildRecord[];
  changes?: CodeChangeSummary;
  lineage?: CodeLineage;
  errors: string[];
}

function codeRepositoryProjectId(repo: CodeRepository, projectContext?: CodeProjectContext): string | undefined {
  return repo.projectId ?? repo.projectContext?.projectId ?? repo.projectBinding?.projectId ?? projectContext?.projectId;
}

function codeRepositoryIdentityKey(repo: CodeRepository, projectContext?: CodeProjectContext): string {
  return [
    repo.repoId,
    codeRepositoryProjectId(repo, projectContext) ?? "",
    repo.resourceId ?? repo.projectBinding?.resourceId ?? "",
    repo.resourceType ?? repo.projectBinding?.resourceType ?? ""
  ].join("\n");
}

function codeRepositoryMatchesQuery(repo: CodeRepository, query: string | undefined): boolean {
  if (!query) return true;
  const normalized = query.toLowerCase();
  return [
    repo.repoId,
    repo.name,
    repo.description,
    repo.kind,
    repo.status,
    repo.entrypoint,
    ...(repo.languages ?? []),
    ...(repo.tags ?? [])
  ].some((value) => typeof value === "string" && value.toLowerCase().includes(normalized));
}

function codeRepositorySummary(repo: CodeRepository, projectContext?: CodeProjectContext) {
  return {
    repoId: repo.repoId,
    name: repo.name,
    branch: repo.branch,
    root: repo.root,
    managed: repo.managed,
    ...(repo.kind ? { kind: repo.kind } : {}),
    ...(repo.status ? { status: repo.status } : {}),
    ...(repo.entrypoint ? { entrypoint: repo.entrypoint } : {}),
    languages: repo.languages.slice(0, 8),
    capabilities: repo.capabilities.slice(0, 10),
    tags: repo.tags?.slice(0, 8) ?? [],
    updatedAt: repo.updatedAt,
    ...(codeRepositoryProjectId(repo, projectContext) ? { projectId: codeRepositoryProjectId(repo, projectContext) } : {}),
    ...(repo.resourceId ?? repo.projectBinding?.resourceId ? { resourceId: repo.resourceId ?? repo.projectBinding?.resourceId } : {}),
    ...(repo.resourceType ?? repo.projectBinding?.resourceType ? { resourceType: repo.resourceType ?? repo.projectBinding?.resourceType } : {})
  };
}

function codeBranchSummary(branch: CodeBranch) {
  return {
    name: branch.name,
    current: branch.current,
    protected: branch.protected,
    ahead: branch.ahead,
    behind: branch.behind,
    description: branch.description,
    ...(branch.lastCommitAt ? { lastCommitAt: branch.lastCommitAt } : {}),
    ...(branch.lastCommitBy ? { lastCommitBy: branch.lastCommitBy } : {})
  };
}

function codeCheckSummary(check: CodeCheck) {
  return {
    checkId: check.checkId,
    name: check.name,
    status: check.status,
    category: check.category,
    target: check.target,
    updatedAt: check.updatedAt,
    diagnosticCount: check.diagnostics.length,
    errorCount: check.diagnostics.filter((diagnostic) => diagnostic.severity === "error").length,
    warningCount: check.diagnostics.filter((diagnostic) => diagnostic.severity === "warning").length
  };
}

function codeBuildSummary(build: CodeBuildRecord) {
  return {
    buildId: build.buildId,
    repoId: build.repoId,
    branch: build.branch,
    status: build.status,
    requestedAt: build.requestedAt,
    completedAt: build.completedAt,
    requestedBy: build.requestedBy,
    durationMs: build.durationMs,
    summary: build.summary
  };
}

function codeChangeSummaryPreview(changes: CodeChangeSummary | undefined, limit: number) {
  if (!changes) return undefined;
  return {
    repoId: changes.repoId,
    branch: changes.branch,
    dirty: changes.dirty,
    generatedAt: changes.generatedAt,
    summary: changes.summary,
    files: changes.files.slice(0, limit).map((file) => ({
      path: file.path,
      status: file.status,
      language: file.language,
      ...(file.modifiedAt ? { modifiedAt: file.modifiedAt } : {})
    }))
  };
}

function codeLineageSummary(lineage: CodeLineage | undefined, limit: number) {
  if (!lineage) return undefined;
  return {
    repoId: lineage.repoId,
    generatedAt: lineage.generatedAt,
    transformCount: lineage.transforms.length,
    nodeCount: lineage.nodes.length,
    edgeCount: lineage.edges.length,
    diagnosticCount: lineage.diagnostics.length,
    transforms: lineage.transforms.slice(0, limit).map((transform) => ({
      transformId: transform.transformId,
      name: transform.name,
      path: transform.path,
      language: transform.language,
      inputs: transform.inputs.slice(0, 8),
      outputs: transform.outputs.slice(0, 8),
      diagnosticCount: transform.diagnostics.length
    })),
    nodes: lineage.nodes.slice(0, limit).map((node) => ({
      id: node.id,
      kind: node.kind,
      label: node.label,
      ...(node.path ? { path: node.path } : {})
    })),
    edges: lineage.edges.slice(0, limit).map((edge) => ({
      id: edge.id,
      from: edge.from,
      to: edge.to,
      label: edge.label
    }))
  };
}

function codeRepositoryRowSummary(row: PlatformCoreCodeRepositoryRow, limit: number) {
  return {
    ...codeRepositorySummary(row.repo, row.projectContext),
    branchCount: row.branches.length,
    checkCount: row.checks.length,
    failingCheckCount: row.checks.filter((check) => check.status === "failed").length,
    warningCheckCount: row.checks.filter((check) => check.status === "warning").length,
    buildCount: row.builds.length,
    failedBuildCount: row.builds.filter((build) => build.status === "failed").length,
    changedFileCount: row.changes?.summary.changedFiles ?? row.changes?.files.length ?? 0,
    lineageNodeCount: row.lineage?.nodes.length ?? 0,
    lineageEdgeCount: row.lineage?.edges.length ?? 0,
    transformCount: row.lineage?.transforms.length ?? 0,
    branches: row.branches.slice(0, limit).map(codeBranchSummary),
    checks: row.checks.slice(0, limit).map(codeCheckSummary),
    builds: row.builds.slice(0, limit).map(codeBuildSummary),
    ...(row.changes ? { changes: codeChangeSummaryPreview(row.changes, limit) } : {}),
    ...(row.lineage ? { lineage: codeLineageSummary(row.lineage, limit) } : {}),
    ...(row.errors.length ? { errors: row.errors } : {})
  };
}

function codeCatalogSummary(rows: PlatformCoreCodeRepositoryRow[]) {
  return {
    repositories: rows.length,
    branches: rows.reduce((total, row) => total + row.branches.length, 0),
    checks: rows.reduce((total, row) => total + row.checks.length, 0),
    failingChecks: rows.reduce((total, row) => total + row.checks.filter((check) => check.status === "failed").length, 0),
    warningChecks: rows.reduce((total, row) => total + row.checks.filter((check) => check.status === "warning").length, 0),
    builds: rows.reduce((total, row) => total + row.builds.length, 0),
    failedBuilds: rows.reduce((total, row) => total + row.builds.filter((build) => build.status === "failed").length, 0),
    runningBuilds: rows.reduce((total, row) => total + row.builds.filter((build) => build.status === "running").length, 0),
    changedFiles: rows.reduce((total, row) => total + (row.changes?.summary.changedFiles ?? row.changes?.files.length ?? 0), 0),
    dirtyRepositories: rows.filter((row) => row.changes?.dirty).length,
    lineageNodes: rows.reduce((total, row) => total + (row.lineage?.nodes.length ?? 0), 0),
    lineageEdges: rows.reduce((total, row) => total + (row.lineage?.edges.length ?? 0), 0),
    transforms: rows.reduce((total, row) => total + (row.lineage?.transforms.length ?? 0), 0),
    diagnostics: rows.reduce((total, row) =>
      total +
      row.checks.reduce((checkTotal, check) => checkTotal + check.diagnostics.length, 0) +
      row.builds.reduce((buildTotal, build) => buildTotal + build.diagnostics.length, 0) +
      (row.lineage?.diagnostics.length ?? 0),
    0)
  };
}

async function optionalCodeDetail<T>(
  enabled: boolean,
  run: () => Promise<T>,
  fallback: T
): Promise<PromiseSettledResult<T>> {
  if (!enabled) return { status: "fulfilled", value: fallback };
  return run().then(
    (value) => ({ status: "fulfilled" as const, value }),
    (reason: unknown) => ({ status: "rejected" as const, reason })
  );
}

export async function createListCodeToolRun(
  input: unknown,
  dependencies: PlatformCoreToolServiceDependencies,
  runOptions: PlatformCoreToolRunOptions = {}
): Promise<PlatformToolRun> {
  throwIfAborted(runOptions.signal);
  const record = recordValue(input);
  const projects = dependencies.projects?.();
  const requestedProjectId = projectIdFromAgentInput(input);
  const requestedProjectIds = projectIdsFromAgentInput(input);
  const requestedScope = stringValue(record.scope);
  const accountScope = requestedScope === "account" || requestedScope === "all" || requestedScope === "cross_project" || !requestedProjectId;
  const scopeLabel = accountScope ? "account" : "current_project";
  const access = projectAccessFromAgentInput(input);
  const code = dependencies.code?.({
    organizationId: access.organizationId,
    spaceId: access.spaceId
  });
  const projectLimit = numberLimit(record.projectLimit, accountScope ? 8 : 1, 20);
  const limit = numberLimit(record.limit, 8, 30);
  const requestedResourceTypeValue = resourceTypeFromAgentInput(input);
  const requestedCodeResourceType = requestedResourceTypeValue === "code-repository" ? requestedResourceTypeValue : undefined;
  const requestedRepoId = firstStringValue(
    record.repoId,
    record.repositoryId,
    requestedCodeResourceType ? record.resourceId : undefined,
    requestedCodeResourceType ? recordValue(record.projectBinding).resourceId : undefined
  );
  const query = firstStringValue(record.query, record.q);
  const includeBranches = booleanValue(record.includeBranches, true);
  const includeChecks = booleanValue(record.includeChecks, true);
  const includeBuilds = booleanValue(record.includeBuilds, true);
  const includeChanges = booleanValue(record.includeChanges, true);
  const includeLineage = booleanValue(record.includeLineage, true);

  if (!code) {
    return {
      tool: PLATFORM_AGENT_LIST_CODE_TOOL,
      call: toolCall(PLATFORM_AGENT_LIST_CODE_TOOL, input, "Foundry Code service is unavailable for this runtime."),
      result: {
        ok: false,
        kind: "code_catalog",
        scope: scopeLabel,
        projectId: requestedProjectId,
        error: "core.code unavailable"
      }
    };
  }

  try {
    let projectIds = requestedProjectIds;
    let projectRecords: PlatformProjectRecord[] = [];
    if (accountScope && !projectIds.length && projects) {
      const listed = await projects.listProjects({ limit: projectLimit, status: "active", ...access });
      projectRecords = listed.items.slice(0, projectLimit);
      projectIds = projectRecords.map((project) => project.projectId);
    } else if (projects && projectIds.length) {
      const listed = await projects.listProjects({ limit: Math.max(projectLimit, projectIds.length), status: "active", ...access });
      projectRecords = listed.items.filter((project) => projectIds.includes(project.projectId));
    }
    if (!accountScope && requestedProjectId) {
      projectIds = [requestedProjectId];
    }
    if (!projectIds.length && requestedProjectId) {
      projectIds = [requestedProjectId];
    }
    const projectById = new Map(projectRecords.map((project) => [project.projectId, project]));
    const repositoryScopes: Array<CodeProjectContext | undefined> = projectIds.length
      ? projectIds.map((projectId) => projectById.has(projectId)
          ? codeProjectContextFromProject(projectById.get(projectId)!)
          : fallbackCodeProjectContext(projectId))
      : [undefined];

    const repositoryResults = await settlePlatformCoreCatalogFanout(
      repositoryScopes,
      (projectContext) => code.listRepositories(projectContext)
    );
    throwIfAborted(runOptions.signal);

    const errors: string[] = [];
    const candidateRepositoriesByKey = new Map<string, { repo: CodeRepository; projectContext?: CodeProjectContext }>();
    for (let index = 0; index < repositoryResults.length; index += 1) {
      const result = repositoryResults[index];
      const projectContext = repositoryScopes[index];
      if (result?.status === "fulfilled") {
        for (const repo of result.value) {
          if (requestedRepoId && repo.repoId !== requestedRepoId && repo.resourceId !== requestedRepoId && repo.projectBinding?.resourceId !== requestedRepoId) continue;
          if (requestedCodeResourceType && (repo.resourceType ?? repo.projectBinding?.resourceType) && (repo.resourceType ?? repo.projectBinding?.resourceType) !== requestedCodeResourceType) continue;
          candidateRepositoriesByKey.set(codeRepositoryIdentityKey(repo, projectContext), { repo, projectContext });
        }
      } else if (result?.status === "rejected") {
        errors.push(`repositories: ${result.reason instanceof Error ? result.reason.message : String(result.reason)}`);
      }
    }

    const candidateRepositories = Array.from(candidateRepositoriesByKey.values());
    const queryMatchedRepositories = query ? candidateRepositories.filter(({ repo }) => codeRepositoryMatchesQuery(repo, query)) : [];
    const usedQueryFallback = Boolean(query && candidateRepositories.length && queryMatchedRepositories.length === 0);
    const repositories = (queryMatchedRepositories.length ? queryMatchedRepositories : candidateRepositories)
      .sort((left, right) =>
        right.repo.updatedAt.localeCompare(left.repo.updatedAt) ||
        left.repo.name.localeCompare(right.repo.name) ||
        left.repo.repoId.localeCompare(right.repo.repoId)
      )
      .slice(0, limit);

    const rows = await mapPlatformCoreDetailFanout(repositories, async ({ repo, projectContext }): Promise<PlatformCoreCodeRepositoryRow> => {
      const [branchesResult, checksResult, buildsResult, changesResult, lineageResult] = await Promise.all([
        optionalCodeDetail(includeBranches, () => code.listBranches(repo.repoId, projectContext), [] as CodeBranch[]),
        optionalCodeDetail(includeChecks, () => code.listChecks(repo.repoId), [] as CodeCheck[]),
        optionalCodeDetail(includeBuilds, () => code.listBuilds({ repoId: repo.repoId, limit }), [] as CodeBuildRecord[]),
        optionalCodeDetail<CodeChangeSummary | undefined>(includeChanges, () => code.getChanges(repo.repoId, projectContext), undefined),
        optionalCodeDetail<CodeLineage | undefined>(includeLineage, () => code.getLineage(repo.repoId), undefined)
      ]);
      const rowErrors: string[] = [];
      if (branchesResult.status === "rejected") rowErrors.push(`branches: ${branchesResult.reason instanceof Error ? branchesResult.reason.message : String(branchesResult.reason)}`);
      if (checksResult.status === "rejected") rowErrors.push(`checks: ${checksResult.reason instanceof Error ? checksResult.reason.message : String(checksResult.reason)}`);
      if (buildsResult.status === "rejected") rowErrors.push(`builds: ${buildsResult.reason instanceof Error ? buildsResult.reason.message : String(buildsResult.reason)}`);
      if (changesResult.status === "rejected") rowErrors.push(`changes: ${changesResult.reason instanceof Error ? changesResult.reason.message : String(changesResult.reason)}`);
      if (lineageResult.status === "rejected") rowErrors.push(`lineage: ${lineageResult.reason instanceof Error ? lineageResult.reason.message : String(lineageResult.reason)}`);
      return {
        repo,
        projectContext,
        branches: branchesResult.status === "fulfilled" ? branchesResult.value : [],
        checks: checksResult.status === "fulfilled" ? checksResult.value : [],
        builds: buildsResult.status === "fulfilled" ? buildsResult.value : [],
        ...(changesResult.status === "fulfilled" && changesResult.value ? { changes: changesResult.value } : {}),
        ...(lineageResult.status === "fulfilled" && lineageResult.value ? { lineage: lineageResult.value } : {}),
        errors: rowErrors
      };
    });
    throwIfAborted(runOptions.signal);

    const detailErrors = rows.flatMap((row) => row.errors.map((error) => `${row.repo.repoId}: ${error}`));
    const summary = codeCatalogSummary(rows);

    return {
      tool: PLATFORM_AGENT_LIST_CODE_TOOL,
      call: toolCall(
        PLATFORM_AGENT_LIST_CODE_TOOL,
        input,
        `Listed ${rows.length} Code repository(s), ${summary.branches} branch(es), ${summary.checks} check(s), and ${summary.builds} build(s).`
      ),
      result: {
        ok: errors.length === 0 && detailErrors.length === 0,
        kind: "code_catalog",
        scope: scopeLabel,
        ...(requestedProjectId && !accountScope ? { projectId: requestedProjectId } : {}),
        ...(projectIds.length ? { projectIds } : {}),
        ...(requestedRepoId ? { repoId: requestedRepoId } : {}),
        ...(query ? { query } : {}),
        ...(usedQueryFallback ? { queryFallback: "no_repository_match" } : {}),
        includeBranches,
        includeChecks,
        includeBuilds,
        includeChanges,
        includeLineage,
        repositoryCount: rows.length,
        branchCount: summary.branches,
        checkCount: summary.checks,
        failingCheckCount: summary.failingChecks,
        buildCount: summary.builds,
        failedBuildCount: summary.failedBuilds,
        changedFileCount: summary.changedFiles,
        lineageNodeCount: summary.lineageNodes,
        lineageEdgeCount: summary.lineageEdges,
        transformCount: summary.transforms,
        summary,
        repositories: rows.map((row) => codeRepositoryRowSummary(row, limit)),
        ...((errors.length || detailErrors.length) ? { errors: [...errors, ...detailErrors] } : {})
      }
    };
  } catch (error) {
    if (runOptions.signal?.aborted) throw error;
    const message = error instanceof Error ? error.message : String(error);
    return {
      tool: PLATFORM_AGENT_LIST_CODE_TOOL,
      call: toolCall(PLATFORM_AGENT_LIST_CODE_TOOL, input, `Code catalog failed: ${message}`),
      result: {
        ok: false,
        kind: "code_catalog",
        scope: scopeLabel,
        projectId: requestedProjectId,
        error: message
      }
    };
  }
}
