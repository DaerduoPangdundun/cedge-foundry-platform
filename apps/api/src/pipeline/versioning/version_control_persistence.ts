import { createHash } from "node:crypto";
import type {
  PipelineBranchRecord,
  PipelineProposalRecord,
  PipelineRevisionRecord,
  PipelineVersionControlState,
  PipelineWorkspaceState
} from "#shared/pipeline";
import type { PlatformTenantScope } from "../../platform/tenancy/platform_tenant_scope.js";

export const PIPELINE_VERSION_CONTROL_MAX_BRANCHES = 200;
export const PIPELINE_VERSION_CONTROL_MAX_PROPOSALS = 5_000;
export const PIPELINE_VERSION_CONTROL_MAX_REVISIONS = 2_000;
export const PIPELINE_VERSION_CONTROL_MAX_WORKSPACE_BYTES = 4 * 1024 * 1024;
export const PIPELINE_VERSION_CONTROL_MAX_UNIQUE_WORKSPACE_BYTES = 512 * 1024 * 1024;

export interface PipelineVersionControlStoredState extends PlatformTenantScope {
  namespace: string;
  projectId: string;
  resourceId: string;
  stateRevision: number;
  state: PipelineVersionControlState;
  updatedAt: string;
  updatedBy?: string;
}

export interface PipelineVersionControlStateReplaceOperation extends PlatformTenantScope {
  kind: "pipeline-version-control.state.replace";
  namespace: string;
  projectId: string;
  resourceId: string;
  expectedStateRevision: number;
  state: PipelineVersionControlState;
  updatedAt: string;
  updatedBy: string;
}

export interface PipelineVersionControlPersistence {
  getState(
    namespace: string,
    projectId: string,
    resourceId: string,
    tenant?: PlatformTenantScope
  ): Promise<PipelineVersionControlStoredState | null>;
}

export interface PipelineVersionControlWorkspaceProjection {
  digest: string;
  logicalBytes: number;
  workspace: PipelineWorkspaceState;
}

export interface PipelineVersionControlRevisionProjection extends Omit<PipelineRevisionRecord, "workspace"> {
  workspaceDigest: string;
}

export interface PipelineVersionControlStorageProjection {
  branches: Array<Omit<PipelineBranchRecord, "workspace"> & { workspaceDigest: string }>;
  proposals: PipelineProposalRecord[];
  revisions: PipelineVersionControlRevisionProjection[];
  workspaces: PipelineVersionControlWorkspaceProjection[];
  totalUniqueWorkspaceBytes: number;
}

export function pipelineVersionControlStateReplaceOperation(
  input: Omit<PipelineVersionControlStateReplaceOperation, "kind">
): PipelineVersionControlStateReplaceOperation {
  pipelineVersionControlStorageProjection(input.state);
  if (!input.namespace.trim()) throw new Error("pipeline version control namespace is required");
  if (!input.projectId.trim()) throw new Error("pipeline version control projectId is required");
  if (!input.resourceId.trim()) throw new Error("pipeline version control resourceId is required");
  if (!Number.isSafeInteger(input.expectedStateRevision) || input.expectedStateRevision < 0) {
    throw new Error("pipeline version control expectedStateRevision must be a non-negative safe integer");
  }
  if (!input.updatedBy.trim()) throw new Error("pipeline version control updatedBy is required");
  if (!Number.isFinite(Date.parse(input.updatedAt))) {
    throw new Error("pipeline version control updatedAt must be an ISO timestamp");
  }
  return { kind: "pipeline-version-control.state.replace", ...input };
}

export function pipelineVersionControlStorageProjection(
  state: PipelineVersionControlState
): PipelineVersionControlStorageProjection {
  if (state.version !== 1 || state.defaultBranch !== "main") {
    throw new Error("pipeline version control state must use version 1 and default branch main");
  }
  if (state.branches.length < 1 || state.branches.length > PIPELINE_VERSION_CONTROL_MAX_BRANCHES) {
    throw new Error(`pipeline version control supports 1-${PIPELINE_VERSION_CONTROL_MAX_BRANCHES} branches`);
  }
  if (state.revisions.length < 1 || state.revisions.length > PIPELINE_VERSION_CONTROL_MAX_REVISIONS) {
    throw new Error(`pipeline version control supports 1-${PIPELINE_VERSION_CONTROL_MAX_REVISIONS} revisions`);
  }
  if (state.proposals.length > PIPELINE_VERSION_CONTROL_MAX_PROPOSALS) {
    throw new Error(`pipeline version control supports at most ${PIPELINE_VERSION_CONTROL_MAX_PROPOSALS} proposals`);
  }

  const workspaceByDigest = new Map<string, PipelineVersionControlWorkspaceProjection>();
  const revisionIds = new Set<string>();
  const revisions = state.revisions.map((revision) => {
    assertUniqueId(revisionIds, revision.revisionId, "revision");
    const workspace = projectWorkspace(workspaceByDigest, revision.workspace);
    return {
      revisionId: revision.revisionId,
      branchName: revision.branchName,
      ...(revision.parentRevisionId ? { parentRevisionId: revision.parentRevisionId } : {}),
      kind: revision.kind,
      createdAt: revision.createdAt,
      createdBy: revision.createdBy,
      workspaceDigest: workspace.digest
    };
  });
  for (const revision of revisions) {
    if (revision.parentRevisionId && !revisionIds.has(revision.parentRevisionId)) {
      throw new Error(`pipeline revision ${revision.revisionId} references missing parent ${revision.parentRevisionId}`);
    }
  }

  const branchNames = new Set<string>();
  const branches = state.branches.map((branch) => {
    assertUniqueId(branchNames, branch.name, "branch");
    if (!revisionIds.has(branch.headRevisionId)) {
      throw new Error(`pipeline branch ${branch.name} references missing head revision ${branch.headRevisionId}`);
    }
    const workspace = projectWorkspace(workspaceByDigest, branch.workspace);
    return {
      name: branch.name,
      globalBranchName: branch.globalBranchName,
      status: branch.status,
      protected: branch.protected,
      createdAt: branch.createdAt,
      createdBy: branch.createdBy,
      ...(branch.baseBranchName ? { baseBranchName: branch.baseBranchName } : {}),
      ...(branch.baseRevisionId ? { baseRevisionId: branch.baseRevisionId } : {}),
      headRevisionId: branch.headRevisionId,
      workspaceDigest: workspace.digest
    };
  });
  if (!branchNames.has("main")) throw new Error("pipeline version control state requires branch main");

  const proposalIds = new Set<string>();
  const proposals = state.proposals.map((proposal) => {
    assertUniqueId(proposalIds, proposal.proposalId, "proposal");
    if (!branchNames.has(proposal.sourceBranch) || !branchNames.has(proposal.targetBranch)) {
      throw new Error(`pipeline proposal ${proposal.proposalId} references an unknown branch`);
    }
    if (!revisionIds.has(proposal.sourceRevisionId) || !revisionIds.has(proposal.targetRevisionId)) {
      throw new Error(`pipeline proposal ${proposal.proposalId} references an unknown revision`);
    }
    return proposal;
  });

  if (state.fallbackBranches.length > PIPELINE_VERSION_CONTROL_MAX_BRANCHES) {
    throw new Error(`pipeline version control supports at most ${PIPELINE_VERSION_CONTROL_MAX_BRANCHES} fallback rules`);
  }
  const fallbackRuleBranches = new Set<string>();
  for (const rule of state.fallbackBranches) {
    if (!branchNames.has(rule.branchName)) {
      throw new Error(`pipeline fallback rule references unknown branch ${rule.branchName}`);
    }
    assertUniqueId(fallbackRuleBranches, rule.branchName, "fallback rule branch");
    if (rule.fallbackBranchNames.length > PIPELINE_VERSION_CONTROL_MAX_BRANCHES - 1) {
      throw new Error(
        `pipeline fallback rule for ${rule.branchName} supports at most ${PIPELINE_VERSION_CONTROL_MAX_BRANCHES - 1} branches`
      );
    }
    const fallbackNames = new Set<string>();
    for (const fallback of rule.fallbackBranchNames) {
      if (fallback === rule.branchName) {
        throw new Error(`pipeline fallback rule for ${rule.branchName} cannot reference itself`);
      }
      if (!branchNames.has(fallback)) {
        throw new Error(`pipeline fallback rule for ${rule.branchName} references unknown branch ${fallback}`);
      }
      assertUniqueId(fallbackNames, fallback, "fallback branch");
    }
  }

  const workspaces = [...workspaceByDigest.values()];
  const totalUniqueWorkspaceBytes = workspaces.reduce((total, workspace) => total + workspace.logicalBytes, 0);
  if (totalUniqueWorkspaceBytes > PIPELINE_VERSION_CONTROL_MAX_UNIQUE_WORKSPACE_BYTES) {
    throw new Error(
      `pipeline version control unique workspace bytes exceed ${PIPELINE_VERSION_CONTROL_MAX_UNIQUE_WORKSPACE_BYTES}`
    );
  }
  return { branches, proposals, revisions, workspaces, totalUniqueWorkspaceBytes };
}

export function pipelineWorkspaceDigest(workspace: PipelineWorkspaceState): string {
  return createHash("sha256").update(stableJson(workspace)).digest("hex");
}

function projectWorkspace(
  workspaces: Map<string, PipelineVersionControlWorkspaceProjection>,
  workspace: PipelineWorkspaceState
): PipelineVersionControlWorkspaceProjection {
  const serialized = stableJson(workspace);
  const logicalBytes = Buffer.byteLength(serialized, "utf8");
  if (logicalBytes > PIPELINE_VERSION_CONTROL_MAX_WORKSPACE_BYTES) {
    throw new Error(`pipeline workspace exceeds ${PIPELINE_VERSION_CONTROL_MAX_WORKSPACE_BYTES} bytes`);
  }
  const digest = createHash("sha256").update(serialized).digest("hex");
  const existing = workspaces.get(digest);
  if (existing && stableJson(existing.workspace) !== serialized) {
    throw new Error(`pipeline workspace digest collision for ${digest}`);
  }
  const projected = existing ?? { digest, logicalBytes, workspace };
  workspaces.set(digest, projected);
  return projected;
}

function assertUniqueId(seen: Set<string>, value: string, kind: string): void {
  if (!value?.trim()) throw new Error(`pipeline ${kind} id is required`);
  if (value.length > 512) throw new Error(`pipeline ${kind} id exceeds 512 characters`);
  if (seen.has(value)) throw new Error(`pipeline ${kind} ${value} is duplicated`);
  seen.add(value);
}

function stableJson(value: unknown): string {
  if (value === undefined) return "null";
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map((item) => stableJson(item)).join(",")}]`;
  const record = value as Record<string, unknown>;
  return `{${Object.keys(record)
    .filter((key) => record[key] !== undefined)
    .sort()
    .map((key) => `${JSON.stringify(key)}:${stableJson(record[key])}`)
    .join(",")}}`;
}
