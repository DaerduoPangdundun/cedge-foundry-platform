import pg from "pg";
import type {
  PlatformSqlStudioPersistence,
  SqlStudioHistoryAppendOperation,
  SqlStudioWorkspaceStateRecord,
  SqlStudioWorkspaceStateUpsertOperation
} from "../../../../platform/sql-studio/persistence/platform_sql_studio_persistence.js";
import type { SqlStudioHistoryItem } from "#shared/sql-studio";
import type { PlatformTenantScope } from "../../../../platform/tenancy/platform_tenant_scope.js";
import { platformTenantScope } from "../../../../platform/tenancy/platform_tenant_scope.js";
import {
  mappedPostgresValues,
  serializedPostgresJsonbValue
} from "../platform_persistence_postgres_jsonb_batches.js";
import {
  queryPostgresTenant,
  setPostgresTenantContext
} from "../platform_persistence_postgres_tenant.js";
import {
  PostgresPlatformResourceKernelPersistence,
  registerPostgresPlatformResourceKind,
  upsertPostgresPlatformResource,
  upsertPostgresPlatformResources
} from "./platform_persistence_postgres_resource_kernel.js";

export const SQL_STUDIO_WORKSPACE_RESOURCE_KIND = "platform.sql-studio.workspace-state";

export function sqlStudioWorkspaceResourceId(projectId: string): string {
  return `sql-studio/workspace/${projectId}`;
}

async function registerSqlStudioWorkspaceResourceKind(
  client: pg.PoolClient,
  operation: SqlStudioWorkspaceStateUpsertOperation
): Promise<void> {
  await registerPostgresPlatformResourceKind(client, {
    ...operation,
    kindId: SQL_STUDIO_WORKSPACE_RESOURCE_KIND,
    displayName: "SQL Studio workspace state",
    description: "Versioned project-scoped SQL Studio worksheets, managed-table snapshots, references, and saved build state.",
    scope: "project",
    lifecycle: "versioned",
    currentSchemaVersion: 3,
    jsonSchema: {
      type: "object",
      required: ["projectId", "updatedAt", "savedWorksheets", "savedResultTable", "savedBuild"],
      additionalProperties: false
    },
    metadata: { owner: "sql-studio" },
    updatedAt: operation.state.updatedAt
  });
}

export async function upsertPostgresSqlStudioWorkspaceState(
  client: pg.PoolClient,
  operation: SqlStudioWorkspaceStateUpsertOperation
): Promise<void> {
  const state = operation.state;
  await registerSqlStudioWorkspaceResourceKind(client, operation);
  await upsertPostgresPlatformResource(client, {
    ...operation,
    resourceId: sqlStudioWorkspaceResourceId(state.projectId),
    kindId: SQL_STUDIO_WORKSPACE_RESOURCE_KIND,
    projectId: state.projectId,
    name: `SQL Studio workspace ${state.projectId}`,
    status: "active",
    schemaVersion: 3,
    body: state,
    metadata: {
      worksheetCount: state.savedWorksheets.length,
      hasResultTable: Boolean(state.savedResultTable),
      hasSavedBuild: Boolean(state.savedBuild)
    },
    changedAt: state.updatedAt
  });
}

export async function appendPostgresSqlStudioHistory(
  client: pg.PoolClient,
  operation: SqlStudioHistoryAppendOperation
): Promise<void> {
  const tenant = await setPostgresTenantContext(client, operation);
  await client.query(
    `insert into platform_sql_studio_history
      (organization_id, space_id, namespace, project_id, history_id, started_at, payload)
     values ($1, $2, $3, $4, $5, $6::timestamptz, $7::jsonb)
     on conflict (organization_id, space_id, namespace, project_id, history_id) do nothing`,
    [
      tenant.organizationId,
      tenant.spaceId,
      operation.namespace,
      operation.projectId,
      operation.item.id,
      operation.item.startedAt,
      serializedPostgresJsonbValue(operation.item, { valueLabel: "SQL Studio history item" }).json
    ]
  );
}

export async function upsertPostgresSqlStudioWorkspaceStates(
  client: pg.PoolClient,
  operations: SqlStudioWorkspaceStateUpsertOperation[]
): Promise<void> {
  for (const group of sqlStudioWorkspaceOperationGroups(operations)) {
    const newest = group.reduce((current, operation) => (
      operation.state.updatedAt > current.state.updatedAt ? operation : current
    ));
    await registerSqlStudioWorkspaceResourceKind(client, newest);
    await upsertPostgresPlatformResources(client, mappedPostgresValues(group, (operation) => {
      const state = operation.state;
      return {
        ...operation,
        namespace: operation.namespace,
        resourceId: sqlStudioWorkspaceResourceId(state.projectId),
        kindId: SQL_STUDIO_WORKSPACE_RESOURCE_KIND,
        projectId: state.projectId,
        name: `SQL Studio workspace ${state.projectId}`,
        status: "active" as const,
        schemaVersion: 3,
        body: state,
        metadata: {
          worksheetCount: state.savedWorksheets.length,
          hasResultTable: Boolean(state.savedResultTable),
          hasSavedBuild: Boolean(state.savedBuild)
        },
        changedAt: state.updatedAt
      };
    }));
  }
}

function sqlStudioWorkspaceOperationGroups(
  operations: SqlStudioWorkspaceStateUpsertOperation[]
): SqlStudioWorkspaceStateUpsertOperation[][] {
  const groups = new Map<string, SqlStudioWorkspaceStateUpsertOperation[]>();
  for (const operation of operations) {
    const tenant = platformTenantScope(operation);
    const key = `${tenant.organizationId}\u0000${tenant.spaceId}\u0000${operation.namespace}`;
    const group = groups.get(key) ?? [];
    group.push(operation);
    groups.set(key, group);
  }
  return [...groups.values()];
}

export class PostgresPlatformSqlStudioPersistence implements PlatformSqlStudioPersistence {
  private readonly resources: PostgresPlatformResourceKernelPersistence;

  constructor(
    private readonly pool: pg.Pool,
    private readonly ready: () => Promise<void>
  ) {
    this.resources = new PostgresPlatformResourceKernelPersistence(pool, ready);
  }

  async getWorkspaceState(
    namespace: string,
    projectId: string,
    tenantScope: PlatformTenantScope = {}
  ): Promise<SqlStudioWorkspaceStateRecord | null> {
    const resource = await this.resources.getResource<SqlStudioWorkspaceStateRecord>(
      namespace,
      sqlStudioWorkspaceResourceId(projectId),
      tenantScope
    );
    return resource?.kindId === SQL_STUDIO_WORKSPACE_RESOURCE_KIND ? resource.body : null;
  }

  async listHistory(
    namespace: string,
    projectId: string,
    tenantScope: PlatformTenantScope = {}
  ): Promise<SqlStudioHistoryItem[]> {
    await this.ready();
    const tenant = platformTenantScope(tenantScope);
    const result = await queryPostgresTenant(
      this.pool,
      tenant,
      `select payload
       from platform_sql_studio_history
       where organization_id = $1 and space_id = $2 and namespace = $3 and project_id = $4
       order by started_at desc, history_id desc`,
      [tenant.organizationId, tenant.spaceId, namespace, projectId]
    );
    return result.rows.map((row) => row.payload as SqlStudioHistoryItem);
  }
}
