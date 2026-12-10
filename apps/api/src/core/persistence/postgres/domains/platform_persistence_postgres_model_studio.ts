import pg from "pg";
import type {
  ModelStudioModelRecord,
  ModelStudioTrainingJobRecord
} from "#shared";
import type {
  ModelStudioModelUpsertOperation,
  ModelStudioTrainingJobUpsertOperation,
  PlatformModelStudioModelPage,
  PlatformModelStudioPageOptions,
  PlatformModelStudioPersistence,
  PlatformModelStudioPersistenceFilters,
  PlatformModelStudioTrainingJobPage
} from "../../../../platform/models/platform_model_studio_persistence.js";
import type { PlatformTenantScope } from "../../../../platform/tenancy/platform_tenant_scope.js";
import { platformTenantScope } from "../../../../platform/tenancy/platform_tenant_scope.js";
import { boundedLimit, iso, preciseCursorTimestampSql } from "../platform_persistence_postgres_model.js";
import {
  serializedPostgresJsonbBatches,
  serializedPostgresJsonbValue
} from "../platform_persistence_postgres_jsonb_batches.js";
import {
  queryPostgresTenant,
  setPostgresTenantContext
} from "../platform_persistence_postgres_tenant.js";
import {
  MODEL_TRAINING_EXECUTION_KIND,
  MODEL_TRAINING_EXECUTION_PREFIX,
  modelTrainingExecutionId,
  upsertPostgresModelTrainingExecution,
  upsertPostgresModelTrainingExecutions
} from "./platform_persistence_postgres_model_studio_executions.js";

export async function upsertPostgresModelStudioModel(
  client: pg.PoolClient,
  operation: ModelStudioModelUpsertOperation
): Promise<void> {
  const tenant = await setPostgresTenantContext(client, operation);
  const model = operation.model;
  await client.query(
    `insert into platform_model_studio_models
      (organization_id, space_id, namespace, model_id, project_id, resource_id, resource_type,
       name, status, task_type, latest_version_id, updated_at, payload)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12::timestamptz, $13::jsonb)
     on conflict (organization_id, space_id, namespace, model_id)
     do update set project_id = excluded.project_id,
                   resource_id = excluded.resource_id,
                   resource_type = excluded.resource_type,
                   name = excluded.name,
                   status = excluded.status,
                   task_type = excluded.task_type,
                   latest_version_id = excluded.latest_version_id,
                   updated_at = excluded.updated_at,
                   payload = excluded.payload`,
    [
      tenant.organizationId,
      tenant.spaceId,
      operation.namespace,
      model.modelId,
      model.projectBinding?.projectId ?? null,
      model.projectBinding?.resourceId ?? null,
      model.projectBinding?.resourceType ?? null,
      model.name,
      model.status,
      model.taskType,
      model.latestVersionId ?? null,
      model.updatedAt,
      serializedPostgresJsonbValue(model, { valueLabel: "Model Studio model" }).json
    ]
  );
}

export async function upsertPostgresModelStudioModels(
  client: pg.PoolClient,
  operations: ModelStudioModelUpsertOperation[]
): Promise<void> {
  for (const group of modelStudioOperationTenantGroups(operations)) {
    await setPostgresTenantContext(client, group[0]);
    for (const batch of serializedPostgresJsonbBatches(group, (operation) => {
    const tenant = platformTenantScope(operation);
    const model = operation.model;
    return {
      organization_id: tenant.organizationId,
      space_id: tenant.spaceId,
      namespace: operation.namespace,
      model_id: model.modelId,
      project_id: model.projectBinding?.projectId ?? null,
      resource_id: model.projectBinding?.resourceId ?? null,
      resource_type: model.projectBinding?.resourceType ?? null,
      name: model.name,
      status: model.status,
      task_type: model.taskType,
      latest_version_id: model.latestVersionId ?? null,
      updated_at: model.updatedAt,
      payload: model
    };
    }, { rowLabel: (row) => row.model_id })) {
      await client.query(
      `insert into platform_model_studio_models
        (organization_id, space_id, namespace, model_id, project_id, resource_id, resource_type,
         name, status, task_type, latest_version_id, updated_at, payload)
       select rows.organization_id, rows.space_id, rows.namespace, rows.model_id, rows.project_id,
              rows.resource_id, rows.resource_type, rows.name, rows.status, rows.task_type,
              rows.latest_version_id, rows.updated_at::timestamptz, rows.payload
       from jsonb_to_recordset($1::jsonb) as rows(
         organization_id text,
         space_id text,
         namespace text,
         model_id text,
         project_id text,
         resource_id text,
         resource_type text,
         name text,
         status text,
         task_type text,
         latest_version_id text,
         updated_at text,
         payload jsonb
       )
       on conflict (organization_id, space_id, namespace, model_id)
       do update set project_id = excluded.project_id,
                     resource_id = excluded.resource_id,
                     resource_type = excluded.resource_type,
                     name = excluded.name,
                     status = excluded.status,
                     task_type = excluded.task_type,
                     latest_version_id = excluded.latest_version_id,
                     updated_at = excluded.updated_at,
                     payload = excluded.payload`,
        [batch.json]
      );
    }
  }
}

export async function upsertPostgresModelStudioTrainingJob(
  client: pg.PoolClient,
  operation: ModelStudioTrainingJobUpsertOperation
): Promise<void> {
  await upsertPostgresModelTrainingExecution(client, operation);
}

export async function upsertPostgresModelStudioTrainingJobs(
  client: pg.PoolClient,
  operations: ModelStudioTrainingJobUpsertOperation[]
): Promise<void> {
  await upsertPostgresModelTrainingExecutions(client, operations);
}

function modelStudioOperationTenantGroups<T extends PlatformTenantScope>(operations: T[]): T[][] {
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

export class PostgresPlatformModelStudioPersistence implements PlatformModelStudioPersistence {
  constructor(
    private readonly pool: pg.Pool,
    private readonly ready: () => Promise<void>
  ) {}

  async getModel(
    namespace: string,
    modelId: string,
    tenantScope: PlatformTenantScope = {}
  ): Promise<ModelStudioModelRecord | null> {
    await this.ready();
    return this.getPayload<ModelStudioModelRecord>("platform_model_studio_models", "model_id", namespace, modelId, tenantScope);
  }

  async listModels(
    namespace: string,
    limit = 500,
    filters: PlatformModelStudioPersistenceFilters = {}
  ): Promise<ModelStudioModelRecord[]> {
    await this.ready();
    return this.listPayloads<ModelStudioModelRecord>(
      "platform_model_studio_models",
      namespace,
      "updated_at desc, model_id desc",
      boundedLimit(limit, 100, 500),
      filters
    );
  }

  async listModelsPage(
    namespace: string,
    options: PlatformModelStudioPageOptions = {}
  ): Promise<PlatformModelStudioModelPage> {
    const page = await this.listPayloadsPage<ModelStudioModelRecord>(
      "platform_model_studio_models",
      "model_id",
      namespace,
      options
    );
    return {
      models: page.records,
      ...(page.nextCursor ? { nextCursor: page.nextCursor } : {})
    };
  }

  async getTrainingJob(
    namespace: string,
    jobId: string,
    tenantScope: PlatformTenantScope = {}
  ): Promise<ModelStudioTrainingJobRecord | null> {
    await this.ready();
    const tenant = platformTenantScope(tenantScope);
    const result = await queryPostgresTenant(this.pool, tenant,
      `select body from platform_execution_records
       where organization_id = $1 and space_id = $2 and namespace = $3
         and execution_id = $4 and kind_id = $5`,
      [tenant.organizationId, tenant.spaceId, namespace, modelTrainingExecutionId(jobId), MODEL_TRAINING_EXECUTION_KIND]);
    return (result.rows[0]?.body as ModelStudioTrainingJobRecord | undefined) ?? null;
  }

  async listTrainingJobs(
    namespace: string,
    limit = 500,
    filters: PlatformModelStudioPersistenceFilters = {}
  ): Promise<ModelStudioTrainingJobRecord[]> {
    await this.ready();
    const tenant = platformTenantScope(filters);
    const clauses = ["organization_id = $1", "space_id = $2", "namespace = $3", `kind_id = '${MODEL_TRAINING_EXECUTION_KIND}'`];
    const values: Array<string | number> = [tenant.organizationId, tenant.spaceId, namespace];
    if (filters.projectId) { values.push(filters.projectId); clauses.push(`project_id = $${values.length}`); }
    if (filters.resourceId) { values.push(filters.resourceId); clauses.push(`resource_id = $${values.length}`); }
    if (filters.resourceType) {
      values.push(serializedPostgresJsonbValue(
        { resourceType: filters.resourceType },
        { valueLabel: "Model Studio resource filter" }
      ).json);
      clauses.push(`metadata @> $${values.length}::jsonb`);
    }
    values.push(boundedLimit(limit, 100, 500));
    const result = await queryPostgresTenant(this.pool, tenant,
      `select body from platform_execution_records where ${clauses.join(" and ")}
       order by updated_at desc, execution_id desc limit $${values.length}`, values);
    return result.rows.map((row) => row.body as ModelStudioTrainingJobRecord);
  }

  async listTrainingJobsPage(
    namespace: string,
    options: PlatformModelStudioPageOptions = {}
  ): Promise<PlatformModelStudioTrainingJobPage> {
    await this.ready();
    const tenant = platformTenantScope(options);
    const clauses = ["organization_id = $1", "space_id = $2", "namespace = $3", `kind_id = '${MODEL_TRAINING_EXECUTION_KIND}'`];
    const values: Array<string | number> = [tenant.organizationId, tenant.spaceId, namespace];
    if (options.projectId) { values.push(options.projectId); clauses.push(`project_id = $${values.length}`); }
    if (options.resourceId) { values.push(options.resourceId); clauses.push(`resource_id = $${values.length}`); }
    if (options.resourceType) {
      values.push(serializedPostgresJsonbValue(
        { resourceType: options.resourceType },
        { valueLabel: "Model Studio resource filter" }
      ).json);
      clauses.push(`metadata @> $${values.length}::jsonb`);
    }
    if (options.cursor) {
      const updatedAtParam = values.push(options.cursor.updatedAt);
      const idParam = values.push(modelTrainingExecutionId(options.cursor.id));
      clauses.push(`(updated_at, execution_id) < ($${updatedAtParam}::timestamptz, $${idParam})`);
    }
    const limit = boundedLimit(options.limit ?? 500, 100, 500);
    values.push(limit + 1);
    const result = await queryPostgresTenant<{
      body: ModelStudioTrainingJobRecord;
      updated_at: Date;
      cursor_timestamp: string | null;
      execution_id: string;
    }>(this.pool, tenant,
      `select body, updated_at, execution_id, ${preciseCursorTimestampSql("updated_at")}
       from platform_execution_records
       where ${clauses.join(" and ")} order by updated_at desc, execution_id desc limit $${values.length}`, values);
    const rows = result.rows.slice(0, limit);
    const last = result.rows.length > limit ? rows.at(-1) : undefined;
    const page = {
      records: rows.map((row) => row.body),
      ...(last ? {
        nextCursor: {
          updatedAt: last.cursor_timestamp ?? iso(last.updated_at),
          id: last.execution_id.slice(MODEL_TRAINING_EXECUTION_PREFIX.length)
        }
      } : {})
    };
    return {
      trainingJobs: page.records,
      ...(page.nextCursor ? { nextCursor: page.nextCursor } : {})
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
    filters: PlatformModelStudioPersistenceFilters
  ): Promise<T[]> {
    const tenant = platformTenantScope(filters);
    const clauses = [
      "organization_id = $1",
      "space_id = $2",
      "namespace = $3"
    ];
    const values: Array<string | number | null> = [tenant.organizationId, tenant.spaceId, namespace];
    if (filters.projectId) {
      values.push(filters.projectId);
      clauses.push(`project_id = $${values.length}`);
    }
    if (filters.resourceId) {
      values.push(filters.resourceId);
      clauses.push(`resource_id = $${values.length}`);
    }
    if (filters.resourceType) {
      values.push(filters.resourceType);
      clauses.push(`resource_type = $${values.length}`);
    }
    values.push(limit);
    const result = await queryPostgresTenant(
      this.pool,
      tenant,
      `select payload
       from ${table}
       where ${clauses.join(" and ")}
       order by ${orderBy}
       limit $${values.length}`,
      values
    );
    return result.rows.map((row) => row.payload as T);
  }

  private async listPayloadsPage<T>(
    table: string,
    idColumn: string,
    namespace: string,
    options: PlatformModelStudioPageOptions
  ) {
    await this.ready();
    const tenant = platformTenantScope(options);
    const clauses = [
      "organization_id = $1",
      "space_id = $2",
      "namespace = $3"
    ];
    const values: Array<string | number | null> = [tenant.organizationId, tenant.spaceId, namespace];
    if (options.projectId) {
      values.push(options.projectId);
      clauses.push(`project_id = $${values.length}`);
    }
    if (options.resourceId) {
      values.push(options.resourceId);
      clauses.push(`resource_id = $${values.length}`);
    }
    if (options.resourceType) {
      values.push(options.resourceType);
      clauses.push(`resource_type = $${values.length}`);
    }
    if (options.cursor) {
      const updatedAtParam = values.push(options.cursor.updatedAt);
      const idParam = values.push(options.cursor.id);
      clauses.push(`(updated_at, ${idColumn}) < ($${updatedAtParam}::timestamptz, $${idParam})`);
    }
    const limit = boundedLimit(options.limit ?? 500, 100, 500);
    values.push(limit + 1);
    const result = await queryPostgresTenant<{ payload: T; updated_at: Date; cursor_timestamp: string | null; id: string }>(
      this.pool,
      tenant,
      `select payload, updated_at, ${idColumn} as id, ${preciseCursorTimestampSql("updated_at")}
       from ${table}
       where ${clauses.join(" and ")}
       order by updated_at desc, ${idColumn} desc
       limit $${values.length}`,
      values
    );
    const rows = result.rows.slice(0, limit);
    const last = result.rows.length > limit ? rows.at(-1) : undefined;
    return {
      records: rows.map((row) => row.payload),
      ...(last ? { nextCursor: { updatedAt: last.cursor_timestamp ?? iso(last.updated_at), id: last.id } } : {})
    };
  }
}
