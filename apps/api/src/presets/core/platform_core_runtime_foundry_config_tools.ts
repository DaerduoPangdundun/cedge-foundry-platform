import type { PlatformToolRun } from "../../core/runtime/platform_runtime_services.js";
import type {
  FoundryConfigDraftKind,
  FoundryConfigDraftRecord,
  FoundryConfigDraftStatus,
  FoundryConfigOntologyOverlayApprovalRecord,
  FoundryConfigWorkspaceResponse
} from "#shared/foundry-config";
import { PLATFORM_AGENT_LIST_FOUNDRY_CONFIG_TOOL } from "./platform_core_runtime_seed.js";
import type { PlatformCoreFoundryConfigOperations, PlatformCoreToolRunOptions, PlatformCoreToolServiceDependencies } from "./platform_core_runtime_tool_types.js";
import { settlePlatformCoreCatalogFanout } from "./platform_core_runtime_concurrency.js";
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

const FOUNDRY_CONFIG_DRAFT_STATUSES = new Set<FoundryConfigDraftStatus>([
  "draft",
  "validated",
  "in_review",
  "published",
  "rejected"
]);

const FOUNDRY_CONFIG_DRAFT_KINDS = new Set<FoundryConfigDraftKind>([
  "ontology_object_type",
  "ontology",
  "action_type",
  "governance",
  "workspace"
]);

function foundryConfigDraftStatusValue(value: unknown): FoundryConfigDraftStatus | undefined {
  const status = stringValue(value);
  if (!status || ["all", "any", "*"].includes(status.toLowerCase())) return undefined;
  return FOUNDRY_CONFIG_DRAFT_STATUSES.has(status as FoundryConfigDraftStatus)
    ? status as FoundryConfigDraftStatus
    : undefined;
}

function foundryConfigDraftKindValue(value: unknown): FoundryConfigDraftKind | undefined {
  const kind = stringValue(value);
  return kind && FOUNDRY_CONFIG_DRAFT_KINDS.has(kind as FoundryConfigDraftKind)
    ? kind as FoundryConfigDraftKind
    : undefined;
}

function foundryConfigDraftIdentityKey(draft: FoundryConfigDraftRecord): string {
  return [
    draft.draftId,
    draft.projectId ?? draft.projectBinding?.projectId ?? "",
    draft.resourceId ?? draft.projectBinding?.resourceId ?? "",
    draft.resourceType ?? draft.projectBinding?.resourceType ?? ""
  ].join("\n");
}

function foundryConfigDraftSummary(draft: FoundryConfigDraftRecord) {
  return {
    draftId: draft.draftId,
    kind: draft.kind,
    title: draft.title,
    status: draft.status,
    revision: draft.revision,
    createdAt: draft.createdAt,
    updatedAt: draft.updatedAt,
    createdBy: draft.createdBy,
    ...(draft.projectId ?? draft.projectBinding?.projectId ? { projectId: draft.projectId ?? draft.projectBinding?.projectId } : {}),
    ...(draft.resourceId ?? draft.projectBinding?.resourceId ? { resourceId: draft.resourceId ?? draft.projectBinding?.resourceId } : {}),
    ...(draft.resourceType ?? draft.projectBinding?.resourceType ? { resourceType: draft.resourceType ?? draft.projectBinding?.resourceType } : {}),
    ...(draft.resourceName ?? draft.projectBinding?.resourceName ? { resourceName: draft.resourceName ?? draft.projectBinding?.resourceName } : {}),
    noteCount: draft.notes.length,
    validation: draft.validation
      ? {
          ok: draft.validation.ok,
          checkedAt: draft.validation.checkedAt,
          errors: draft.validation.errors.length,
          warnings: draft.validation.warnings.length,
          promotedObjectTypes: draft.validation.promotion?.promoted.objectTypeIds.slice(0, 8) ?? [],
          promotedLinks: draft.validation.promotion?.promoted.linkIds.slice(0, 8) ?? []
        }
      : undefined,
    review: draft.review
      ? {
          requestedBy: draft.review.requestedBy,
          requestedAt: draft.review.requestedAt,
          reviewer: draft.review.reviewer,
          changeTicket: draft.review.changeTicket,
          rejectedBy: draft.review.rejectedBy,
          rejectedAt: draft.review.rejectedAt
        }
      : undefined,
    ...(draft.publishedAt ? { publishedAt: draft.publishedAt } : {}),
    ...(draft.publishedBy ? { publishedBy: draft.publishedBy } : {}),
    ...(draft.publishedVersion ? { publishedVersion: draft.publishedVersion } : {})
  };
}

function foundryConfigWorkspaceSummary(workspace: FoundryConfigWorkspaceResponse) {
  return {
    generatedAt: workspace.generatedAt,
    root: workspace.root,
    summary: workspace.summary,
    draftCount: workspace.drafts.length,
    latestPublished: workspace.latestPublished,
    capabilities: workspace.capabilities.slice(0, 12),
    nextActions: workspace.nextActions.slice(0, 8)
  };
}

function foundryConfigApprovalSummary(approval: FoundryConfigOntologyOverlayApprovalRecord) {
  return {
    approvalId: approval.approvalId,
    status: approval.status,
    approvedAt: approval.approvedAt,
    approvedBy: approval.approvedBy,
    ...(approval.expiresAt ? { expiresAt: approval.expiresAt } : {}),
    ...(approval.changeTicket ? { changeTicket: approval.changeTicket } : {}),
    noteCount: approval.notes.length,
    artifactId: approval.artifact.artifactId,
    digestVerified: approval.artifact.digestVerified,
    signatureVerified: approval.artifact.signatureVerified,
    overlays: approval.preview.overlays,
    diff: approval.preview.diff,
    warnings: approval.preview.warnings.slice(0, 8),
    promoted: approval.preview.promoted,
    ...(approval.importedAt ? { importedAt: approval.importedAt } : {}),
    ...(approval.importedBy ? { importedBy: approval.importedBy } : {}),
    ...(typeof approval.imported === "number" ? { imported: approval.imported } : {})
  };
}

function foundryConfigCatalogSummary(
  drafts: FoundryConfigDraftRecord[],
  workspaces: FoundryConfigWorkspaceResponse[],
  approvals: FoundryConfigOntologyOverlayApprovalRecord[]
) {
  const countStatus = (status: FoundryConfigDraftStatus) => drafts.filter((draft) => draft.status === status).length;
  const countKind = (kind: FoundryConfigDraftKind) => drafts.filter((draft) => draft.kind === kind).length;
  return {
    total: drafts.length,
    draft: countStatus("draft"),
    validated: countStatus("validated"),
    inReview: countStatus("in_review"),
    published: countStatus("published"),
    rejected: countStatus("rejected"),
    ontologyObjectType: countKind("ontology_object_type"),
    ontology: countKind("ontology"),
    actionType: countKind("action_type"),
    governance: countKind("governance"),
    workspace: countKind("workspace"),
    validationErrors: drafts.reduce((total, draft) => total + (draft.validation?.errors.length ?? 0), 0),
    validationWarnings: drafts.reduce((total, draft) => total + (draft.validation?.warnings.length ?? 0), 0),
    reviewRequested: drafts.filter((draft) => draft.review?.requestedAt).length,
    workspaceDraftTotal: workspaces.reduce((total, workspace) => total + workspace.drafts.length, 0),
    approvalCount: approvals.length,
    importedApprovalCount: approvals.filter((approval) => approval.status === "imported").length
  };
}

export async function createListFoundryConfigToolRun(
  input: unknown,
  dependencies: PlatformCoreToolServiceDependencies,
  runOptions: PlatformCoreToolRunOptions = {}
): Promise<PlatformToolRun> {
  throwIfAborted(runOptions.signal);
  const record = recordValue(input);
  const foundryConfig = dependencies.foundryConfig?.();
  const projects = dependencies.projects?.();
  const requestedProjectId = projectIdFromAgentInput(input);
  const requestedProjectIds = projectIdsFromAgentInput(input);
  const requestedScope = stringValue(record.scope);
  const accountScope = requestedScope === "account" || requestedScope === "all" || requestedScope === "cross_project" || !requestedProjectId;
  const scopeLabel = accountScope ? "account" : "current_project";
  const access = projectAccessFromAgentInput(input);
  const projectLimit = numberLimit(record.projectLimit, accountScope ? 8 : 1, 20);
  const limit = numberLimit(record.limit, 12, 50);
  const includeWorkspace = booleanValue(record.includeWorkspace, true);
  const includeApprovals = booleanValue(record.includeApprovals, true);
  const status = foundryConfigDraftStatusValue(record.status);
  const kind = foundryConfigDraftKindValue(record.kind);
  const resourceId = firstStringValue(record.resourceId, recordValue(record.projectBinding).resourceId);
  const resourceType = resourceTypeFromAgentInput(input);

  if (!foundryConfig) {
    return {
      tool: PLATFORM_AGENT_LIST_FOUNDRY_CONFIG_TOOL,
      call: toolCall(PLATFORM_AGENT_LIST_FOUNDRY_CONFIG_TOOL, input, "Foundry Config service is unavailable for this runtime."),
      result: {
        ok: false,
        kind: "foundry_config_catalog",
        scope: scopeLabel,
        projectId: requestedProjectId,
        error: "core.foundry-config unavailable"
      }
    };
  }

  try {
    let projectIds = requestedProjectIds;
    if (accountScope && !projectIds.length && projects) {
      const listed = await projects.listProjects({ limit: projectLimit, status: "active", ...access });
      projectIds = listed.items.map((project) => project.projectId).slice(0, projectLimit);
    }
    if (!accountScope && requestedProjectId) {
      projectIds = [requestedProjectId];
    }
    if (!projectIds.length && requestedProjectId) {
      projectIds = [requestedProjectId];
    }

    const draftScopes: Array<Parameters<PlatformCoreFoundryConfigOperations["listDrafts"]>[0] & {
      projectId?: string;
      resourceId?: string;
      resourceType?: string;
    }> = projectIds.length
      ? projectIds.map((projectId) => ({
          limit,
          ...(status ? { status } : {}),
          ...(kind ? { kind } : {}),
          projectId,
          ...(access.organizationId ? { organizationId: access.organizationId } : {}),
          ...(access.spaceId ? { spaceId: access.spaceId } : {}),
          ...(resourceId && !accountScope ? { resourceId } : {}),
          ...(resourceType && !accountScope ? { resourceType } : {})
        }))
      : [{
          limit,
          ...(status ? { status } : {}),
          ...(kind ? { kind } : {}),
          ...(access.organizationId ? { organizationId: access.organizationId } : {}),
          ...(access.spaceId ? { spaceId: access.spaceId } : {}),
          ...(resourceId && !accountScope ? { resourceId } : {}),
          ...(resourceType && !accountScope ? { resourceType } : {})
        }];
    const approvalPromise = includeApprovals
      ? foundryConfig.listOntologyOverlayApprovals({
          limit,
          ...(access.organizationId ? { organizationId: access.organizationId } : {}),
          ...(access.spaceId ? { spaceId: access.spaceId } : {})
        }).then(
          (approvals) => ({ status: "fulfilled" as const, value: approvals }),
          (reason: unknown) => ({ status: "rejected" as const, reason })
        )
      : Promise.resolve({ status: "fulfilled" as const, value: [] as FoundryConfigOntologyOverlayApprovalRecord[] });
    const draftResults = await settlePlatformCoreCatalogFanout(
      draftScopes,
      (scope) => foundryConfig.listDrafts(scope)
    );
    const workspaceResults = includeWorkspace
      ? await settlePlatformCoreCatalogFanout(draftScopes, (scope) => foundryConfig.workspace({
          ...(scope.projectId ? { projectId: scope.projectId } : {}),
          ...(scope.resourceId ? { resourceId: scope.resourceId } : {}),
          ...(scope.resourceType ? { resourceType: scope.resourceType } : {}),
          ...(scope.organizationId ? { organizationId: scope.organizationId } : {}),
          ...(scope.spaceId ? { spaceId: scope.spaceId } : {})
        }))
      : [];
    const approvalResult = await approvalPromise;
    throwIfAborted(runOptions.signal);

    const errors: string[] = [];
    const draftsByKey = new Map<string, FoundryConfigDraftRecord>();
    for (const result of draftResults) {
      if (result.status === "fulfilled") {
        for (const draft of result.value) {
          draftsByKey.set(foundryConfigDraftIdentityKey(draft), draft);
        }
      } else {
        errors.push(`drafts: ${result.reason instanceof Error ? result.reason.message : String(result.reason)}`);
      }
    }
    const workspaces: FoundryConfigWorkspaceResponse[] = [];
    for (const result of workspaceResults) {
      if (result.status === "fulfilled") {
        workspaces.push(result.value);
      } else {
        errors.push(`workspace: ${result.reason instanceof Error ? result.reason.message : String(result.reason)}`);
      }
    }
    const approvals = approvalResult.status === "fulfilled" ? approvalResult.value : [];
    if (approvalResult.status === "rejected") {
      errors.push(`approvals: ${approvalResult.reason instanceof Error ? approvalResult.reason.message : String(approvalResult.reason)}`);
    }
    const drafts = Array.from(draftsByKey.values())
      .sort((left, right) =>
        right.updatedAt.localeCompare(left.updatedAt) ||
        left.title.localeCompare(right.title) ||
        left.draftId.localeCompare(right.draftId)
      )
      .slice(0, limit);
    const summary = foundryConfigCatalogSummary(drafts, workspaces, approvals);

    return {
      tool: PLATFORM_AGENT_LIST_FOUNDRY_CONFIG_TOOL,
      call: toolCall(
        PLATFORM_AGENT_LIST_FOUNDRY_CONFIG_TOOL,
        input,
        `Listed ${drafts.length} Foundry Config draft(s), ${workspaces.length} workspace snapshot(s), and ${approvals.length} overlay approval(s).`
      ),
      result: {
        ok: errors.length === 0,
        kind: "foundry_config_catalog",
        scope: scopeLabel,
        ...(requestedProjectId && !accountScope ? { projectId: requestedProjectId } : {}),
        ...(projectIds.length ? { projectIds } : {}),
        ...(status ? { status } : {}),
        ...(kind ? { draftKind: kind } : {}),
        includeWorkspace,
        includeApprovals,
        draftCount: drafts.length,
        workspaceCount: workspaces.length,
        approvalCount: approvals.length,
        summary,
        drafts: drafts.map(foundryConfigDraftSummary),
        workspaces: workspaces.slice(0, limit).map(foundryConfigWorkspaceSummary),
        approvals: approvals.slice(0, limit).map(foundryConfigApprovalSummary),
        ...(errors.length ? { errors } : {})
      }
    };
  } catch (error) {
    if (runOptions.signal?.aborted) throw error;
    const message = error instanceof Error ? error.message : String(error);
    return {
      tool: PLATFORM_AGENT_LIST_FOUNDRY_CONFIG_TOOL,
      call: toolCall(PLATFORM_AGENT_LIST_FOUNDRY_CONFIG_TOOL, input, `Foundry Config catalog failed: ${message}`),
      result: {
        ok: false,
        kind: "foundry_config_catalog",
        scope: scopeLabel,
        projectId: requestedProjectId,
        error: message
      }
    };
  }
}
