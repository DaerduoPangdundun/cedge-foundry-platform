import { randomUUID } from "node:crypto";
import pg from "pg";
import type {
  PlatformAgentDraftRecord,
  PlatformAgentHarnessRunRecord,
  PlatformAgentHarnessSuiteRecord,
  PlatformAgentJobContextCompaction,
  PlatformAgentJobPlanNode,
  PlatformAgentJobRecord,
  PlatformAgentJobRuntimeDynamicSubplanSchedulerCandidate,
  PlatformAgentProviderUsageAlertRecord,
  PlatformAgentRuntimeBudgetPolicyRecord,
  PlatformAgentRuntimeDynamicNodeQueueItem,
  PlatformAgentRuntimeDynamicNodeStandaloneExecutionEligibility,
  PlatformAgentRuntimeDynamicNodeTerminalEvidenceItem,
  PlatformAgentRuntimeDynamicNodeQueueSummary,
  PlatformAgentRunRecord
} from "#shared/agents";
import type {
  PlatformAgentDraftUpsertOperation,
  PlatformAgentHarnessRunUpsertOperation,
  PlatformAgentHarnessSuiteUpsertOperation,
  PlatformAgentHarnessSuiteScheduleClaimOptions,
  PlatformAgentJobUpsertOperation,
  PlatformAgentJobClaimOptions,
  PlatformAgentPersistence,
  PlatformAgentPersistenceFilters,
  PlatformAgentNextRuntimeDynamicNodeClaimOptions,
  PlatformAgentContextCompactionSaveRecord,
  PlatformAgentContextCompactionStorePointer,
  PlatformAgentJobSchedulerFairnessState,
  PlatformAgentJobSchedulerFairnessStateRecord,
  PlatformAgentProviderUsageState,
  PlatformAgentProviderUsageStateMutation,
  PlatformAgentRuntimeDynamicNodeClaimOptions,
  PlatformAgentRuntimeDynamicNodeClaimResult,
  PlatformAgentProviderUsageAlertUpsertOperation,
  PlatformAgentRuntimeBudgetPolicyUpsertOperation,
  PlatformAgentRunUpsertOperation
} from "../../../../platform/agents/support/platform_agent_persistence.js";
import {
  claimPlatformAgentRuntimeDynamicSubplanLease,
  platformAgentJobRuntimeDynamicNodeQueueItems,
  platformAgentJobRuntimeDynamicSubplanWorkItem,
  platformAgentRuntimeDynamicNodeQueueItemId,
  platformAgentRuntimeDynamicSubplanNodeIsDynamic,
  platformAgentJobsRuntimeDynamicNodeQueueItems,
  platformAgentRuntimeDynamicNodeQueueItemWithActiveRowLifecycle,
  sortPlatformAgentRuntimeDynamicNodeQueueItems
} from "../../../../platform/agents/runtime/platform_agent_runtime_dynamic_subplan.js";
import type { PlatformTenantScope } from "../../../../platform/tenancy/platform_tenant_scope.js";
import { platformTenantScope } from "../../../../platform/tenancy/platform_tenant_scope.js";
import { boundedLimit, writeBatchTransactionGuardStatements } from "../platform_persistence_postgres_model.js";
import { serializedPostgresJsonbValue } from "../platform_persistence_postgres_jsonb_batches.js";
import { advisoryLockKey } from "../platform_persistence_postgres_schema_model.js";
import {
  queryPostgresTenant,
  setPostgresTenantContext,
  withPostgresTenantClient
} from "../platform_persistence_postgres_tenant.js";

import { replacePostgresAgentRuntimeDynamicNodeRows } from "./platform_persistence_postgres_agents_writes.js";
import { addProjectFilters, addQualifiedProjectFilters, normalizedExcludeProjectIds } from "./platform_persistence_postgres_agents_query_helpers.js";

export async function claimPostgresAgentJobRuntimeDynamicNodes(
  pool: pg.Pool,
  namespace: string,
  options: PlatformAgentRuntimeDynamicNodeClaimOptions
): Promise<PlatformAgentRuntimeDynamicNodeClaimResult | null> {
  const tenant = platformTenantScope(options);
  return await withPostgresTenantClient(pool, tenant, async (client) => {
    await client.query("begin");
    try {
      for (const statement of writeBatchTransactionGuardStatements()) await client.query(statement);
      const directClaimLockKey = advisoryLockKey(
        `${tenant.organizationId}:${tenant.spaceId}:${namespace}:agents:runtime-dynamic-nodes:${options.jobId}`
      );
      await client.query("select pg_advisory_xact_lock($1, $2)", directClaimLockKey);
      const now = new Date().toISOString();
      if (options.workItems?.length) {
        const queueItemIds = options.workItems.map((item) =>
          platformAgentRuntimeDynamicNodeQueueItemId(options.jobId, item.nodeId)
        );
        const rowParams: unknown[] = [
          tenant.organizationId,
          tenant.spaceId,
          namespace,
          options.jobId,
          queueItemIds,
          now
        ];
        const rowClaimableStatusTerm =
          "(nodes.status = 'queued' or (nodes.status = 'running' and nodes.lease_until <= $6::timestamptz))";
        const rowWhere = [
          "nodes.organization_id = $1",
          "nodes.space_id = $2",
          "nodes.namespace = $3",
          "nodes.owner_job_id = $4",
          "nodes.queue_item_id = any($5::text[])",
          rowClaimableStatusTerm,
          "jobs.status = 'running'",
          "jobs.lease_until > $6::timestamptz"
        ];
        addQualifiedProjectFilters(rowWhere, rowParams, options, "nodes");
        const rowResult = await client.query(
          `select nodes.payload as queue_payload, jobs.payload as job_payload
           from platform_agent_runtime_dynamic_nodes nodes
           join platform_agent_jobs jobs
             on jobs.organization_id = nodes.organization_id
            and jobs.space_id = nodes.space_id
            and jobs.namespace = nodes.namespace
            and jobs.job_id = nodes.owner_job_id
           where ${rowWhere.join(" and ")}
           order by array_position($5::text[], nodes.queue_item_id)
           for update of nodes, jobs skip locked`,
          rowParams
        );
        const rowBackedCurrent = rowResult.rows[0]?.job_payload as PlatformAgentJobRecord | undefined;
        if (rowBackedCurrent?.progress) {
          const workItems = rowResult.rows.map((row) =>
            (row.queue_payload as PlatformAgentRuntimeDynamicNodeQueueItem).workItem
          );
          const claim = claimPlatformAgentRuntimeDynamicSubplanLease(rowBackedCurrent.progress, {
            workerId: options.workerId,
            leaseMs: options.leaseMs,
            workItems,
            ...(options.maxWorkItems ? { maxWorkItems: options.maxWorkItems } : {})
          });
          const updated: PlatformAgentJobRecord = {
            ...rowBackedCurrent,
            updatedAt: claim.lease?.claimedAt ?? rowBackedCurrent.updatedAt,
            updatedBy: claim.lease?.workerId ?? rowBackedCurrent.updatedBy,
            progress: claim.progress
          };
          await client.query(
            `update platform_agent_jobs
             set updated_at = $5::timestamptz,
                 updated_by = $6,
                 payload = $7::jsonb
             where organization_id = $1 and space_id = $2 and namespace = $3 and job_id = $4`,
            [
              tenant.organizationId,
              tenant.spaceId,
              namespace,
              updated.jobId,
              updated.updatedAt,
              updated.updatedBy,
              serializedPostgresJsonbValue(updated, { valueLabel: "Agent runtime job" }).json
            ]
          );
          await replacePostgresAgentRuntimeDynamicNodeRows(client, [
            { namespace, tenant, job: updated }
          ]);
          await client.query("commit");
          return {
            job: updated,
            claimedWorkItems: claim.claimedWorkItems,
            ...(claim.lease ? { lease: claim.lease } : {})
          };
        }
        const projectionPresence = await client.query(
          `select jobs.payload as job_payload
           from platform_agent_runtime_dynamic_nodes nodes
           join platform_agent_jobs jobs
             on jobs.organization_id = nodes.organization_id
            and jobs.space_id = nodes.space_id
            and jobs.namespace = nodes.namespace
            and jobs.job_id = nodes.owner_job_id
           where ${rowWhere.filter((term) => term !== rowClaimableStatusTerm).join(" and ")}
             and nodes.status in ('queued', 'running')
           limit 1`,
          rowParams
        );
        const presentJob = projectionPresence.rows[0]?.job_payload as PlatformAgentJobRecord | undefined;
        if (presentJob) {
          await client.query("commit");
          return {
            job: presentJob,
            claimedWorkItems: []
          };
        }
      }

      const params: unknown[] = [tenant.organizationId, tenant.spaceId, namespace, options.jobId, now];
      const where = [
        "organization_id = $1",
        "space_id = $2",
        "namespace = $3",
        "job_id = $4",
        "status = 'running'",
        "lease_until > $5::timestamptz"
      ];
      addProjectFilters(where, params, options);
      const result = await client.query(
        `select payload
         from platform_agent_jobs
         where ${where.join(" and ")}
         for update`,
        params
      );
      const current = result.rows[0]?.payload as PlatformAgentJobRecord | undefined;
      if (!current) {
        await client.query("commit");
        return null;
      }
      if (!current.progress) {
        await client.query("commit");
        return {
          job: current,
          claimedWorkItems: []
        };
      }
      const claim = claimPlatformAgentRuntimeDynamicSubplanLease(current.progress, {
        workerId: options.workerId,
        leaseMs: options.leaseMs,
        ...(options.workItems ? { workItems: options.workItems } : {}),
        ...(options.maxWorkItems ? { maxWorkItems: options.maxWorkItems } : {})
      });
      const updated: PlatformAgentJobRecord = {
        ...current,
        updatedAt: claim.lease?.claimedAt ?? current.updatedAt,
        updatedBy: claim.lease?.workerId ?? current.updatedBy,
        progress: claim.progress
      };
      await client.query(
        `update platform_agent_jobs
         set updated_at = $5::timestamptz,
             updated_by = $6,
             payload = $7::jsonb
         where organization_id = $1 and space_id = $2 and namespace = $3 and job_id = $4`,
        [
          tenant.organizationId,
          tenant.spaceId,
          namespace,
          options.jobId,
          updated.updatedAt,
          updated.updatedBy,
          serializedPostgresJsonbValue(updated, { valueLabel: "Agent runtime job" }).json
        ]
      );
      await replacePostgresAgentRuntimeDynamicNodeRows(client, [
        { namespace, tenant, job: updated }
      ]);
      await client.query("commit");
      return {
        job: updated,
        claimedWorkItems: claim.claimedWorkItems,
        ...(claim.lease ? { lease: claim.lease } : {})
      };
    } catch (error) {
      await client.query("rollback");
      throw error;
    }
  });
}

export async function claimNextPostgresAgentJobRuntimeDynamicNodes(
  pool: pg.Pool,
  namespace: string,
  options: PlatformAgentNextRuntimeDynamicNodeClaimOptions
): Promise<PlatformAgentRuntimeDynamicNodeClaimResult | null> {
  const tenant = platformTenantScope(options);
  return await withPostgresTenantClient(pool, tenant, async (client) => {
    await client.query("begin");
    try {
      for (const statement of writeBatchTransactionGuardStatements()) await client.query(statement);
      const now = new Date().toISOString();
      const maxWorkItems = boundedLimit(options.maxWorkItems ?? 1, 1, 100);
      const rowParams: unknown[] = [tenant.organizationId, tenant.spaceId, namespace, options.workerId, now];
      const rowClaimableStatusTerm =
        "(nodes.status = 'queued' or (nodes.status = 'running' and nodes.lease_until <= $5::timestamptz))";
      const rowWhere = [
        "nodes.organization_id = $1",
        "nodes.space_id = $2",
        "nodes.namespace = $3",
        rowClaimableStatusTerm,
        "jobs.status = 'running'",
        "jobs.worker_id = $4",
        "jobs.lease_until > $5::timestamptz",
        "jobs.payload->>'jobType' = 'agent_run'"
      ];
      addQualifiedProjectFilters(rowWhere, rowParams, options, "nodes");
      const rowExcludeProjectIds = normalizedExcludeProjectIds(options.excludeProjectIds);
      if (rowExcludeProjectIds.length) {
        rowParams.push(rowExcludeProjectIds);
        rowWhere.push(`nodes.project_id <> all($${rowParams.length}::text[])`);
      }
      rowParams.push(maxWorkItems);
      const rowResult = await client.query(
        `with candidate_owner as (
           select nodes.owner_job_id
           from platform_agent_runtime_dynamic_nodes nodes
           join platform_agent_jobs jobs
             on jobs.organization_id = nodes.organization_id
            and jobs.space_id = nodes.space_id
            and jobs.namespace = nodes.namespace
            and jobs.job_id = nodes.owner_job_id
           where ${rowWhere.join(" and ")}
           order by nodes.priority desc, nodes.available_at asc, nodes.queued_at asc, nodes.queue_item_id asc
           for update of nodes, jobs skip locked
           limit 1
         )
         select nodes.payload as queue_payload, jobs.payload as job_payload
         from candidate_owner
         join platform_agent_runtime_dynamic_nodes nodes
           on nodes.organization_id = $1
          and nodes.space_id = $2
          and nodes.namespace = $3
          and nodes.owner_job_id = candidate_owner.owner_job_id
         join platform_agent_jobs jobs
           on jobs.organization_id = nodes.organization_id
          and jobs.space_id = nodes.space_id
          and jobs.namespace = nodes.namespace
          and jobs.job_id = nodes.owner_job_id
         where ${rowClaimableStatusTerm}
           and jobs.status = 'running'
           and jobs.worker_id = $4
           and jobs.lease_until > $5::timestamptz
         order by nodes.priority desc, nodes.available_at asc, nodes.queued_at asc, nodes.queue_item_id asc
         for update of nodes, jobs skip locked
         limit $${rowParams.length}`,
        rowParams
      );
      const rowBackedCurrent = rowResult.rows[0]?.job_payload as PlatformAgentJobRecord | undefined;
      if (rowBackedCurrent?.progress) {
        const workItems = rowResult.rows.map((row) =>
          (row.queue_payload as PlatformAgentRuntimeDynamicNodeQueueItem).workItem
        );
        const claim = claimPlatformAgentRuntimeDynamicSubplanLease(rowBackedCurrent.progress, {
          workerId: options.workerId,
          leaseMs: options.leaseMs,
          workItems,
          maxWorkItems
        });
        const updated: PlatformAgentJobRecord = {
          ...rowBackedCurrent,
          updatedAt: claim.lease?.claimedAt ?? rowBackedCurrent.updatedAt,
          updatedBy: claim.lease?.workerId ?? rowBackedCurrent.updatedBy,
          progress: claim.progress
        };
        await client.query(
          `update platform_agent_jobs
           set updated_at = $5::timestamptz,
               updated_by = $6,
               payload = $7::jsonb
           where organization_id = $1 and space_id = $2 and namespace = $3 and job_id = $4`,
          [
            tenant.organizationId,
            tenant.spaceId,
            namespace,
            updated.jobId,
            updated.updatedAt,
            updated.updatedBy,
            serializedPostgresJsonbValue(updated, { valueLabel: "Agent runtime job" }).json
          ]
        );
        await replacePostgresAgentRuntimeDynamicNodeRows(client, [
          { namespace, tenant, job: updated }
        ]);
        await client.query("commit");
        return {
          job: updated,
          claimedWorkItems: claim.claimedWorkItems,
          ...(claim.lease ? { lease: claim.lease } : {})
        };
      }
      const projectionPresence = await client.query(
        `select 1
         from platform_agent_runtime_dynamic_nodes nodes
         join platform_agent_jobs jobs
           on jobs.organization_id = nodes.organization_id
          and jobs.space_id = nodes.space_id
          and jobs.namespace = nodes.namespace
          and jobs.job_id = nodes.owner_job_id
         where ${rowWhere.filter((term) => term !== rowClaimableStatusTerm).join(" and ")}
           and nodes.status in ('queued', 'running')
         limit 1`,
        rowParams.slice(0, -1)
      );
      if (projectionPresence.rows.length) {
        await client.query("commit");
        return null;
      }

      const params: unknown[] = [tenant.organizationId, tenant.spaceId, namespace, options.workerId, now];
      const where = [
        "organization_id = $1",
        "space_id = $2",
        "namespace = $3",
        "status = 'running'",
        "worker_id = $4",
        "lease_until > $5::timestamptz"
      ];
      addProjectFilters(where, params, options);
      const excludeProjectIds = normalizedExcludeProjectIds(options.excludeProjectIds);
      if (excludeProjectIds.length) {
        params.push(excludeProjectIds);
        where.push(`project_id <> all($${params.length}::text[])`);
      }
      const result = await client.query(
        `select payload
         from platform_agent_jobs
         where ${where.join(" and ")}
           and payload->>'jobType' = 'agent_run'
           and exists (
             select 1
             from jsonb_array_elements_text(coalesce(payload #> '{progress,plan,scheduling,runnableNodeIds}', '[]'::jsonb)) runnable(node_id)
             where exists (
               select 1
               from jsonb_array_elements(coalesce(payload #> '{progress,plan,nodes}', '[]'::jsonb)) node
               where node->>'nodeId' = runnable.node_id
                 and node->>'status' = 'pending'
             )
               and (
                 runnable.node_id like 'agent-plan:model:turn:%'
                 or (
                   runnable.node_id like 'agent-plan:tools:turn:%'
                   and exists (
                     select 1
                     from jsonb_array_elements(coalesce(payload #> '{progress,contextCompaction,summary,modelToolCallCheckpoints}', '[]'::jsonb)) checkpoint
                     where checkpoint->>'turn' = substring(runnable.node_id from '^agent-plan:tools:turn:([0-9]+)$')
                       and jsonb_array_length(coalesce(checkpoint->'toolCalls', '[]'::jsonb)) > 0
                   )
                 )
                 or (
                   runnable.node_id like 'agent-plan:tool:%'
                   and exists (
                     select 1
                     from jsonb_array_elements(coalesce(payload #> '{progress,contextCompaction,summary,modelToolCallCheckpoints}', '[]'::jsonb)) checkpoint
                     where jsonb_array_length(coalesce(checkpoint->'toolCalls', '[]'::jsonb)) = 1
                       and regexp_replace(lower(checkpoint #>> '{toolCalls,0,id}'), '[^a-z0-9_.:-]+', '-', 'g') = substring(runnable.node_id from '^agent-plan:tool:[^:]+:([^:]+)$')
                   )
                 )
               )
           )
         order by priority desc, queued_at asc, job_id asc
         for update skip locked
         limit 1`,
        params
      );
      const current = result.rows[0]?.payload as PlatformAgentJobRecord | undefined;
      if (!current?.progress) {
        await client.query("commit");
        return current
          ? {
              job: current,
              claimedWorkItems: []
            }
          : null;
      }
      const claim = claimPlatformAgentRuntimeDynamicSubplanLease(current.progress, {
        workerId: options.workerId,
        leaseMs: options.leaseMs,
        ...(options.maxWorkItems ? { maxWorkItems: options.maxWorkItems } : {})
      });
      const updated: PlatformAgentJobRecord = {
        ...current,
        updatedAt: claim.lease?.claimedAt ?? current.updatedAt,
        updatedBy: claim.lease?.workerId ?? current.updatedBy,
        progress: claim.progress
      };
      await client.query(
        `update platform_agent_jobs
         set updated_at = $5::timestamptz,
             updated_by = $6,
             payload = $7::jsonb
         where organization_id = $1 and space_id = $2 and namespace = $3 and job_id = $4`,
        [
          tenant.organizationId,
          tenant.spaceId,
          namespace,
          updated.jobId,
          updated.updatedAt,
          updated.updatedBy,
          serializedPostgresJsonbValue(updated, { valueLabel: "Agent runtime job" }).json
        ]
      );
      await replacePostgresAgentRuntimeDynamicNodeRows(client, [
        { namespace, tenant, job: updated }
      ]);
      await client.query("commit");
      return {
        job: updated,
        claimedWorkItems: claim.claimedWorkItems,
        ...(claim.lease ? { lease: claim.lease } : {})
      };
    } catch (error) {
      await client.query("rollback");
      throw error;
    }
  });
}
