import pg from "pg";
import type {
  ActionNotificationInboxRecord,
  WriteExecutionOutboxAlertRecord,
  WriteExecutionOutboxInterruptedDispatch,
  WriteExecutionOutboxRecord,
  WriteProposalRecord
} from "#shared/actions";
import type {
  PlatformActionNotificationInboxFilters,
  PlatformActionNotificationInboxPage,
  GovernedWriteExecutionOutboxUpsertOperation,
  GovernedWriteProposalUpsertOperation,
  PlatformGovernedWriteAuditEvent,
  PlatformWriteExecutionOutboxClaim,
  PlatformWriteExecutionOutboxClaimFence,
  PlatformWriteExecutionOutboxClaimRequest,
  PlatformWriteExecutionOutboxDrainQuery,
  PlatformWriteExecutionOutboxRelease,
  PlatformWriteExecutionOutboxRenewRequest,
  PlatformWriteExecutionOutboxRenewal,
  PlatformWriteProposalPersistence,
  PlatformWriteProposalPersistenceFilters,
  WriteExecutionOutboxRecoveryRow
} from "../../../../actions/proposals/write_proposal_persistence.js";
import { writeExecutionOutboxAlert } from "../../../../actions/proposals/write_proposal_outbox_alerts.js";
import {
  proposalLifecycleIds,
  WRITE_EXECUTION_OUTBOX_MAX_LEASE_MS,
  WRITE_EXECUTION_OUTBOX_MIN_LEASE_MS,
  type ProposalLifecycleScope,
  type ProposalLifecycleState
} from "../../../../actions/proposals/write_proposal_persistence.js";
import { platformTenantScope } from "../../../../platform/tenancy/platform_tenant_scope.js";
import type { PlatformPersistenceRecordCursor } from "../../platform_persistence_primitives.js";
import { appendPostgresEvent } from "../platform_persistence_postgres_append.js";
import {
  boundedLimit,
  writeBatchTransactionGuardStatements
} from "../platform_persistence_postgres_model.js";
import { serializedPostgresJsonbValue } from "../platform_persistence_postgres_jsonb_batches.js";
import {
  queryPostgresTenant,
  setPostgresTenantContext,
  withPostgresTenantClient
} from "../platform_persistence_postgres_tenant.js";

const GOVERNED_WRITE_AREA = "governed-write";
const OUTBOX_TABLE = "platform_governed_write_execution_outbox";
// Claim metadata lives with the fenced row and stays out of the public outbox payload.
const DISPATCH_LEASE = "executionDispatchLease";

function outboxLeaseDurationMs(value: number): number {
  if (!Number.isInteger(value) || value < WRITE_EXECUTION_OUTBOX_MIN_LEASE_MS || value > WRITE_EXECUTION_OUTBOX_MAX_LEASE_MS) {
    throw new Error("Invalid governed write outbox lease duration");
  }
  return value;
}

export class PostgresPlatformWriteProposalPersistence implements PlatformWriteProposalPersistence {
  constructor(
    private readonly pool: pg.Pool,
    private readonly ready: () => Promise<void>
  ) {}

  async appendWriteAuditEvent(event: PlatformGovernedWriteAuditEvent): Promise<void> {
    await this.ready();
    await withPostgresTenantClient(this.pool, event, (client, tenant) => appendPostgresEvent(client, governedWriteEvent(event, tenant)));
  }

  async hasPendingIntakeProposals(namespace: string, scope: Required<Pick<ProposalLifecycleScope, "organizationId" | "spaceId" | "projectId">>): Promise<boolean> {
    if (!scope.organizationId?.trim() || !scope.spaceId?.trim() || !scope.projectId?.trim()) {
      throw new Error("Pending proposal probes require explicit tenant and project scope.");
    }
    await this.ready();
    const tenant = platformTenantScope(scope);
    const result = await queryPostgresTenant<{ has_pending: boolean }>(this.pool, tenant,
      `select exists (select 1 from platform_governed_write_proposals
       where organization_id = $1 and space_id = $2 and namespace = $3 and project_id = $4
         and status in ('draft', 'approved')
         and case when status = 'draft' then true
           when status = 'approved' then
             jsonb_typeof(payload #> '{approvalPolicy,policyId}') = 'string'
             and (payload #>> '{approvalPolicy,policyId}') <> ''
           else false end) as has_pending`,
      [tenant.organizationId, tenant.spaceId, namespace, scope.projectId]);
    const pending = result.rows[0]?.has_pending;
    if (typeof pending !== "boolean") throw new Error("Pending proposal probe did not return a boolean.");
    return pending;
  }

  async getWriteProposalLifecycleStates(namespace: string, proposalIds: readonly string[], scope: ProposalLifecycleScope): Promise<ProposalLifecycleState[]> {
    const ids = proposalLifecycleIds(proposalIds);
    if (!scope.organizationId?.trim() || !scope.spaceId?.trim()) throw new Error("Proposal lifecycle reads require explicit tenant scope.");
    if (!ids.length) return [];
    await this.ready();
    const tenant = platformTenantScope(scope);
    const params: unknown[] = [tenant.organizationId, tenant.spaceId, namespace, ids];
    const where = ["organization_id = $1", "space_id = $2", "namespace = $3", "proposal_id = any($4::text[])"];
    for (const [field, column] of [["projectId", "project_id"], ["resourceId", "resource_id"], ["resourceType", "resource_type"]] as const) {
      if (scope[field]) { params.push(scope[field]); where.push(`${column} = $${params.length}`); }
    }
    const result = await queryPostgresTenant<{ proposal_id: string; status: WriteProposalRecord["status"] }>(
      this.pool, tenant,
      `select proposal_id, status from platform_governed_write_proposals where ${where.join(" and ")} order by proposal_id`, params
    );
    return result.rows.map(row => ({ proposalId: row.proposal_id, status: row.status }));
  }

  async getWriteProposal(
    namespace: string,
    proposalId: string,
    filters: PlatformWriteProposalPersistenceFilters = {}
  ): Promise<WriteProposalRecord | null> {
    await this.ready();
    const tenant = platformTenantScope(filters);
    const params: unknown[] = [tenant.organizationId, tenant.spaceId, namespace, proposalId];
    const where = [
      "organization_id = $1",
      "space_id = $2",
      "namespace = $3",
      "proposal_id = $4"
    ];
    pushGovernedWriteScopeFilters(where, params, filters);
    const result = await queryPostgresTenant<{ payload: WriteProposalRecord }>(
      this.pool,
      tenant,
      `select payload
       from platform_governed_write_proposals
       where ${where.join(" and ")}
       limit 1`,
      params
    );
    return result.rows[0]?.payload ?? null;
  }

  async listWriteProposals(
    namespace: string,
    limit: number,
    filters: PlatformWriteProposalPersistenceFilters = {}
  ): Promise<WriteProposalRecord[]> {
    await this.ready();
    return this.listPayloads<WriteProposalRecord>(
      "platform_governed_write_proposals",
      namespace,
      "created_at desc, proposal_id desc",
      boundedLimit(limit, 20, 200),
      filters
    );
  }

  async listAllWriteProposals(
    namespace: string,
    filters: PlatformWriteProposalPersistenceFilters = {}
  ): Promise<WriteProposalRecord[]> {
    await this.ready();
    return this.listAllPayloads<WriteProposalRecord>(
      "platform_governed_write_proposals",
      namespace,
      "created_at desc, proposal_id desc",
      filters
    );
  }

  async upsertWriteProposal(
    namespace: string,
    proposal: WriteProposalRecord,
    event: PlatformGovernedWriteAuditEvent
  ): Promise<void> {
    await this.ready();
    await withPostgresTenantClient(this.pool, proposal, async (client, tenant) => {
      await client.query("begin");
      try {
        for (const statement of writeBatchTransactionGuardStatements()) await client.query(statement);
        await upsertPostgresGovernedWriteProposal(client, { kind: "governed-write.proposal.upsert", namespace, proposal, event });
        await client.query("commit");
      } catch (error) {
        await client.query("rollback");
        throw error;
      }
    });
  }

  async listWriteExecutionOutbox(
    namespace: string,
    limit: number,
    filters: PlatformWriteProposalPersistenceFilters = {}
  ): Promise<WriteExecutionOutboxRecord[]> {
    await this.ready();
    return this.listPayloads<WriteExecutionOutboxRecord>(
      "platform_governed_write_execution_outbox",
      namespace,
      "updated_at desc, created_at desc, outbox_id desc",
      boundedLimit(limit, 20, 200),
      filters
    );
  }

  async listWriteExecutionOutboxRecoveryPage(
    namespace: string,
    limit: number,
    scope: ProposalLifecycleScope,
    before?: PlatformPersistenceRecordCursor
  ): Promise<WriteExecutionOutboxRecoveryRow[]> {
    if (!scope.organizationId?.trim() || !scope.spaceId?.trim()) {
      throw new Error("Outbox recovery requires explicit tenant scope.");
    }
    await this.ready();
    const tenant = platformTenantScope(scope);
    const params: unknown[] = [tenant.organizationId, tenant.spaceId, namespace];
    const where = ["organization_id = $1", "space_id = $2", "namespace = $3", "status = terminal.status"];
    pushGovernedWriteScopeFilters(where, params, scope);
    if (before) {
      const time = params.push(before.updatedAt);
      const id = params.push(before.recordId);
      where.push(`(updated_at, outbox_id) < ($${time}::timestamptz, $${id}::text)`);
    }
    const bound = params.push(boundedLimit(limit, 20, 200));
    // Use the status/update index for each terminal status and merge the bounded pages.
    // Keep PostgreSQL's full timestamp precision in the cursor.
    const result = await queryPostgresTenant<{ payload: WriteExecutionOutboxRecord; cursor_time: string; outbox_id: string }>(
      this.pool,
      tenant,
      `select page.payload - '${DISPATCH_LEASE}' as payload, page.updated_at::text as cursor_time, page.outbox_id
       from (values ('executed'), ('failed'), ('reverted')) as terminal(status)
       cross join lateral (
         select payload, updated_at, outbox_id
         from platform_governed_write_execution_outbox
         where ${where.join(" and ")}
         order by updated_at desc, outbox_id desc
         limit $${bound}
       ) as page
       order by page.updated_at desc, page.outbox_id desc
       limit $${bound}`,
      params
    );
    return result.rows.map(row => ({
      outbox: row.payload,
      cursor: { updatedAt: row.cursor_time, recordId: row.outbox_id }
    }));
  }

  async listActionNotificationInbox(
    namespace: string,
    limit = 20,
    filters: PlatformActionNotificationInboxFilters
  ): Promise<PlatformActionNotificationInboxPage> {
    await this.ready();
    const tenant = platformTenantScope(filters);
    const userId = filters.userId.trim();
    if (!userId) return { notifications: [], nextCursor: null };
    const groupIds = [...new Set(
      (filters.groupIds ?? [])
        .map((groupId) => groupId.trim().toLowerCase())
        .filter(Boolean)
    )];
    const params: unknown[] = [tenant.organizationId, tenant.spaceId, namespace, userId, groupIds];
    const where = [
      "outbox.organization_id = $1",
      "outbox.space_id = $2",
      "outbox.namespace = $3",
      "side_effect.value ->> 'ok' = 'true'",
      "side_effect.value ->> 'effectKind' = 'notify'",
      "delivery.value ->> 'channel' = 'platform_inbox'",
      "nullif(delivery.value ->> 'notificationId', '') is not null",
      "nullif(delivery.value ->> 'subject', '') is not null",
      "nullif(delivery.value ->> 'body', '') is not null",
      "nullif(delivery.value ->> 'deliveredAt', '') is not null",
      `(
        exists (
          select 1
          from jsonb_array_elements_text(
            case when jsonb_typeof(delivery.value -> 'recipientUserIds') = 'array'
              then delivery.value -> 'recipientUserIds' else '[]'::jsonb end
          ) as recipient(user_id)
          where lower(recipient.user_id) = lower($4::text)
        )
        or (
          coalesce(array_length($5::text[], 1), 0) > 0
          and exists (
            select 1
            from jsonb_array_elements_text(
              case when jsonb_typeof(delivery.value -> 'recipientGroupIds') = 'array'
                then delivery.value -> 'recipientGroupIds' else '[]'::jsonb end
            ) as recipient(group_id)
            where lower(recipient.group_id) = any($5::text[])
          )
        )
      )`
    ];
    pushGovernedWriteScopeFilters(where, params, {
      projectId: filters.projectId?.trim(),
      resourceId: filters.resourceId,
      resourceType: filters.resourceType
    }, "outbox.");
    if (filters.cursor) {
      const deliveredAtIndex = params.push(filters.cursor.updatedAt);
      const notificationIdIndex = params.push(filters.cursor.recordId);
      where.push(`(
        (delivery.value ->> 'deliveredAt')::timestamptz < $${deliveredAtIndex}::timestamptz
        or (
          (delivery.value ->> 'deliveredAt')::timestamptz = $${deliveredAtIndex}::timestamptz
          and delivery.value ->> 'notificationId' < $${notificationIdIndex}
        )
      )`);
    }
    const pageLimit = boundedLimit(limit, 20, 100);
    params.push(pageLimit + 1);
    const result = await queryPostgresTenant<{ payload: ActionNotificationInboxRecord }>(
      this.pool,
      tenant,
      `select jsonb_strip_nulls(jsonb_build_object(
               'notificationId', delivery.value ->> 'notificationId',
               'outboxId', outbox.outbox_id,
               'proposalId', outbox.proposal_id,
               'actionTypeId', outbox.action_type_id,
               'recipientUserIds', case when jsonb_typeof(delivery.value -> 'recipientUserIds') = 'array'
                 then delivery.value -> 'recipientUserIds' else '[]'::jsonb end,
               'recipientGroupIds', case when jsonb_typeof(delivery.value -> 'recipientGroupIds') = 'array'
                 then delivery.value -> 'recipientGroupIds' else '[]'::jsonb end,
               'subject', delivery.value ->> 'subject',
               'body', delivery.value ->> 'body',
               'link', delivery.value ->> 'link',
               'linkLabel', delivery.value ->> 'linkLabel',
               'deliveredAt', delivery.value ->> 'deliveredAt'
             )) as payload
         from platform_governed_write_execution_outbox outbox
         cross join lateral jsonb_array_elements(
           case when jsonb_typeof(outbox.payload -> 'sideEffectExecutions') = 'array'
             then outbox.payload -> 'sideEffectExecutions' else '[]'::jsonb end
         ) as side_effect(value)
         cross join lateral (select side_effect.value -> 'outputPreview' as value) as delivery
         where ${where.join(" and ")}
         order by (delivery.value ->> 'deliveredAt')::timestamptz desc,
                  delivery.value ->> 'notificationId' desc
         limit $${params.length}`,
      params
    );
    const rows = result.rows;
    const notifications = rows.slice(0, pageLimit).map((row) => row.payload);
    const last = notifications.at(-1);
    return {
      notifications,
      nextCursor: rows.length > notifications.length && last
        ? { updatedAt: last.deliveredAt, recordId: last.notificationId }
        : null
    };
  }

  async listWriteExecutionOutboxAlerts(
    namespace: string,
    limit: number,
    filters: PlatformWriteProposalPersistenceFilters = {}
  ): Promise<WriteExecutionOutboxAlertRecord[]> {
    await this.ready();
    const tenant = platformTenantScope(filters);
    const params: unknown[] = [tenant.organizationId, tenant.spaceId, namespace];
    const where = [
      "organization_id = $1",
      "space_id = $2",
      "namespace = $3",
      "active = true"
    ];
    pushGovernedWriteScopeFilters(where, params, filters);
    params.push(boundedLimit(limit, 20, 200));
    const result = await queryPostgresTenant<{ payload: WriteExecutionOutboxAlertRecord }>(
      this.pool,
      tenant,
      `select payload
       from platform_governed_write_outbox_alerts
       where ${where.join(" and ")}
       order by last_changed_at desc, alert_id desc
       limit $${params.length}`,
      params
    );
    return result.rows.map((row) => row.payload);
  }

  async listAllWriteExecutionOutbox(
    namespace: string,
    filters: PlatformWriteProposalPersistenceFilters = {}
  ): Promise<WriteExecutionOutboxRecord[]> {
    await this.ready();
    return this.listAllPayloads<WriteExecutionOutboxRecord>(
      "platform_governed_write_execution_outbox",
      namespace,
      "updated_at desc, created_at desc, outbox_id desc",
      filters
    );
  }

  async getWriteExecutionOutbox(
    namespace: string,
    outboxId: string,
    filters: PlatformWriteProposalPersistenceFilters = {}
  ): Promise<WriteExecutionOutboxRecord | null> {
    await this.ready();
    const tenant = platformTenantScope(filters);
    const params: unknown[] = [tenant.organizationId, tenant.spaceId, namespace, outboxId];
    const where = [
      "organization_id = $1",
      "space_id = $2",
      "namespace = $3",
      "outbox_id = $4"
    ];
    pushGovernedWriteScopeFilters(where, params, filters);
    const result = await queryPostgresTenant<{ payload: WriteExecutionOutboxRecord }>(
      this.pool,
      tenant,
      `select payload - '${DISPATCH_LEASE}' as payload
       from platform_governed_write_execution_outbox
       where ${where.join(" and ")}
       limit 1`,
      params
    );
    return result.rows[0]?.payload ?? null;
  }

  async listWriteExecutionOutboxForDrain(
    namespace: string,
    limit: number,
    query: PlatformWriteExecutionOutboxDrainQuery
  ): Promise<WriteExecutionOutboxRecord[]> {
    await this.ready();
    const tenant = platformTenantScope(query);
    const params: unknown[] = [tenant.organizationId, tenant.spaceId, namespace];
    const where = [
      "organization_id = $1",
      "space_id = $2",
      "namespace = $3",
      "status in ('waiting_executor', 'ready_for_retry')",
      `not (payload ? '${DISPATCH_LEASE}')`
    ];
    if (!query.force) {
      params.push(query.now);
      where.push(`(next_retry_at is null or next_retry_at <= $${params.length}::timestamptz)`);
    }
    pushGovernedWriteScopeFilters(where, params, query);
    params.push(boundedLimit(limit, 20, 200));
    const result = await queryPostgresTenant<{ payload: WriteExecutionOutboxRecord }>(
      this.pool,
      tenant,
      `select payload
       from platform_governed_write_execution_outbox
       where ${where.join(" and ")}
       order by updated_at desc, created_at desc, outbox_id desc
       limit $${params.length}`,
      params
    );
    return result.rows.map((row) => row.payload);
  }

  async claimWriteExecutionOutbox(
    namespace: string,
    limit: number,
    request: PlatformWriteExecutionOutboxClaimRequest
  ): Promise<PlatformWriteExecutionOutboxClaim[]> {
    const durationMs = outboxLeaseDurationMs(request.leaseDurationMs);
    await this.ready();
    const tenant = platformTenantScope(request);
    return withPostgresTenantClient(this.pool, tenant, async (client) => {
      const params: unknown[] = [tenant.organizationId, tenant.spaceId, namespace];
      const where = [
        "outbox.organization_id = $1",
        "outbox.space_id = $2",
        "outbox.namespace = $3",
        "outbox.status in ('waiting_executor', 'ready_for_retry')",
        "(outbox.lease_until is null or outbox.lease_until <= statement_timestamp())"
      ];
      if (!request.force) {
        where.push("(outbox.next_retry_at is null or outbox.next_retry_at <= statement_timestamp())");
      }
      pushGovernedWriteScopeFilters(where, params, request, "outbox.");
      const limitIndex = params.push(boundedLimit(limit, 20, 200));
      const workerIndex = params.push(request.workerId);
      const tokenIndex = params.push(request.leaseTokenSeed);
      const durationIndex = params.push(durationMs);
      const result = await client.query<{
        payload: WriteExecutionOutboxRecord;
        interrupted_dispatch: WriteExecutionOutboxInterruptedDispatch | null;
        worker_id: string;
        lease_token: string;
        lease_until: string | Date;
        fence: string | number;
      }>(
        `with candidates as (
           select outbox.organization_id, outbox.space_id, outbox.namespace, outbox.outbox_id
           from platform_governed_write_execution_outbox outbox
           where ${where.join(" and ")}
           order by coalesce(outbox.next_retry_at, outbox.created_at) asc,
                    outbox.created_at asc,
                    outbox.outbox_id asc
           for update skip locked
           limit $${limitIndex}
         ), lease_clock as materialized (
           select clock_timestamp() as observed_at from candidates having count(*) > 0
         ), claimed as (
           update platform_governed_write_execution_outbox outbox
           set worker_id = $${workerIndex},
               lease_token = concat($${tokenIndex}::text, '/', outbox.outbox_id),
               claimed_at = lease_clock.observed_at,
               lease_until = lease_clock.observed_at + $${durationIndex}::integer * interval '1 millisecond',
               fence = outbox.fence + 1
           from candidates cross join lease_clock
           where outbox.organization_id = candidates.organization_id
             and outbox.space_id = candidates.space_id
             and outbox.namespace = candidates.namespace
             and outbox.outbox_id = candidates.outbox_id
           returning outbox.payload - '${DISPATCH_LEASE}' as payload,
                     outbox.payload -> '${DISPATCH_LEASE}' as interrupted_dispatch,
                     outbox.worker_id, outbox.lease_token, outbox.lease_until, outbox.fence,
                     outbox.next_retry_at, outbox.created_at, outbox.outbox_id
         )
         select payload, interrupted_dispatch, worker_id, lease_token, lease_until, fence
         from claimed
         order by coalesce(next_retry_at, created_at), created_at, outbox_id`,
        params
      );
      return result.rows.map((row) => ({
        outbox: row.payload,
        workerId: row.worker_id,
        leaseToken: row.lease_token,
        leaseUntil: row.lease_until instanceof Date
          ? row.lease_until.toISOString()
          : new Date(row.lease_until).toISOString(),
        fence: Number(row.fence),
        ...(row.interrupted_dispatch ? { interruptedDispatch: row.interrupted_dispatch } : {})
      }));
    });
  }

  async renewWriteExecutionOutboxClaim(
    namespace: string,
    request: PlatformWriteExecutionOutboxRenewRequest
  ): Promise<PlatformWriteExecutionOutboxRenewal | null> {
    const durationMs = outboxLeaseDurationMs(request.leaseDurationMs);
    await this.ready();
    const tenant = platformTenantScope(request);
    return withPostgresTenantClient(this.pool, tenant, async (client) => {
      const result = await client.query<{
        worker_id: string;
        lease_token: string;
        lease_until: string | Date;
        fence: string | number;
        dispatch_started_at?: Date;
      }>(
        `with owned_claim as materialized (
           select organization_id, space_id, namespace, outbox_id, lease_until
           from platform_governed_write_execution_outbox
           where organization_id = $1
             and space_id = $2
             and namespace = $3
             and outbox_id = $4
             and worker_id = $5
             and lease_token = $6
             and fence = $7
           for update
         ), lease_clock as materialized (
           select owned_claim.*, clock_timestamp() as observed_at from owned_claim
         )
         update platform_governed_write_execution_outbox outbox
         set lease_until = lease_clock.observed_at + $8::integer * interval '1 millisecond'${request.beginDispatch ? `,
             payload = jsonb_set(outbox.payload, '{${DISPATCH_LEASE}}',
               jsonb_build_object('startedAt', lease_clock.observed_at, 'fence', outbox.fence))` : ""}
         from lease_clock
         where outbox.organization_id = lease_clock.organization_id
           and outbox.space_id = lease_clock.space_id
           and outbox.namespace = lease_clock.namespace
           and outbox.outbox_id = lease_clock.outbox_id
           and lease_clock.lease_until > lease_clock.observed_at${request.beginDispatch ? `
           and not (outbox.payload ? '${DISPATCH_LEASE}')` : ""}
         returning outbox.worker_id, outbox.lease_token, outbox.lease_until, outbox.fence${request.beginDispatch ?
           ', lease_clock.observed_at as dispatch_started_at' : ""}`,
        [
          tenant.organizationId,
          tenant.spaceId,
          namespace,
          request.outboxId,
          request.workerId,
          request.leaseToken,
          request.fence,
          durationMs
        ]
      );
      const row = result.rows[0];
      if (!row) return null;
      return {
        workerId: row.worker_id,
        leaseToken: row.lease_token,
        leaseUntil: row.lease_until instanceof Date
          ? row.lease_until.toISOString()
          : new Date(row.lease_until).toISOString(),
        fence: Number(row.fence),
        ...(row.dispatch_started_at ? { dispatchStartedAt: row.dispatch_started_at.toISOString() } : {})
      };
    });
  }

  async releaseWriteExecutionOutboxClaims(
    namespace: string,
    scope: ProposalLifecycleScope,
    claims: PlatformWriteExecutionOutboxRelease[]
  ): Promise<void> {
    if (!claims.length) return;
    await this.ready();
    const tenant = platformTenantScope(scope);
    const params: unknown[] = [tenant.organizationId, tenant.spaceId, namespace, serializedPostgresJsonbValue(claims, {
      valueLabel: "undispatched governed write claims"
    }).json];
    const where = [
      "outbox.organization_id = $1", "outbox.space_id = $2", "outbox.namespace = $3",
      'outbox.outbox_id = owned."outboxId"', 'outbox.worker_id = owned."workerId"',
      'outbox.lease_token = owned."leaseToken"', "outbox.fence = owned.fence",
      `outbox.payload #>> '{${DISPATCH_LEASE},fence}' is distinct from outbox.fence::text`
    ];
    const { projectId, resourceId, resourceType } = scope;
    pushGovernedWriteScopeFilters(where, params, { projectId, resourceId, resourceType }, "outbox.");
    await queryPostgresTenant(this.pool, tenant,
      `update platform_governed_write_execution_outbox as outbox
       set worker_id = null, lease_token = null, claimed_at = null, lease_until = null
       from jsonb_to_recordset($4::jsonb) as owned("outboxId" text, "workerId" text, "leaseToken" text, fence bigint)
       where ${where.join(" and ")}`, params
    );
  }

  async upsertWriteExecutionOutbox(
    namespace: string,
    outbox: WriteExecutionOutboxRecord,
    event: PlatformGovernedWriteAuditEvent,
    expectedClaim?: PlatformWriteExecutionOutboxClaimFence
  ): Promise<void> {
    await this.ready();
    await withPostgresTenantClient(this.pool, outbox, async (client, tenant) => {
      await client.query("begin");
      try {
        for (const statement of writeBatchTransactionGuardStatements()) await client.query(statement);
        await upsertPostgresGovernedWriteExecutionOutbox(client, {
          kind: "governed-write.execution-outbox.upsert",
          namespace,
          outbox,
          event,
          ...(expectedClaim ? { expectedClaim } : {})
        });
        await client.query("commit");
      } catch (error) {
        await client.query("rollback");
        throw error;
      }
    });
  }

  private async listPayloads<T>(
    table: string,
    namespace: string,
    orderBy: string,
    limit: number,
    filters: PlatformWriteProposalPersistenceFilters
  ): Promise<T[]> {
    const tenant = platformTenantScope(filters);
    const params: unknown[] = [tenant.organizationId, tenant.spaceId, namespace];
    const where = ["organization_id = $1", "space_id = $2", "namespace = $3"];
    pushGovernedWriteScopeFilters(where, params, filters);
    params.push(limit);
    const result = await queryPostgresTenant<{ payload: T }>(
      this.pool,
      tenant,
      `select ${table === OUTBOX_TABLE ? `payload - '${DISPATCH_LEASE}' as payload` : "payload"}
       from ${table}
       where ${where.join(" and ")}
       order by ${orderBy}
       limit $${params.length}`,
      params
    );
    return result.rows.map((row) => row.payload);
  }

  private async listAllPayloads<T>(
    table: string,
    namespace: string,
    orderBy: string,
    filters: PlatformWriteProposalPersistenceFilters
  ): Promise<T[]> {
    const tenant = platformTenantScope(filters);
    const params: unknown[] = [tenant.organizationId, tenant.spaceId, namespace];
    const where = ["organization_id = $1", "space_id = $2", "namespace = $3"];
    pushGovernedWriteScopeFilters(where, params, filters);
    const result = await queryPostgresTenant<{ payload: T }>(
      this.pool,
      tenant,
      `select ${table === OUTBOX_TABLE ? `payload - '${DISPATCH_LEASE}' as payload` : "payload"}
       from ${table}
       where ${where.join(" and ")}
       order by ${orderBy}`,
      params
    );
    return result.rows.map((row) => row.payload);
  }
}

export async function upsertPostgresGovernedWriteProposal(
  client: pg.PoolClient,
  operation: GovernedWriteProposalUpsertOperation
): Promise<void> {
  const tenant = await setPostgresTenantContext(client, operation.proposal);
  const { namespace, proposal, event } = operation;
  await client.query(
    `insert into platform_governed_write_proposals
      (organization_id, space_id, namespace, proposal_id, status, project_id, resource_id, resource_type,
       requested_by, risk_level, action_type_id, action_type_version, operation, target, title,
       approval_required, created_at, updated_at, approved_at, rejected_at, dry_run_at, payload)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15,
             $16, $17::timestamptz, $18::timestamptz, $19::timestamptz,
             $20::timestamptz, $21::timestamptz, $22::jsonb)
     on conflict (organization_id, space_id, namespace, proposal_id)
     do update set status = excluded.status,
                   project_id = excluded.project_id,
                   resource_id = excluded.resource_id,
                   resource_type = excluded.resource_type,
                   requested_by = excluded.requested_by,
                   risk_level = excluded.risk_level,
                   action_type_id = excluded.action_type_id,
                   action_type_version = excluded.action_type_version,
                   operation = excluded.operation,
                   target = excluded.target,
                   title = excluded.title,
                   approval_required = excluded.approval_required,
                   updated_at = excluded.updated_at,
                   approved_at = excluded.approved_at,
                   rejected_at = excluded.rejected_at,
                   dry_run_at = excluded.dry_run_at,
                   payload = excluded.payload`,
    [
      tenant.organizationId,
      tenant.spaceId,
      namespace,
      proposal.proposalId,
      proposal.status,
      proposal.projectId ?? null,
      proposal.resourceId ?? null,
      proposal.resourceType ?? null,
      proposal.requestedBy ?? null,
      proposal.riskLevel,
      proposal.actionTypeId ?? null,
      proposal.actionTypeVersion ?? null,
      proposal.operation,
      proposal.target,
      proposal.title,
      proposal.approvalRequired,
      proposal.createdAt,
      event.createdAt,
      proposal.approvedAt ?? null,
      proposal.rejectedAt ?? null,
      proposal.dryRunAt ?? null,
      serializedPostgresJsonbValue(proposal, { valueLabel: "governed write proposal" }).json
    ]
  );
  await appendPostgresEvent(client, governedWriteEvent(event, tenant));
}

export async function upsertPostgresGovernedWriteExecutionOutbox(
  client: pg.PoolClient,
  operation: GovernedWriteExecutionOutboxUpsertOperation
): Promise<void> {
  const tenant = await setPostgresTenantContext(client, operation.outbox);
  const { namespace, outbox, event, expectedClaim } = operation;
  const values = [
    tenant.organizationId,
    tenant.spaceId,
    namespace,
    outbox.outboxId,
    outbox.proposalId,
    outbox.status,
    outbox.projectId ?? null,
    outbox.resourceId ?? null,
    outbox.resourceType ?? null,
    outbox.operation,
    outbox.actionTypeId ?? null,
    outbox.attempt,
    outbox.maxAttempts,
    outbox.nextRetryAt ?? null,
    outbox.realWriteEnabled,
    outbox.executorAttached,
    outbox.createdAt,
    outbox.updatedAt,
    serializedPostgresJsonbValue(outbox, { valueLabel: "governed write outbox" }).json
  ];
  const result = expectedClaim
    ? await client.query(
      `update platform_governed_write_execution_outbox
       set proposal_id = $5,
           status = $6,
           project_id = $7,
           resource_id = $8,
           resource_type = $9,
           operation = $10,
           action_type_id = $11,
           attempt = $12,
           max_attempts = $13,
           next_retry_at = $14::timestamptz,
           real_write_enabled = $15,
           executor_attached = $16,
           updated_at = $18::timestamptz,
           payload = $19::jsonb,
           worker_id = null,
           lease_token = null,
           claimed_at = null,
           lease_until = null
       where organization_id = $1
         and space_id = $2
         and namespace = $3
         and outbox_id = $4
         and created_at = $17::timestamptz
         and lease_token = $20
         and fence = $21
         and worker_id = $22
         and (not (payload ? '${DISPATCH_LEASE}')
           or payload #>> '{${DISPATCH_LEASE},fence}' = fence::text
           or ($6 = 'failed' and $19::jsonb #>> '{interruptedDispatch,fence}' = payload #>> '{${DISPATCH_LEASE},fence}'))
       returning outbox_id`,
      [...values, expectedClaim.leaseToken, expectedClaim.fence, expectedClaim.workerId]
    )
    : await client.query(
    `insert into platform_governed_write_execution_outbox
      (organization_id, space_id, namespace, outbox_id, proposal_id, status, project_id, resource_id,
       resource_type, operation, action_type_id, attempt, max_attempts, next_retry_at,
       real_write_enabled, executor_attached, created_at, updated_at, payload)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13,
             $14::timestamptz, $15, $16, $17::timestamptz, $18::timestamptz, $19::jsonb)
     on conflict (organization_id, space_id, namespace, outbox_id)
     do update set proposal_id = excluded.proposal_id,
                   status = excluded.status,
                   project_id = excluded.project_id,
                   resource_id = excluded.resource_id,
                   resource_type = excluded.resource_type,
                   operation = excluded.operation,
                   action_type_id = excluded.action_type_id,
                   attempt = excluded.attempt,
                   max_attempts = excluded.max_attempts,
                   next_retry_at = excluded.next_retry_at,
                   real_write_enabled = excluded.real_write_enabled,
                   executor_attached = excluded.executor_attached,
                   updated_at = excluded.updated_at,
                   payload = excluded.payload,
                   worker_id = null,
                   lease_token = null,
                   claimed_at = null,
                   lease_until = null
     where (platform_governed_write_execution_outbox.lease_token is null
        or platform_governed_write_execution_outbox.lease_until <= statement_timestamp())
       and not (platform_governed_write_execution_outbox.payload ? '${DISPATCH_LEASE}')
     returning outbox_id`,
    values
  );
  if (!result.rowCount) {
    throw new Error(
      expectedClaim
        ? `Governed write outbox '${outbox.outboxId}' completion rejected by stale claim fence.`
        : `Governed write outbox '${outbox.outboxId}' is held by an active worker lease or requires dispatch reconciliation.`
    );
  }
  await reconcilePostgresGovernedWriteExecutionOutboxAlert(client, namespace, outbox, event);
  await appendPostgresEvent(client, governedWriteEvent(event, tenant));
}

async function reconcilePostgresGovernedWriteExecutionOutboxAlert(
  client: pg.PoolClient,
  namespace: string,
  outbox: WriteExecutionOutboxRecord,
  event: PlatformGovernedWriteAuditEvent
): Promise<void> {
  const tenant = platformTenantScope(outbox);
  if (outbox.status !== "failed") {
    const resolved = await client.query<{ payload: WriteExecutionOutboxAlertRecord }>(
      `update platform_governed_write_outbox_alerts
       set active = false,
           last_changed_at = $5::timestamptz,
           resolved_at = $5::timestamptz,
           payload = payload || jsonb_build_object(
             'active', false,
             'lastChangedAt', $5::text,
             'resolvedAt', $5::text
           )
       where organization_id = $1
         and space_id = $2
         and namespace = $3
         and outbox_id = $4
         and active = true
       returning payload`,
      [tenant.organizationId, tenant.spaceId, namespace, outbox.outboxId, outbox.updatedAt]
    );
    if (resolved.rowCount) {
      await appendPostgresEvent(client, governedWriteEvent({
        ...event,
        eventType: "governed_write.execution_outbox.alert_resolved",
        payload: {
          ...event.payload,
          alertId: `governed-write-outbox:${outbox.outboxId}`,
          outboxStatus: outbox.status,
          action: "resolved"
        }
      }, tenant));
    }
    return;
  }

  const existingResult = await client.query<{ payload: WriteExecutionOutboxAlertRecord }>(
    `select payload
     from platform_governed_write_outbox_alerts
     where organization_id = $1
       and space_id = $2
       and namespace = $3
       and outbox_id = $4
     for update`,
    [tenant.organizationId, tenant.spaceId, namespace, outbox.outboxId]
  );
  const existing = existingResult.rows[0]?.payload;
  const alert = writeExecutionOutboxAlert(outbox, existing);
  if (
    existing?.active
    && existing.message === alert.message
    && existing.attempt === alert.attempt
    && existing.maxAttempts === alert.maxAttempts
    && existing.lastChangedAt === alert.lastChangedAt
  ) return;
  await client.query(
    `insert into platform_governed_write_outbox_alerts (
       organization_id, space_id, namespace, alert_id, outbox_id, proposal_id,
       project_id, resource_id, resource_type, severity, active, message,
       first_opened_at, last_changed_at, resolved_at, payload
     ) values (
       $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, true, $11,
       $12::timestamptz, $13::timestamptz, null, $14::jsonb
     )
     on conflict (organization_id, space_id, namespace, alert_id)
     do update set proposal_id = excluded.proposal_id,
                   project_id = excluded.project_id,
                   resource_id = excluded.resource_id,
                   resource_type = excluded.resource_type,
                   severity = excluded.severity,
                   active = true,
                   message = excluded.message,
                   last_changed_at = excluded.last_changed_at,
                   resolved_at = null,
                   payload = excluded.payload`,
    [
      tenant.organizationId,
      tenant.spaceId,
      namespace,
      alert.alertId,
      outbox.outboxId,
      outbox.proposalId,
      outbox.projectId ?? null,
      outbox.resourceId ?? null,
      outbox.resourceType ?? null,
      alert.severity,
      alert.message,
      alert.firstOpenedAt,
      alert.lastChangedAt,
      serializedPostgresJsonbValue(alert, { valueLabel: "governed write outbox alert" }).json
    ]
  );
  const action = existing?.active ? "changed" : "opened";
  await appendPostgresEvent(client, governedWriteEvent({
    ...event,
    eventType: `governed_write.execution_outbox.alert_${action}`,
    payload: {
      ...event.payload,
      alertId: alert.alertId,
      outboxStatus: outbox.status,
      action,
      attempt: outbox.attempt,
      maxAttempts: outbox.maxAttempts,
      message: alert.message
    }
  }, tenant));
}

function governedWriteEvent(
  event: PlatformGovernedWriteAuditEvent,
  tenant = platformTenantScope(event)
) {
  return {
    namespace: event.namespace,
    area: GOVERNED_WRITE_AREA,
    organizationId: tenant.organizationId,
    spaceId: tenant.spaceId,
    eventType: event.eventType,
    recordId: event.subjectId,
    payload: event.payload
  };
}

function pushGovernedWriteScopeFilters(
  where: string[],
  params: unknown[],
  filters: PlatformWriteProposalPersistenceFilters,
  columnPrefix = ""
): void {
  if (filters.proposalStatuses) {
    params.push(filters.proposalStatuses);
    where.push(`${columnPrefix}status = any($${params.length}::text[])`);
  }
  if (filters.parameterEquals && Object.keys(filters.parameterEquals).length) {
    params.push(serializedPostgresJsonbValue(filters.parameterEquals, { valueLabel: "governed proposal parameter filters" }).json);
    where.push(`${columnPrefix}payload -> 'parameters' @> $${params.length}::jsonb`);
  }
  if (filters.before) {
    const timeIndex = params.push(filters.before.createdAt);
    const idIndex = params.push(filters.before.proposalId);
    where.push(`(${columnPrefix}created_at, ${columnPrefix}payload ->> 'proposalId') < ($${timeIndex}, $${idIndex})`);
  }
  if (filters.projectId) {
    params.push(filters.projectId);
    where.push(`${columnPrefix}project_id = $${params.length}`);
  } else if (filters.exactDatasetScope) {
    where.push(`(${columnPrefix}project_id is null or ${columnPrefix}project_id = '')`);
  }
  if (filters.resourceId) {
    params.push(filters.resourceId);
    where.push(`${columnPrefix}resource_id = $${params.length}`);
  } else if (filters.exactDatasetScope) {
    where.push(`(${columnPrefix}resource_id is null or ${columnPrefix}resource_id = '')`);
  }
  if (filters.resourceType) {
    params.push(filters.resourceType);
    where.push(`${columnPrefix}resource_type = $${params.length}`);
  }
  const actionTypeIds = [...new Set(
    (filters.actionTypeIds ?? [])
      .map((actionTypeId) => actionTypeId.trim())
      .filter(Boolean)
  )];
  if (actionTypeIds.length) {
    params.push(actionTypeIds);
    where.push(`${columnPrefix}action_type_id = any($${params.length}::text[])`);
  }
  if (filters.objectFocus) {
    const objectTypeIndex = params.push(filters.objectFocus.objectTypeId);
    const objectIdIndex = params.push(filters.objectFocus.objectId);
    const objectPreviewIndex = params.push(serializedPostgresJsonbValue([{
      objectTypeId: filters.objectFocus.objectTypeId,
      objectId: filters.objectFocus.objectId
    }], { valueLabel: "governed write object preview filter" }).json);
    const objectIdPreviewIndex = params.push(serializedPostgresJsonbValue(
      [filters.objectFocus.objectId],
      { valueLabel: "governed write object id filter" }
    ).json);
    const parameterIdsIndex = params.push(serializedPostgresJsonbValue(
      Object.fromEntries(Object.entries(filters.objectFocus.objectReferenceParameterIdsByActionType)
        .map(([actionTypeId, parameterIds]) => [
          actionTypeId.trim(),
          [...new Set(parameterIds.map((parameterId) => parameterId.trim()).filter(Boolean))]
        ])
        .filter(([actionTypeId, parameterIds]) => Boolean(actionTypeId) && parameterIds.length)),
      { valueLabel: "governed write reference parameter filter" }
    ).json);
    where.push(`(
      (
        ${columnPrefix}payload #>> '{executionTarget,kind}' = 'saved_object_set'
        and (
          ${columnPrefix}payload #> '{executionTarget,objectPreview}' @> $${objectPreviewIndex}::jsonb
          or (
            ${columnPrefix}payload #>> '{executionTarget,objectTypeId}' = $${objectTypeIndex}
            and ${columnPrefix}payload #> '{executionTarget,objectIdPreview}' @> $${objectIdPreviewIndex}::jsonb
          )
        )
      )
      or exists (
        select 1
        from jsonb_array_elements_text(
          coalesce($${parameterIdsIndex}::jsonb -> ${columnPrefix}action_type_id, '[]'::jsonb)
        ) as focus_parameter(parameter_id)
        where ${columnPrefix}payload #>> array['parameters', focus_parameter.parameter_id] = $${objectIdIndex}
           or (
             ${columnPrefix}payload #>> array['parameters', focus_parameter.parameter_id, 'objectTypeId'] = $${objectTypeIndex}
             and ${columnPrefix}payload #>> array['parameters', focus_parameter.parameter_id, 'objectId'] = $${objectIdIndex}
           )
      )
    )`);
  }
}
