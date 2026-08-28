import pg from "pg";
import type {
  PlatformMemoryEntry,
  PlatformMemoryProposalRecord,
  PlatformMemorySkillRecord
} from "#shared/memory";
import type {
  PlatformMemoryEntryUpsertOperation,
  PlatformMemoryLongTurnIngestJobPage,
  PlatformMemoryLongTurnIngestJobPageOptions,
  PlatformMemoryLongTurnIngestJobQueuePointerPage,
  PlatformMemoryLongTurnIngestJobQueuePointerPageOptions,
  PlatformMemoryLongTurnIngestJobQueuePointer,
  PlatformMemoryLongTurnIngestJobRecord,
  PlatformMemoryPersistence,
  PlatformMemoryProposalPage,
  PlatformMemoryProposalPageOptions,
  PlatformMemoryProposalUpsertOperation,
  PlatformMemorySettingsRecord,
  PlatformMemorySettingsUpsertOperation,
  PlatformMemorySkillPage,
  PlatformMemorySkillPageOptions,
  PlatformMemorySkillUpsertOperation
} from "../../../../memory/memory_persistence.js";
import type {
  PlatformPersistenceEvent,
  PlatformPersistenceRecordWriteExpectation
} from "../../platform_persistence_primitives.js";
import type { PlatformTenantScope } from "../../../../platform/tenancy/platform_tenant_scope.js";
import {
  platformTenantScope
} from "../../../../platform/tenancy/platform_tenant_scope.js";
import { PlatformPersistenceConflictError } from "../../platform_persistence_helpers.js";
import { boundedLimit, writeBatchTransactionGuardStatements } from "../platform_persistence_postgres_model.js";
import {
  serializedPostgresJsonbBatches,
  serializedPostgresJsonbValue
} from "../platform_persistence_postgres_jsonb_batches.js";
import { appendPostgresEvent } from "../platform_persistence_postgres_append.js";
import {
  queryPostgresTenant,
  releasePostgresTenantClient,
  setPostgresTenantContext
} from "../platform_persistence_postgres_tenant.js";
import {
  PostgresPlatformResourceKernelPersistence,
  registerPostgresPlatformResourceKind,
  upsertPostgresPlatformResource
} from "./platform_persistence_postgres_resource_kernel.js";

export const MEMORY_SETTINGS_RESOURCE_KIND = "platform.memory.settings";
export const MEMORY_SETTINGS_RESOURCE_ID = "memory/settings";

export async function upsertPostgresMemoryEntry(
  client: pg.PoolClient,
  operation: PlatformMemoryEntryUpsertOperation
): Promise<void> {
  const tenant = await setPostgresTenantContext(client, operation);
  const entry = operation.entry;
  await client.query(
    `insert into platform_memory_entries
      (organization_id, space_id, namespace, memory_id, scope, title, status, confidence, payload, created_at, updated_at)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb, $10::timestamptz, $11::timestamptz)
     on conflict (organization_id, space_id, namespace, memory_id)
     do update set scope = excluded.scope,
                   title = excluded.title,
                   status = excluded.status,
                   confidence = excluded.confidence,
                   payload = excluded.payload,
                   created_at = excluded.created_at,
                   updated_at = excluded.updated_at`,
    [
      tenant.organizationId,
      tenant.spaceId,
      operation.namespace,
      entry.memoryId,
      entry.scope,
      entry.title,
      entry.status,
      entry.confidence,
      serializedPostgresJsonbValue(entry, { valueLabel: "Memory entry" }).json,
      entry.createdAt,
      entry.updatedAt
    ]
  );
}

export async function upsertPostgresMemoryEntries(
  client: pg.PoolClient,
  operations: PlatformMemoryEntryUpsertOperation[]
): Promise<void> {
  for (const group of memoryOperationTenantGroups(operations)) {
    await setPostgresTenantContext(client, group[0]);
    for (const batch of serializedPostgresJsonbBatches(group, (operation) => {
    const tenant = platformTenantScope(operation);
    const entry = operation.entry;
    return {
      organization_id: tenant.organizationId,
      space_id: tenant.spaceId,
      namespace: operation.namespace,
      memory_id: entry.memoryId,
      scope: entry.scope,
      title: entry.title,
      status: entry.status,
      confidence: entry.confidence,
      payload: entry,
      created_at: entry.createdAt,
      updated_at: entry.updatedAt
    };
    }, { rowLabel: (row) => row.memory_id })) {
      await client.query(
      `insert into platform_memory_entries
        (organization_id, space_id, namespace, memory_id, scope, title, status, confidence, payload, created_at, updated_at)
       select rows.organization_id, rows.space_id, rows.namespace, rows.memory_id, rows.scope, rows.title,
              rows.status, rows.confidence, rows.payload, rows.created_at::timestamptz, rows.updated_at::timestamptz
       from jsonb_to_recordset($1::jsonb) as rows(
         organization_id text,
         space_id text,
         namespace text,
         memory_id text,
         scope text,
         title text,
         status text,
         confidence text,
         payload jsonb,
         created_at text,
         updated_at text
       )
       on conflict (organization_id, space_id, namespace, memory_id)
       do update set scope = excluded.scope,
                     title = excluded.title,
                     status = excluded.status,
                     confidence = excluded.confidence,
                     payload = excluded.payload,
                     created_at = excluded.created_at,
                     updated_at = excluded.updated_at`,
        [batch.json]
      );
    }
  }
}

export async function upsertPostgresMemoryProposal(
  client: pg.PoolClient,
  operation: PlatformMemoryProposalUpsertOperation
): Promise<void> {
  const tenant = await setPostgresTenantContext(client, operation);
  const proposal = operation.proposal;
  await client.query(
    `insert into platform_memory_proposals
      (organization_id, space_id, namespace, proposal_id, status, scope, title, payload, created_at, updated_at)
     values ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9::timestamptz, $10::timestamptz)
     on conflict (organization_id, space_id, namespace, proposal_id)
     do update set status = excluded.status,
                   scope = excluded.scope,
                   title = excluded.title,
                   payload = excluded.payload,
                   created_at = excluded.created_at,
                   updated_at = excluded.updated_at`,
    [
      tenant.organizationId,
      tenant.spaceId,
      operation.namespace,
      proposal.proposalId,
      proposal.status,
      proposal.proposedEntry.scope,
      proposal.proposedEntry.title,
      serializedPostgresJsonbValue(proposal, { valueLabel: "Memory proposal" }).json,
      proposal.createdAt,
      proposal.updatedAt
    ]
  );
}

export async function upsertPostgresMemoryProposals(
  client: pg.PoolClient,
  operations: PlatformMemoryProposalUpsertOperation[]
): Promise<void> {
  for (const group of memoryOperationTenantGroups(operations)) {
    await setPostgresTenantContext(client, group[0]);
    for (const batch of serializedPostgresJsonbBatches(group, (operation) => {
    const tenant = platformTenantScope(operation);
    const proposal = operation.proposal;
    return {
      organization_id: tenant.organizationId,
      space_id: tenant.spaceId,
      namespace: operation.namespace,
      proposal_id: proposal.proposalId,
      status: proposal.status,
      scope: proposal.proposedEntry.scope,
      title: proposal.proposedEntry.title,
      payload: proposal,
      created_at: proposal.createdAt,
      updated_at: proposal.updatedAt
    };
    }, { rowLabel: (row) => row.proposal_id })) {
      await client.query(
      `insert into platform_memory_proposals
        (organization_id, space_id, namespace, proposal_id, status, scope, title, payload, created_at, updated_at)
       select rows.organization_id, rows.space_id, rows.namespace, rows.proposal_id, rows.status, rows.scope,
              rows.title, rows.payload, rows.created_at::timestamptz, rows.updated_at::timestamptz
       from jsonb_to_recordset($1::jsonb) as rows(
         organization_id text,
         space_id text,
         namespace text,
         proposal_id text,
         status text,
         scope text,
         title text,
         payload jsonb,
         created_at text,
         updated_at text
       )
       on conflict (organization_id, space_id, namespace, proposal_id)
       do update set status = excluded.status,
                     scope = excluded.scope,
                     title = excluded.title,
                     payload = excluded.payload,
                     created_at = excluded.created_at,
                     updated_at = excluded.updated_at`,
        [batch.json]
      );
    }
  }
}

export async function upsertPostgresMemorySkill(
  client: pg.PoolClient,
  operation: PlatformMemorySkillUpsertOperation
): Promise<void> {
  const tenant = await setPostgresTenantContext(client, operation);
  const skill = operation.skill;
  await client.query(
    `insert into platform_memory_skills
      (organization_id, space_id, namespace, name, title, bytes, payload, updated_at)
     values ($1, $2, $3, $4, $5, $6, $7::jsonb, $8::timestamptz)
     on conflict (organization_id, space_id, namespace, name)
     do update set title = excluded.title,
                   bytes = excluded.bytes,
                   payload = excluded.payload,
                   updated_at = excluded.updated_at`,
    [
      tenant.organizationId,
      tenant.spaceId,
      operation.namespace,
      skill.name,
      skill.title,
      skill.bytes,
      serializedPostgresJsonbValue(skill, { valueLabel: "Memory skill" }).json,
      skill.updatedAt
    ]
  );
}

export async function upsertPostgresMemorySettings(
  client: pg.PoolClient,
  operation: PlatformMemorySettingsUpsertOperation
): Promise<void> {
  const settings = operation.settings;
  const tenant = platformTenantScope(operation);
  await registerPostgresPlatformResourceKind(client, {
    namespace: operation.namespace,
    ...tenant,
    kindId: MEMORY_SETTINGS_RESOURCE_KIND,
    displayName: "Memory settings",
    description: "Governed long-turn memory capacity and frozen-snapshot limits.",
    scope: "platform",
    lifecycle: "versioned",
    currentSchemaVersion: 1,
    jsonSchema: {
      type: "object",
      required: ["version", "updatedAt", "frozenSnapshotCharLimit", "maxEntries"],
      additionalProperties: false
    },
    metadata: { owner: "memory" },
    updatedAt: settings.updatedAt
  });
  await upsertPostgresPlatformResource(client, {
    namespace: operation.namespace,
    ...tenant,
    resourceId: MEMORY_SETTINGS_RESOURCE_ID,
    kindId: MEMORY_SETTINGS_RESOURCE_KIND,
    name: "Memory settings",
    status: "active",
    schemaVersion: 1,
    body: settings,
    metadata: {
      storeVersion: settings.version,
      frozenSnapshotCharLimit: settings.frozenSnapshotCharLimit,
      maxEntries: settings.maxEntries
    },
    changedAt: settings.updatedAt
  });
}

export async function upsertPostgresMemorySkills(
  client: pg.PoolClient,
  operations: PlatformMemorySkillUpsertOperation[]
): Promise<void> {
  for (const group of memoryOperationTenantGroups(operations)) {
    await setPostgresTenantContext(client, group[0]);
    for (const batch of serializedPostgresJsonbBatches(group, (operation) => {
    const tenant = platformTenantScope(operation);
    const skill = operation.skill;
    return {
      organization_id: tenant.organizationId,
      space_id: tenant.spaceId,
      namespace: operation.namespace,
      name: skill.name,
      title: skill.title,
      bytes: skill.bytes,
      payload: skill,
      updated_at: skill.updatedAt
    };
    }, { rowLabel: (row) => row.name })) {
      await client.query(
      `insert into platform_memory_skills
        (organization_id, space_id, namespace, name, title, bytes, payload, updated_at)
       select rows.organization_id, rows.space_id, rows.namespace, rows.name, rows.title, rows.bytes,
              rows.payload, rows.updated_at::timestamptz
       from jsonb_to_recordset($1::jsonb) as rows(
         organization_id text,
         space_id text,
         namespace text,
         name text,
         title text,
         bytes integer,
         payload jsonb,
         updated_at text
       )
       on conflict (organization_id, space_id, namespace, name)
       do update set title = excluded.title,
                     bytes = excluded.bytes,
                     payload = excluded.payload,
                     updated_at = excluded.updated_at`,
        [batch.json]
      );
    }
  }
}

function memoryOperationTenantGroups<T extends PlatformTenantScope>(operations: T[]): T[][] {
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

export class PostgresPlatformMemoryPersistence implements PlatformMemoryPersistence {
  private readonly resources: PostgresPlatformResourceKernelPersistence;

  constructor(
    private readonly pool: pg.Pool,
    private readonly ready: () => Promise<void>
  ) {
    this.resources = new PostgresPlatformResourceKernelPersistence(pool, ready);
  }

  async getSettings(
    namespace: string,
    tenantScope: PlatformTenantScope = {}
  ): Promise<PlatformMemorySettingsRecord | null> {
    const resource = await this.resources.getResource<PlatformMemorySettingsRecord>(
      namespace,
      MEMORY_SETTINGS_RESOURCE_ID,
      tenantScope
    );
    return resource?.body ?? null;
  }

  async listEntries(
    namespace: string,
    limit = 40,
    tenantScope: PlatformTenantScope = {}
  ): Promise<PlatformMemoryEntry[]> {
    await this.ready();
    return this.listPayloads<PlatformMemoryEntry>(
      "platform_memory_entries",
      namespace,
      "updated_at desc, memory_id desc",
      boundedLimit(limit, 40, 500),
      tenantScope
    );
  }

  async getProposal(
    namespace: string,
    proposalId: string,
    tenantScope: PlatformTenantScope = {}
  ): Promise<PlatformMemoryProposalRecord | null> {
    await this.ready();
    return this.getPayload<PlatformMemoryProposalRecord>("platform_memory_proposals", "proposal_id", namespace, proposalId, tenantScope);
  }

  async listProposals(
    namespace: string,
    limit = 20,
    tenantScope: PlatformTenantScope = {}
  ): Promise<PlatformMemoryProposalRecord[]> {
    return (await this.listProposalsPage(namespace, { ...tenantScope, limit })).proposals;
  }

  async listProposalsPage(
    namespace: string,
    options: PlatformMemoryProposalPageOptions = {}
  ): Promise<PlatformMemoryProposalPage> {
    await this.ready();
    const tenant = platformTenantScope(options);
    const params: Array<string | number> = [tenant.organizationId, tenant.spaceId, namespace];
    const where = ["organization_id = $1", "space_id = $2", "namespace = $3"];
    if (options.cursor) {
      const createdAtParam = params.push(options.cursor.createdAt);
      const proposalIdParam = params.push(options.cursor.proposalId);
      where.push(`(
        created_at < $${createdAtParam}::timestamptz
        or (created_at = $${createdAtParam}::timestamptz and proposal_id < $${proposalIdParam})
      )`);
    }
    const limit = boundedLimit(options.limit ?? 500, 20, 500);
    params.push(limit + 1);
    const result = await queryPostgresTenant(
      this.pool,
      tenant,
      `select payload, created_at, proposal_id
       from platform_memory_proposals
       where ${where.join(" and ")}
       order by created_at desc, proposal_id desc
       limit $${params.length}`,
      params
    );
    const rows = result.rows.slice(0, limit);
    const last = result.rows.length > limit ? rows.at(-1) : undefined;
    return {
      proposals: rows.map((row) => row.payload as PlatformMemoryProposalRecord),
      ...(last ? { nextCursor: { createdAt: iso(last.created_at), proposalId: String(last.proposal_id) } } : {})
    };
  }

  async getSkill(
    namespace: string,
    name: string,
    tenantScope: PlatformTenantScope = {}
  ): Promise<PlatformMemorySkillRecord | null> {
    await this.ready();
    return this.getPayload<PlatformMemorySkillRecord>("platform_memory_skills", "name", namespace, name, tenantScope);
  }

  async listSkills(
    namespace: string,
    limit = 500,
    tenantScope: PlatformTenantScope = {}
  ): Promise<PlatformMemorySkillRecord[]> {
    await this.ready();
    return this.listPayloads<PlatformMemorySkillRecord>(
      "platform_memory_skills",
      namespace,
      "name asc",
      boundedLimit(limit, 500, 500),
      tenantScope
    );
  }

  async listSkillsPage(
    namespace: string,
    options: PlatformMemorySkillPageOptions = {}
  ): Promise<PlatformMemorySkillPage> {
    await this.ready();
    const tenant = platformTenantScope(options);
    const params: Array<string | number> = [tenant.organizationId, tenant.spaceId, namespace];
    const where = ["organization_id = $1", "space_id = $2", "namespace = $3"];
    if (options.cursor) {
      params.push(options.cursor.name);
      where.push(`name > $${params.length}`);
    }
    const limit = boundedLimit(options.limit ?? 500, 500, 500);
    params.push(limit + 1);
    const result = await queryPostgresTenant(
      this.pool,
      tenant,
      `select payload, name
       from platform_memory_skills
       where ${where.join(" and ")}
       order by name asc
       limit $${params.length}`,
      params
    );
    const rows = result.rows.slice(0, limit);
    const last = result.rows.length > limit ? rows.at(-1) : undefined;
    return {
      skills: rows.map((row) => row.payload as PlatformMemorySkillRecord),
      ...(last ? { nextCursor: { name: String(last.name) } } : {})
    };
  }

  async upsertLongTurnIngestJob<TJob, TPointer>(
    job: PlatformMemoryLongTurnIngestJobRecord<TJob>,
    queuePointer: PlatformMemoryLongTurnIngestJobQueuePointer<TPointer>,
    event: PlatformPersistenceEvent,
    expected?: PlatformPersistenceRecordWriteExpectation
  ): Promise<void> {
    await this.ready();
    const client = await this.pool.connect();
    let operationFailed = false;
    try {
      await client.query("begin");
      for (const statement of writeBatchTransactionGuardStatements()) await client.query(statement);
      const tenant = await setPostgresTenantContext(client, job);
      const jobScope = memoryPayloadProjectScope(job.job);
      if (expected?.updatedAt || expected?.payloadStatus) {
        const result = await client.query(
          `update platform_memory_ingest_jobs
           set status = $5,
               project_id = $6,
               resource_id = $7,
               resource_type = $8,
               payload = $9::jsonb,
               updated_at = $10::timestamptz
           where organization_id = $1
             and space_id = $2
             and namespace = $3
             and job_id = $4
             and ($11::timestamptz is null or updated_at = $11::timestamptz)
             and ($12::text is null or status = $12)`,
          [
            tenant.organizationId,
            tenant.spaceId,
            job.namespace,
            job.jobId,
            job.status,
            jobScope.projectId ?? null,
            jobScope.resourceId ?? null,
            jobScope.resourceType ?? null,
            serializedPostgresJsonbValue(job.job, { valueLabel: "Memory ingest job" }).json,
            job.updatedAt,
            expected.updatedAt ?? null,
            expected.payloadStatus ?? null
          ]
        );
        if (result.rowCount !== 1) {
          throw new PlatformPersistenceConflictError();
        }
      } else {
        await client.query(
          `insert into platform_memory_ingest_jobs
            (organization_id, space_id, namespace, job_id, status, project_id, resource_id, resource_type,
             payload, created_at, updated_at)
           values ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb, $10::timestamptz, $11::timestamptz)
           on conflict (organization_id, space_id, namespace, job_id)
           do update set status = excluded.status,
                         project_id = excluded.project_id,
                         resource_id = excluded.resource_id,
                         resource_type = excluded.resource_type,
                         payload = excluded.payload,
                         updated_at = excluded.updated_at`,
          [
            tenant.organizationId,
            tenant.spaceId,
            job.namespace,
            job.jobId,
            job.status,
            jobScope.projectId ?? null,
            jobScope.resourceId ?? null,
            jobScope.resourceType ?? null,
            serializedPostgresJsonbValue(job.job, { valueLabel: "Memory ingest job" }).json,
            job.createdAt,
            job.updatedAt
          ]
        );
      }
      const pointerTenant = platformTenantScope(queuePointer);
      const pointerScope = memoryPayloadProjectScope(queuePointer.pointer);
      await client.query(
        `insert into platform_memory_ingest_job_queue
          (organization_id, space_id, namespace, job_id, status, project_id, resource_id, resource_type,
           payload, created_at, updated_at)
         values ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb, $10::timestamptz, $11::timestamptz)
         on conflict (organization_id, space_id, namespace, job_id)
         do update set status = excluded.status,
                       project_id = excluded.project_id,
                       resource_id = excluded.resource_id,
                       resource_type = excluded.resource_type,
                       payload = excluded.payload,
                       updated_at = excluded.updated_at`,
        [
          pointerTenant.organizationId,
          pointerTenant.spaceId,
          queuePointer.namespace,
          queuePointer.jobId,
          queuePointer.status,
          pointerScope.projectId ?? null,
          pointerScope.resourceId ?? null,
          pointerScope.resourceType ?? null,
          serializedPostgresJsonbValue(queuePointer.pointer, { valueLabel: "Memory ingest queue pointer" }).json,
          queuePointer.createdAt,
          queuePointer.updatedAt
        ]
      );
      await appendPostgresEvent(client, event);
      await client.query("commit");
    } catch (error) {
      operationFailed = true;
      await client.query("rollback");
      throw error;
    } finally {
      await releasePostgresTenantClient(client, operationFailed);
    }
  }

  async getLongTurnIngestJob<TJob>(
    namespace: string,
    jobId: string,
    tenantScope: PlatformTenantScope
  ): Promise<TJob | null> {
    await this.ready();
    const tenant = platformTenantScope(tenantScope);
    const result = await queryPostgresTenant<{ payload: TJob }>(
      this.pool,
      tenant,
      `select payload
       from platform_memory_ingest_jobs
       where organization_id = $1 and space_id = $2 and namespace = $3 and job_id = $4`,
      [tenant.organizationId, tenant.spaceId, namespace, jobId]
    );
    return result.rows[0]?.payload ?? null;
  }

  async listLongTurnIngestJobs<TJob>(
    namespace: string,
    limit: number,
    tenantScope: PlatformTenantScope = {}
  ): Promise<TJob[]> {
    await this.ready();
    return this.listPayloads<TJob>(
      "platform_memory_ingest_jobs",
      namespace,
      "updated_at desc, job_id desc",
      boundedLimit(limit, 20, 500),
      tenantScope
    );
  }

  async listLongTurnIngestJobsPage<TJob>(
    namespace: string,
    options: PlatformMemoryLongTurnIngestJobPageOptions = {}
  ): Promise<PlatformMemoryLongTurnIngestJobPage<TJob>> {
    await this.ready();
    const tenant = platformTenantScope(options);
    const params: unknown[] = [tenant.organizationId, tenant.spaceId, namespace];
    const where = ["organization_id = $1", "space_id = $2", "namespace = $3"];
    if (options.cursor) {
      params.push(options.cursor.updatedAt, options.cursor.jobId);
      const updatedAtParam = params.length - 1;
      const jobIdParam = params.length;
      where.push(`(
        updated_at < $${updatedAtParam}::timestamptz
        or (updated_at = $${updatedAtParam}::timestamptz and job_id < $${jobIdParam})
      )`);
    }
    const limit = boundedLimit(options.limit ?? 500, 20, 500);
    params.push(limit + 1);
    const result = await queryPostgresTenant(
      this.pool,
      tenant,
      `select payload, updated_at, job_id
       from platform_memory_ingest_jobs
       where ${where.join(" and ")}
       order by updated_at desc, job_id desc
       limit $${params.length}`,
      params
    );
    const rows = result.rows.slice(0, limit);
    const last = result.rows.length > limit ? rows.at(-1) : undefined;
    return {
      jobs: rows.map((row) => row.payload as TJob),
      ...(last ? { nextCursor: { updatedAt: iso(last.updated_at), jobId: String(last.job_id) } } : {})
    };
  }

  async listLongTurnIngestJobQueuePointers<TPointer>(
    namespace: string,
    limit: number,
    tenantScope: PlatformTenantScope = {}
  ): Promise<TPointer[]> {
    await this.ready();
    const tenant = platformTenantScope(tenantScope);
    const result = await queryPostgresTenant<{ payload: TPointer }>(
      this.pool,
      tenant,
      `select payload
       from platform_memory_ingest_job_queue
       where organization_id = $1 and space_id = $2 and namespace = $3
       order by updated_at desc, job_id desc
       limit $4`,
      [
        tenant.organizationId,
        tenant.spaceId,
        namespace,
        boundedLimit(limit, 20, 500)
      ]
    );
    return result.rows.map((row) => row.payload as TPointer);
  }

  async listLongTurnIngestJobQueuePointersPage<TPointer>(
    namespace: string,
    options: PlatformMemoryLongTurnIngestJobQueuePointerPageOptions = {}
  ): Promise<PlatformMemoryLongTurnIngestJobQueuePointerPage<TPointer>> {
    await this.ready();
    const tenant = platformTenantScope(options);
    const params: unknown[] = [tenant.organizationId, tenant.spaceId, namespace];
    const where = ["organization_id = $1", "space_id = $2", "namespace = $3"];
    if (options.cursor) {
      params.push(options.cursor.updatedAt, options.cursor.jobId);
      const updatedAtParam = params.length - 1;
      const jobIdParam = params.length;
      where.push(`(
        updated_at < $${updatedAtParam}::timestamptz
        or (updated_at = $${updatedAtParam}::timestamptz and job_id < $${jobIdParam})
      )`);
    }
    const limit = boundedLimit(options.limit ?? 500, 20, 500);
    params.push(limit + 1);
    const result = await queryPostgresTenant(
      this.pool,
      tenant,
      `select payload, updated_at, job_id
       from platform_memory_ingest_job_queue
       where ${where.join(" and ")}
       order by updated_at desc, job_id desc
       limit $${params.length}`,
      params
    );
    const rows = result.rows.slice(0, limit);
    const last = result.rows.length > limit ? rows.at(-1) : undefined;
    return {
      pointers: rows.map((row) => row.payload as TPointer),
      ...(last ? { nextCursor: { updatedAt: iso(last.updated_at), jobId: String(last.job_id) } } : {})
    };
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
       where organization_id = $1 and space_id = $2 and namespace = $3 and ${idColumn} = $4`,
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

function memoryPayloadProjectScope(payload: unknown): {
  projectId?: string;
  resourceId?: string;
  resourceType?: string;
} {
  if (!payload || typeof payload !== "object") {
    return {};
  }
  const record = payload as Record<string, unknown>;
  return {
    projectId: typeof record.projectId === "string" ? record.projectId : undefined,
    resourceId: typeof record.resourceId === "string" ? record.resourceId : undefined,
    resourceType: typeof record.resourceType === "string" ? record.resourceType : undefined
  };
}

function iso(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}
