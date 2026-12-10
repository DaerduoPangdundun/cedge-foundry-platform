import { createHash, randomUUID } from "node:crypto";
import type {
  PipelineBranchFallbackRule,
  PipelineBranchRecord,
  PipelineBuildSettings,
  PipelineDeploymentRecord,
  PipelineProjectBinding,
  PipelineProjectResourceSummary,
  PipelineProposalRecord,
  PipelineRevisionKind,
  PipelineRevisionRecord,
  PipelineVersionControlMutationRequest,
  PipelineVersionControlMutationResponse,
  PipelineVersionControlResponse,
  PipelineVersionControlState,
  PipelineWorkspaceState
} from "#shared/pipeline";
import {
  normalizePipelineParameters,
  pipelineWorkspaceParameterIssues
} from "#shared/pipeline_parameters";
import {
  normalizePipelineCustomFunctions,
  pipelineCustomFunctionIssues
} from "#shared/pipeline_custom_functions";
import type {
  PlatformProjectAccessOptions,
  PlatformProjectResourceRecord,
  PlatformProjectService
} from "../../platform/projects/platform_project_contract.js";
import { propagatedProjectAccessElevation } from "../../platform/projects/access/platform_project_access_elevation.js";
import type { PlatformProjectContextFilters } from "../../platform/projects/access/project_context_filtering.js";
import type { PlatformPersistenceService, PlatformPersistenceWriteOperation } from "../../core/persistence/platform_persistence_service.js";
import {
  platformTenantScope,
  type PlatformTenantScope
} from "../../platform/tenancy/platform_tenant_scope.js";
import { normalizePipelineDatasetOutputSettings } from "../outputs/output_contract.js";
import {
  pipelineVersionControlStateReplaceOperation,
  pipelineVersionControlStorageProjection
} from "./version_control_persistence.js";

export const PIPELINE_VERSION_CONTROL_METADATA_KEY = "pipelineVersionControl";
export const PIPELINE_VERSION_CONTROL_REFERENCE_METADATA_KEY = "pipelineVersionControlRef";
const PIPELINE_WORKSPACE_METADATA_KEY = "pipelineWorkspace";
const DATA_PIPELINE_RESOURCE_TYPE = "data-pipeline";
const MAIN_BRANCH = "main";
const BRANCH_NAME_PATTERN = /^[A-Za-z0-9](?:[A-Za-z0-9._/-]{0,78}[A-Za-z0-9])?$/;
const PIPELINE_BATCH_COMPUTE_PROFILES = new Set([
  "extra_small",
  "small",
  "medium",
  "large",
  "extra_large"
]);

export interface PipelineVersionControlStorageContext {
  namespace: string;
  persistence?: PlatformPersistenceService;
}

export interface ResolvedPipelineVersionControlState {
  state: PipelineVersionControlState;
  stateRevision: number;
  persisted: boolean;
}

type PipelineRouteError = Error & { status?: number };

function routeError(message: string, status: number): PipelineRouteError {
  const error = new Error(message) as PipelineRouteError;
  error.status = status;
  return error;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function nowIso(): string {
  return new Date().toISOString();
}

function bindingForResource(resource: PlatformProjectResourceRecord): PipelineProjectBinding {
  return {
    projectId: resource.projectId,
    resourceId: resource.resourceId,
    resourceType: DATA_PIPELINE_RESOURCE_TYPE,
    resourceName: resource.name
  };
}

function resourceSummary(resource: PlatformProjectResourceRecord): PipelineProjectResourceSummary {
  return {
    projectId: resource.projectId,
    resourceId: resource.resourceId,
    resourceType: resource.resourceType,
    name: resource.name,
    status: resource.status,
    updatedAt: resource.updatedAt
  };
}

function emptyWorkspace(resource: PlatformProjectResourceRecord): PipelineWorkspaceState {
  return {
    version: 1,
    projectBinding: bindingForResource(resource),
    layout: {},
    dataConnectionInputs: [],
    localUploads: [],
    localTransforms: [],
    localJoins: [],
    localUnions: [],
    localOutputs: [],
    datasetOutputSettings: normalizePipelineDatasetOutputSettings(undefined),
    parameters: normalizePipelineParameters(undefined),
    customFunctions: normalizePipelineCustomFunctions(undefined),
    buildSettings: buildSettingsFromUnknown(undefined)
  };
}

export function pipelineVersionControlScopedWorkspace(
  resource: PlatformProjectResourceRecord,
  candidate: unknown
): PipelineWorkspaceState {
  if (!isRecord(candidate) || candidate.version !== 1) return emptyWorkspace(resource);
  return {
    version: 1,
    projectBinding: bindingForResource(resource),
    layout: isRecord(candidate.layout) ? candidate.layout : {},
    dataConnectionInputs: Array.isArray(candidate.dataConnectionInputs)
      ? candidate.dataConnectionInputs as PipelineWorkspaceState["dataConnectionInputs"]
      : [],
    localUploads: Array.isArray(candidate.localUploads)
      ? candidate.localUploads as PipelineWorkspaceState["localUploads"]
      : [],
    localTransforms: Array.isArray(candidate.localTransforms)
      ? candidate.localTransforms as PipelineWorkspaceState["localTransforms"]
      : [],
    localJoins: Array.isArray(candidate.localJoins)
      ? candidate.localJoins as PipelineWorkspaceState["localJoins"]
      : [],
    localUnions: Array.isArray(candidate.localUnions)
      ? candidate.localUnions as PipelineWorkspaceState["localUnions"]
      : [],
    localOutputs: Array.isArray(candidate.localOutputs)
      ? candidate.localOutputs as PipelineWorkspaceState["localOutputs"]
      : [],
    ...(Array.isArray(candidate.ontologyLinkOutputs)
      ? { ontologyLinkOutputs: candidate.ontologyLinkOutputs as PipelineWorkspaceState["ontologyLinkOutputs"] }
      : {}),
    ...(Array.isArray(candidate.timeSeriesSyncOutputs)
      ? { timeSeriesSyncOutputs: candidate.timeSeriesSyncOutputs as PipelineWorkspaceState["timeSeriesSyncOutputs"] }
      : {}),
    ...(Array.isArray(candidate.geotemporalSeriesSyncOutputs)
      ? { geotemporalSeriesSyncOutputs: candidate.geotemporalSeriesSyncOutputs as PipelineWorkspaceState["geotemporalSeriesSyncOutputs"] }
      : {}),
    datasetOutputSettings: normalizePipelineDatasetOutputSettings(candidate.datasetOutputSettings),
    parameters: normalizePipelineParameters(candidate.parameters),
    customFunctions: normalizePipelineCustomFunctions(candidate.customFunctions),
    buildSettings: buildSettingsFromUnknown(candidate.buildSettings),
    ...(Array.isArray(candidate.mappingBlueprints)
      ? { mappingBlueprints: candidate.mappingBlueprints as PipelineWorkspaceState["mappingBlueprints"] }
      : {}),
    ...(isRecord(candidate.deployment)
      ? { deployment: candidate.deployment as unknown as PipelineWorkspaceState["deployment"] }
      : {})
  };
}

function buildSettingsFromUnknown(value: unknown): PipelineBuildSettings {
  const candidate = isRecord(value) ? value : {};
  const defaultComputeProfile = typeof candidate.computeProfile === "string"
    && PIPELINE_BATCH_COMPUTE_PROFILES.has(candidate.computeProfile)
    ? candidate.computeProfile as PipelineBuildSettings["computeProfile"]
    : "medium";
  const jobGroups = Array.isArray(candidate.jobGroups)
    ? candidate.jobGroups.flatMap((group) => {
        if (!isRecord(group) || typeof group.id !== "string" || !group.id.trim()
          || typeof group.name !== "string" || !group.name.trim()) {
          return [];
        }
        const outputIds = Array.isArray(group.outputIds)
          ? group.outputIds
              .filter((outputId): outputId is string => typeof outputId === "string")
              .map((outputId) => outputId.trim())
              .filter(Boolean)
          : [];
        const computeProfile = typeof group.computeProfile === "string"
          && PIPELINE_BATCH_COMPUTE_PROFILES.has(group.computeProfile)
          ? group.computeProfile as PipelineBuildSettings["computeProfile"]
          : defaultComputeProfile;
        return [{
          id: group.id.trim(),
          name: group.name.trim(),
          outputIds: [...new Set(outputIds)],
          computeProfile
        }];
      })
    : [];
  return {
    mode: "batch",
    computeProfile: defaultComputeProfile,
    profileManagement: candidate.profileManagement === "managed" ? "managed" : "fixed",
    nativeAcceleration: candidate.nativeAcceleration === true,
    ...(jobGroups.length ? { jobGroups } : {})
  };
}

function currentMainWorkspace(resource: PlatformProjectResourceRecord): PipelineWorkspaceState {
  return pipelineVersionControlScopedWorkspace(resource, resource.metadata?.[PIPELINE_WORKSPACE_METADATA_KEY]);
}

function validateParameterDefinitions(workspace: PipelineWorkspaceState): void {
  const issue = pipelineWorkspaceParameterIssues(workspace).find((candidate) =>
    candidate.code === "invalid_definition"
    || candidate.code === "duplicate_id"
    || candidate.code === "duplicate_name");
  if (issue) throw routeError(issue.message, 422);
  const customFunctionIssue = pipelineCustomFunctionIssues(workspace).find((candidate) =>
    candidate.code === "invalid_definition"
    || candidate.code === "duplicate_id"
    || candidate.code === "duplicate_name"
    || candidate.code === "duplicate_argument");
  if (customFunctionIssue) throw routeError(customFunctionIssue.message, 422);
}

function initialVersionControlState(
  resource: PlatformProjectResourceRecord,
  actor = resource.updatedBy ?? resource.createdBy ?? "system"
): PipelineVersionControlState {
  const workspace = currentMainWorkspace(resource);
  const revisionId = `revision-initial-${createHash("sha256")
    .update(`${resource.projectId}\0${resource.resourceId}\0${resource.updatedAt}`)
    .digest("hex")
    .slice(0, 24)}`;
  const createdAt = resource.updatedAt || nowIso();
  const revision: PipelineRevisionRecord = {
    revisionId,
    branchName: MAIN_BRANCH,
    kind: "workspace_saved",
    createdAt,
    createdBy: actor,
    workspace
  };
  return {
    version: 1,
    defaultBranch: MAIN_BRANCH,
    branches: [{
      name: MAIN_BRANCH,
      globalBranchName: MAIN_BRANCH,
      status: "active",
      protected: false,
      createdAt: resource.createdAt,
      createdBy: resource.createdBy,
      headRevisionId: revisionId,
      workspace
    }],
    revisions: [revision],
    proposals: [],
    fallbackBranches: [],
    approvalRequired: false,
    proposalTemplate: ""
  };
}

export function versionControlStateFromMetadata(
  resource: PlatformProjectResourceRecord
): PipelineVersionControlState | null {
  return pipelineVersionControlStateFromUnknown(
    resource,
    resource.metadata?.[PIPELINE_VERSION_CONTROL_METADATA_KEY]
  );
}

export function pipelineVersionControlStateFromUnknown(
  resource: PlatformProjectResourceRecord,
  candidate: unknown
): PipelineVersionControlState | null {
  if (
    !isRecord(candidate) ||
    candidate.version !== 1 ||
    candidate.defaultBranch !== MAIN_BRANCH ||
    !Array.isArray(candidate.branches) ||
    !Array.isArray(candidate.revisions) ||
    !Array.isArray(candidate.proposals)
  ) {
    return null;
  }
  const state = candidate as unknown as PipelineVersionControlState;
  if (!state.branches.some((branch) => branch.name === MAIN_BRANCH)) return null;
  return {
    version: 1,
    defaultBranch: MAIN_BRANCH,
    branches: state.branches.map((branch) => ({
      ...branch,
      globalBranchName: persistedGlobalBranchName(branch),
      workspace: pipelineVersionControlScopedWorkspace(resource, branch.workspace)
    })),
    revisions: state.revisions.map((revision) => ({
      ...revision,
      workspace: pipelineVersionControlScopedWorkspace(resource, revision.workspace)
    })),
    proposals: state.proposals.map((proposal) => ({
      ...proposal,
      contributorActorIds: Array.isArray(proposal.contributorActorIds)
        ? proposal.contributorActorIds
        : [proposal.createdBy],
      approvals: Array.isArray(proposal.approvals) ? proposal.approvals : []
    })),
    fallbackBranches: Array.isArray(state.fallbackBranches)
      ? state.fallbackBranches.flatMap((rule) => {
          if (!isRecord(rule) || typeof rule.branchName !== "string" || !Array.isArray(rule.fallbackBranchNames)) {
            return [];
          }
          return [{
            branchName: rule.branchName,
            fallbackBranchNames: rule.fallbackBranchNames.filter((name): name is string => typeof name === "string")
          }];
        })
      : [],
    approvalRequired: state.approvalRequired === true,
    proposalTemplate: typeof state.proposalTemplate === "string" ? state.proposalTemplate : ""
  };
}

function requirePipelineResourceScope(filters: PlatformProjectContextFilters): PipelineProjectBinding {
  if (!filters.projectId || !filters.resourceId || filters.resourceType !== DATA_PIPELINE_RESOURCE_TYPE) {
    throw routeError("pipeline version control requires projectId, resourceId, and resourceType data-pipeline", 400);
  }
  return {
    projectId: filters.projectId,
    resourceId: filters.resourceId,
    resourceType: DATA_PIPELINE_RESOURCE_TYPE
  };
}

function projectAccessOptions(filters: PlatformProjectContextFilters): PlatformProjectAccessOptions {
  const access = filters as PlatformProjectContextFilters & PlatformProjectAccessOptions;
  return {
    ...(access.actor ? { actor: access.actor } : {}),
    ...(access.actorGroups?.length ? { actorGroups: access.actorGroups } : {}),
    ...(access.organizationId ? { organizationId: access.organizationId } : {}),
    ...(access.spaceId ? { spaceId: access.spaceId } : {}),
    ...propagatedProjectAccessElevation(access)
  };
}

async function readPipelineResource(
  projects: PlatformProjectService,
  filters: PlatformProjectContextFilters
): Promise<{
  accessOptions: PlatformProjectAccessOptions;
  resource: PlatformProjectResourceRecord;
}> {
  if (!projects.getResource) throw routeError("pipeline resource lookup service is unavailable", 503);
  const binding = requirePipelineResourceScope(filters);
  const accessOptions = projectAccessOptions(filters);
  const response = await projects.getResource(binding.projectId, binding.resourceId, accessOptions);
  if (response.resource.resourceType !== DATA_PIPELINE_RESOURCE_TYPE) {
    throw routeError("pipeline resource not found in requested project scope", 404);
  }
  return { accessOptions, resource: response.resource };
}

function responseFor(
  resource: PlatformProjectResourceRecord,
  state: PipelineVersionControlState,
  persisted: boolean
): PipelineVersionControlResponse {
  return {
    ok: true,
    kind: "pipeline_version_control",
    generatedAt: nowIso(),
    persisted,
    projectBinding: bindingForResource(resource),
    state,
    resource: resourceSummary(resource)
  };
}

function mutationResponseFor(
  operation: PipelineVersionControlMutationRequest["operation"],
  resource: PlatformProjectResourceRecord,
  state: PipelineVersionControlState
): PipelineVersionControlMutationResponse {
  return {
    ...responseFor(resource, state, true),
    kind: "pipeline_version_control_mutation",
    operation
  };
}

function branchByName(state: PipelineVersionControlState, branchName: string): PipelineBranchRecord {
  const branch = state.branches.find((candidate) => candidate.name === branchName);
  if (!branch) throw routeError(`pipeline branch ${branchName} was not found`, 404);
  return branch;
}

function activeBranchByName(state: PipelineVersionControlState, branchName: string): PipelineBranchRecord {
  const branch = branchByName(state, branchName);
  if (branch.status !== "active") throw routeError(`pipeline branch ${branchName} is archived`, 409);
  return branch;
}

export function pipelineEffectiveFallbackBranchNames(
  state: PipelineVersionControlState,
  branchName: string
): string[] {
  const branch = activeBranchByName(state, cleanBranchName(branchName));
  const configured = state.fallbackBranches.find((rule) => rule.branchName === branch.name);
  if (configured) return [...configured.fallbackBranchNames];
  return branch.name === MAIN_BRANCH ? [] : [state.defaultBranch];
}

export function pipelineInputBranchResolution(
  state: PipelineVersionControlState,
  branchName: string
): { branchName: string; fallbackBranchNames: string[] } {
  const branch = activeBranchByName(state, cleanBranchName(branchName));
  const fallbackBranchNames = pipelineEffectiveFallbackBranchNames(state, branch.name)
    .map((fallbackName) =>
      state.branches.find((candidate) =>
        candidate.name === fallbackName && candidate.status === "active")?.globalBranchName
      ?? fallbackName);
  return {
    branchName: branch.globalBranchName,
    fallbackBranchNames: [...new Set(fallbackBranchNames)]
      .filter((fallbackName) => fallbackName !== branch.globalBranchName)
  };
}

function cleanBranchName(value: unknown): string {
  const name = typeof value === "string" ? value.trim() : "";
  if (!BRANCH_NAME_PATTERN.test(name) || name.includes("..") || name.includes("//")) {
    throw routeError("pipeline branch name must contain 1-80 safe characters", 400);
  }
  return name;
}

function persistedGlobalBranchName(branch: PipelineBranchRecord): string {
  const candidate = typeof branch.globalBranchName === "string"
    ? branch.globalBranchName.trim()
    : "";
  return BRANCH_NAME_PATTERN.test(candidate) && !candidate.includes("..") && !candidate.includes("//")
    ? candidate
    : branch.name;
}

function cleanTitle(value: unknown): string {
  const title = typeof value === "string" ? value.trim() : "";
  if (!title || title.length > 200) throw routeError("pipeline proposal title must contain 1-200 characters", 400);
  return title;
}

function cleanFallbackBranchRules(
  state: PipelineVersionControlState,
  value: PipelineBranchFallbackRule[]
): PipelineBranchFallbackRule[] {
  if (!Array.isArray(value)) throw routeError("pipeline fallback branch settings must be an array", 400);
  const configuredBranches = new Set<string>();
  return value.map((rule) => {
    const branchName = cleanBranchName(rule?.branchName);
    const branch = activeBranchByName(state, branchName);
    if (configuredBranches.has(branchName)) {
      throw routeError(`pipeline fallback branches are configured more than once for ${branchName}`, 400);
    }
    configuredBranches.add(branchName);
    if (!Array.isArray(rule?.fallbackBranchNames)) {
      throw routeError(`pipeline fallback branches for ${branchName} must be an array`, 400);
    }
    const fallbackBranchNames: string[] = [];
    for (const candidate of rule.fallbackBranchNames) {
      const fallbackBranchName = cleanBranchName(candidate);
      if (
        fallbackBranchName === branchName
        || fallbackBranchName === branch.globalBranchName
      ) {
        throw routeError(`pipeline branch ${branchName} cannot fall back to itself`, 400);
      }
      if (fallbackBranchNames.includes(fallbackBranchName)) {
        throw routeError(`pipeline fallback branch ${fallbackBranchName} is duplicated for ${branchName}`, 400);
      }
      fallbackBranchNames.push(fallbackBranchName);
    }
    return { branchName, fallbackBranchNames };
  });
}

function appendRevision(
  state: PipelineVersionControlState,
  branch: PipelineBranchRecord,
  workspace: PipelineWorkspaceState,
  actor: string,
  kind: PipelineRevisionKind,
  createdAt: string
): PipelineRevisionRecord {
  const revision: PipelineRevisionRecord = {
    revisionId: `revision-${randomUUID()}`,
    branchName: branch.name,
    parentRevisionId: branch.headRevisionId,
    kind,
    createdAt,
    createdBy: actor,
    workspace
  };
  state.revisions.push(revision);
  branch.headRevisionId = revision.revisionId;
  branch.workspace = workspace;
  return revision;
}

function applyMutation(
  resource: PlatformProjectResourceRecord,
  state: PipelineVersionControlState,
  request: PipelineVersionControlMutationRequest,
  actor: string,
  createdAt: string
): { mainWorkspace?: PipelineWorkspaceState } {
  if (request.operation === "createBranch") {
    const name = cleanBranchName(request.name);
    const globalBranchName = cleanBranchName(request.globalBranchName ?? name);
    if (name.toLocaleLowerCase() === MAIN_BRANCH) throw routeError("pipeline branch main already exists", 409);
    if (state.branches.some((branch) => branch.name.toLocaleLowerCase() === name.toLocaleLowerCase())) {
      throw routeError(`pipeline branch ${name} already exists`, 409);
    }
    const source = activeBranchByName(state, cleanBranchName(request.fromBranch));
    const sourceRevision = request.fromRevisionId
      ? state.revisions.find((revision) =>
          revision.revisionId === request.fromRevisionId && revision.branchName === source.name)
      : undefined;
    if (request.fromRevisionId && !sourceRevision) {
      throw routeError(`pipeline revision ${request.fromRevisionId} was not found on branch ${source.name}`, 404);
    }
    const baseRevisionId = sourceRevision?.revisionId ?? source.headRevisionId;
    const workspace = pipelineVersionControlScopedWorkspace(resource, sourceRevision?.workspace ?? source.workspace);
    const branch: PipelineBranchRecord = {
      name,
      globalBranchName,
      status: "active",
      protected: false,
      createdAt,
      createdBy: actor,
      baseBranchName: source.name,
      baseRevisionId,
      headRevisionId: baseRevisionId,
      workspace
    };
    state.branches.push(branch);
    const revision = appendRevision(state, branch, workspace, actor, "branch_created", createdAt);
    branch.headRevisionId = revision.revisionId;
    return {};
  }

  if (request.operation === "saveBranch") {
    const branch = activeBranchByName(state, cleanBranchName(request.branchName));
    if (branch.protected) throw routeError(`pipeline branch ${branch.name} requires a proposal`, 409);
    if (request.expectedHeadRevisionId !== branch.headRevisionId) {
      throw routeError(
        `pipeline branch ${branch.name} changed since it was loaded; reload before saving`,
        409
      );
    }
    validateParameterDefinitions(request.workspace);
    const workspace = pipelineVersionControlScopedWorkspace(resource, request.workspace);
    appendRevision(state, branch, workspace, actor, "workspace_saved", createdAt);
    return branch.name === MAIN_BRANCH ? { mainWorkspace: workspace } : {};
  }

  if (request.operation === "createProposal") {
    const source = activeBranchByName(state, cleanBranchName(request.sourceBranch));
    const target = activeBranchByName(state, cleanBranchName(request.targetBranch));
    if (source.name === MAIN_BRANCH) throw routeError("proposals from the main pipeline branch are not supported", 409);
    if (source.name === target.name) throw routeError("pipeline proposal source and target branches must differ", 400);
    const proposal: PipelineProposalRecord = {
      proposalId: `proposal-${randomUUID()}`,
      title: cleanTitle(request.title),
      description: typeof request.description === "string" ? request.description.trim().slice(0, 10_000) : "",
      sourceBranch: source.name,
      targetBranch: target.name,
      sourceRevisionId: source.headRevisionId,
      targetRevisionId: target.headRevisionId,
      status: "open",
      createdAt,
      createdBy: actor,
      contributorActorIds: [...new Set([
        actor,
        ...state.revisions
          .filter((revision) => revision.branchName === source.name)
          .map((revision) => revision.createdBy)
      ])],
      approvals: []
    };
    state.proposals.push(proposal);
    return {};
  }

  if (request.operation === "mergeProposal") {
    const proposal = state.proposals.find((candidate) => candidate.proposalId === request.proposalId);
    if (!proposal) throw routeError(`pipeline proposal ${request.proposalId} was not found`, 404);
    if (proposal.status !== "open") throw routeError(`pipeline proposal ${request.proposalId} is ${proposal.status}`, 409);
    const source = activeBranchByName(state, proposal.sourceBranch);
    const target = activeBranchByName(state, proposal.targetBranch);
    if (source.headRevisionId !== proposal.sourceRevisionId) {
      throw routeError("pipeline proposal source branch changed after the proposal was created", 409);
    }
    if (target.headRevisionId !== proposal.targetRevisionId) {
      throw routeError("pipeline proposal target branch changed and must be resolved before merge", 409);
    }
    if (target.protected && state.approvalRequired && proposal.approvals.length === 0) {
      throw routeError("pipeline proposal requires at least one independent approval before merge", 409);
    }
    const workspace = pipelineVersionControlScopedWorkspace(resource, source.workspace);
    appendRevision(state, target, workspace, actor, "proposal_merged", createdAt);
    proposal.status = "merged";
    proposal.mergedAt = createdAt;
    proposal.mergedBy = actor;
    return target.name === MAIN_BRANCH ? { mainWorkspace: workspace } : {};
  }

  if (request.operation === "closeProposal") {
    const proposal = state.proposals.find((candidate) => candidate.proposalId === request.proposalId);
    if (!proposal) throw routeError(`pipeline proposal ${request.proposalId} was not found`, 404);
    if (proposal.status !== "open") throw routeError(`pipeline proposal ${request.proposalId} is ${proposal.status}`, 409);
    proposal.status = "closed";
    proposal.closedAt = createdAt;
    proposal.closedBy = actor;
    return {};
  }

  if (request.operation === "approveProposal") {
    const proposal = state.proposals.find((candidate) => candidate.proposalId === request.proposalId);
    if (!proposal) throw routeError(`pipeline proposal ${request.proposalId} was not found`, 404);
    if (proposal.status !== "open") throw routeError(`pipeline proposal ${request.proposalId} is ${proposal.status}`, 409);
    if (proposal.contributorActorIds.includes(actor)) {
      throw routeError("pipeline proposal contributors cannot approve their own changes", 409);
    }
    if (!proposal.approvals.some((approval) => approval.approvedBy === actor)) {
      proposal.approvals.push({ approvedAt: createdAt, approvedBy: actor });
    }
    return {};
  }

  if (request.operation === "revokeProposalApproval") {
    const proposal = state.proposals.find((candidate) => candidate.proposalId === request.proposalId);
    if (!proposal) throw routeError(`pipeline proposal ${request.proposalId} was not found`, 404);
    if (proposal.status !== "open") throw routeError(`pipeline proposal ${request.proposalId} is ${proposal.status}`, 409);
    const nextApprovals = proposal.approvals.filter((approval) => approval.approvedBy !== actor);
    if (nextApprovals.length === proposal.approvals.length) {
      throw routeError("pipeline proposal approval by the current actor was not found", 404);
    }
    proposal.approvals = nextApprovals;
    return {};
  }

  if (request.operation === "archiveBranch") {
    const branch = activeBranchByName(state, cleanBranchName(request.branchName));
    if (branch.name === MAIN_BRANCH) throw routeError("the main pipeline branch cannot be archived", 409);
    if (state.proposals.some((proposal) =>
      proposal.status === "open" && (proposal.sourceBranch === branch.name || proposal.targetBranch === branch.name))) {
      throw routeError(`pipeline branch ${branch.name} has an open proposal`, 409);
    }
    branch.status = "archived";
    state.fallbackBranches = state.fallbackBranches
      .filter((rule) => rule.branchName !== branch.name)
      .map((rule) => ({
        ...rule,
        fallbackBranchNames: rule.fallbackBranchNames.filter((name) => name !== branch.name)
      }));
    return {};
  }

  if (request.operation === "restoreBranch") {
    const branch = branchByName(state, cleanBranchName(request.branchName));
    if (branch.status !== "archived") throw routeError(`pipeline branch ${branch.name} is already active`, 409);
    branch.status = "active";
    return {};
  }

  if (request.operation === "setBranchProtection") {
    const branch = activeBranchByName(state, cleanBranchName(request.branchName));
    branch.protected = request.protected;
    return {};
  }

  const protectedNames = new Set(request.protectedBranches.map(cleanBranchName));
  for (const protectedName of protectedNames) activeBranchByName(state, protectedName);
  for (const branch of state.branches) {
    branch.protected = branch.status === "active" && protectedNames.has(branch.name);
  }
  state.fallbackBranches = cleanFallbackBranchRules(state, request.fallbackBranches);
  state.approvalRequired = request.approvalRequired;
  state.proposalTemplate = typeof request.proposalTemplate === "string"
    ? request.proposalTemplate.trim().slice(0, 20_000)
    : "";
  return {};
}

export function pipelineVersionControlMetadataAfterMainSave(
  resource: PlatformProjectResourceRecord,
  workspace: PipelineWorkspaceState,
  actor: string,
  createdAt = nowIso(),
  existingState?: PipelineVersionControlState
): PipelineVersionControlState {
  validateParameterDefinitions(workspace);
  const state = structuredClone(
    existingState ?? versionControlStateFromMetadata(resource) ?? initialVersionControlState(resource, actor)
  );
  const main = activeBranchByName(state, MAIN_BRANCH);
  if (main.protected) throw routeError("pipeline branch main requires a proposal", 409);
  appendRevision(
    state,
    main,
    pipelineVersionControlScopedWorkspace(resource, workspace),
    actor,
    "workspace_saved",
    createdAt
  );
  return state;
}

export function pipelineVersionControlMetadataAfterBranchDeploy(
  resource: PlatformProjectResourceRecord,
  {
    actor,
    branchName,
    createdAt = nowIso(),
    deployment,
    expectedHeadRevisionId,
    workspace
  }: {
    actor: string;
    branchName: string;
    createdAt?: string;
    deployment: PipelineDeploymentRecord;
    expectedHeadRevisionId?: string;
    workspace: PipelineWorkspaceState;
  },
  existingState?: PipelineVersionControlState
): {
  state: PipelineVersionControlState;
  workspace: PipelineWorkspaceState;
} {
  validateParameterDefinitions(workspace);
  const state = structuredClone(
    existingState ?? versionControlStateFromMetadata(resource) ?? initialVersionControlState(resource, actor)
  );
  const branch = activeBranchByName(state, cleanBranchName(branchName));
  if (expectedHeadRevisionId && expectedHeadRevisionId !== branch.headRevisionId) {
    throw routeError(
      `pipeline branch ${branch.name} changed since it was loaded; reload before building`,
      409
    );
  }
  if (branch.name !== MAIN_BRANCH && !expectedHeadRevisionId) {
    throw routeError("pipeline branch build requires an expected head revision", 400);
  }
  const nextWorkspace = pipelineVersionControlScopedWorkspace(resource, {
    ...workspace,
    deployment,
    layout: {
      ...workspace.layout,
      localDeploymentStatus: "succeeded"
    }
  });
  const logicChanged = pipelineWorkspaceLogicDigest(branch.workspace)
    !== pipelineWorkspaceLogicDigest(nextWorkspace);
  if (logicChanged && branch.protected) {
    throw routeError(`pipeline branch ${branch.name} requires a proposal`, 409);
  }
  if (logicChanged) {
    appendRevision(state, branch, nextWorkspace, actor, "workspace_saved", createdAt);
  } else {
    branch.workspace = nextWorkspace;
  }
  return { state, workspace: nextWorkspace };
}

function pipelineWorkspaceLogicDigest(workspace: PipelineWorkspaceState): string {
  const candidate = structuredClone(workspace);
  delete candidate.deployment;
  if (candidate.layout && typeof candidate.layout === "object") {
    delete candidate.layout.localDeploymentStatus;
  }
  return createHash("sha256").update(JSON.stringify(candidate)).digest("hex");
}

export async function loadPipelineVersionControl(
  projects: PlatformProjectService,
  filters: PlatformProjectContextFilters,
  storage?: PipelineVersionControlStorageContext
): Promise<PipelineVersionControlResponse> {
  const { resource } = await readPipelineResource(projects, filters);
  const resolved = await resolvePipelineVersionControlState(resource, filters, storage);
  return responseFor(
    resource,
    resolved.state,
    resolved.persisted
  );
}

export async function mutatePipelineVersionControl(
  projects: PlatformProjectService,
  filters: PlatformProjectContextFilters,
  request: PipelineVersionControlMutationRequest,
  actor: string,
  storage?: PipelineVersionControlStorageContext
): Promise<PipelineVersionControlMutationResponse> {
  if (!actor.trim()) throw routeError("pipeline version control mutation requires verified actor", 401);
  requirePipelineResourceScope(filters);
  const { accessOptions, resource } = await readPipelineResource(projects, filters);
  const resolved = await resolvePipelineVersionControlState(resource, filters, storage, actor);
  const state = structuredClone(resolved.state);
  const createdAt = nowIso();
  const result = applyMutation(resource, state, request, actor.trim(), createdAt);
  const updatedResource = await persistPipelineVersionControlResourceUpdate(
    projects,
    filters,
    resource,
    {
      ...accessOptions,
      actor: actor.trim(),
      metadata: {
        ...resource.metadata,
        ...(result.mainWorkspace ? { [PIPELINE_WORKSPACE_METADATA_KEY]: result.mainWorkspace } : {}),
        pipelineVersionControlUpdatedAt: createdAt,
        pipelineVersionControlUpdatedBy: actor.trim()
      }
    },
    state,
    resolved.stateRevision,
    actor.trim(),
    createdAt,
    storage
  );
  return mutationResponseFor(request.operation, updatedResource, state);
}

export async function resolvePipelineVersionControlState(
  resource: PlatformProjectResourceRecord,
  scope: PlatformProjectContextFilters,
  storage?: PipelineVersionControlStorageContext,
  actor = resource.updatedBy ?? resource.createdBy ?? "system"
): Promise<ResolvedPipelineVersionControlState> {
  const persistence = storage?.persistence?.pipelineVersionControl;
  if (persistence && storage) {
    const stored = await persistence.getState(
      storage.namespace,
      resource.projectId,
      resource.resourceId,
      platformTenantScope(scope as PlatformProjectContextFilters & PlatformTenantScope)
    );
    if (stored) {
      const state = pipelineVersionControlStateFromUnknown(resource, stored.state);
      if (!state) throw routeError("stored pipeline version control state is invalid", 500);
      pipelineVersionControlStorageProjection(state);
      return { state, stateRevision: stored.stateRevision, persisted: true };
    }
  }
  const legacy = versionControlStateFromMetadata(resource);
  const state = legacy ?? initialVersionControlState(resource, actor);
  pipelineVersionControlStorageProjection(state);
  return { state, stateRevision: 0, persisted: Boolean(legacy) };
}

export async function persistPipelineVersionControlResourceUpdate(
  projects: PlatformProjectService,
  scope: PlatformProjectContextFilters,
  currentResource: PlatformProjectResourceRecord,
  request: Parameters<PlatformProjectService["updateResource"]>[2],
  state: PipelineVersionControlState,
  expectedStateRevision: number,
  actor: string,
  updatedAt: string,
  storage?: PipelineVersionControlStorageContext,
  additionalOperations: PlatformPersistenceWriteOperation[] = []
): Promise<PlatformProjectResourceRecord> {
  const persistence = storage?.persistence;
  if (!persistence?.pipelineVersionControl || !storage) {
    const embeddedRequest = {
      ...request,
      metadata: {
        ...(request.metadata ?? currentResource.metadata),
        [PIPELINE_VERSION_CONTROL_METADATA_KEY]: state
      }
    };
    if (additionalOperations.length) {
      if (!persistence || !projects.getResourceUpdateOperations) throw routeError("pipeline deployment side effects require atomic persistence", 503);
      const prepared = await projects.getResourceUpdateOperations(currentResource.projectId, currentResource.resourceId, embeddedRequest);
      await persistence.writeBatch([...prepared.operations, ...additionalOperations]);
      return prepared.resource;
    }
    const updated = await projects.updateResource(currentResource.projectId, currentResource.resourceId, embeddedRequest);
    return updated.resource;
  }
  if (!projects.getResourceUpdateOperations) {
    throw routeError("pipeline version control atomic project-resource updates are unavailable", 503);
  }
  const stateRevision = expectedStateRevision + 1;
  const metadata: Record<string, unknown> = {
    ...(request.metadata ?? currentResource.metadata),
    [PIPELINE_VERSION_CONTROL_REFERENCE_METADATA_KEY]: pipelineVersionControlReference(
      state,
      stateRevision,
      updatedAt,
      actor
    )
  };
  delete metadata[PIPELINE_VERSION_CONTROL_METADATA_KEY];
  const prepared = await projects.getResourceUpdateOperations(
    currentResource.projectId,
    currentResource.resourceId,
    { ...request, metadata }
  );
  await persistence.writeBatch([
    ...prepared.operations,
    ...additionalOperations,
    pipelineVersionControlStateReplaceOperation({
      ...platformTenantScope(scope as PlatformProjectContextFilters & PlatformTenantScope),
      namespace: storage.namespace,
      projectId: currentResource.projectId,
      resourceId: currentResource.resourceId,
      expectedStateRevision,
      state,
      updatedAt,
      updatedBy: actor
    })
  ]);
  return prepared.resource;
}

export function pipelineVersionControlReference(
  state: PipelineVersionControlState,
  stateRevision: number,
  updatedAt: string,
  updatedBy: string
): Record<string, unknown> {
  const projection = pipelineVersionControlStorageProjection(state);
  return {
    kind: "platform.pipeline-version-control",
    storage: "postgres",
    version: 1,
    stateRevision,
    revisionCount: state.revisions.length,
    branchCount: state.branches.length,
    proposalCount: state.proposals.length,
    uniqueWorkspaceCount: projection.workspaces.length,
    uniqueWorkspaceBytes: projection.totalUniqueWorkspaceBytes,
    updatedAt,
    updatedBy
  };
}
