import pg from "pg";
import type { CodeCommit, CodeRepository } from "../../../../code/core/domain.js";
import {CodeServiceError} from "../../../../code/core/domain.js";
import type {
  CodeBranchUpsertOperation,
  CodeBuildUpsertOperation,
  PlatformCodeBuildListFilters,
  PlatformCodeProposalListFilters,
  CodeCommitUpsertOperation,
  CodeFileUpsertOperation,
  CodeProposalUpsertOperation,
  CodeRepositoryUpsertOperation,
  PlatformCodePersistence,
  PlatformCodeFileListOptions,
  PlatformCodePersistenceFilters,
  PostgresCodeBranchRecord,
  PostgresCodeFileMetadata,
  PostgresCodeFileRecord
} from "../../../../code/repositories/code_persistence.js";
import type { FoundryCodeBuildRecord, FoundryCodeProposalRecord } from "../../../../code/core/foundry_code_model.js";
import type { PlatformTenantScope } from "../../../../platform/tenancy/platform_tenant_scope.js";
import { platformTenantScope } from "../../../../platform/tenancy/platform_tenant_scope.js";
import { boundedLimit } from "../platform_persistence_postgres_model.js";
import {
  serializedPostgresJsonbBatches,
  serializedPostgresJsonbValue
} from "../platform_persistence_postgres_jsonb_batches.js";
import {
  queryPostgresTenant,
  setPostgresTenantContext
} from "../platform_persistence_postgres_tenant.js";
import {
  CODE_BUILD_EXECUTION_KIND,
  codeBuildExecutionId,
  upsertPostgresCodeBuildExecution,
  upsertPostgresCodeBuildExecutions
} from "./platform_persistence_postgres_code_executions.js";

const CODE_FILE_METADATA_PAGE_LIMIT = 5000;

export async function upsertPostgresCodeBuild(
  client: pg.PoolClient,
  operation: CodeBuildUpsertOperation
): Promise<void> {
  await upsertPostgresCodeBuildExecution(client, operation);
}

export async function upsertPostgresCodeBuilds(
  client: pg.PoolClient,
  operations: CodeBuildUpsertOperation[]
): Promise<void> {
  await upsertPostgresCodeBuildExecutions(client, operations);
}

export async function upsertPostgresCodeProposal(
  client: pg.PoolClient,
  operation: CodeProposalUpsertOperation
): Promise<void> {
  const tenant = await setPostgresTenantContext(client, operation);
  const proposal = operation.proposal;
  await client.query(
    `insert into platform_code_proposals
      (organization_id, space_id, namespace, proposal_id, repo_id, status, project_id, title, created_at, created_by, payload)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9::timestamptz, $10, $11::jsonb)
     on conflict (organization_id, space_id, namespace, proposal_id)
     do update set repo_id = excluded.repo_id,
                   status = excluded.status,
                   project_id = excluded.project_id,
                   title = excluded.title,
                   created_at = excluded.created_at,
                   created_by = excluded.created_by,
                   payload = excluded.payload`,
    [
      tenant.organizationId,
      tenant.spaceId,
      operation.namespace,
      proposal.proposalId,
      proposal.repoId,
      proposal.status,
      proposal.projectContext?.projectId ?? null,
      proposal.title,
      proposal.createdAt,
      proposal.createdBy,
      serializedPostgresJsonbValue(proposal, { valueLabel: "Code proposal" }).json
    ]
  );
}

export async function upsertPostgresCodeProposals(
  client: pg.PoolClient,
  operations: CodeProposalUpsertOperation[]
): Promise<void> {
  for (const group of codeOperationTenantGroups(operations)) {
    await setPostgresTenantContext(client, group[0]);
    for (const batch of serializedPostgresJsonbBatches(group, (operation) => {
    const tenant = platformTenantScope(operation);
    const proposal = operation.proposal;
    return {
      organization_id: tenant.organizationId,
      space_id: tenant.spaceId,
      namespace: operation.namespace,
      proposal_id: proposal.proposalId,
      repo_id: proposal.repoId,
      status: proposal.status,
      project_id: proposal.projectContext?.projectId ?? null,
      title: proposal.title,
      created_at: proposal.createdAt,
      created_by: proposal.createdBy,
      payload: proposal
    };
    }, { rowLabel: (row) => row.proposal_id })) {
      await client.query(
      `insert into platform_code_proposals
        (organization_id, space_id, namespace, proposal_id, repo_id, status, project_id, title, created_at, created_by, payload)
       select rows.organization_id, rows.space_id, rows.namespace, rows.proposal_id, rows.repo_id, rows.status,
              rows.project_id, rows.title, rows.created_at::timestamptz, rows.created_by, rows.payload
       from jsonb_to_recordset($1::jsonb) as rows(
         organization_id text,
         space_id text,
         namespace text,
         proposal_id text,
         repo_id text,
         status text,
         project_id text,
         title text,
         created_at text,
         created_by text,
         payload jsonb
       )
       on conflict (organization_id, space_id, namespace, proposal_id)
       do update set repo_id = excluded.repo_id,
                     status = excluded.status,
                     project_id = excluded.project_id,
                     title = excluded.title,
                     created_at = excluded.created_at,
                     created_by = excluded.created_by,
                     payload = excluded.payload`,
        [batch.json]
      );
    }
  }
}

export async function upsertPostgresCodeRepository(
  client: pg.PoolClient,
  operation: CodeRepositoryUpsertOperation
): Promise<void> {
  const tenant = await setPostgresTenantContext(client, operation);
  const repo = operation.repository;
  if (operation.expected) {
    const values = [tenant.organizationId, tenant.spaceId, operation.namespace, repo.repoId,
      repo.projectId ?? repo.projectBinding?.projectId ?? repo.projectContext?.projectId ?? null,
      repo.resourceId ?? repo.projectBinding?.resourceId ?? null,
      repo.resourceType ?? repo.projectBinding?.resourceType ?? null,
      repo.name, repo.kind ?? null, repo.status ?? "active", repo.branch, operation.updatedAt,
      serializedPostgresJsonbValue(repo, {valueLabel: "Code repository"}).json];
    const result = "payload" in operation.expected
      ? await client.query(`update platform_code_repositories set
          project_id=$5, resource_id=$6, resource_type=$7, name=$8, kind=$9,
          status=$10, branch=$11, updated_at=$12::timestamptz, payload=$13::jsonb
          where organization_id=$1 and space_id=$2 and namespace=$3 and repo_id=$4
            and payload=$14::jsonb returning repo_id`,
          [...values, serializedPostgresJsonbValue(operation.expected.payload, {valueLabel: "Expected Code repository"}).json])
      : await client.query(`insert into platform_code_repositories
          (organization_id,space_id,namespace,repo_id,project_id,resource_id,resource_type,name,kind,status,branch,updated_at,payload)
          values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12::timestamptz,$13::jsonb)
          on conflict (organization_id,space_id,namespace,repo_id) do nothing returning repo_id`, values);
    if (result.rowCount !== 1) throw new CodeServiceError("Repository changed during the native mutation; reload before retrying", {status: 409});
    return;
  }
  await client.query(
    `insert into platform_code_repositories
      (organization_id, space_id, namespace, repo_id, project_id, resource_id, resource_type, name, kind, status, branch, updated_at, payload)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12::timestamptz, $13::jsonb)
     on conflict (organization_id, space_id, namespace, repo_id)
     do update set project_id = excluded.project_id,
                   resource_id = excluded.resource_id,
                   resource_type = excluded.resource_type,
                   name = excluded.name,
                   kind = excluded.kind,
                   status = excluded.status,
                   branch = excluded.branch,
                   updated_at = excluded.updated_at,
                   payload = excluded.payload`,
    [
      tenant.organizationId,
      tenant.spaceId,
      operation.namespace,
      repo.repoId,
      repo.projectId ?? repo.projectBinding?.projectId ?? repo.projectContext?.projectId ?? null,
      repo.resourceId ?? repo.projectBinding?.resourceId ?? null,
      repo.resourceType ?? repo.projectBinding?.resourceType ?? null,
      repo.name,
      repo.kind ?? null,
      repo.status ?? "active",
      repo.branch,
      operation.updatedAt,
      serializedPostgresJsonbValue(repo, { valueLabel: "Code repository" }).json
    ]
  );
}

export async function upsertPostgresCodeRepositories(
  client: pg.PoolClient,
  operations: CodeRepositoryUpsertOperation[]
): Promise<void> {
  if (operations.some(operation => operation.expected)) {
    for (const operation of operations) await upsertPostgresCodeRepository(client, operation);
    return;
  }
  for (const group of codeOperationTenantGroups(operations)) {
    await setPostgresTenantContext(client, group[0]);
    for (const batch of serializedPostgresJsonbBatches(group, (operation) => {
    const tenant = platformTenantScope(operation);
    const repo = operation.repository;
    return {
      organization_id: tenant.organizationId,
      space_id: tenant.spaceId,
      namespace: operation.namespace,
      repo_id: repo.repoId,
      project_id: repo.projectId ?? repo.projectBinding?.projectId ?? repo.projectContext?.projectId ?? null,
      resource_id: repo.resourceId ?? repo.projectBinding?.resourceId ?? null,
      resource_type: repo.resourceType ?? repo.projectBinding?.resourceType ?? null,
      name: repo.name,
      kind: repo.kind ?? null,
      status: repo.status ?? "active",
      branch: repo.branch,
      updated_at: operation.updatedAt,
      payload: repo
    };
    }, { rowLabel: (row) => row.repo_id })) {
      await client.query(
      `insert into platform_code_repositories
        (organization_id, space_id, namespace, repo_id, project_id, resource_id, resource_type, name, kind, status, branch, updated_at, payload)
       select rows.organization_id, rows.space_id, rows.namespace, rows.repo_id, rows.project_id, rows.resource_id,
              rows.resource_type, rows.name, rows.kind, rows.status, rows.branch, rows.updated_at::timestamptz, rows.payload
       from jsonb_to_recordset($1::jsonb) as rows(
         organization_id text,
         space_id text,
         namespace text,
         repo_id text,
         project_id text,
         resource_id text,
         resource_type text,
         name text,
         kind text,
         status text,
         branch text,
         updated_at text,
         payload jsonb
       )
       on conflict (organization_id, space_id, namespace, repo_id)
       do update set project_id = excluded.project_id,
                     resource_id = excluded.resource_id,
                     resource_type = excluded.resource_type,
                     name = excluded.name,
                     kind = excluded.kind,
                     status = excluded.status,
                     branch = excluded.branch,
                     updated_at = excluded.updated_at,
                     payload = excluded.payload`,
        [batch.json]
      );
    }
  }
}

export async function upsertPostgresCodeBranch(
  client: pg.PoolClient,
  operation: CodeBranchUpsertOperation
): Promise<void> {
  const tenant = await setPostgresTenantContext(client, operation);
  const branch = operation.branch;
  await client.query(
    `insert into platform_code_branches
      (organization_id, space_id, namespace, branch_id, repo_id, branch_name, created_at, created_by, payload)
     values ($1, $2, $3, $4, $5, $6, $7::timestamptz, $8, $9::jsonb)
     on conflict (organization_id, space_id, namespace, branch_id)
     do update set repo_id = excluded.repo_id,
                   branch_name = excluded.branch_name,
                   created_at = excluded.created_at,
                   created_by = excluded.created_by,
                   payload = excluded.payload`,
    [
      tenant.organizationId,
      tenant.spaceId,
      operation.namespace,
      `${branch.repoId}:${branch.name}`,
      branch.repoId,
      branch.name,
      branch.createdAt,
      branch.createdBy,
      serializedPostgresJsonbValue(branch, { valueLabel: "Code branch" }).json
    ]
  );
}

export async function upsertPostgresCodeBranches(
  client: pg.PoolClient,
  operations: CodeBranchUpsertOperation[]
): Promise<void> {
  for (const group of codeOperationTenantGroups(operations)) {
    await setPostgresTenantContext(client, group[0]);
    for (const batch of serializedPostgresJsonbBatches(group, (operation) => {
    const tenant = platformTenantScope(operation);
    const branch = operation.branch;
    return {
      organization_id: tenant.organizationId,
      space_id: tenant.spaceId,
      namespace: operation.namespace,
      branch_id: `${branch.repoId}:${branch.name}`,
      repo_id: branch.repoId,
      branch_name: branch.name,
      created_at: branch.createdAt,
      created_by: branch.createdBy,
      payload: branch
    };
    }, { rowLabel: (row) => row.branch_id })) {
      await client.query(
      `insert into platform_code_branches
        (organization_id, space_id, namespace, branch_id, repo_id, branch_name, created_at, created_by, payload)
       select rows.organization_id, rows.space_id, rows.namespace, rows.branch_id, rows.repo_id, rows.branch_name,
              rows.created_at::timestamptz, rows.created_by, rows.payload
       from jsonb_to_recordset($1::jsonb) as rows(
         organization_id text,
         space_id text,
         namespace text,
         branch_id text,
         repo_id text,
         branch_name text,
         created_at text,
         created_by text,
         payload jsonb
       )
       on conflict (organization_id, space_id, namespace, branch_id)
       do update set repo_id = excluded.repo_id,
                     branch_name = excluded.branch_name,
                     created_at = excluded.created_at,
                     created_by = excluded.created_by,
                     payload = excluded.payload`,
        [batch.json]
      );
    }
  }
}

export async function upsertPostgresCodeFile(
  client: pg.PoolClient,
  operation: CodeFileUpsertOperation
): Promise<void> {
  const tenant = await setPostgresTenantContext(client, operation);
  const file = operation.file;
  await client.query(
    `insert into platform_code_files
      (organization_id, space_id, namespace, file_id, repo_id, path, language, size_bytes, modified_at,
       deleted, deleted_at, deleted_by, updated_by, search_text, payload)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9::timestamptz, $10, $11::timestamptz, $12, $13, $14, $15::jsonb)
     on conflict (organization_id, space_id, namespace, file_id)
     do update set repo_id = excluded.repo_id,
                   path = excluded.path,
                   language = excluded.language,
                   size_bytes = excluded.size_bytes,
                   modified_at = excluded.modified_at,
                   deleted = excluded.deleted,
                   deleted_at = excluded.deleted_at,
                   deleted_by = excluded.deleted_by,
                   updated_by = excluded.updated_by,
                   search_text = excluded.search_text,
                   payload = excluded.payload`,
    [
      tenant.organizationId,
      tenant.spaceId,
      operation.namespace,
      codeFileId(file.repoId, file.path),
      file.repoId,
      file.path,
      file.language,
      file.size,
      file.modifiedAt,
      Boolean(file.deleted),
      file.deletedAt ?? null,
      file.deletedBy ?? null,
      file.updatedBy ?? null,
      codeFileSearchText(file),
      serializedPostgresJsonbValue(file, { valueLabel: "Code file" }).json
    ]
  );
}

export async function upsertPostgresCodeFiles(
  client: pg.PoolClient,
  operations: CodeFileUpsertOperation[]
): Promise<void> {
  for (const group of codeOperationTenantGroups(operations)) {
    await setPostgresTenantContext(client, group[0]);
    for (const batch of serializedPostgresJsonbBatches(group, (operation) => {
    const tenant = platformTenantScope(operation);
    const file = operation.file;
    return {
      organization_id: tenant.organizationId,
      space_id: tenant.spaceId,
      namespace: operation.namespace,
      file_id: codeFileId(file.repoId, file.path),
      repo_id: file.repoId,
      path: file.path,
      language: file.language,
      size_bytes: file.size,
      modified_at: file.modifiedAt,
      deleted: Boolean(file.deleted),
      deleted_at: file.deletedAt ?? null,
      deleted_by: file.deletedBy ?? null,
      updated_by: file.updatedBy ?? null,
      search_text: codeFileSearchText(file),
      payload: file
    };
    }, { maxRows: 1000, rowLabel: (row) => row.file_id })) {
      await client.query(
      `insert into platform_code_files
        (organization_id, space_id, namespace, file_id, repo_id, path, language, size_bytes, modified_at,
         deleted, deleted_at, deleted_by, updated_by, search_text, payload)
       select rows.organization_id, rows.space_id, rows.namespace, rows.file_id, rows.repo_id, rows.path,
              rows.language, rows.size_bytes, rows.modified_at::timestamptz, rows.deleted,
              rows.deleted_at::timestamptz, rows.deleted_by, rows.updated_by, rows.search_text, rows.payload
       from jsonb_to_recordset($1::jsonb) as rows(
         organization_id text,
         space_id text,
         namespace text,
         file_id text,
         repo_id text,
         path text,
         language text,
         size_bytes integer,
         modified_at text,
         deleted boolean,
         deleted_at text,
         deleted_by text,
         updated_by text,
         search_text text,
         payload jsonb
       )
       on conflict (organization_id, space_id, namespace, file_id)
       do update set repo_id = excluded.repo_id,
                     path = excluded.path,
                     language = excluded.language,
                     size_bytes = excluded.size_bytes,
                     modified_at = excluded.modified_at,
                     deleted = excluded.deleted,
                     deleted_at = excluded.deleted_at,
                     deleted_by = excluded.deleted_by,
                     updated_by = excluded.updated_by,
                     search_text = excluded.search_text,
                     payload = excluded.payload`,
        [batch.json]
      );
    }
  }
}

export async function upsertPostgresCodeCommit(
  client: pg.PoolClient,
  operation: CodeCommitUpsertOperation
): Promise<void> {
  const tenant = await setPostgresTenantContext(client, operation);
  const commit = operation.commit;
  const payload = { ...commit, repoId: operation.repoId };
  await client.query(
    `insert into platform_code_commits
      (organization_id, space_id, namespace, commit_id, repo_id, commit_hash, committed_at, author_name, message, payload)
     values ($1, $2, $3, $4, $5, $6, $7::timestamptz, $8, $9, $10::jsonb)
     on conflict (organization_id, space_id, namespace, commit_id)
     do update set repo_id = excluded.repo_id,
                   commit_hash = excluded.commit_hash,
                   committed_at = excluded.committed_at,
                   author_name = excluded.author_name,
                   message = excluded.message,
                   payload = excluded.payload`,
    [
      tenant.organizationId,
      tenant.spaceId,
      operation.namespace,
      `${operation.repoId}:${commit.hash}`,
      operation.repoId,
      commit.hash,
      commit.committedAt,
      commit.authorName,
      commit.message,
      serializedPostgresJsonbValue(payload, { valueLabel: "Code commit" }).json
    ]
  );
}

export async function upsertPostgresCodeCommits(
  client: pg.PoolClient,
  operations: CodeCommitUpsertOperation[]
): Promise<void> {
  for (const group of codeOperationTenantGroups(operations)) {
    await setPostgresTenantContext(client, group[0]);
    for (const batch of serializedPostgresJsonbBatches(group, (operation) => {
    const tenant = platformTenantScope(operation);
    const commit = operation.commit;
    const payload = { ...commit, repoId: operation.repoId };
    return {
      organization_id: tenant.organizationId,
      space_id: tenant.spaceId,
      namespace: operation.namespace,
      commit_id: `${operation.repoId}:${commit.hash}`,
      repo_id: operation.repoId,
      commit_hash: commit.hash,
      committed_at: commit.committedAt,
      author_name: commit.authorName,
      message: commit.message,
      payload
    };
    }, { rowLabel: (row) => row.commit_id })) {
      await client.query(
      `insert into platform_code_commits
        (organization_id, space_id, namespace, commit_id, repo_id, commit_hash, committed_at, author_name, message, payload)
       select rows.organization_id, rows.space_id, rows.namespace, rows.commit_id, rows.repo_id,
              rows.commit_hash, rows.committed_at::timestamptz, rows.author_name, rows.message, rows.payload
       from jsonb_to_recordset($1::jsonb) as rows(
         organization_id text,
         space_id text,
         namespace text,
         commit_id text,
         repo_id text,
         commit_hash text,
         committed_at text,
         author_name text,
         message text,
         payload jsonb
       )
       on conflict (organization_id, space_id, namespace, commit_id)
       do update set repo_id = excluded.repo_id,
                     commit_hash = excluded.commit_hash,
                     committed_at = excluded.committed_at,
                     author_name = excluded.author_name,
                     message = excluded.message,
                     payload = excluded.payload`,
        [batch.json]
      );
    }
  }
}

function codeFileId(repoId: string, path: string): string {
  return `${repoId}:${Buffer.from(path, "utf8").toString("base64url")}`;
}

function codeFileSearchText(file: PostgresCodeFileRecord): string {
  return [
    file.path,
    file.language,
    file.content
  ].join(" ").toLowerCase();
}

function escapePostgresLikePattern(value: string): string {
  return value.replace(/[\\%_]/g, (match) => `\\${match}`);
}

type CodeFileMetadataRow = pg.QueryResultRow & {
  repo_id: string;
  path: string;
  language: string;
  size_bytes: number | string;
  modified_at: Date | string;
  deleted: boolean;
  deleted_at: Date | string | null;
  deleted_by: string | null;
  updated_by: string | null;
};

function mapCodeFileMetadataRow(row: CodeFileMetadataRow): PostgresCodeFileMetadata {
  return {
    repoId: row.repo_id,
    path: row.path,
    language: row.language,
    size: Number(row.size_bytes),
    modifiedAt: new Date(row.modified_at).toISOString(),
    ...(row.deleted ? { deleted: row.deleted } : {}),
    ...(row.deleted_at ? { deletedAt: new Date(row.deleted_at).toISOString() } : {}),
    ...(row.deleted_by ? { deletedBy: row.deleted_by } : {}),
    ...(row.updated_by ? { updatedBy: row.updated_by } : {})
  };
}

function codeOperationTenantGroups<T extends PlatformTenantScope>(operations: T[]): T[][] {
  const groups = new Map<string, T[]>();
  for (const operation of operations) {
    const tenant = platformTenantScope(operation);
    const key = `${tenant.organizationId}\u0000${tenant.spaceId}`;
    const group = groups.get(key) ?? [];
    group.push(operation);
    groups.set(key, group);
  }
  return [...groups.values()];
}

export class PostgresPlatformCodePersistence implements PlatformCodePersistence {
  constructor(
    private readonly pool: pg.Pool,
    private readonly ready: () => Promise<void>
  ) {}

  async getBuild(namespace: string, buildId: string, tenantScope: PlatformTenantScope = {}): Promise<FoundryCodeBuildRecord | null> {
    await this.ready();
    const tenant = platformTenantScope(tenantScope);
    const result = await queryPostgresTenant(this.pool, tenant,
      `select body from platform_execution_records
       where organization_id = $1 and space_id = $2 and namespace = $3 and execution_id = $4 and kind_id = $5`,
      [tenant.organizationId, tenant.spaceId, namespace, codeBuildExecutionId(buildId), CODE_BUILD_EXECUTION_KIND]);
    return (result.rows[0]?.body as FoundryCodeBuildRecord | undefined) ?? null;
  }

  async listBuilds(namespace: string, limit = 100, filters: PlatformCodeBuildListFilters = {}): Promise<FoundryCodeBuildRecord[]> {
    await this.ready();
    const tenant = platformTenantScope(filters);
    const values: Array<string | number> = [tenant.organizationId, tenant.spaceId, namespace];
    const clauses = ["organization_id = $1", "space_id = $2", "namespace = $3", `kind_id = '${CODE_BUILD_EXECUTION_KIND}'`];
    if (filters.repoId) {
      values.push(filters.repoId);
      clauses.push(`correlation_id = $${values.length}`);
    }
    if (filters.branch) {
      values.push(filters.branch);
      clauses.push(`body ->> 'branch' = $${values.length}`);
    }
    values.push(boundedLimit(limit, 20, 500));
    const result = await queryPostgresTenant(
      this.pool,
      tenant,
      `select body
       from platform_execution_records
       where ${clauses.join(" and ")}
       order by started_at desc, execution_id desc
       limit $${values.length}`,
      values
    );
    return result.rows.map((row) => row.body as FoundryCodeBuildRecord);
  }

  async getProposal(namespace: string, proposalId: string, tenantScope: PlatformTenantScope = {}): Promise<FoundryCodeProposalRecord | null> {
    await this.ready();
    return this.getPayload<FoundryCodeProposalRecord>("platform_code_proposals", "proposal_id", namespace, proposalId, tenantScope);
  }

  async listProposals(
    namespace: string,
    limit = 100,
    filters: PlatformCodeProposalListFilters = {}
  ): Promise<FoundryCodeProposalRecord[]> {
    await this.ready();
    const tenant = platformTenantScope(filters);
    const clauses = ["organization_id = $1", "space_id = $2", "namespace = $3"];
    const values: Array<string | number | readonly string[]> = [tenant.organizationId, tenant.spaceId, namespace];
    if (filters.repoIds) {
      if (!filters.repoIds.length) return [];
      values.push([...new Set(filters.repoIds)]);
      clauses.push(`repo_id = any($${values.length}::text[])`);
    }
    if (filters.statuses) {
      if (!filters.statuses.length) return [];
      values.push([...new Set(filters.statuses)]);
      clauses.push(`status = any($${values.length}::text[])`);
    }
    values.push(boundedLimit(limit, 20, 500));
    const result = await queryPostgresTenant(
      this.pool,
      tenant,
      `select payload
       from platform_code_proposals
       where ${clauses.join(" and ")}
       order by created_at desc, proposal_id desc
       limit $${values.length}`,
      values
    );
    return result.rows.map((row) => row.payload as FoundryCodeProposalRecord);
  }

  async getRepository(namespace: string, repoId: string, tenantScope: PlatformTenantScope = {}): Promise<CodeRepository | null> {
    await this.ready();
    return this.getPayload<CodeRepository>("platform_code_repositories", "repo_id", namespace, repoId, tenantScope);
  }

  async listRepositories(namespace: string, limit = 500, filters: PlatformCodePersistenceFilters = {}): Promise<CodeRepository[]> {
    await this.ready();
    const tenant = platformTenantScope(filters);
    const clauses = [
      "organization_id = $1",
      "space_id = $2",
      "namespace = $3"
    ];
    const values: Array<string | number> = [tenant.organizationId, tenant.spaceId, namespace];
    if (filters.projectId) {
      values.push(filters.projectId);
      clauses.push(`project_id = $${values.length}`);
    }
    if (!filters.includeArchived) {
      clauses.push(`status <> 'archived'`);
    }
    if (filters.cursor) {
      values.push(filters.cursor.name, filters.cursor.repoId);
      const nameParam = values.length - 1;
      const repoIdParam = values.length;
      clauses.push(`(name > $${nameParam} or (name = $${nameParam} and repo_id > $${repoIdParam}))`);
    }
    values.push(boundedLimit(limit, 20, 500));
    const result = await queryPostgresTenant(
      this.pool,
      tenant,
      `select payload
       from platform_code_repositories
       where ${clauses.join(" and ")}
       order by name asc, repo_id asc
       limit $${values.length}`,
      values
    );
    return result.rows.map((row) => row.payload as CodeRepository);
  }

  async getFile(namespace: string, repoId: string, path: string, tenantScope: PlatformTenantScope = {}): Promise<PostgresCodeFileRecord | null> {
    await this.ready();
    const tenant = platformTenantScope(tenantScope);
    const result = await queryPostgresTenant(
      this.pool,
      tenant,
      `select payload
       from platform_code_files
       where organization_id = $1 and space_id = $2 and namespace = $3 and repo_id = $4 and path = $5
       limit 1`,
      [tenant.organizationId, tenant.spaceId, namespace, repoId, path]
    );
    return (result.rows[0]?.payload as PostgresCodeFileRecord | undefined) ?? null;
  }

  async listFiles(namespace: string, repoId: string, tenantScope: PlatformTenantScope = {}): Promise<PostgresCodeFileRecord[]> {
    await this.ready();
    const tenant = platformTenantScope(tenantScope);
    const result = await queryPostgresTenant(
      this.pool,
      tenant,
      `select payload
       from platform_code_files
       where organization_id = $1 and space_id = $2 and namespace = $3 and repo_id = $4
       order by path asc`,
      [tenant.organizationId, tenant.spaceId, namespace, repoId]
    );
    return result.rows.map((row) => row.payload as PostgresCodeFileRecord);
  }

  async listFileMetadata(
    namespace: string,
    repoId: string,
    options: PlatformCodeFileListOptions = {}
  ): Promise<PostgresCodeFileMetadata[]> {
    await this.ready();
    const tenant = platformTenantScope(options);
    const params: unknown[] = [tenant.organizationId, tenant.spaceId, namespace, repoId];
    const where = [
      "organization_id = $1",
      "space_id = $2",
      "namespace = $3",
      "repo_id = $4"
    ];
    if (!options.includeDeleted) where.push("deleted = false");
    if (options.pathPrefix) {
      params.push(`${escapePostgresLikePattern(options.pathPrefix)}%`);
      where.push(`path like $${params.length} escape '\\'`);
    }
    const extensions = normalizedCodeFileExtensions(options.extensions);
    if (extensions.length) {
      const extensionPredicates = extensions.map((extension) => {
        params.push(`%${escapePostgresLikePattern(extension)}`);
        return `lower(path) like $${params.length} escape '\\'`;
      });
      where.push(`(${extensionPredicates.join(" or ")})`);
    }
    params.push(boundedLimit(
      options.limit ?? CODE_FILE_METADATA_PAGE_LIMIT,
      CODE_FILE_METADATA_PAGE_LIMIT,
      CODE_FILE_METADATA_PAGE_LIMIT
    ));
    const result = await queryPostgresTenant<CodeFileMetadataRow>(
      this.pool,
      tenant,
      `select repo_id, path, language, size_bytes, modified_at, deleted, deleted_at, deleted_by, updated_by
       from platform_code_files
       where ${where.join(" and ")}
       order by path asc
       limit $${params.length}`,
      params
    );
    return result.rows.map(mapCodeFileMetadataRow);
  }

  async searchFileMetadata(
    namespace: string,
    repoId: string,
    query: string,
    limit = 50,
    tenantScope: PlatformTenantScope = {}
  ): Promise<PostgresCodeFileMetadata[]> {
    await this.ready();
    const tenant = platformTenantScope(tenantScope);
    const normalizedQuery = query.trim().toLowerCase();
    const bounded = boundedLimit(limit, 1, 200);
    if (!normalizedQuery) {
      return this.listFileMetadata(namespace, repoId, { ...tenant, limit: bounded });
    }
    const pattern = `%${escapePostgresLikePattern(normalizedQuery)}%`;
    const result = await queryPostgresTenant<CodeFileMetadataRow>(
      this.pool,
      tenant,
      `with matched_files as materialized (
         select organization_id, space_id, namespace, repo_id, path, language, size_bytes,
                modified_at, deleted, deleted_at, deleted_by, updated_by
         from platform_code_files
         where organization_id = $1
           and space_id = $2
           and namespace = $3
           and repo_id = $4
           and deleted = false
           and search_text <> ''
           and search_text like $5 escape '\\'
       )
       select repo_id, path, language, size_bytes, modified_at, deleted, deleted_at, deleted_by, updated_by
       from matched_files
       where organization_id = $1
         and space_id = $2
         and namespace = $3
         and repo_id = $4
         and deleted = false
       order by path asc
       limit $6`,
      [tenant.organizationId, tenant.spaceId, namespace, repoId, pattern, bounded]
    );
    return result.rows.map(mapCodeFileMetadataRow);
  }

  async listBranches(namespace: string, repoId: string, tenantScope: PlatformTenantScope = {}): Promise<PostgresCodeBranchRecord[]> {
    await this.ready();
    const tenant = platformTenantScope(tenantScope);
    const result = await queryPostgresTenant(
      this.pool,
      tenant,
      `select payload
       from platform_code_branches
       where organization_id = $1 and space_id = $2 and namespace = $3 and repo_id = $4
       order by branch_name asc`,
      [tenant.organizationId, tenant.spaceId, namespace, repoId]
    );
    return result.rows.map((row) => row.payload as PostgresCodeBranchRecord);
  }

  async listCommits(namespace: string, repoId: string, limit = 20, tenantScope: PlatformTenantScope = {}): Promise<Array<CodeCommit & { repoId: string }>> {
    await this.ready();
    const tenant = platformTenantScope(tenantScope);
    const result = await queryPostgresTenant(
      this.pool,
      tenant,
      `select payload
       from platform_code_commits
       where organization_id = $1 and space_id = $2 and namespace = $3 and repo_id = $4
       order by committed_at desc, commit_hash desc
       limit $5`,
      [tenant.organizationId, tenant.spaceId, namespace, repoId, boundedLimit(limit, 1, 100)]
    );
    return result.rows.map((row) => row.payload as CodeCommit & { repoId: string });
  }

  async findArchivedCommit(namespace: string, repoId: string, branchStoragePrefix: string, commitHash: string, tenantScope: PlatformTenantScope = {}): Promise<CodeCommit | null> {
    await this.ready();
    const tenant = platformTenantScope(tenantScope);
    const result = await queryPostgresTenant(
      this.pool,
      tenant,
      `select payload
       from platform_code_commits
       where organization_id = $1 and space_id = $2 and namespace = $3
         and (repo_id = $4 or starts_with(repo_id, $5)) and commit_hash = $6
         and nullif(payload->>'snapshotRepoId', '') is not null
       order by repo_id
       limit 1`,
      [tenant.organizationId, tenant.spaceId, namespace, repoId, branchStoragePrefix, commitHash]
    );
    return (result.rows[0]?.payload as CodeCommit | undefined) ?? null;
  }

  private async getPayload<T>(
    table: string,
    idColumn: string,
    namespace: string,
    id: string,
    tenantScope: PlatformTenantScope
  ): Promise<T | null> {
    const tenant = platformTenantScope(tenantScope);
    const result = await queryPostgresTenant(
      this.pool,
      tenant,
      `select payload
       from ${table}
       where organization_id = $1 and space_id = $2 and namespace = $3 and ${idColumn} = $4
       limit 1`,
      [tenant.organizationId, tenant.spaceId, namespace, id]
    );
    return (result.rows[0]?.payload as T | undefined) ?? null;
  }

  private async listPayloads<T>(
    table: string,
    namespace: string,
    orderBy: string,
    limit: number,
    tenantScope: PlatformTenantScope
  ): Promise<T[]> {
    const tenant = platformTenantScope(tenantScope);
    const result = await queryPostgresTenant(
      this.pool,
      tenant,
      `select payload
       from ${table}
       where organization_id = $1 and space_id = $2 and namespace = $3
       order by ${orderBy}
       limit $4`,
      [tenant.organizationId, tenant.spaceId, namespace, limit]
    );
    return result.rows.map((row) => row.payload as T);
  }
}

function normalizedCodeFileExtensions(values: readonly string[] | undefined): string[] {
  return Array.from(new Set((values ?? [])
    .map((value) => value.trim().toLowerCase())
    .filter((value) => /^\.[a-z0-9]+$/.test(value))
  ));
}
