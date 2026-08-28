import type {
CodeBranch,
CodeBuildRecord,
CodeChangeSummary,
CodeCheck,
CodeLineage,
CodeProjectContext,
CodeRepository
} from "#shared/code";
import type { DataConnectionRegistryResponse } from "#shared/data-connection";
import type {
FoundryConfigDraftKind,
FoundryConfigDraftRecord,
FoundryConfigDraftStatus,
FoundryConfigOntologyOverlayApprovalRecord,
FoundryConfigWorkspaceResponse
} from "#shared/foundry-config";
import type {
PipelineGraphEdge,
PipelineGraphNode,
PipelineGraphResponse
} from "#shared/pipeline";
import type {
ResourceManagementAipUsageRecord,
ResourceManagementAipUsageSummary,
ResourceManagementResourceQueueRecord,
ResourceManagementResourceQueueSummary
} from "#shared/resource-management";
import type {
PlatformWorkflowLineageService
} from "../../core/runtime/platform_runtime_services.js";
import type {
PlatformProjectRecord
} from "../projects/platform_project_contract.js";

import {
PLATFORM_AGENT_LIST_CODE_TOOL_NAME,
PLATFORM_AGENT_LIST_DATA_CONNECTIONS_TOOL_NAME,
PLATFORM_AGENT_LIST_FOUNDRY_CONFIG_TOOL_NAME,
PLATFORM_AGENT_LIST_PIPELINES_TOOL_NAME
} from "./platform_agent_awareness_tool_names.js";

import type {
PlatformAgentAwarenessCodeBranchSummary,
PlatformAgentAwarenessCodeBuildSummary,
PlatformAgentAwarenessCodeCatalogSummary,
PlatformAgentAwarenessCodeCheckSummary,
PlatformAgentAwarenessCodeRepositorySummary,
PlatformAgentAwarenessDataConnectionCatalogSummary,
PlatformAgentAwarenessFoundryConfigApprovalSummary,
PlatformAgentAwarenessFoundryConfigCatalogSummary,
PlatformAgentAwarenessFoundryConfigDraftSummary,
PlatformAgentAwarenessFoundryConfigWorkspaceSummary,
PlatformAgentAwarenessPipelineCatalogSummary,
PlatformAgentAwarenessPipelineGraphEdgeSummary,
PlatformAgentAwarenessPipelineGraphNodeSummary,
PlatformAgentAwarenessPipelineGraphSummary,
PlatformAgentAwarenessResourceManagementModelSummary,
PlatformAgentAwarenessResourceManagementQueueSummary,
PlatformAgentAwarenessResourceManagementSummary,
PlatformAgentAwarenessResourceManagementUsageRecordSummary,
PlatformAgentAwarenessWorkflowLineageSummary
} from "./platform_agent_awareness_types.js";

import {
uniqueRecordsById,
uniqueStrings
} from "./platform_agent_awareness_common.js";


export function dataConnectionCatalogSummary(
  registries: DataConnectionRegistryResponse[],
  projectIds: string[],
  maxItems: number
): PlatformAgentAwarenessDataConnectionCatalogSummary {
  const sources = uniqueRecordsById(registries.flatMap((registry) => registry.sources ?? []), (source) => source.id);
  const sourceInstances = uniqueRecordsById(registries.flatMap((registry) => registry.sourceInstances ?? []), (source) => source.instanceId);
  const syncs = uniqueRecordsById(registries.flatMap((registry) => registry.syncs ?? []), (sync) => sync.id);
  const agents = uniqueRecordsById(registries.flatMap((registry) => registry.agents ?? []), (agent) => agent.id);
  const webhooks = uniqueRecordsById(registries.flatMap((registry) => registry.webhooks ?? []), (webhook) => webhook.id);
  return {
    source: PLATFORM_AGENT_LIST_DATA_CONNECTIONS_TOOL_NAME,
    scope: "visible_projects",
    projectIds,
    registryCount: registries.length,
    sourceCount: sources.length,
    sourceInstanceCount: sourceInstances.length,
    syncCount: syncs.length,
    agentCount: agents.length,
    webhookCount: webhooks.length,
    readyCount: registries.reduce((total, registry) => total + registry.summary.ready, 0),
    partialCount: registries.reduce((total, registry) => total + registry.summary.partial, 0),
    blockedCount: registries.reduce((total, registry) => total + registry.summary.blocked, 0),
    plannedCount: registries.reduce((total, registry) => total + registry.summary.planned, 0),
    configurationConfigured: registries.some((registry) => registry.configuration.configured),
    configurationModes: uniqueStrings(registries.map((registry) => registry.configuration.mode)),
    validationOk: registries.every((registry) => registry.configuration.validation.ok),
    credentialStorage: uniqueStrings(registries.map((registry) => registry.governance.credentialStorage)).join("; "),
    writebackPolicy: uniqueStrings(registries.map((registry) => registry.governance.writebackPolicy)).join("; "),
    sources: sources.slice(0, maxItems).map((source) => ({
      id: source.id,
      name: source.name,
      kind: source.kind,
      status: source.status,
      runtime: source.runtime,
      system: source.system,
      authMode: source.authMode,
      healthStatus: source.health.configured ? "configured" : "missing",
      capabilities: source.capabilities.slice(0, 8),
      syncIds: source.syncIds.slice(0, 8),
      agentIds: source.agentIds.slice(0, 8),
      webhookIds: source.webhookIds.slice(0, 8)
    })),
    syncs: syncs.slice(0, maxItems).map((sync) => ({
      id: sync.id,
      sourceId: sync.sourceId,
      name: sync.name,
      mode: sync.mode,
      status: sync.status,
      target: sync.target,
      schedule: sync.schedule,
      blockers: sync.blockers.slice(0, 8)
    })),
    gaps: Array.from(new Set(registries.flatMap((registry) => registry.gaps ?? []))).slice(0, maxItems),
    nextActions: Array.from(new Set(registries.flatMap((registry) => registry.nextActions ?? []))).slice(0, maxItems)
  };
}

export function pipelineAwarenessNodeSummary(node: PipelineGraphNode): PlatformAgentAwarenessPipelineGraphNodeSummary {
  return {
    id: node.id,
    kind: node.kind,
    label: node.label,
    status: node.status,
    ...(node.sourceId ? { sourceId: node.sourceId } : {}),
    ...(node.syncId ? { syncId: node.syncId } : {}),
    ...(node.target ? { target: node.target } : {}),
    confidence: node.provenance.confidence
  };
}

export function pipelineAwarenessEdgeSummary(edge: PipelineGraphEdge): PlatformAgentAwarenessPipelineGraphEdgeSummary {
  return {
    id: edge.id,
    from: edge.from,
    to: edge.to,
    status: edge.status,
    relationType: edge.relationType,
    confidence: edge.provenance.confidence
  };
}

export function pipelineGraphAwarenessSummary(
  graph: PipelineGraphResponse,
  projectId: string | undefined,
  maxItems: number
): PlatformAgentAwarenessPipelineGraphSummary {
  return {
    ...(projectId ? { projectId } : {}),
    nodeCount: graph.nodes.length,
    edgeCount: graph.edges.length,
    sources: graph.summary.sources,
    syncs: graph.summary.syncs,
    outputs: graph.summary.outputs,
    joins: graph.summary.joins,
    trainedModels: graph.summary.trainedModels,
    nodes: graph.nodes.slice(0, maxItems).map(pipelineAwarenessNodeSummary),
    edges: graph.edges.slice(0, maxItems).map(pipelineAwarenessEdgeSummary),
    outputTargets: graph.outputs.map((output) => output.target).slice(0, maxItems),
    diagnostics: graph.provenance.diagnostics.slice(0, maxItems)
  };
}

export function pipelineCatalogSummary(
  graphs: Array<{ projectId?: string; graph: PipelineGraphResponse }>,
  projectIds: string[],
  maxItems: number
): PlatformAgentAwarenessPipelineCatalogSummary {
  return {
    source: PLATFORM_AGENT_LIST_PIPELINES_TOOL_NAME,
    scope: "visible_projects",
    projectIds,
    graphCount: graphs.length,
    nodeCount: graphs.reduce((total, item) => total + item.graph.nodes.length, 0),
    edgeCount: graphs.reduce((total, item) => total + item.graph.edges.length, 0),
    sourceCount: graphs.reduce((total, item) => total + item.graph.summary.sources, 0),
    syncCount: graphs.reduce((total, item) => total + item.graph.summary.syncs, 0),
    outputCount: graphs.reduce((total, item) => total + item.graph.summary.outputs, 0),
    joinCount: graphs.reduce((total, item) => total + item.graph.summary.joins, 0),
    trainedModelCount: graphs.reduce((total, item) => total + item.graph.summary.trainedModels, 0),
    graphs: graphs.slice(0, maxItems).map((item) => pipelineGraphAwarenessSummary(item.graph, item.projectId, maxItems))
  };
}

export function foundryConfigDraftIdentityKey(draft: FoundryConfigDraftRecord): string {
  return [
    draft.draftId,
    draft.projectId ?? draft.projectBinding?.projectId ?? "",
    draft.resourceId ?? draft.projectBinding?.resourceId ?? "",
    draft.resourceType ?? draft.projectBinding?.resourceType ?? ""
  ].join("\n");
}

export function foundryConfigDraftSummary(draft: FoundryConfigDraftRecord): PlatformAgentAwarenessFoundryConfigDraftSummary {
  return {
    draftId: draft.draftId,
    kind: draft.kind,
    title: draft.title,
    status: draft.status,
    ...(typeof draft.revision === "number" ? { revision: draft.revision } : {}),
    ...(draft.projectId ?? draft.projectBinding?.projectId ? { projectId: draft.projectId ?? draft.projectBinding?.projectId } : {}),
    ...(draft.resourceId ?? draft.projectBinding?.resourceId ? { resourceId: draft.resourceId ?? draft.projectBinding?.resourceId } : {}),
    ...(draft.resourceType ?? draft.projectBinding?.resourceType ? { resourceType: draft.resourceType ?? draft.projectBinding?.resourceType } : {}),
    ...(draft.resourceName ?? draft.projectBinding?.resourceName ? { resourceName: draft.resourceName ?? draft.projectBinding?.resourceName } : {}),
    updatedAt: draft.updatedAt,
    createdBy: draft.createdBy,
    ...(draft.validation ? { validationOk: draft.validation.ok } : {}),
    validationErrors: draft.validation?.errors.length ?? 0,
    validationWarnings: draft.validation?.warnings.length ?? 0,
    reviewRequested: Boolean(draft.review?.requestedAt),
    ...(draft.review?.changeTicket ? { reviewChangeTicket: draft.review.changeTicket } : {}),
    ...(draft.publishedAt ? { publishedAt: draft.publishedAt } : {}),
    ...(draft.publishedVersion ? { publishedVersion: draft.publishedVersion } : {})
  };
}

export function foundryConfigWorkspaceProjectId(workspace: FoundryConfigWorkspaceResponse): string | undefined {
  return workspace.drafts.map((draft) => draft.projectId ?? draft.projectBinding?.projectId).find((projectId): projectId is string => Boolean(projectId));
}

export function foundryConfigStringFromLatestPublished(workspace: FoundryConfigWorkspaceResponse, key: string): string | undefined {
  const value = workspace.latestPublished?.[key];
  return typeof value === "string" && value.trim() ? value : undefined;
}

export function foundryConfigWorkspaceSummary(
  workspace: FoundryConfigWorkspaceResponse
): PlatformAgentAwarenessFoundryConfigWorkspaceSummary {
  return {
    ...(foundryConfigWorkspaceProjectId(workspace) ? { projectId: foundryConfigWorkspaceProjectId(workspace) } : {}),
    draftCount: workspace.drafts.length,
    summary: workspace.summary,
    ...(foundryConfigStringFromLatestPublished(workspace, "version") ? { latestPublishedVersion: foundryConfigStringFromLatestPublished(workspace, "version") } : {}),
    ...(foundryConfigStringFromLatestPublished(workspace, "publishedAt") ? { latestPublishedAt: foundryConfigStringFromLatestPublished(workspace, "publishedAt") } : {}),
    capabilities: workspace.capabilities.slice(0, 12),
    nextActions: workspace.nextActions.slice(0, 8)
  };
}

export function foundryConfigApprovalSummary(
  approval: FoundryConfigOntologyOverlayApprovalRecord
): PlatformAgentAwarenessFoundryConfigApprovalSummary {
  return {
    approvalId: approval.approvalId,
    status: approval.status,
    approvedAt: approval.approvedAt,
    approvedBy: approval.approvedBy,
    ...(approval.changeTicket ? { changeTicket: approval.changeTicket } : {}),
    artifactId: approval.artifact.artifactId,
    digestVerified: approval.artifact.digestVerified,
    signatureVerified: approval.artifact.signatureVerified,
    overlays: approval.preview.overlays,
    ...(approval.importedAt ? { importedAt: approval.importedAt } : {}),
    ...(typeof approval.imported === "number" ? { imported: approval.imported } : {}),
    warnings: approval.preview.warnings.slice(0, 8)
  };
}

export function foundryConfigStatusCounts(drafts: FoundryConfigDraftRecord[]): Record<FoundryConfigDraftStatus, number> {
  return {
    draft: drafts.filter((draft) => draft.status === "draft").length,
    validated: drafts.filter((draft) => draft.status === "validated").length,
    in_review: drafts.filter((draft) => draft.status === "in_review").length,
    published: drafts.filter((draft) => draft.status === "published").length,
    rejected: drafts.filter((draft) => draft.status === "rejected").length
  };
}

export function foundryConfigKindCounts(drafts: FoundryConfigDraftRecord[]): Record<FoundryConfigDraftKind, number> {
  return {
    ontology_object_type: drafts.filter((draft) => draft.kind === "ontology_object_type").length,
    ontology: drafts.filter((draft) => draft.kind === "ontology").length,
    action_type: drafts.filter((draft) => draft.kind === "action_type").length,
    governance: drafts.filter((draft) => draft.kind === "governance").length,
    workspace: drafts.filter((draft) => draft.kind === "workspace").length
  };
}

export function foundryConfigCatalogSummary(
  workspaces: FoundryConfigWorkspaceResponse[],
  drafts: FoundryConfigDraftRecord[],
  approvals: FoundryConfigOntologyOverlayApprovalRecord[],
  projectIds: string[],
  maxItems: number
): PlatformAgentAwarenessFoundryConfigCatalogSummary {
  const uniqueDrafts = uniqueRecordsById(drafts, foundryConfigDraftIdentityKey)
    .sort((left, right) =>
      right.updatedAt.localeCompare(left.updatedAt) ||
      left.title.localeCompare(right.title) ||
      left.draftId.localeCompare(right.draftId)
    );
  return {
    source: PLATFORM_AGENT_LIST_FOUNDRY_CONFIG_TOOL_NAME,
    scope: "visible_projects",
    projectIds,
    workspaceCount: workspaces.length,
    draftCount: uniqueDrafts.length,
    draftStatusCounts: foundryConfigStatusCounts(uniqueDrafts),
    draftKindCounts: foundryConfigKindCounts(uniqueDrafts),
    validationErrorCount: uniqueDrafts.reduce((total, draft) => total + (draft.validation?.errors.length ?? 0), 0),
    validationWarningCount: uniqueDrafts.reduce((total, draft) => total + (draft.validation?.warnings.length ?? 0), 0),
    reviewRequestedCount: uniqueDrafts.filter((draft) => draft.review?.requestedAt).length,
    approvalCount: approvals.length,
    importedApprovalCount: approvals.filter((approval) => approval.status === "imported").length,
    workspaces: workspaces.slice(0, maxItems).map(foundryConfigWorkspaceSummary),
    drafts: uniqueDrafts.slice(0, maxItems).map(foundryConfigDraftSummary),
    approvals: approvals.slice(0, maxItems).map(foundryConfigApprovalSummary),
    nextActions: Array.from(new Set(workspaces.flatMap((workspace) => workspace.nextActions))).slice(0, maxItems)
  };
}

export function codeProjectContextFromProject(project: PlatformProjectRecord): CodeProjectContext {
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

export function fallbackCodeProjectContext(projectId: string): CodeProjectContext {
  return {
    projectId,
    name: projectId,
    portfolio: "Runtime Workspace",
    location: `/Runtime Workspace/${projectId}`,
    pathSegments: ["Runtime Workspace", projectId]
  };
}

export function codeRepositoryProjectId(repo: CodeRepository, projectContext?: CodeProjectContext): string | undefined {
  return repo.projectId ?? repo.projectContext?.projectId ?? repo.projectBinding?.projectId ?? projectContext?.projectId;
}

export function codeRepositoryIdentityKey(repo: CodeRepository, projectContext?: CodeProjectContext): string {
  return [
    repo.repoId,
    codeRepositoryProjectId(repo, projectContext) ?? "",
    repo.resourceId ?? repo.projectBinding?.resourceId ?? "",
    repo.resourceType ?? repo.projectBinding?.resourceType ?? ""
  ].join("\n");
}

export interface PlatformAgentAwarenessCodeRepositoryRow {
  repo: CodeRepository;
  projectContext?: CodeProjectContext;
  branches: CodeBranch[];
  checks: CodeCheck[];
  builds: CodeBuildRecord[];
  changes?: CodeChangeSummary;
  lineage?: CodeLineage;
}

export function codeBranchAwarenessSummary(branch: CodeBranch): PlatformAgentAwarenessCodeBranchSummary {
  return {
    name: branch.name,
    current: branch.current,
    protected: branch.protected,
    ahead: branch.ahead,
    behind: branch.behind,
    ...(branch.lastCommitAt ? { lastCommitAt: branch.lastCommitAt } : {})
  };
}

export function codeCheckAwarenessSummary(check: CodeCheck): PlatformAgentAwarenessCodeCheckSummary {
  return {
    checkId: check.checkId,
    name: check.name,
    status: check.status,
    category: check.category,
    target: check.target,
    errors: check.diagnostics.filter((diagnostic) => diagnostic.severity === "error").length,
    warnings: check.diagnostics.filter((diagnostic) => diagnostic.severity === "warning").length
  };
}

export function codeBuildAwarenessSummary(build: CodeBuildRecord): PlatformAgentAwarenessCodeBuildSummary {
  return {
    buildId: build.buildId,
    status: build.status,
    branch: build.branch,
    requestedAt: build.requestedAt,
    requestedBy: build.requestedBy,
    errors: build.summary.errors,
    warnings: build.summary.warnings
  };
}

export function codeRepositoryAwarenessSummary(
  row: PlatformAgentAwarenessCodeRepositoryRow,
  maxItems: number
): PlatformAgentAwarenessCodeRepositorySummary {
  const checkDiagnostics = row.checks.reduce((total, check) => total + check.diagnostics.length, 0);
  const buildDiagnostics = row.builds.reduce((total, build) => total + build.diagnostics.length, 0);
  const lineageDiagnostics = row.lineage?.diagnostics.length ?? 0;
  return {
    repoId: row.repo.repoId,
    name: row.repo.name,
    branch: row.repo.branch,
    ...(row.repo.kind ? { kind: row.repo.kind } : {}),
    ...(row.repo.status ? { status: row.repo.status } : {}),
    ...(codeRepositoryProjectId(row.repo, row.projectContext) ? { projectId: codeRepositoryProjectId(row.repo, row.projectContext) } : {}),
    ...(row.repo.resourceId ?? row.repo.projectBinding?.resourceId ? { resourceId: row.repo.resourceId ?? row.repo.projectBinding?.resourceId } : {}),
    ...(row.repo.resourceType ?? row.repo.projectBinding?.resourceType ? { resourceType: row.repo.resourceType ?? row.repo.projectBinding?.resourceType } : {}),
    languages: row.repo.languages.slice(0, 6),
    updatedAt: row.repo.updatedAt,
    branchCount: row.branches.length,
    checkCount: row.checks.length,
    failingCheckCount: row.checks.filter((check) => check.status === "failed").length,
    buildCount: row.builds.length,
    failedBuildCount: row.builds.filter((build) => build.status === "failed").length,
    changedFileCount: row.changes?.summary.changedFiles ?? row.changes?.files.length ?? 0,
    dirty: row.changes?.dirty ?? false,
    lineageNodeCount: row.lineage?.nodes.length ?? 0,
    lineageEdgeCount: row.lineage?.edges.length ?? 0,
    transformCount: row.lineage?.transforms.length ?? 0,
    diagnosticCount: checkDiagnostics + buildDiagnostics + lineageDiagnostics,
    branches: row.branches.slice(0, maxItems).map(codeBranchAwarenessSummary),
    checks: row.checks.slice(0, maxItems).map(codeCheckAwarenessSummary),
    builds: row.builds.slice(0, maxItems).map(codeBuildAwarenessSummary),
    changedFiles: row.changes?.files.slice(0, maxItems).map((file) => ({
      path: file.path,
      status: file.status,
      language: file.language
    })) ?? [],
    transforms: row.lineage?.transforms.slice(0, maxItems).map((transform) => ({
      transformId: transform.transformId,
      name: transform.name,
      path: transform.path,
      inputs: transform.inputs.slice(0, 6),
      outputs: transform.outputs.slice(0, 6)
    })) ?? []
  };
}

export function codeCatalogAwarenessSummary(
  rows: PlatformAgentAwarenessCodeRepositoryRow[],
  projectIds: string[],
  maxItems: number
): PlatformAgentAwarenessCodeCatalogSummary {
  return {
    source: PLATFORM_AGENT_LIST_CODE_TOOL_NAME,
    scope: "visible_projects",
    projectIds,
    repositoryCount: rows.length,
    branchCount: rows.reduce((total, row) => total + row.branches.length, 0),
    checkCount: rows.reduce((total, row) => total + row.checks.length, 0),
    failingCheckCount: rows.reduce((total, row) => total + row.checks.filter((check) => check.status === "failed").length, 0),
    buildCount: rows.reduce((total, row) => total + row.builds.length, 0),
    failedBuildCount: rows.reduce((total, row) => total + row.builds.filter((build) => build.status === "failed").length, 0),
    changedFileCount: rows.reduce((total, row) => total + (row.changes?.summary.changedFiles ?? row.changes?.files.length ?? 0), 0),
    dirtyRepositoryCount: rows.filter((row) => row.changes?.dirty).length,
    lineageNodeCount: rows.reduce((total, row) => total + (row.lineage?.nodes.length ?? 0), 0),
    lineageEdgeCount: rows.reduce((total, row) => total + (row.lineage?.edges.length ?? 0), 0),
    transformCount: rows.reduce((total, row) => total + (row.lineage?.transforms.length ?? 0), 0),
    diagnosticCount: rows.reduce((total, row) =>
      total +
      row.checks.reduce((checkTotal, check) => checkTotal + check.diagnostics.length, 0) +
      row.builds.reduce((buildTotal, build) => buildTotal + build.diagnostics.length, 0) +
      (row.lineage?.diagnostics.length ?? 0),
    0),
    repositories: rows.slice(0, maxItems).map((row) => codeRepositoryAwarenessSummary(row, maxItems))
  };
}

export async function optionalCodeAwarenessDetail<T>(
  run: () => Promise<T>,
  fallback: T
): Promise<PromiseSettledResult<T>> {
  return run().then(
    (value) => ({ status: "fulfilled" as const, value }),
    (reason: unknown) => ({ status: "rejected" as const, reason })
  ).catch(() => ({ status: "fulfilled" as const, value: fallback }));
}

export function workflowLineageSummary(
  lineage: Awaited<ReturnType<PlatformWorkflowLineageService["lineage"]>>,
  maxItems: number
): PlatformAgentAwarenessWorkflowLineageSummary {
  return {
    scope: "current_project",
    workflowName: lineage.workflowName,
    nodeCount: lineage.nodes.length,
    edgeCount: lineage.edges.length,
    relationshipCount: lineage.relationships.relationships.length,
    changedCount: lineage.stats.changed,
    blockedCount: lineage.stats.blocked,
    partialCount: lineage.stats.partial,
    branchResources: lineage.branchResources.slice(0, maxItems).map((resource) => ({
      id: resource.id,
      name: resource.name,
      kind: resource.kind,
      status: resource.status,
      change: resource.change,
      summary: resource.summary
    })),
    relationships: lineage.relationships.relationships.slice(0, maxItems).map((relationship) => ({
      id: relationship.id,
      from: relationship.from,
      to: relationship.to,
      relationType: relationship.relationType,
      ...(relationship.label ? { label: relationship.label } : {}),
      ...(relationship.branchState ? { branchState: relationship.branchState } : {})
    })),
    ...(lineage.provenance.diagnostics.length ? { diagnostics: lineage.provenance.diagnostics.slice(0, 5) } : {})
  };
}

export function resourceManagementModelSummaries(
  records: ResourceManagementAipUsageRecord[],
  maxItems: number
): PlatformAgentAwarenessResourceManagementModelSummary[] {
  const byModel = new Map<string, PlatformAgentAwarenessResourceManagementModelSummary>();
  for (const record of records) {
    const current = byModel.get(record.modelId) ?? {
      modelId: record.modelId,
      label: record.model ?? record.modelId,
      requests: 0,
      totalTokens: 0,
      rateLimitHits: 0
    };
    current.requests += record.requestCount;
    current.totalTokens += record.totalTokens;
    current.rateLimitHits += record.rateLimitHits;
    byModel.set(record.modelId, current);
  }
  return [...byModel.values()]
    .sort((left, right) => right.totalTokens - left.totalTokens || right.requests - left.requests || left.label.localeCompare(right.label))
    .slice(0, maxItems);
}

export function resourceManagementUsageRecordSummary(
  record: ResourceManagementAipUsageRecord
): PlatformAgentAwarenessResourceManagementUsageRecordSummary {
  return {
    usageId: record.usageId,
    recordedAt: record.recordedAt,
    projectId: record.projectId,
    modelId: record.modelId,
    requests: record.requestCount,
    totalTokens: record.totalTokens,
    rateLimitHits: record.rateLimitHits,
    ...(record.resourceId ? { resourceId: record.resourceId } : {}),
    ...(record.resourceType ? { resourceType: record.resourceType } : {}),
    ...(record.userId ? { userId: record.userId } : {})
  };
}

export function resourceManagementQueueSummary(
  queue: ResourceManagementResourceQueueRecord
): PlatformAgentAwarenessResourceManagementQueueSummary {
  return {
    queueId: queue.queueId,
    name: queue.name,
    type: queue.type,
    limit: queue.limit,
    used: queue.used,
    queued: queue.queued,
    utilization: queue.utilization,
    defaultQueue: queue.defaultQueue,
    projectIds: queue.projectIds,
    ...(queue.computeGroup ? { computeGroup: queue.computeGroup } : {})
  };
}

export function resourceManagementSummary(
  usageSummaries: ResourceManagementAipUsageSummary[],
  queueSummary: ResourceManagementResourceQueueSummary | null,
  visibleProjectIds: string[],
  maxItems: number
): PlatformAgentAwarenessResourceManagementSummary {
  const records = usageSummaries.flatMap((summary) => summary.records);
  const relevantProjectIds = new Set(visibleProjectIds);
  const relevantQueues = (queueSummary?.queues ?? [])
    .filter((queue) => queue.defaultQueue || queue.projectIds.some((projectId) => relevantProjectIds.has(projectId)))
    .sort((left, right) =>
      Number(right.defaultQueue) - Number(left.defaultQueue) ||
      right.utilization - left.utilization ||
      left.name.localeCompare(right.name)
    );
  const recentRecords = [...records]
    .sort((left, right) => right.recordedAt.localeCompare(left.recordedAt) || left.usageId.localeCompare(right.usageId))
    .slice(0, maxItems);
  return {
    scope: "visible_projects",
    projectIds: visibleProjectIds,
    aipUsage: {
      status: usageSummaries.some((summary) => summary.status === "connected") ? "connected" : "missing",
      requests: records.reduce((total, record) => total + record.requestCount, 0),
      totalTokens: records.reduce((total, record) => total + record.totalTokens, 0),
      rateLimitHits: records.reduce((total, record) => total + record.rateLimitHits, 0),
      projectCount: new Set(records.map((record) => record.projectId)).size,
      resourceCount: new Set(records.map((record) => record.resourceId).filter(Boolean)).size,
      userCount: new Set(records.map((record) => record.userId).filter(Boolean)).size,
      modelCount: new Set(records.map((record) => record.modelId)).size,
      topModels: resourceManagementModelSummaries(records, maxItems),
      recentRecords: recentRecords.map(resourceManagementUsageRecordSummary)
    },
    resourceQueues: {
      status: queueSummary?.status ?? "missing",
      queueCount: relevantQueues.length,
      totalQueueCount: queueSummary?.queues.length ?? 0,
      queues: relevantQueues.slice(0, maxItems).map(resourceManagementQueueSummary)
    }
  };
}
