import type pg from "pg";
import type { ToolResultRecord } from "#shared";
import type { FreeApplicationTaskHistory } from "#shared/applications";
import type { FreeApplicationDrawingDocumentIndexQuery, FreeApplicationHistoryScope, FreeApplicationLegacyQuery, PlatformFreeApplicationHistoryPersistence } from "../../platform_free_application_history_persistence.js";
import type { PlatformResourceCursor } from "../../../../platform/resources/platform_resource_kernel.js";
import { platformTenantScope } from "../../../../platform/tenancy/platform_tenant_scope.js";
import { queryPostgresTenant, withPostgresTenantClient } from "../platform_persistence_postgres_tenant.js";
import { PlatformPersistenceConflictError } from "../../platform_persistence_helpers.js";
import { PostgresPlatformResourceKernelPersistence, registerPostgresPlatformResourceKind, upsertPostgresPlatformResource } from "./platform_persistence_postgres_resource_kernel.js";
import {listFreeApplicationHistoryQueryCandidates} from "./platform_persistence_postgres_free_application_history_query.js";
import { freeApplicationTaskResourceId } from "../../platform_free_application_history_identity.js";
import {serializedPostgresJsonbValue} from "../platform_persistence_postgres_jsonb_batches.js";
import {writeBatchTransactionGuardStatements} from "../platform_persistence_postgres_model.js";
export { freeApplicationTaskResourceId } from "../../platform_free_application_history_identity.js";

import {listFreeApplicationDrawingDocumentIndexCandidates} from "./platform_persistence_postgres_drawing_document_indices.js";
export const FREE_APPLICATION_TASK_KIND = "platform.free-application.task";

const shareReferencesTask = `share.organization_id = task.organization_id and share.space_id = task.space_id
  and share.namespace = task.namespace and share.reference_resource_id = task.resource_id`;

const prunableUnopenedTask = `task.organization_id = $1 and task.space_id = $2 and task.namespace = $3 and task.project_id = $4
  and task.kind_id = '${FREE_APPLICATION_TASK_KIND}' and task.status = 'active'
  and task.body #>> '{historyScope,applicationResourceId}' = $5 and task.body #>> '{historyScope,actor}' = $6
  and task.created_at < $7::timestamptz
  and nullif(task.body ->> 'lastOpenedAt', '') is null and nullif(task.metadata ->> 'taskOpenedAt', '') is null
  and not exists (
    select 1 from platform_application_result_shares share
    where ${shareReferencesTask} and share.revoked_at is null and share.expires_at > statement_timestamp()
  )`;

/** Uses the existing versioned resource tables and project/kind + JSONB scope indexes. */
export class PostgresFreeApplicationHistoryPersistence implements PlatformFreeApplicationHistoryPersistence {
  private readonly resources: PostgresPlatformResourceKernelPersistence;
  constructor(private readonly pool: pg.Pool, private readonly ready: () => Promise<void>) {
    this.resources = new PostgresPlatformResourceKernelPersistence(pool, ready);
  }
  async markTaskOpened(namespace:string,scope:FreeApplicationHistoryScope,taskId:string,openedAt:string){
    const current=await this.getTask(namespace,scope,taskId);if(!current||current.lastOpenedAt)return current??undefined;
    const next={...current,lastOpenedAt:openedAt,updatedAt:new Date(Math.max(Date.now(),Date.parse(current.updatedAt)+1)).toISOString()};
    try{await this.saveTask(namespace,scope,next,current.updatedAt);return next;}
    catch(error){if(error instanceof PlatformPersistenceConflictError){const latest=await this.getTask(namespace,scope,taskId);if(latest?.lastOpenedAt)return latest;}throw error;}
  }
  async pruneUnopenedTasks(namespace: string, scope: FreeApplicationHistoryScope, before: string): Promise<number> {
    await this.ready();
    return withPostgresTenantClient(this.pool, scope, async (client, tenant) => {
      await client.query("begin");
      try {
        await client.query("set transaction isolation level read committed");
        for (const statement of writeBatchTransactionGuardStatements()) await client.query(statement);
        const params = [tenant.organizationId, tenant.spaceId, namespace, scope.projectId, scope.applicationResourceId, scope.actor, before];
        // FOR UPDATE conflicts with the reference FK's KEY SHARE lock on this task.
        const stale = await client.query<{ resource_id: string }>(
          `select task.resource_id from platform_resources task where ${prunableUnopenedTask}
           order by task.created_at, task.resource_id limit 1000 for update of task skip locked`,
          params
        );
        const ids = stale.rows.map((row) => row.resource_id);
        let deletedTasks = 0;
        if (ids.length) {
          // The new snapshot sees a share that committed before we obtained the task lock.
          // Deleting the parent lets its foreign keys cascade to versions and inactive shares.
          // Skip a busy share row so the cascade cannot deadlock with lease cleanup and insertion.
          const deleted = await client.query(
            `delete from platform_resources task where task.resource_id = any($8::text[]) and ${prunableUnopenedTask}
             and not exists (
               select 1 from platform_application_result_shares share
               where ${shareReferencesTask}
                 and not exists (
                   select 1 from platform_application_result_shares inactive_share
                   where (inactive_share.organization_id, inactive_share.space_id, inactive_share.namespace, inactive_share.share_id)
                     = (share.organization_id, share.space_id, share.namespace, share.share_id)
                     and (inactive_share.revoked_at is not null or inactive_share.expires_at <= statement_timestamp())
                   for update of inactive_share skip locked
                 )
             )`,
            [...params, ids]
          );
          deletedTasks = deleted.rowCount ?? 0;
        }
        await client.query(`with pruned as(select q.actor,(select coalesce(jsonb_agg(j),'[]'::jsonb) from jsonb_array_elements(q.jobs) j
          where j->>'status' in ('queued','running') or (j->>'createdAt')::timestamptz >= $7::timestamptz
          or exists(select 1 from platform_resources r where r.organization_id=$1 and r.space_id=$2 and r.namespace=$3 and r.project_id=$4
            and r.kind_id='platform.free-application.task' and r.body#>>'{historyScope,applicationResourceId}'=$5 and r.body#>>'{historyScope,actor}'=$6
            and (nullif(r.body->>'lastOpenedAt','') is not null or nullif(r.metadata->>'taskOpenedAt','') is not null)
            and r.body->>'primaryResultId' in(select ref->>'resultId' from jsonb_array_elements(j->'resultRefs') ref))) jobs
          from platform_free_application_analysis_queues q where q.organization_id=$1 and q.space_id=$2 and q.namespace=$3 and q.project_id=$4
          and q.application_resource_id=$5 and q.actor=$6 for update)
          update platform_free_application_analysis_queues q set jobs=p.jobs,updated_at=now() from pruned p
          where q.organization_id=$1 and q.space_id=$2 and q.namespace=$3 and q.project_id=$4 and q.application_resource_id=$5 and q.actor=p.actor
          and q.jobs is distinct from p.jobs`,params);
        await client.query("commit");
        return deletedTasks;
      } catch (error) {
        await client.query("rollback");
        throw error;
      }
    });
  }
  async listDrawingDocumentIndexCandidates(namespace:string,query:FreeApplicationDrawingDocumentIndexQuery){
    await this.ready();return listFreeApplicationDrawingDocumentIndexCandidates(this.pool,namespace,query);
  }
  async getTask(namespace: string, scope: FreeApplicationHistoryScope, taskId: string) {
    const resource = await this.resources.getResource<FreeApplicationTaskHistory & { historyScope: FreeApplicationHistoryScope }>(namespace, freeApplicationTaskResourceId(scope, taskId), scope);
    if (!resource || resource.kindId !== FREE_APPLICATION_TASK_KIND || resource.status !== "active"
      || resource.projectId !== scope.projectId || resource.body.historyScope.actor !== scope.actor
      || resource.body.historyScope.applicationResourceId !== scope.applicationResourceId
      || resource.body.historyScope.agentId !== scope.agentId || resource.body.historyScope.agentResourceId !== scope.agentResourceId) return null;
    const { historyScope: _scope, ...task } = resource.body;
    return {...task,...(typeof resource.metadata.taskOpenedAt==='string'?{lastOpenedAt:resource.metadata.taskOpenedAt}:{})};
  }
  async listQueryCandidates(namespace:string,query:FreeApplicationLegacyQuery&{metadataCursor?:{updatedAt:string;key:string}}){
    await this.ready();return listFreeApplicationHistoryQueryCandidates(this.pool,namespace,query);
  }
  async listTasks(namespace: string, scope: FreeApplicationHistoryScope, options: { limit: number; cursor?: PlatformResourceCursor }) {
    const page = await this.resources.listResources<FreeApplicationTaskHistory & { historyScope: FreeApplicationHistoryScope }>({
      ...scope, namespace, kindId: FREE_APPLICATION_TASK_KIND, projectId: scope.projectId, status: "active",
      bodyContains: { historyScope: { projectId: scope.projectId, applicationResourceId: scope.applicationResourceId, actor: scope.actor,
        agentId: scope.agentId, agentResourceId: scope.agentResourceId } }, limit: options.limit, cursor: options.cursor
    });
    return { tasks: page.resources.map(({body,metadata}) => { const {historyScope: _scope, ...task} = body; return {...task,...(typeof metadata.taskOpenedAt==='string'?{lastOpenedAt:metadata.taskOpenedAt}:{})}; }), nextCursor: page.nextCursor };
  }
  async saveTask(namespace: string, scope: FreeApplicationHistoryScope, task: FreeApplicationTaskHistory, expectedUpdatedAt?: string) {
    await this.ready();
    // A single tenant-scoped connection holds the lock and performs both writes. No nested pool acquisition.
    await withPostgresTenantClient(this.pool, scope, async (client, tenant) => {
      await client.query("begin");
      try {
        for (const statement of writeBatchTransactionGuardStatements()) await client.query(statement);
        const resourceId = freeApplicationTaskResourceId(scope, task.taskId);
        const key = serializedPostgresJsonbValue([tenant.organizationId, tenant.spaceId, namespace, resourceId],
          {maxBytes:4096,valueLabel:"application task lock identity"}).json;
        await client.query("select pg_advisory_xact_lock(hashtextextended($1, 0))", [key]);
        const current = await client.query("select updated_at,metadata from platform_resources where organization_id=$1 and space_id=$2 and namespace=$3 and resource_id=$4",
          [tenant.organizationId, tenant.spaceId, namespace, resourceId]);
        const stamp = current.rows[0]?.updated_at;
        if (stamp && (!expectedUpdatedAt || new Date(stamp).toISOString() !== expectedUpdatedAt) || !stamp && expectedUpdatedAt) {
          throw new PlatformPersistenceConflictError("task history changed before atomic write");
        }
        await registerPostgresPlatformResourceKind(client, { ...scope, namespace, kindId: FREE_APPLICATION_TASK_KIND,
      displayName: "Free application task", description: "Actor-scoped task metadata and references to existing sealed tool results.",
      scope: "project", lifecycle: "versioned", currentSchemaVersion: 1, updatedAt: task.updatedAt });
        await upsertPostgresPlatformResource(client, { ...scope, namespace, resourceId,
      kindId: FREE_APPLICATION_TASK_KIND, projectId: scope.projectId, name: task.title, status: "active", schemaVersion: 1,
      body: { ...task, historyScope: { ...scope } }, changedAt: task.updatedAt, changedBy: scope.actor,
      metadata: { ...current.rows[0]?.metadata, applicationResourceId: scope.applicationResourceId, actor: scope.actor },
      ...(expectedUpdatedAt ? { expectedUpdatedAt } : {}) });
        await client.query("commit");
      } catch (error) {await client.query("rollback"); throw error;}
    });
  }
  async listLegacyResults(namespace: string, query: FreeApplicationLegacyQuery): Promise<ToolResultRecord[]> {
    await this.ready();
    const tenant = platformTenantScope(query);
    const params: unknown[] = [tenant.organizationId, tenant.spaceId, namespace, query.projectId, query.agentResourceId, query.actor,
      query.sourceResourceIds, query.projectDrawingIds, query.agentId, query.applicationResourceId];
    // The existing project_created index restricts this query to the one authorized Agent. Never scan another project/tenant.
    const where = ["organization_id=$1", "space_id=$2", "namespace=$3", "project_id=$4", "resource_id=$5", "resource_type='runtime-agent'",
      "tool_name='agent.cad'", "payload #>> '{input,actor}'=$6", "payload #>> '{input,agentId}'=$9", "payload #>> '{result,ok}'='true'",
      "(payload #>> '{input,offset}' is null or payload #>> '{input,offset}'='0')",
      "(payload #>> '{input,blockedOffset}' is null or payload #>> '{input,blockedOffset}'='0')",
      "not (payload->'input' ? 'fieldNames')",
      `not exists (select 1 from platform_resources saved where saved.organization_id=$1 and saved.space_id=$2 and saved.namespace=$3
        and saved.project_id=$4 and saved.kind_id='platform.free-application.task' and saved.status='active'
        and saved.body #>> '{historyScope,actor}'=$6 and saved.body #>> '{historyScope,applicationResourceId}'=$10
        and saved.body->>'primaryResultId'=platform_tool_results.result_id)`,
      "(payload #>> '{input,operation}' in ('boq_candidates','measure') or (payload #>> '{input,operation}'='query_evidence' and payload #>> '{input,table}' in ('spec_segments','annotation_specs','dimensions','texts','layers')))",
      "((payload #>> '{result,drawing,sourceScope}'='project_file' and payload #>> '{result,drawing,sourceResourceId}'=any($7::text[])) or (payload #>> '{result,drawing,sourceScope}'='project' and payload #>> '{result,drawing,id}'=any($8::text[])))"];
    if (query.cursor) {params.push(query.cursor.createdAt, query.cursor.resultId); where.push(`(created_at, result_id) < ($${params.length-1}::timestamptz,$${params.length})`);}
    params.push(Math.max(1, Math.min(101, query.limit)));
    // Only provenance and small request fields are needed for the list, not entity/quantity payloads or the tool schema.
    const result = await queryPostgresTenant(this.pool, tenant, `select result_id, created_at,
      payload - 'result' - 'tool' - 'preview' - 'rawResultJson' - 'toolCall' - 'input' || jsonb_build_object(
        'tool',jsonb_build_object('name',tool_name),
        'input',(payload->'input') - 'cadToolConfiguration' - 'configuration' - 'projectBinding',
        'result',jsonb_build_object('ok',true,'drawing',payload #> '{result,drawing}')) as payload
      from platform_tool_results where ${where.join(" and ")} order by created_at desc,result_id desc limit $${params.length}`, params);
    return result.rows.map(row => row.payload as ToolResultRecord);
  }
  async findInspection(namespace: string, scope: FreeApplicationHistoryScope, sourceSha256: string, at: string): Promise<string | null> {
    await this.ready();
    const tenant = platformTenantScope(scope);
    const result = await queryPostgresTenant(this.pool, tenant, `select result_id from platform_tool_results
      where organization_id=$1 and space_id=$2 and namespace=$3 and project_id=$4 and resource_id=$5 and resource_type='runtime-agent'
        and tool_name='agent.cad' and payload #>> '{input,actor}'=$6 and payload #>> '{input,agentId}'=$9
        and payload #>> '{input,operation}'='inspect' and payload #>> '{result,ok}'='true'
        and payload #>> '{result,drawing,sourceSha256}'=$7 and created_at <= $8::timestamptz
      order by created_at desc,result_id desc limit 1`, [tenant.organizationId, tenant.spaceId, namespace, scope.projectId, scope.agentResourceId, scope.actor, sourceSha256, at, scope.agentId]);
    return result.rows[0]?.result_id ?? null;
  }
}
