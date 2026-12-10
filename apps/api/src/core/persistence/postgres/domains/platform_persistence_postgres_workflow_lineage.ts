import pg from "pg";
import type { WorkflowLineageRelationshipHistoryItem } from "#shared/workflow-lineage";
import type {
  PlatformWorkflowLineageOverlayCompactionOptions,
  PlatformWorkflowLineagePersistence,
  PlatformWorkflowLineageRelationshipStatePage,
  PlatformWorkflowLineageRelationshipsSnapshot,
  PlatformWorkflowLineageRelationshipState,
  PlatformWorkflowLineageRemovedEdgeStatePage,
  PlatformWorkflowLineageRemovedEdgeState,
  PlatformWorkflowLineageSettingsRecord,
  WorkflowLineageRelationshipsSnapshotUpsertOperation,
  WorkflowLineageSettingsUpsertOperation
} from "../../../../workflow_lineage/persistence/platform_workflow_lineage_persistence.js";
import type {
  PlatformPersistenceUpsertWorkflowLineageRelationshipOperation,
  PlatformPersistenceUpsertWorkflowLineageRemovedEdgeOperation
} from "../../platform_persistence_extensions.js";
import type { PlatformTenantScope } from "../../../../platform/tenancy/platform_tenant_scope.js";
import { PlatformPersistenceConflictError } from "../../platform_persistence_helpers.js";
import { platformTenantScope } from "../../../../platform/tenancy/platform_tenant_scope.js";
import type { WorkflowLineageStorageScope } from "../../../../workflow_lineage/persistence/workflow_lineage_scope.js";
import { workflowLineageCompactionEvent } from "../../../../workflow_lineage/relationships/relationship_operations.js";
import { appendPostgresEvent } from "../platform_persistence_postgres_append.js";
import { completePostgresMaterializationJobOrThrow } from "./platform_persistence_postgres_materializations.js";
import {
  boundedLimit,
  iso,
  optionalBoolean,
  optionalNumber,
  optionalString,
  preciseCursorTimestampSql,
  relationshipFromWorkflowLineageEventPayload,
  writeBatchTransactionGuardStatements
} from "../platform_persistence_postgres_model.js";
import {
  mappedPostgresValues,
  serializedPostgresJsonbBatches,
  serializedPostgresJsonbValue
} from "../platform_persistence_postgres_jsonb_batches.js";
import {
  queryPostgresTenant,
  releasePostgresTenantClient,
  setPostgresTenantContext,
  withPostgresTenantSnapshotQueryContext
} from "../platform_persistence_postgres_tenant.js";

export async function upsertPostgresWorkflowLineageRelationship(
  client: pg.PoolClient,
  namespace: string,
  state: PlatformWorkflowLineageRelationshipState
): Promise<void> {
  const tenant = await setPostgresTenantContext(client, state);
  const relationship = state.relationship;
  const createdAt = relationship?.updatedAt ?? state.deletedAt ?? state.updatedAt;
  await client.query(
    `insert into platform_workflow_lineage_relationships
      (organization_id, space_id, namespace, runtime_id, relationship_id, from_node_id, to_node_id, relation_type, label,
       branch_state, state, payload, created_at, updated_at, deleted_at, updated_by)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12::jsonb, $13::timestamptz, $14::timestamptz, $15::timestamptz, $16)
     on conflict (organization_id, space_id, namespace, runtime_id, relationship_id)
     do update set from_node_id = excluded.from_node_id,
                   to_node_id = excluded.to_node_id,
                   relation_type = excluded.relation_type,
                   label = excluded.label,
                   branch_state = excluded.branch_state,
                   state = excluded.state,
                   payload = excluded.payload,
                   updated_at = excluded.updated_at,
                   deleted_at = excluded.deleted_at,
                   updated_by = excluded.updated_by`,
    [
      tenant.organizationId,
      tenant.spaceId,
      namespace,
      state.runtimeId,
      state.relationshipId,
      relationship?.from ?? null,
      relationship?.to ?? null,
      relationship?.relationType ?? null,
      relationship?.label ?? null,
      relationship?.branchState ?? null,
      state.state,
      serializedPostgresJsonbValue(state, { valueLabel: "Workflow Lineage relationship" }).json,
      createdAt,
      state.updatedAt,
      state.deletedAt ?? null,
      state.updatedBy ?? null
    ]
  );
  if (state.state === "deleted") {
    await client.query(
      `insert into platform_workflow_lineage_relationship_tombstones
        (organization_id, space_id, namespace, runtime_id, relationship_id, tombstoned_at, from_node_id, to_node_id,
         relation_type, label, branch_state, deleted_at, updated_at, updated_by, payload)
       values ($1, $2, $3, $4, $5, $6::timestamptz, $7, $8, $9, $10, $11, $12::timestamptz, $13::timestamptz, $14, $15::jsonb)
       on conflict (organization_id, space_id, namespace, runtime_id, relationship_id, tombstoned_at)
       do update set from_node_id = excluded.from_node_id,
                     to_node_id = excluded.to_node_id,
                     relation_type = excluded.relation_type,
                     label = excluded.label,
                     branch_state = excluded.branch_state,
                     deleted_at = excluded.deleted_at,
                     updated_at = excluded.updated_at,
                     updated_by = excluded.updated_by,
                     payload = excluded.payload`,
      [
        tenant.organizationId,
        tenant.spaceId,
        namespace,
        state.runtimeId,
        state.relationshipId,
        state.deletedAt ?? state.updatedAt,
        relationship?.from ?? null,
        relationship?.to ?? null,
        relationship?.relationType ?? null,
        relationship?.label ?? null,
        relationship?.branchState ?? null,
        state.deletedAt ?? null,
        state.updatedAt,
        state.updatedBy ?? null,
        serializedPostgresJsonbValue(state, { valueLabel: "Workflow Lineage relationship tombstone" }).json
      ]
    );
  }
  await refreshPostgresWorkflowLineageRuntimeSummaries(client, [{
    organization_id: tenant.organizationId,
    space_id: tenant.spaceId,
    namespace,
    runtime_id: state.runtimeId
  }]);
}

function workflowLineageRelationshipStateFromRow(row: pg.QueryResultRow): PlatformWorkflowLineageRelationshipState {
  const payload = row.payload as Partial<PlatformWorkflowLineageRelationshipState>;
  return {
    version: 1,
    runtimeId: String(row.runtime_id),
    ...(optionalString(payload.projectId) ? { projectId: optionalString(payload.projectId) } : {}),
    ...(optionalString(payload.resourceId) ? { resourceId: optionalString(payload.resourceId) } : {}),
    ...(optionalString(payload.resourceType) ? { resourceType: optionalString(payload.resourceType) } : {}),
    relationshipId: String(row.relationship_id),
    state: row.state === "deleted" ? "deleted" : "active",
    ...(payload.relationship ? { relationship: payload.relationship } : {}),
    updatedAt: iso(row.updated_at),
    updatedBy: row.updated_by ? String(row.updated_by) : payload.updatedBy,
    deletedAt: row.deleted_at ? iso(row.deleted_at) : payload.deletedAt
  };
}

function workflowLineageRemovedEdgeStateFromRow(row: pg.QueryResultRow): PlatformWorkflowLineageRemovedEdgeState {
  const payload = row.payload as Partial<PlatformWorkflowLineageRemovedEdgeState>;
  return {
    version: 1,
    runtimeId: String(row.runtime_id),
    ...(optionalString(payload.projectId) ? { projectId: optionalString(payload.projectId) } : {}),
    ...(optionalString(payload.resourceId) ? { resourceId: optionalString(payload.resourceId) } : {}),
    ...(optionalString(payload.resourceType) ? { resourceType: optionalString(payload.resourceType) } : {}),
    edgeId: String(row.edge_id),
    state: row.state === "inactive" ? "inactive" : "active",
    updatedAt: iso(row.updated_at),
    updatedBy: row.updated_by ? String(row.updated_by) : payload.updatedBy
  };
}

interface WorkflowLineageRuntimeSummaryScope {
  organization_id: string;
  space_id: string;
  namespace: string;
  runtime_id: string;
}

async function refreshPostgresWorkflowLineageRuntimeSummaries(
  client: pg.PoolClient,
  scopes: Iterable<WorkflowLineageRuntimeSummaryScope>
): Promise<void> {
  const uniqueScopes = new Map<string, WorkflowLineageRuntimeSummaryScope>();
  for (const scope of scopes) {
    uniqueScopes.set(
      `${scope.organization_id}\n${scope.space_id}\n${scope.namespace}\n${scope.runtime_id}`,
      scope
    );
  }
  for (const batch of serializedPostgresJsonbBatches(uniqueScopes.values(), (scope) => scope, {
    maxRows: 1000,
    rowLabel: (row) => `${row.organization_id}:${row.space_id}:${row.namespace}:${row.runtime_id}`
  })) {
    await client.query(
    `with scopes as (
       select distinct rows.organization_id, rows.space_id, rows.namespace, rows.runtime_id
       from jsonb_to_recordset($1::jsonb) as rows(
         organization_id text,
         space_id text,
         namespace text,
         runtime_id text
       )
     ),
     relationship_counts as (
       select relationships.organization_id,
              relationships.space_id,
              relationships.namespace,
              relationships.runtime_id,
              count(*)::int as relationship_rows,
              count(*) filter (where relationships.state = 'active')::int as active_relationships,
              count(*) filter (where relationships.state = 'deleted')::int as deleted_relationships,
              max(relationships.updated_at) as latest_updated_at
       from platform_workflow_lineage_relationships relationships
       join scopes
         on scopes.organization_id = relationships.organization_id
        and scopes.space_id = relationships.space_id
        and scopes.namespace = relationships.namespace
        and scopes.runtime_id = relationships.runtime_id
       group by relationships.organization_id, relationships.space_id, relationships.namespace, relationships.runtime_id
     ),
     removed_edge_counts as (
       select removed_edges.organization_id,
              removed_edges.space_id,
              removed_edges.namespace,
              removed_edges.runtime_id,
              count(*)::int as removed_edge_rows,
              count(*) filter (where removed_edges.state = 'active')::int as active_removed_edges,
              max(removed_edges.updated_at) as latest_updated_at
       from platform_workflow_lineage_removed_edges removed_edges
       join scopes
         on scopes.organization_id = removed_edges.organization_id
        and scopes.space_id = removed_edges.space_id
        and scopes.namespace = removed_edges.namespace
        and scopes.runtime_id = removed_edges.runtime_id
       group by removed_edges.organization_id, removed_edges.space_id, removed_edges.namespace, removed_edges.runtime_id
     )
     insert into platform_workflow_lineage_runtime_summary
      (organization_id, space_id, namespace, runtime_id, relationship_rows, active_relationships,
       deleted_relationships, removed_edge_rows, active_removed_edges, latest_updated_at, refreshed_at)
     select scopes.organization_id,
            scopes.space_id,
            scopes.namespace,
            scopes.runtime_id,
            coalesce(relationship_counts.relationship_rows, 0)::int as relationship_rows,
            coalesce(relationship_counts.active_relationships, 0)::int as active_relationships,
            coalesce(relationship_counts.deleted_relationships, 0)::int as deleted_relationships,
            coalesce(removed_edge_counts.removed_edge_rows, 0)::int as removed_edge_rows,
            coalesce(removed_edge_counts.active_removed_edges, 0)::int as active_removed_edges,
            case
              when relationship_counts.latest_updated_at is null then removed_edge_counts.latest_updated_at
              when removed_edge_counts.latest_updated_at is null then relationship_counts.latest_updated_at
              else greatest(relationship_counts.latest_updated_at, removed_edge_counts.latest_updated_at)
            end as latest_updated_at,
            now() as refreshed_at
     from scopes
     left join relationship_counts
       on relationship_counts.organization_id = scopes.organization_id
      and relationship_counts.space_id = scopes.space_id
      and relationship_counts.namespace = scopes.namespace
      and relationship_counts.runtime_id = scopes.runtime_id
     left join removed_edge_counts
       on removed_edge_counts.organization_id = scopes.organization_id
      and removed_edge_counts.space_id = scopes.space_id
      and removed_edge_counts.namespace = scopes.namespace
     and removed_edge_counts.runtime_id = scopes.runtime_id
     where coalesce(relationship_counts.relationship_rows, 0) > 0
        or coalesce(removed_edge_counts.removed_edge_rows, 0) > 0
     on conflict (organization_id, space_id, namespace, runtime_id) do update set
       relationship_rows = excluded.relationship_rows,
       active_relationships = excluded.active_relationships,
       deleted_relationships = excluded.deleted_relationships,
       removed_edge_rows = excluded.removed_edge_rows,
       active_removed_edges = excluded.active_removed_edges,
       latest_updated_at = excluded.latest_updated_at,
       refreshed_at = excluded.refreshed_at`,
      [batch.json]
    );
    await client.query(
    `with scopes as (
       select distinct rows.organization_id, rows.space_id, rows.namespace, rows.runtime_id
       from jsonb_to_recordset($1::jsonb) as rows(
         organization_id text,
         space_id text,
         namespace text,
         runtime_id text
       )
     )
     delete from platform_workflow_lineage_runtime_summary summary
     using scopes
     where summary.organization_id = scopes.organization_id
       and summary.space_id = scopes.space_id
       and summary.namespace = scopes.namespace
       and summary.runtime_id = scopes.runtime_id
       and not exists (
         select 1
         from platform_workflow_lineage_relationships relationships
         where relationships.organization_id = scopes.organization_id
           and relationships.space_id = scopes.space_id
           and relationships.namespace = scopes.namespace
           and relationships.runtime_id = scopes.runtime_id
       )
       and not exists (
         select 1
         from platform_workflow_lineage_removed_edges removed_edges
         where removed_edges.organization_id = scopes.organization_id
           and removed_edges.space_id = scopes.space_id
           and removed_edges.namespace = scopes.namespace
           and removed_edges.runtime_id = scopes.runtime_id
       )`,
      [batch.json]
    );
  }
}

export async function upsertPostgresWorkflowLineageRelationships(
  client: pg.PoolClient,
  operations: PlatformPersistenceUpsertWorkflowLineageRelationshipOperation[]
): Promise<void> {
  if (!operations.length) return;
  for (const group of workflowLineageOperationTenantGroups(operations, (operation) => operation.state)) {
    await setPostgresTenantContext(client, group[0]?.state);
    for (const batch of serializedPostgresJsonbBatches(group, (operation) => {
    const tenant = platformTenantScope(operation.state);
    const state = operation.state;
    const relationship = state.relationship;
    return {
      organization_id: tenant.organizationId,
      space_id: tenant.spaceId,
      namespace: operation.namespace,
      runtime_id: state.runtimeId,
      relationship_id: state.relationshipId,
      from_node_id: relationship?.from ?? null,
      to_node_id: relationship?.to ?? null,
      relation_type: relationship?.relationType ?? null,
      label: relationship?.label ?? null,
      branch_state: relationship?.branchState ?? null,
      state: state.state,
      payload: state,
      created_at: relationship?.updatedAt ?? state.deletedAt ?? state.updatedAt,
      updated_at: state.updatedAt,
      deleted_at: state.deletedAt ?? null,
      updated_by: state.updatedBy ?? null
    };
    }, { rowLabel: (row) => row.relationship_id })) {
      await client.query(
      `insert into platform_workflow_lineage_relationships
        (organization_id, space_id, namespace, runtime_id, relationship_id, from_node_id, to_node_id, relation_type, label,
         branch_state, state, payload, created_at, updated_at, deleted_at, updated_by)
       select rows.organization_id, rows.space_id, rows.namespace, rows.runtime_id, rows.relationship_id,
              rows.from_node_id, rows.to_node_id, rows.relation_type, rows.label, rows.branch_state,
              rows.state, rows.payload, rows.created_at::timestamptz, rows.updated_at::timestamptz,
              rows.deleted_at::timestamptz, rows.updated_by
       from jsonb_to_recordset($1::jsonb) as rows(
         organization_id text,
         space_id text,
         namespace text,
         runtime_id text,
         relationship_id text,
         from_node_id text,
         to_node_id text,
         relation_type text,
         label text,
         branch_state text,
         state text,
         payload jsonb,
         created_at text,
         updated_at text,
         deleted_at text,
         updated_by text
       )
       on conflict (organization_id, space_id, namespace, runtime_id, relationship_id)
       do update set from_node_id = excluded.from_node_id,
                     to_node_id = excluded.to_node_id,
                     relation_type = excluded.relation_type,
                     label = excluded.label,
                     branch_state = excluded.branch_state,
                     state = excluded.state,
                     payload = excluded.payload,
                     updated_at = excluded.updated_at,
                     deleted_at = excluded.deleted_at,
                     updated_by = excluded.updated_by`,
        [batch.json]
      );
      const tombstones = batch.rows.filter((row) => row.state === "deleted");
      if (tombstones.length) {
        await client.query(
        `insert into platform_workflow_lineage_relationship_tombstones
          (organization_id, space_id, namespace, runtime_id, relationship_id, tombstoned_at, from_node_id, to_node_id,
           relation_type, label, branch_state, deleted_at, updated_at, updated_by, payload)
         select rows.organization_id, rows.space_id, rows.namespace, rows.runtime_id, rows.relationship_id,
                coalesce(rows.deleted_at::timestamptz, rows.updated_at::timestamptz),
                rows.from_node_id, rows.to_node_id, rows.relation_type, rows.label, rows.branch_state,
                rows.deleted_at::timestamptz, rows.updated_at::timestamptz, rows.updated_by, rows.payload
         from jsonb_to_recordset($1::jsonb) as rows(
           organization_id text,
           space_id text,
           namespace text,
           runtime_id text,
           relationship_id text,
           from_node_id text,
           to_node_id text,
           relation_type text,
           label text,
           branch_state text,
           state text,
           payload jsonb,
           created_at text,
           updated_at text,
           deleted_at text,
           updated_by text
         )
         on conflict (organization_id, space_id, namespace, runtime_id, relationship_id, tombstoned_at)
         do update set from_node_id = excluded.from_node_id,
                       to_node_id = excluded.to_node_id,
                       relation_type = excluded.relation_type,
                       label = excluded.label,
                       branch_state = excluded.branch_state,
                       deleted_at = excluded.deleted_at,
                       updated_at = excluded.updated_at,
                       updated_by = excluded.updated_by,
                       payload = excluded.payload`,
          [serializedPostgresJsonbValue(tombstones, { valueLabel: "Workflow Lineage relationship tombstones" }).json]
        );
      }
    }
  }
  await refreshPostgresWorkflowLineageRuntimeSummaries(client, mappedPostgresValues(operations, (operation) => {
    const tenant = platformTenantScope(operation.state);
    return {
      organization_id: tenant.organizationId,
      space_id: tenant.spaceId,
      namespace: operation.namespace,
      runtime_id: operation.state.runtimeId
    };
  }));
}

export async function upsertPostgresWorkflowLineageRemovedEdge(
  client: pg.PoolClient,
  namespace: string,
  state: PlatformWorkflowLineageRemovedEdgeState
): Promise<void> {
  const tenant = await setPostgresTenantContext(client, state);
  await client.query(
    `insert into platform_workflow_lineage_removed_edges
      (organization_id, space_id, namespace, runtime_id, edge_id, state, payload, created_at, updated_at, updated_by)
     values ($1, $2, $3, $4, $5, $6, $7::jsonb, $8::timestamptz, $9::timestamptz, $10)
     on conflict (organization_id, space_id, namespace, runtime_id, edge_id)
     do update set state = excluded.state,
                   payload = excluded.payload,
                   updated_at = excluded.updated_at,
                   updated_by = excluded.updated_by`,
    [
      tenant.organizationId,
      tenant.spaceId,
      namespace,
      state.runtimeId,
      state.edgeId,
      state.state,
      serializedPostgresJsonbValue(state, { valueLabel: "Workflow Lineage removed edge" }).json,
      state.updatedAt,
      state.updatedAt,
      state.updatedBy ?? null
    ]
  );
  if (state.state === "inactive") {
    await client.query(
      `insert into platform_workflow_lineage_removed_edge_tombstones
        (organization_id, space_id, namespace, runtime_id, edge_id, tombstoned_at, updated_at, updated_by, payload)
       values ($1, $2, $3, $4, $5, $6::timestamptz, $7::timestamptz, $8, $9::jsonb)
       on conflict (organization_id, space_id, namespace, runtime_id, edge_id, tombstoned_at)
       do update set updated_at = excluded.updated_at,
                     updated_by = excluded.updated_by,
                     payload = excluded.payload`,
      [
        tenant.organizationId,
        tenant.spaceId,
        namespace,
        state.runtimeId,
        state.edgeId,
        state.updatedAt,
        state.updatedAt,
        state.updatedBy ?? null,
        serializedPostgresJsonbValue(state, { valueLabel: "Workflow Lineage removed edge tombstone" }).json
      ]
    );
  }
  await refreshPostgresWorkflowLineageRuntimeSummaries(client, [{
    organization_id: tenant.organizationId,
    space_id: tenant.spaceId,
    namespace,
    runtime_id: state.runtimeId
  }]);
}

export async function upsertPostgresWorkflowLineageRemovedEdges(
  client: pg.PoolClient,
  operations: PlatformPersistenceUpsertWorkflowLineageRemovedEdgeOperation[]
): Promise<void> {
  if (!operations.length) return;
  for (const group of workflowLineageOperationTenantGroups(operations, (operation) => operation.state)) {
    await setPostgresTenantContext(client, group[0]?.state);
    for (const batch of serializedPostgresJsonbBatches(group, (operation) => {
    const tenant = platformTenantScope(operation.state);
    const state = operation.state;
    return {
      organization_id: tenant.organizationId,
      space_id: tenant.spaceId,
      namespace: operation.namespace,
      runtime_id: state.runtimeId,
      edge_id: state.edgeId,
      state: state.state,
      payload: state,
      created_at: state.updatedAt,
      updated_at: state.updatedAt,
      updated_by: state.updatedBy ?? null
    };
    }, { rowLabel: (row) => row.edge_id })) {
      await client.query(
      `insert into platform_workflow_lineage_removed_edges
        (organization_id, space_id, namespace, runtime_id, edge_id, state, payload, created_at, updated_at, updated_by)
       select rows.organization_id, rows.space_id, rows.namespace, rows.runtime_id, rows.edge_id, rows.state,
              rows.payload, rows.created_at::timestamptz, rows.updated_at::timestamptz, rows.updated_by
       from jsonb_to_recordset($1::jsonb) as rows(
         organization_id text,
         space_id text,
         namespace text,
         runtime_id text,
         edge_id text,
         state text,
         payload jsonb,
         created_at text,
         updated_at text,
         updated_by text
       )
       on conflict (organization_id, space_id, namespace, runtime_id, edge_id)
       do update set state = excluded.state,
                     payload = excluded.payload,
                     updated_at = excluded.updated_at,
                     updated_by = excluded.updated_by`,
        [batch.json]
      );
      const tombstones = batch.rows.filter((row) => row.state === "inactive");
      if (tombstones.length) {
        await client.query(
        `insert into platform_workflow_lineage_removed_edge_tombstones
          (organization_id, space_id, namespace, runtime_id, edge_id, tombstoned_at, updated_at, updated_by, payload)
         select rows.organization_id, rows.space_id, rows.namespace, rows.runtime_id, rows.edge_id,
                rows.updated_at::timestamptz, rows.updated_at::timestamptz, rows.updated_by, rows.payload
         from jsonb_to_recordset($1::jsonb) as rows(
           organization_id text,
           space_id text,
           namespace text,
           runtime_id text,
           edge_id text,
           state text,
           payload jsonb,
           created_at text,
           updated_at text,
           updated_by text
         )
         on conflict (organization_id, space_id, namespace, runtime_id, edge_id, tombstoned_at)
         do update set updated_at = excluded.updated_at,
                       updated_by = excluded.updated_by,
                       payload = excluded.payload`,
          [serializedPostgresJsonbValue(tombstones, { valueLabel: "Workflow Lineage removed edge tombstones" }).json]
        );
      }
    }
  }
  await refreshPostgresWorkflowLineageRuntimeSummaries(client, mappedPostgresValues(operations, (operation) => {
    const tenant = platformTenantScope(operation.state);
    return {
      organization_id: tenant.organizationId,
      space_id: tenant.spaceId,
      namespace: operation.namespace,
      runtime_id: operation.state.runtimeId
    };
  }));
}

export async function upsertPostgresWorkflowLineageSettings(
  client: pg.PoolClient,
  operation: WorkflowLineageSettingsUpsertOperation
): Promise<void> {
  const tenant = await setPostgresTenantContext(client, operation);
  const settings = operation.settings;
  await client.query(
    `insert into platform_workflow_lineage_settings
      (organization_id, space_id, namespace, runtime_id, project_id, resource_id, resource_type,
       workflow_name, updated_at, updated_by, payload)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9::timestamptz, $10, $11::jsonb)
     on conflict (organization_id, space_id, namespace, runtime_id)
     do update set project_id = excluded.project_id,
                   resource_id = excluded.resource_id,
                   resource_type = excluded.resource_type,
                   workflow_name = excluded.workflow_name,
                   updated_at = excluded.updated_at,
                   updated_by = excluded.updated_by,
                   payload = excluded.payload`,
    [
      tenant.organizationId,
      tenant.spaceId,
      operation.namespace,
      settings.runtimeId,
      settings.projectId ?? null,
      settings.resourceId ?? null,
      settings.resourceType ?? null,
      settings.workflowName,
      settings.updatedAt,
      settings.updatedBy ?? null,
      serializedPostgresJsonbValue(settings, { valueLabel: "Workflow Lineage settings" }).json
    ]
  );
}

export async function upsertPostgresWorkflowLineageSnapshot(
  client: pg.PoolClient,
  operation: WorkflowLineageRelationshipsSnapshotUpsertOperation
): Promise<void> {
  const snapshot = operation.snapshot;
  const snapshotPayload = serializedPostgresJsonbValue({
    version: snapshot.version,
    runtimeId: snapshot.runtimeId,
    ...(snapshot.organizationId ? { organizationId: snapshot.organizationId } : {}),
    ...(snapshot.spaceId ? { spaceId: snapshot.spaceId } : {}),
    ...(snapshot.projectId ? { projectId: snapshot.projectId } : {}),
    ...(snapshot.resourceId ? { resourceId: snapshot.resourceId } : {}),
    ...(snapshot.resourceType ? { resourceType: snapshot.resourceType } : {}),
    relationships: [],
    removedEdgeIds: [],
    updatedAt: snapshot.updatedAt,
    ...(snapshot.updatedBy ? { updatedBy: snapshot.updatedBy } : {}),
    storageMode: "normalized_rows"
  }, { valueLabel: "Workflow Lineage snapshot metadata" });
  const tenant = await setPostgresTenantContext(client, operation);
  const existing = await client.query<{ storage_mode: string | null; snapshot_version: string }>(
    `select payload ->> 'storageMode' as storage_mode, xmin::text as snapshot_version
     from platform_workflow_lineage_snapshots
     where organization_id = $1 and space_id = $2 and namespace = $3 and runtime_id = $4
     for update`,
    [tenant.organizationId, tenant.spaceId, operation.namespace, snapshot.runtimeId]
  );
  const head = existing.rows[0];
  const expectedVersion = operation.expectedSnapshotVersion;
  if (expectedVersion !== undefined && expectedVersion !== (head?.snapshot_version ?? null)) {
    throw new PlatformPersistenceConflictError("Workflow Lineage changed before publishing. Reload and retry.");
  }
  const saved = await client.query(
    `insert into platform_workflow_lineage_snapshots
      (organization_id, space_id, namespace, runtime_id, project_id, resource_id, resource_type,
       relationship_count, removed_edge_count, updated_at, updated_by, payload)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::timestamptz, $11, $12::jsonb)
     on conflict (organization_id, space_id, namespace, runtime_id)
     ${expectedVersion === null ? "do nothing" : `do update set project_id = excluded.project_id,
                   resource_id = excluded.resource_id,
                   resource_type = excluded.resource_type,
                   relationship_count = excluded.relationship_count,
                   removed_edge_count = excluded.removed_edge_count,
                   updated_at = excluded.updated_at,
                   updated_by = excluded.updated_by,
                   payload = excluded.payload`}`,
    [
      tenant.organizationId,
      tenant.spaceId,
      operation.namespace,
      snapshot.runtimeId,
      snapshot.projectId ?? null,
      snapshot.resourceId ?? null,
      snapshot.resourceType ?? null,
      snapshot.relationships.length,
      snapshot.removedEdgeIds.length,
      snapshot.updatedAt,
      snapshot.updatedBy ?? null,
      snapshotPayload.json
    ]
  );
  // No row could be locked when both writers observed an empty runtime.
  if (expectedVersion === null && saved.rowCount !== 1) {
    throw new PlatformPersistenceConflictError("Workflow Lineage changed before publishing. Reload and retry.");
  }
  if (head?.storage_mode !== "normalized_rows") {
    await seedNormalizedPostgresWorkflowLineageSnapshot(client, operation, tenant);
  }
}

async function seedNormalizedPostgresWorkflowLineageSnapshot(
  client: pg.PoolClient,
  operation: WorkflowLineageRelationshipsSnapshotUpsertOperation,
  tenant: PlatformTenantScope & { organizationId: string; spaceId: string }
): Promise<void> {
  const snapshot = operation.snapshot;
  for (const batch of serializedPostgresJsonbBatches(snapshot.relationships, (relationship) => ({
    organization_id: tenant.organizationId,
    space_id: tenant.spaceId,
    namespace: operation.namespace,
    runtime_id: snapshot.runtimeId,
    relationship_id: relationship.id,
    from_node_id: relationship.from,
    to_node_id: relationship.to,
    relation_type: relationship.relationType,
    label: relationship.label ?? null,
    branch_state: relationship.branchState ?? null,
    state: "active",
    payload: {
      version: 1,
      runtimeId: snapshot.runtimeId,
      ...(snapshot.organizationId ? { organizationId: snapshot.organizationId } : {}),
      ...(snapshot.spaceId ? { spaceId: snapshot.spaceId } : {}),
      ...(snapshot.projectId ? { projectId: snapshot.projectId } : {}),
      ...(snapshot.resourceId ? { resourceId: snapshot.resourceId } : {}),
      ...(snapshot.resourceType ? { resourceType: snapshot.resourceType } : {}),
      relationshipId: relationship.id,
      state: "active",
      relationship,
      updatedAt: relationship.updatedAt,
      ...(relationship.updatedBy ? { updatedBy: relationship.updatedBy } : {})
    },
    created_at: relationship.updatedAt,
    updated_at: relationship.updatedAt,
    updated_by: relationship.updatedBy ?? null
  }), { rowLabel: (row) => row.relationship_id })) {
    await client.query(
      `insert into platform_workflow_lineage_relationships
        (organization_id, space_id, namespace, runtime_id, relationship_id, from_node_id, to_node_id,
         relation_type, label, branch_state, state, payload, created_at, updated_at, deleted_at, updated_by)
       select rows.organization_id, rows.space_id, rows.namespace, rows.runtime_id, rows.relationship_id,
              rows.from_node_id, rows.to_node_id, rows.relation_type, rows.label, rows.branch_state,
              rows.state, rows.payload, rows.created_at::timestamptz, rows.updated_at::timestamptz, null, rows.updated_by
       from jsonb_to_recordset($1::jsonb) as rows(
         organization_id text, space_id text, namespace text, runtime_id text, relationship_id text,
         from_node_id text, to_node_id text, relation_type text, label text, branch_state text,
         state text, payload jsonb, created_at text, updated_at text, updated_by text
       )
       on conflict (organization_id, space_id, namespace, runtime_id, relationship_id)
       do update set from_node_id = excluded.from_node_id,
                     to_node_id = excluded.to_node_id,
                     relation_type = excluded.relation_type,
                     label = excluded.label,
                     branch_state = excluded.branch_state,
                     state = excluded.state,
                     payload = excluded.payload,
                     updated_at = excluded.updated_at,
                     deleted_at = null,
                     updated_by = excluded.updated_by
       where excluded.updated_at >= platform_workflow_lineage_relationships.updated_at`,
      [batch.json]
    );
  }
  for (const batch of serializedPostgresJsonbBatches(snapshot.removedEdgeIds, (edgeId) => ({
    organization_id: tenant.organizationId,
    space_id: tenant.spaceId,
    namespace: operation.namespace,
    runtime_id: snapshot.runtimeId,
    edge_id: edgeId,
    state: "active",
    payload: {
      version: 1,
      runtimeId: snapshot.runtimeId,
      ...(snapshot.organizationId ? { organizationId: snapshot.organizationId } : {}),
      ...(snapshot.spaceId ? { spaceId: snapshot.spaceId } : {}),
      ...(snapshot.projectId ? { projectId: snapshot.projectId } : {}),
      ...(snapshot.resourceId ? { resourceId: snapshot.resourceId } : {}),
      ...(snapshot.resourceType ? { resourceType: snapshot.resourceType } : {}),
      edgeId,
      state: "active",
      updatedAt: snapshot.updatedAt,
      ...(snapshot.updatedBy ? { updatedBy: snapshot.updatedBy } : {})
    },
    created_at: snapshot.updatedAt,
    updated_at: snapshot.updatedAt,
    updated_by: snapshot.updatedBy ?? null
  }), { rowLabel: (row) => row.edge_id })) {
    await client.query(
      `insert into platform_workflow_lineage_removed_edges
        (organization_id, space_id, namespace, runtime_id, edge_id, state, payload, created_at, updated_at, updated_by)
       select rows.organization_id, rows.space_id, rows.namespace, rows.runtime_id, rows.edge_id,
              rows.state, rows.payload, rows.created_at::timestamptz, rows.updated_at::timestamptz, rows.updated_by
       from jsonb_to_recordset($1::jsonb) as rows(
         organization_id text, space_id text, namespace text, runtime_id text, edge_id text,
         state text, payload jsonb, created_at text, updated_at text, updated_by text
       )
       on conflict (organization_id, space_id, namespace, runtime_id, edge_id)
       do update set state = excluded.state,
                     payload = excluded.payload,
                     updated_at = excluded.updated_at,
                     updated_by = excluded.updated_by
       where excluded.updated_at >= platform_workflow_lineage_removed_edges.updated_at`,
      [batch.json]
    );
  }
  await refreshPostgresWorkflowLineageRuntimeSummaries(client, [{
    organization_id: tenant.organizationId,
    space_id: tenant.spaceId,
    namespace: operation.namespace,
    runtime_id: snapshot.runtimeId
  }]);
}

function workflowLineageOperationTenantGroups<T>(
  operations: T[],
  scope: (operation: T) => PlatformTenantScope
): T[][] {
  const groups = new Map<string, T[]>();
  for (const operation of operations) {
    const tenant = platformTenantScope(scope(operation));
    const key = `${tenant.organizationId}\u0000${tenant.spaceId}`;
    const group = groups.get(key) ?? [];
    group.push(operation);
    groups.set(key, group);
  }
  return [...groups.values()];
}

export class PostgresPlatformWorkflowLineagePersistence implements PlatformWorkflowLineagePersistence {
  constructor(private readonly pool: pg.Pool) {}

  withRelationshipReadSnapshot<T>(tenantScope: PlatformTenantScope, read: () => Promise<T>): Promise<T> {
    return withPostgresTenantSnapshotQueryContext(this.pool, tenantScope, 30_000, read);
  }

  async getSettings(
    namespace: string,
    runtimeId: string,
    tenantScope: PlatformTenantScope = {}
  ): Promise<PlatformWorkflowLineageSettingsRecord | null> {
    const tenant = platformTenantScope(tenantScope);
    const result = await queryPostgresTenant(
      this.pool,
      tenant,
      `select payload
       from platform_workflow_lineage_settings
       where organization_id = $1 and space_id = $2 and namespace = $3 and runtime_id = $4
       limit 1`,
      [tenant.organizationId, tenant.spaceId, namespace, runtimeId]
    );
    return (result.rows[0]?.payload as PlatformWorkflowLineageSettingsRecord | undefined) ?? null;
  }

  async getRelationshipsSnapshot(
    namespace: string,
    runtimeId: string,
    tenantScope: PlatformTenantScope = {}
  ): Promise<PlatformWorkflowLineageRelationshipsSnapshot | null> {
    return (await this.getRelationshipsSnapshotHead(namespace, runtimeId, tenantScope)).snapshot;
  }

  async getRelationshipsSnapshotHead(
    namespace: string,
    runtimeId: string,
    tenantScope: PlatformTenantScope = {}
  ): Promise<{ snapshot: PlatformWorkflowLineageRelationshipsSnapshot | null; version: string | null }> {
    const tenant = platformTenantScope(tenantScope);
    const result = await queryPostgresTenant<{
      payload: PlatformWorkflowLineageRelationshipsSnapshot;
      snapshot_version: string;
    }>(
      this.pool,
      tenant,
      `select payload, xmin::text as snapshot_version
       from platform_workflow_lineage_snapshots
       where organization_id = $1 and space_id = $2 and namespace = $3 and runtime_id = $4
       limit 1`,
      [tenant.organizationId, tenant.spaceId, namespace, runtimeId]
    );
    const head = result.rows[0];
    return { snapshot: head?.payload ?? null, version: head?.snapshot_version ?? null };
  }

  async listRelationshipStates(
    namespace: string,
    runtimeId: string,
    tenantScope: PlatformTenantScope = {},
    limit = 500
  ): Promise<PlatformWorkflowLineageRelationshipState[]> {
    const tenant = platformTenantScope(tenantScope);
    const result = await queryPostgresTenant(
      this.pool,
      tenant,
      `select runtime_id, relationship_id, state, payload, updated_at, deleted_at, updated_by
       from platform_workflow_lineage_relationships
       where organization_id = $1 and space_id = $2 and namespace = $3 and runtime_id = $4
       order by updated_at desc
       limit $5`,
      [tenant.organizationId, tenant.spaceId, namespace, runtimeId, Math.max(1, Math.min(limit, 500))]
    );
    return result.rows.map((row) => {
      const payload = row.payload as Partial<PlatformWorkflowLineageRelationshipState>;
      return {
        version: 1,
        runtimeId: String(row.runtime_id),
        ...(optionalString(payload.projectId) ? { projectId: optionalString(payload.projectId) } : {}),
        ...(optionalString(payload.resourceId) ? { resourceId: optionalString(payload.resourceId) } : {}),
        ...(optionalString(payload.resourceType) ? { resourceType: optionalString(payload.resourceType) } : {}),
        relationshipId: String(row.relationship_id),
        state: row.state === "deleted" ? "deleted" : "active",
        ...(payload.relationship ? { relationship: payload.relationship } : {}),
        updatedAt: iso(row.updated_at),
        updatedBy: row.updated_by ? String(row.updated_by) : payload.updatedBy,
        deletedAt: row.deleted_at ? iso(row.deleted_at) : payload.deletedAt
      };
    });
  }

  async getRelationshipState(
    namespace: string,
    runtimeId: string,
    relationshipId: string,
    tenantScope: PlatformTenantScope = {}
  ): Promise<PlatformWorkflowLineageRelationshipState | null> {
    const tenant = platformTenantScope(tenantScope);
    const result = await queryPostgresTenant(
      this.pool,
      tenant,
      `with live as materialized (
         select runtime_id, relationship_id, state, payload, updated_at, deleted_at, updated_by
         from platform_workflow_lineage_relationships
         where organization_id = $1 and space_id = $2 and namespace = $3 and runtime_id = $4
           and relationship_id = $5
       )
       select * from live
       union all
       (select runtime_id, relationship_id, 'deleted' as state, payload, updated_at, deleted_at, updated_by
        from platform_workflow_lineage_relationship_tombstones
        where organization_id = $1 and space_id = $2 and namespace = $3 and runtime_id = $4
          and relationship_id = $5 and not exists (select 1 from live)
        order by tombstoned_at desc
        limit 1)`,
      [tenant.organizationId, tenant.spaceId, namespace, runtimeId, relationshipId]
    );
    return result.rows[0] ? workflowLineageRelationshipStateFromRow(result.rows[0]) : null;
  }

  async listCompactedRelationshipStates(
    namespace: string,
    runtimeId: string,
    tenantScope: PlatformTenantScope,
    filters: { from?: string; to?: string; relationType?: string; limit: number }
  ): Promise<PlatformWorkflowLineageRelationshipState[]> {
    const tenant = platformTenantScope(tenantScope);
    const values: unknown[] = [tenant.organizationId, tenant.spaceId, namespace, runtimeId];
    const selection: string[] = [];
    if (filters.from) selection.push(`archived.from_node_id = $${values.push(filters.from)}`);
    if (filters.to) selection.push(`archived.to_node_id = $${values.push(filters.to)}`);
    if (filters.relationType) selection.push(`archived.relation_type = $${values.push(filters.relationType)}`);
    const limit = values.push(boundedLimit(filters.limit, 100, 500));
    const result = await queryPostgresTenant(this.pool, tenant,
      `select archived.runtime_id, archived.relationship_id, 'deleted' as state,
              archived.payload, archived.updated_at, archived.deleted_at, archived.updated_by
       from platform_workflow_lineage_relationship_tombstones archived
       where archived.organization_id = $1 and archived.space_id = $2
         and archived.namespace = $3 and archived.runtime_id = $4
         and not exists (
           select 1 from platform_workflow_lineage_relationships live
           where (live.organization_id, live.space_id, live.namespace, live.runtime_id, live.relationship_id)
             = (archived.organization_id, archived.space_id, archived.namespace, archived.runtime_id, archived.relationship_id)
         )
         and not exists (
           select 1 from platform_workflow_lineage_relationship_tombstones newer
           where (newer.organization_id, newer.space_id, newer.namespace, newer.runtime_id, newer.relationship_id)
             = (archived.organization_id, archived.space_id, archived.namespace, archived.runtime_id, archived.relationship_id)
             and newer.tombstoned_at > archived.tombstoned_at
         )
         ${selection.length ? `and ${selection.join(" and ")}` : ""}
       order by date_trunc('milliseconds', archived.updated_at) desc, archived.relationship_id collate "C"
       limit $${limit}`,
      values);
    return result.rows.map(workflowLineageRelationshipStateFromRow);
  }

  async listRelationshipStatesPage(
    namespace: string,
    runtimeId: string,
    tenantScope: PlatformTenantScope = {},
    options: { limit?: number; cursor?: { updatedAt: string; id: string } } = {}
  ): Promise<PlatformWorkflowLineageRelationshipStatePage> {
    const tenant = platformTenantScope(tenantScope);
    const limit = boundedLimit(options.limit ?? 1000, 1000, 1000);
    const params: unknown[] = [tenant.organizationId, tenant.spaceId, namespace, runtimeId];
    let cursorSql = "";
    if (options.cursor) {
      params.push(options.cursor.updatedAt, options.cursor.id);
      const updatedAtParam = params.length - 1;
      const idParam = params.length;
      cursorSql = `and (updated_at, relationship_id) < ($${updatedAtParam}::timestamptz, $${idParam})`;
    }
    params.push(limit + 1);
    const limitParam = params.length;
    const result = await queryPostgresTenant(
      this.pool,
      tenant,
      `select runtime_id, relationship_id, state, payload, updated_at, deleted_at, updated_by,
              ${preciseCursorTimestampSql("updated_at")}
       from platform_workflow_lineage_relationships
       where organization_id = $1 and space_id = $2 and namespace = $3 and runtime_id = $4
       ${cursorSql}
       order by updated_at desc, relationship_id desc
       limit $${limitParam}`,
      params
    );
    const rows = result.rows.slice(0, limit);
    const last = result.rows.length > limit ? rows.at(-1) : undefined;
    return {
      states: rows.map(workflowLineageRelationshipStateFromRow),
      ...(last ? { nextCursor: { updatedAt: last.cursor_timestamp ?? iso(last.updated_at), id: String(last.relationship_id) } } : {})
    };
  }

  async listRemovedEdgeStates(
    namespace: string,
    runtimeId: string,
    tenantScope: PlatformTenantScope = {},
    limit = 500
  ): Promise<PlatformWorkflowLineageRemovedEdgeState[]> {
    const tenant = platformTenantScope(tenantScope);
    const result = await queryPostgresTenant(
      this.pool,
      tenant,
      `select runtime_id, edge_id, state, payload, updated_at, updated_by
       from platform_workflow_lineage_removed_edges
       where organization_id = $1 and space_id = $2 and namespace = $3 and runtime_id = $4
       order by updated_at desc
       limit $5`,
      [tenant.organizationId, tenant.spaceId, namespace, runtimeId, Math.max(1, Math.min(limit, 500))]
    );
    return result.rows.map((row) => {
      const payload = row.payload as Partial<PlatformWorkflowLineageRemovedEdgeState>;
      return {
        version: 1,
        runtimeId: String(row.runtime_id),
        ...(optionalString(payload.projectId) ? { projectId: optionalString(payload.projectId) } : {}),
        ...(optionalString(payload.resourceId) ? { resourceId: optionalString(payload.resourceId) } : {}),
        ...(optionalString(payload.resourceType) ? { resourceType: optionalString(payload.resourceType) } : {}),
        edgeId: String(row.edge_id),
        state: row.state === "inactive" ? "inactive" : "active",
        updatedAt: iso(row.updated_at),
        updatedBy: row.updated_by ? String(row.updated_by) : payload.updatedBy
      };
    });
  }

  async listRemovedEdgeStatesPage(
    namespace: string,
    runtimeId: string,
    tenantScope: PlatformTenantScope = {},
    options: { limit?: number; cursor?: { updatedAt: string; id: string } } = {}
  ): Promise<PlatformWorkflowLineageRemovedEdgeStatePage> {
    const tenant = platformTenantScope(tenantScope);
    const limit = boundedLimit(options.limit ?? 1000, 1000, 1000);
    const params: unknown[] = [tenant.organizationId, tenant.spaceId, namespace, runtimeId];
    let cursorSql = "";
    if (options.cursor) {
      params.push(options.cursor.updatedAt, options.cursor.id);
      const updatedAtParam = params.length - 1;
      const idParam = params.length;
      cursorSql = `and (updated_at, edge_id) < ($${updatedAtParam}::timestamptz, $${idParam})`;
    }
    params.push(limit + 1);
    const limitParam = params.length;
    const result = await queryPostgresTenant(
      this.pool,
      tenant,
      `select runtime_id, edge_id, state, payload, updated_at, updated_by,
              ${preciseCursorTimestampSql("updated_at")}
       from platform_workflow_lineage_removed_edges
       where organization_id = $1 and space_id = $2 and namespace = $3 and runtime_id = $4
       ${cursorSql}
       order by updated_at desc, edge_id desc
       limit $${limitParam}`,
      params
    );
    const rows = result.rows.slice(0, limit);
    const last = result.rows.length > limit ? rows.at(-1) : undefined;
    return {
      states: rows.map(workflowLineageRemovedEdgeStateFromRow),
      ...(last ? { nextCursor: { updatedAt: last.cursor_timestamp ?? iso(last.updated_at), id: String(last.edge_id) } } : {})
    };
  }

  async compactRelationshipOverlays(
    namespace: string,
    runtimeId: string,
    tenantScope: WorkflowLineageStorageScope,
    options: PlatformWorkflowLineageOverlayCompactionOptions
  ): Promise<{ relationshipRowsDeleted: number; removedEdgeRowsDeleted: number; updatedAtThrough: string }> {
    const limit = boundedLimit(options.limit ?? 5000, 5000, 20000);
    const client = await this.pool.connect();
    let operationFailed = false;
    try {
      await client.query("begin");
      for (const statement of writeBatchTransactionGuardStatements()) {
        await client.query(statement);
      }
      const tenant = await setPostgresTenantContext(client, tenantScope);
      const scopeParams = [tenant.organizationId, tenant.spaceId, namespace, runtimeId, options.updatedAtThrough];
      // Keep the published head stable until both overlay deletes and the summary update commit.
      const { rows: [head] } = await client.query<{ snapshot_version: string; covers_cutoff: boolean; storage_mode: string | null }>(
        `select xmin::text as snapshot_version, updated_at >= $5::timestamptz as covers_cutoff,
                payload ->> 'storageMode' as storage_mode
         from platform_workflow_lineage_snapshots
         where organization_id = $1 and space_id = $2 and namespace = $3 and runtime_id = $4
         for share`,
        scopeParams
      );
      if (!head?.covers_cutoff || (options.expectedSnapshotVersion !== undefined
        && options.expectedSnapshotVersion !== head.snapshot_version)) {
        throw new PlatformPersistenceConflictError("Workflow Lineage snapshot changed before compaction. Reload and retry.");
      }
      if (head.storage_mode !== "normalized_rows") {
        throw new PlatformPersistenceConflictError("Rebuild the legacy Workflow Lineage snapshot before compaction.");
      }
      const relationshipResult = await client.query(
        `delete from platform_workflow_lineage_relationships rows
         where rows.ctid in (
           select candidate.ctid
           from platform_workflow_lineage_relationships candidate
           where organization_id = $1
             and space_id = $2
             and namespace = $3
             and runtime_id = $4
             and state = 'deleted'
             and updated_at <= $5::timestamptz
             and exists (
               select 1 from platform_workflow_lineage_relationship_tombstones proof
               where (proof.organization_id, proof.space_id, proof.namespace, proof.runtime_id, proof.relationship_id)
                   = (candidate.organization_id, candidate.space_id, candidate.namespace, candidate.runtime_id, candidate.relationship_id)
                 and proof.tombstoned_at = coalesce(candidate.deleted_at, candidate.updated_at)
                 and proof.updated_at = candidate.updated_at
                 and proof.payload = candidate.payload
               for key share
             )
           order by updated_at asc, relationship_id asc
           limit $6
           for update skip locked
         )`,
        [...scopeParams, limit]
      );
      const removedEdgeResult = await client.query(
        `delete from platform_workflow_lineage_removed_edges rows
         where rows.ctid in (
           select candidate.ctid
           from platform_workflow_lineage_removed_edges candidate
           where organization_id = $1
             and space_id = $2
             and namespace = $3
             and runtime_id = $4
             and state = 'inactive'
             and updated_at <= $5::timestamptz
             and exists (
               select 1 from platform_workflow_lineage_removed_edge_tombstones proof
               where (proof.organization_id, proof.space_id, proof.namespace, proof.runtime_id, proof.edge_id)
                   = (candidate.organization_id, candidate.space_id, candidate.namespace, candidate.runtime_id, candidate.edge_id)
                 and proof.tombstoned_at = candidate.updated_at
                 and proof.updated_at = candidate.updated_at
                 and proof.payload = candidate.payload
               for key share
             )
           order by updated_at asc, edge_id asc
           limit $6
           for update skip locked
        )`,
        [...scopeParams, limit]
      );
      await refreshPostgresWorkflowLineageRuntimeSummaries(client, [{
        organization_id: tenant.organizationId,
        space_id: tenant.spaceId,
        namespace,
        runtime_id: runtimeId
      }]);
      const result = {
        relationshipRowsDeleted: relationshipResult.rowCount ?? 0,
        removedEdgeRowsDeleted: removedEdgeResult.rowCount ?? 0,
        updatedAtThrough: options.updatedAtThrough
      };
      await appendPostgresEvent(client, workflowLineageCompactionEvent(namespace, runtimeId, tenantScope, options.audit, result));
      const completion = options.prepareCompletion?.(result);
      if (completion) await completePostgresMaterializationJobOrThrow(client, completion);
      await client.query("commit");
      return result;
    } catch (error) {
      operationFailed = true;
      await client.query("rollback");
      throw error;
    } finally {
      await releasePostgresTenantClient(client, operationFailed);
    }
  }

  async listRelationshipHistory(
    namespace: string,
    runtimeId: string,
    relationshipId: string,
    tenantScope: PlatformTenantScope = {},
    limit = 100
  ): Promise<WorkflowLineageRelationshipHistoryItem[]> {
    const tenant = platformTenantScope(tenantScope);
    const result = await queryPostgresTenant(
      this.pool,
      tenant,
      `select event_id, event_type, payload, created_at
       from platform_events
       where organization_id = $1
         and space_id = $2
         and namespace = $3
         and area = 'workflow-lineage'
         and record_id = $4
         and event_type in ('workflow-lineage.relationship.upserted', 'workflow-lineage.relationship.deleted')
         and (
           payload -> 'relationship' ->> 'id' = $5
           or payload ->> 'relationshipId' = $5
         )
       order by created_at desc, event_id desc
       limit $6`,
      [tenant.organizationId, tenant.spaceId, namespace, runtimeId, relationshipId, boundedLimit(limit, 100, 100)]
    );
    return result.rows.map((row) => {
      const payload = row.payload && typeof row.payload === "object" && !Array.isArray(row.payload)
        ? row.payload as Record<string, unknown>
        : {};
      const eventType = row.event_type === "workflow-lineage.relationship.deleted"
        ? "workflow-lineage.relationship.deleted"
        : "workflow-lineage.relationship.upserted";
      const createdAt = iso(row.created_at);
      const updatedAt = optionalString(payload.updatedAt) ?? createdAt;
      const updatedBy = optionalString(payload.updatedBy);
      const relationship = relationshipFromWorkflowLineageEventPayload(payload, updatedAt, updatedBy);
      return {
        eventId: String(row.event_id),
        eventType,
        state: eventType === "workflow-lineage.relationship.deleted" ? "deleted" : "active",
        runtimeId: optionalString(payload.runtimeId) ?? runtimeId,
        relationshipId: optionalString(payload.relationshipId) ?? relationship?.id ?? relationshipId,
        ...(relationship ? { relationship } : {}),
        ...(optionalNumber(payload.relationshipCount) !== undefined ? { relationshipCount: optionalNumber(payload.relationshipCount) } : {}),
        ...(optionalNumber(payload.removedEdgeCount) !== undefined ? { removedEdgeCount: optionalNumber(payload.removedEdgeCount) } : {}),
        ...(optionalBoolean(payload.relationshipExisted) !== undefined ? { relationshipExisted: optionalBoolean(payload.relationshipExisted) } : {}),
        ...(optionalBoolean(payload.generatedEdgeRemoved) !== undefined ? { generatedEdgeRemoved: optionalBoolean(payload.generatedEdgeRemoved) } : {}),
        createdAt,
        updatedAt,
        updatedBy
      };
    });
  }
}
