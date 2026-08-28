import pg from "pg";
import type {
  PipelineBranchRecord,
  PipelineProposalRecord,
  PipelineRevisionRecord,
  PipelineVersionControlState,
  PipelineWorkspaceState
} from "#shared/pipeline";
import type { PlatformTenantScope } from "../../../../platform/tenancy/platform_tenant_scope.js";
import { platformTenantScope } from "../../../../platform/tenancy/platform_tenant_scope.js";
import {
  PIPELINE_VERSION_CONTROL_MAX_REVISIONS,
  type PipelineVersionControlPersistence,
  type PipelineVersionControlStateReplaceOperation,
  type PipelineVersionControlStoredState,
  pipelineVersionControlStorageProjection
} from "../../../../pipeline/versioning/version_control_persistence.js";
import { PlatformPersistenceConflictError } from "../../platform_persistence_helpers.js";
import { serializedPostgresJsonbBatches } from "../platform_persistence_postgres_jsonb_batches.js";
import {
  setPostgresTenantContext,
  withPostgresTenantClient
} from "../platform_persistence_postgres_tenant.js";

interface PipelineVersionControlHeadRow {
  state_revision: string | number;
  default_branch: "main";
  approval_required: boolean;
  proposal_template: string;
  updated_at: Date | string;
  updated_by: string | null;
}

interface PipelineVersionControlRevisionRow {
  revision_id: string;
  revision_ordinal: number;
  branch_name: string;
  parent_revision_id: string | null;
  revision_kind: PipelineRevisionRecord["kind"];
  workspace: PipelineWorkspaceState;
  created_at: Date | string;
  created_by: string;
}

interface PipelineVersionControlBranchRow {
  branch_name: string;
  branch_ordinal: number;
  global_branch_name: string;
  branch_status: PipelineBranchRecord["status"];
  protected: boolean;
  created_at: Date | string;
  created_by: string;
  base_branch_name: string | null;
  base_revision_id: string | null;
  head_revision_id: string;
  workspace: PipelineWorkspaceState;
}

interface PipelineVersionControlProposalRow {
  proposal_id: string;
  proposal_ordinal: number;
  title: string;
  description: string;
  source_branch: string;
  target_branch: string;
  source_revision_id: string;
  target_revision_id: string;
  proposal_status: PipelineProposalRecord["status"];
  created_at: Date | string;
  created_by: string;
  contributor_actor_ids: string[];
  approvals: PipelineProposalRecord["approvals"];
  merged_at: Date | string | null;
  merged_by: string | null;
  closed_at: Date | string | null;
  closed_by: string | null;
}

interface PipelineVersionControlFallbackRow {
  branch_name: string;
  fallback_position: number;
  fallback_branch_name: string;
}

export async function replacePostgresPipelineVersionControlState(
  client: pg.PoolClient,
  operation: PipelineVersionControlStateReplaceOperation
): Promise<number> {
  const tenant = await setPostgresTenantContext(client, operation);
  const projection = pipelineVersionControlStorageProjection(operation.state);
  const scope = [
    tenant.organizationId,
    tenant.spaceId,
    operation.namespace,
    operation.projectId,
    operation.resourceId
  ];
  const head = await client.query<{ state_revision: string | number }>(
    `insert into platform_pipeline_version_control_heads
       (organization_id, space_id, namespace, project_id, resource_id, kernel_resource_id,
        state_revision, default_branch, approval_required, proposal_template,
        created_at, created_by, updated_at, updated_by)
     values ($1, $2, $3, $4, $5, $6, 1, 'main', $7, $8, $9::timestamptz, $10, $9::timestamptz, $10)
     on conflict (organization_id, space_id, namespace, project_id, resource_id)
     do update set state_revision = platform_pipeline_version_control_heads.state_revision + 1,
                   approval_required = excluded.approval_required,
                   proposal_template = excluded.proposal_template,
                   updated_at = excluded.updated_at,
                   updated_by = excluded.updated_by
     where platform_pipeline_version_control_heads.state_revision = $11
     returning state_revision`,
    [
      ...scope,
      pipelineKernelResourceId(operation.projectId, operation.resourceId),
      operation.state.approvalRequired,
      operation.state.proposalTemplate,
      operation.updatedAt,
      operation.updatedBy,
      operation.expectedStateRevision
    ]
  );
  const nextStateRevision = Number(head.rows[0]?.state_revision);
  if (!Number.isSafeInteger(nextStateRevision) || nextStateRevision !== operation.expectedStateRevision + 1) {
    throw new PlatformPersistenceConflictError();
  }

  if (projection.workspaces.length) {
    for (const batch of serializedPostgresJsonbBatches(projection.workspaces, (workspace) => ({
      workspace_digest: workspace.digest,
      logical_bytes: workspace.logicalBytes,
      workspace: workspace.workspace
    }), { rowLabel: (row) => row.workspace_digest })) {
      await client.query(
        `with input_rows as (
           select rows.*
           from jsonb_to_recordset($1::jsonb) as rows(
             workspace_digest text, logical_bytes integer, workspace jsonb
           )
         )
         insert into platform_pipeline_version_control_workspaces
           (organization_id, space_id, namespace, workspace_digest, workspace, logical_bytes, created_at, created_by)
         select $2, $3, $4, rows.workspace_digest, rows.workspace, rows.logical_bytes, $5::timestamptz, $6
         from input_rows rows
         on conflict (organization_id, space_id, namespace, workspace_digest) do nothing`,
        [
          batch.json,
          tenant.organizationId,
          tenant.spaceId,
          operation.namespace,
          operation.updatedAt,
          operation.updatedBy
        ]
      );
      const verified = await client.query<{ count: number }>(
        `with input_rows as (
           select rows.*
           from jsonb_to_recordset($1::jsonb) as rows(
             workspace_digest text, logical_bytes integer, workspace jsonb
           )
         )
         select count(*)::int as count
         from input_rows rows
         join platform_pipeline_version_control_workspaces stored
           on stored.organization_id = $2 and stored.space_id = $3 and stored.namespace = $4
          and stored.workspace_digest = rows.workspace_digest
          and stored.logical_bytes = rows.logical_bytes
          and stored.workspace = rows.workspace`,
        [batch.json, tenant.organizationId, tenant.spaceId, operation.namespace]
      );
      if (verified.rows[0]?.count !== batch.rowCount) {
        throw new Error("pipeline version control workspace digest conflict");
      }
    }
  }

  const revisionBatches = serializedPostgresJsonbBatches(projection.revisions, (revision, revisionOrdinal) => ({
    revision_id: revision.revisionId,
    revision_ordinal: revisionOrdinal,
    branch_name: revision.branchName,
    parent_revision_id: revision.parentRevisionId ?? null,
    revision_kind: revision.kind,
    workspace_digest: revision.workspaceDigest,
    created_at: revision.createdAt,
    created_by: revision.createdBy
  }), { rowLabel: (row) => row.revision_id });
  for (const batch of revisionBatches) {
    await client.query(
      `with input_rows as (
         select rows.*
         from jsonb_to_recordset($1::jsonb) as rows(
           revision_id text, revision_ordinal integer, branch_name text, parent_revision_id text,
           revision_kind text, workspace_digest text, created_at text, created_by text
         )
       )
       insert into platform_pipeline_version_control_revisions
         (organization_id, space_id, namespace, project_id, resource_id, revision_id, revision_ordinal,
          branch_name, parent_revision_id, revision_kind, workspace_digest, created_at, created_by)
       select $2, $3, $4, $5, $6, rows.revision_id, rows.revision_ordinal,
         rows.branch_name, rows.parent_revision_id, rows.revision_kind, rows.workspace_digest,
         rows.created_at::timestamptz, rows.created_by
       from input_rows rows
       on conflict (organization_id, space_id, namespace, project_id, resource_id, revision_id) do nothing`,
      [batch.json, ...scope]
    );
    await assertPipelineRevisionBatch(client, scope, batch.json, batch.rowCount);
  }
  await assertScopedRowCount(
    client,
    "platform_pipeline_version_control_revisions",
    scope,
    projection.revisions.length,
    "revision"
  );

  for (const batch of serializedPostgresJsonbBatches(projection.branches, (branch, branchOrdinal) => ({
    branch_name: branch.name,
    branch_ordinal: branchOrdinal,
    global_branch_name: branch.globalBranchName,
    branch_status: branch.status,
    protected: branch.protected,
    created_at: branch.createdAt,
    created_by: branch.createdBy,
    base_branch_name: branch.baseBranchName ?? null,
    base_revision_id: branch.baseRevisionId ?? null,
    head_revision_id: branch.headRevisionId,
    workspace_digest: branch.workspaceDigest
  }), { rowLabel: (row) => row.branch_name })) {
    await client.query(
    `with input_rows as (
       select rows.*
       from jsonb_to_recordset($1::jsonb) as rows(
         branch_name text, branch_ordinal integer, global_branch_name text, branch_status text,
         protected boolean, created_at text, created_by text, base_branch_name text,
         base_revision_id text, head_revision_id text, workspace_digest text
       )
     )
     insert into platform_pipeline_version_control_branches
       (organization_id, space_id, namespace, project_id, resource_id, branch_name, branch_ordinal,
        global_branch_name, branch_status, protected, created_at, created_by, base_branch_name,
        base_revision_id, head_revision_id, workspace_digest, updated_at)
     select $2, $3, $4, $5, $6, rows.branch_name, rows.branch_ordinal, rows.global_branch_name,
       rows.branch_status, rows.protected, rows.created_at::timestamptz, rows.created_by,
       rows.base_branch_name, rows.base_revision_id, rows.head_revision_id, rows.workspace_digest, $7::timestamptz
     from input_rows rows
     on conflict (organization_id, space_id, namespace, project_id, resource_id, branch_name)
     do update set branch_ordinal = excluded.branch_ordinal,
                   global_branch_name = excluded.global_branch_name,
                   branch_status = excluded.branch_status,
                   protected = excluded.protected,
                   base_branch_name = excluded.base_branch_name,
                   base_revision_id = excluded.base_revision_id,
                   head_revision_id = excluded.head_revision_id,
                   workspace_digest = excluded.workspace_digest,
                   updated_at = excluded.updated_at`,
      [batch.json, ...scope, operation.updatedAt]
    );
  }
  await assertScopedRowCount(
    client,
    "platform_pipeline_version_control_branches",
    scope,
    projection.branches.length,
    "branch"
  );

  if (projection.proposals.length) {
    for (const batch of serializedPostgresJsonbBatches(projection.proposals, (proposal, proposalOrdinal) => ({
      proposal_id: proposal.proposalId,
      proposal_ordinal: proposalOrdinal,
      title: proposal.title,
      description: proposal.description,
      source_branch: proposal.sourceBranch,
      target_branch: proposal.targetBranch,
      source_revision_id: proposal.sourceRevisionId,
      target_revision_id: proposal.targetRevisionId,
      proposal_status: proposal.status,
      created_at: proposal.createdAt,
      created_by: proposal.createdBy,
      contributor_actor_ids: proposal.contributorActorIds,
      approvals: proposal.approvals,
      merged_at: proposal.mergedAt ?? null,
      merged_by: proposal.mergedBy ?? null,
      closed_at: proposal.closedAt ?? null,
      closed_by: proposal.closedBy ?? null
    }), { rowLabel: (row) => row.proposal_id })) {
      await client.query(
      `with input_rows as (
         select rows.*
         from jsonb_to_recordset($1::jsonb) as rows(
           proposal_id text, proposal_ordinal integer, title text, description text,
           source_branch text, target_branch text, source_revision_id text, target_revision_id text,
           proposal_status text, created_at text, created_by text, contributor_actor_ids jsonb,
           approvals jsonb, merged_at text, merged_by text, closed_at text, closed_by text
         )
       )
       insert into platform_pipeline_version_control_proposals
         (organization_id, space_id, namespace, project_id, resource_id, proposal_id, proposal_ordinal,
          title, description, source_branch, target_branch, source_revision_id, target_revision_id,
          proposal_status, created_at, created_by, contributor_actor_ids, approvals,
          merged_at, merged_by, closed_at, closed_by, updated_at)
       select $2, $3, $4, $5, $6, rows.proposal_id, rows.proposal_ordinal,
         rows.title, rows.description, rows.source_branch, rows.target_branch,
         rows.source_revision_id, rows.target_revision_id, rows.proposal_status,
         rows.created_at::timestamptz, rows.created_by, rows.contributor_actor_ids, rows.approvals,
         rows.merged_at::timestamptz, rows.merged_by, rows.closed_at::timestamptz, rows.closed_by, $7::timestamptz
       from input_rows rows
       on conflict (organization_id, space_id, namespace, project_id, resource_id, proposal_id)
       do update set proposal_ordinal = excluded.proposal_ordinal,
                     title = excluded.title,
                     description = excluded.description,
                     source_branch = excluded.source_branch,
                     target_branch = excluded.target_branch,
                     source_revision_id = excluded.source_revision_id,
                     target_revision_id = excluded.target_revision_id,
                     proposal_status = excluded.proposal_status,
                     contributor_actor_ids = excluded.contributor_actor_ids,
                     approvals = excluded.approvals,
                     merged_at = excluded.merged_at,
                     merged_by = excluded.merged_by,
                     closed_at = excluded.closed_at,
                     closed_by = excluded.closed_by,
                     updated_at = excluded.updated_at`,
        [batch.json, ...scope, operation.updatedAt]
      );
    }
  }
  await assertScopedRowCount(
    client,
    "platform_pipeline_version_control_proposals",
    scope,
    projection.proposals.length,
    "proposal"
  );

  await client.query(
    `delete from platform_pipeline_version_control_fallbacks
     where organization_id = $1 and space_id = $2 and namespace = $3
       and project_id = $4 and resource_id = $5`,
    scope
  );
  for (const batch of serializedPostgresJsonbBatches(pipelineFallbackRows(operation.state), (row) => row, {
    rowLabel: (row) => `${row.branch_name}:${row.fallback_position}`
  })) {
    await client.query(
      `with input_rows as (
         select rows.*
         from jsonb_to_recordset($1::jsonb) as rows(
           branch_name text, fallback_position integer, fallback_branch_name text
         )
       )
       insert into platform_pipeline_version_control_fallbacks
         (organization_id, space_id, namespace, project_id, resource_id,
          branch_name, fallback_position, fallback_branch_name)
       select $2, $3, $4, $5, $6, rows.branch_name, rows.fallback_position, rows.fallback_branch_name
       from input_rows rows`,
      [batch.json, ...scope]
    );
  }
  return nextStateRevision;
}

export class PostgresPipelineVersionControlPersistence implements PipelineVersionControlPersistence {
  constructor(
    private readonly pool: pg.Pool,
    private readonly ready: () => Promise<void>
  ) {}

  async getState(
    namespace: string,
    projectId: string,
    resourceId: string,
    tenantScope: PlatformTenantScope = {}
  ): Promise<PipelineVersionControlStoredState | null> {
    await this.ready();
    const tenant = platformTenantScope(tenantScope);
    return withPostgresTenantClient(this.pool, tenant, async (client) => {
      const scope = [tenant.organizationId, tenant.spaceId, namespace, projectId, resourceId];
      const headResult = await client.query<PipelineVersionControlHeadRow>(
        `select state_revision, default_branch, approval_required, proposal_template, updated_at, updated_by
         from platform_pipeline_version_control_heads
         where organization_id = $1 and space_id = $2 and namespace = $3
           and project_id = $4 and resource_id = $5
         limit 1`,
        scope
      );
      const head = headResult.rows[0];
      if (!head) return null;
      const revisionsResult = await client.query<PipelineVersionControlRevisionRow>(
        `select revision.revision_id, revision.revision_ordinal, revision.branch_name,
                revision.parent_revision_id, revision.revision_kind,
                workspace.workspace, revision.created_at, revision.created_by
         from platform_pipeline_version_control_revisions revision
         join platform_pipeline_version_control_workspaces workspace
           on workspace.organization_id = revision.organization_id
          and workspace.space_id = revision.space_id
          and workspace.namespace = revision.namespace
          and workspace.workspace_digest = revision.workspace_digest
         where revision.organization_id = $1 and revision.space_id = $2 and revision.namespace = $3
           and revision.project_id = $4 and revision.resource_id = $5
         order by revision.revision_ordinal asc
         limit ${PIPELINE_VERSION_CONTROL_MAX_REVISIONS + 1}`,
        scope
      );
      if (revisionsResult.rows.length > PIPELINE_VERSION_CONTROL_MAX_REVISIONS) {
        throw new Error(`pipeline version control revision limit exceeded for ${projectId}/${resourceId}`);
      }
      const branchesResult = await client.query<PipelineVersionControlBranchRow>(
        `select branch.branch_name, branch.branch_ordinal, branch.global_branch_name,
                branch.branch_status, branch.protected, branch.created_at, branch.created_by,
                branch.base_branch_name, branch.base_revision_id, branch.head_revision_id,
                workspace.workspace
         from platform_pipeline_version_control_branches branch
         join platform_pipeline_version_control_workspaces workspace
           on workspace.organization_id = branch.organization_id
          and workspace.space_id = branch.space_id
          and workspace.namespace = branch.namespace
          and workspace.workspace_digest = branch.workspace_digest
         where branch.organization_id = $1 and branch.space_id = $2 and branch.namespace = $3
           and branch.project_id = $4 and branch.resource_id = $5
         order by branch.branch_ordinal asc`,
        scope
      );
      const proposalsResult = await client.query<PipelineVersionControlProposalRow>(
        `select proposal_id, proposal_ordinal, title, description, source_branch, target_branch,
                source_revision_id, target_revision_id, proposal_status, created_at, created_by,
                contributor_actor_ids, approvals, merged_at, merged_by, closed_at, closed_by
         from platform_pipeline_version_control_proposals
         where organization_id = $1 and space_id = $2 and namespace = $3
           and project_id = $4 and resource_id = $5
         order by proposal_ordinal asc`,
        scope
      );
      const fallbacksResult = await client.query<PipelineVersionControlFallbackRow>(
        `select branch_name, fallback_position, fallback_branch_name
         from platform_pipeline_version_control_fallbacks
         where organization_id = $1 and space_id = $2 and namespace = $3
           and project_id = $4 and resource_id = $5
         order by branch_name asc, fallback_position asc`,
        scope
      );
      const state: PipelineVersionControlState = {
        version: 1,
        defaultBranch: "main",
        branches: branchesResult.rows.map((row) => ({
          name: row.branch_name,
          globalBranchName: row.global_branch_name,
          status: row.branch_status,
          protected: row.protected,
          createdAt: iso(row.created_at),
          createdBy: row.created_by,
          ...(row.base_branch_name ? { baseBranchName: row.base_branch_name } : {}),
          ...(row.base_revision_id ? { baseRevisionId: row.base_revision_id } : {}),
          headRevisionId: row.head_revision_id,
          workspace: row.workspace
        })),
        revisions: revisionsResult.rows.map((row) => ({
          revisionId: row.revision_id,
          branchName: row.branch_name,
          ...(row.parent_revision_id ? { parentRevisionId: row.parent_revision_id } : {}),
          kind: row.revision_kind,
          createdAt: iso(row.created_at),
          createdBy: row.created_by,
          workspace: row.workspace
        })),
        proposals: proposalsResult.rows.map((row) => ({
          proposalId: row.proposal_id,
          title: row.title,
          description: row.description,
          sourceBranch: row.source_branch,
          targetBranch: row.target_branch,
          sourceRevisionId: row.source_revision_id,
          targetRevisionId: row.target_revision_id,
          status: row.proposal_status,
          createdAt: iso(row.created_at),
          createdBy: row.created_by,
          contributorActorIds: row.contributor_actor_ids,
          approvals: row.approvals,
          ...(row.merged_at ? { mergedAt: iso(row.merged_at) } : {}),
          ...(row.merged_by ? { mergedBy: row.merged_by } : {}),
          ...(row.closed_at ? { closedAt: iso(row.closed_at) } : {}),
          ...(row.closed_by ? { closedBy: row.closed_by } : {})
        })),
        fallbackBranches: fallbackRules(fallbacksResult.rows),
        approvalRequired: head.approval_required,
        proposalTemplate: head.proposal_template
      };
      pipelineVersionControlStorageProjection(state);
      return {
        ...tenant,
        namespace,
        projectId,
        resourceId,
        stateRevision: Number(head.state_revision),
        state,
        updatedAt: iso(head.updated_at),
        ...(head.updated_by ? { updatedBy: head.updated_by } : {})
      };
    });
  }
}

async function assertPipelineRevisionBatch(
  client: pg.PoolClient,
  scope: unknown[],
  revisionsJson: string,
  expected: number
): Promise<void> {
  const result = await client.query<{ matching: number; mismatching_revision_ids: string[] }>(
    `with input_rows as (
       select rows.*
       from jsonb_to_recordset($1::jsonb) as rows(
         revision_id text, revision_ordinal integer, branch_name text, parent_revision_id text,
         revision_kind text, workspace_digest text, created_at text, created_by text
       )
     ), compared as (
       select rows.revision_id, rows.revision_ordinal,
         stored.revision_id is not null
           and stored.revision_ordinal = rows.revision_ordinal
           and stored.branch_name = rows.branch_name
           and stored.parent_revision_id is not distinct from rows.parent_revision_id
           and stored.revision_kind = rows.revision_kind
           and stored.workspace_digest = rows.workspace_digest
           and stored.created_at = rows.created_at::timestamptz
           and stored.created_by = rows.created_by as matches
       from input_rows rows
       left join platform_pipeline_version_control_revisions stored
         on stored.organization_id = $2 and stored.space_id = $3 and stored.namespace = $4
        and stored.project_id = $5 and stored.resource_id = $6 and stored.revision_id = rows.revision_id
     )
     select
       count(*) filter (where matches)::int as matching,
       coalesce(
         array_agg(revision_id order by revision_ordinal) filter (where not matches),
         array[]::text[]
       ) as mismatching_revision_ids
     from compared`,
    [revisionsJson, ...scope]
  );
  if (result.rows[0]?.matching !== expected) {
    const ids = result.rows[0]?.mismatching_revision_ids ?? [];
    throw new Error(`pipeline version control immutable revision conflict: ${ids.join(", ") || "unknown revision"}`);
  }
}

async function assertScopedRowCount(
  client: pg.PoolClient,
  table: string,
  scope: unknown[],
  expected: number,
  kind: string
): Promise<void> {
  const allowed = new Set([
    "platform_pipeline_version_control_revisions",
    "platform_pipeline_version_control_branches",
    "platform_pipeline_version_control_proposals"
  ]);
  if (!allowed.has(table)) throw new Error(`unsupported pipeline version control count table ${table}`);
  const result = await client.query<{ count: number }>(
    `select count(*)::int as count from ${table}
     where organization_id = $1 and space_id = $2 and namespace = $3
       and project_id = $4 and resource_id = $5`,
    scope
  );
  if (result.rows[0]?.count !== expected) {
    throw new Error(`pipeline version control ${kind} set is incomplete`);
  }
}

function* pipelineFallbackRows(
  state: PipelineVersionControlState
): Generator<{ branch_name: string; fallback_position: number; fallback_branch_name: string }> {
  for (const rule of state.fallbackBranches) {
    for (const [fallbackPosition, fallbackBranchName] of rule.fallbackBranchNames.entries()) {
      yield {
        branch_name: rule.branchName,
        fallback_position: fallbackPosition,
        fallback_branch_name: fallbackBranchName
      };
    }
  }
}

function fallbackRules(rows: PipelineVersionControlFallbackRow[]): PipelineVersionControlState["fallbackBranches"] {
  const grouped = new Map<string, string[]>();
  for (const row of rows) {
    const values = grouped.get(row.branch_name) ?? [];
    values[row.fallback_position] = row.fallback_branch_name;
    grouped.set(row.branch_name, values);
  }
  return [...grouped.entries()].map(([branchName, fallbackBranchNames]) => ({
    branchName,
    fallbackBranchNames
  }));
}

function pipelineKernelResourceId(projectId: string, resourceId: string): string {
  return `project-resource/${projectId}/${resourceId}`;
}

function iso(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}
