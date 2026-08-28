import pg from "pg";
import type {
  WriteExecutionOutboxAlertRecord,
  WriteExecutionOutboxRecord,
  WriteProposalRecord
} from "#shared/actions";
import type {
  GovernedWriteExecutionOutboxUpsertOperation,
  GovernedWriteProposalUpsertOperation,
  PlatformGovernedWriteAuditEvent,
  PlatformWriteExecutionOutboxClaim,
  PlatformWriteExecutionOutboxClaimFence,
  PlatformWriteExecutionOutboxClaimRequest,
  PlatformWriteExecutionOutboxDrainQuery,
  PlatformWriteExecutionOutboxRenewRequest,
  PlatformWriteProposalPersistence,
  PlatformWriteProposalPersistenceFilters
} from "../../../../actions/proposals/write_proposal_persistence.js";
import { writeExecutionOutboxAlert } from "../../../../actions/proposals/write_proposal_outbox_alerts.js";
import { platformTenantScope } from "../../../../platform/tenancy/platform_tenant_scope.js";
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

export class PostgresPlatformWriteProposalPersistence implements PlatformWriteProposalPersistence {
  constructor(
    private readonly pool: pg.Pool,
    private readonly ready: () => Promise<void>
  ) {}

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
      `select payload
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
      "status in ('waiting_executor', 'ready_for_retry')"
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
    await this.ready();
    const tenant = platformTenantScope(request);
    return withPostgresTenantClient(this.pool, tenant, async (client) => {
      const params: unknown[] = [tenant.organizationId, tenant.spaceId, namespace, request.now];
      const where = [
        "outbox.organization_id = $1",
        "outbox.space_id = $2",
        "outbox.namespace = $3",
        "outbox.status in ('waiting_executor', 'ready_for_retry')",
        "(outbox.lease_until is null or outbox.lease_until <= $4::timestamptz)"
      ];
      if (!request.force) {
        where.push("(outbox.next_retry_at is null or outbox.next_retry_at <= $4::timestamptz)");
      }
      pushGovernedWriteScopeFilters(where, params, request, "outbox.");
      const limitIndex = params.push(boundedLimit(limit, 20, 200));
      const workerIndex = params.push(request.workerId);
      const tokenIndex = params.push(request.leaseTokenSeed);
      const leaseUntilIndex = params.push(request.leaseUntil);
      const result = await client.query<{
        payload: WriteExecutionOutboxRecord;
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
         ), claimed as (
           update platform_governed_write_execution_outbox outbox
           set worker_id = $${workerIndex},
               lease_token = concat($${tokenIndex}::text, '/', outbox.outbox_id),
               claimed_at = $4::timestamptz,
               lease_until = $${leaseUntilIndex}::timestamptz,
               fence = outbox.fence + 1
           from candidates
           where outbox.organization_id = candidates.organization_id
             and outbox.space_id = candidates.space_id
             and outbox.namespace = candidates.namespace
             and outbox.outbox_id = candidates.outbox_id
           returning outbox.payload, outbox.worker_id, outbox.lease_token, outbox.lease_until, outbox.fence
         )
         select payload, worker_id, lease_token, lease_until, fence
         from claimed`,
        params
      );
      return result.rows.map((row) => ({
        outbox: row.payload,
        workerId: row.worker_id,
        leaseToken: row.lease_token,
        leaseUntil: row.lease_until instanceof Date
          ? row.lease_until.toISOString()
          : new Date(row.lease_until).toISOString(),
        fence: Number(row.fence)
      }));
    });
  }

  async renewWriteExecutionOutboxClaim(
    namespace: string,
    request: PlatformWriteExecutionOutboxRenewRequest
  ): Promise<PlatformWriteExecutionOutboxClaimFence | null> {
    await this.ready();
    const tenant = platformTenantScope(request);
    return withPostgresTenantClient(this.pool, tenant, async (client) => {
      const result = await client.query<{
        worker_id: string;
        lease_token: string;
        lease_until: string | Date;
        fence: string | number;
      }>(
        `update platform_governed_write_execution_outbox
         set lease_until = $9::timestamptz
         where organization_id = $1
           and space_id = $2
           and namespace = $3
           and outbox_id = $4
           and worker_id = $5
           and lease_token = $6
           and fence = $7
           and lease_until > $8::timestamptz
         returning worker_id, lease_token, lease_until, fence`,
        [
          tenant.organizationId,
          tenant.spaceId,
          namespace,
          request.outboxId,
          request.workerId,
          request.leaseToken,
          request.fence,
          request.now,
          request.leaseUntil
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
        fence: Number(row.fence)
      };
    });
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
      `select payload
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
      `select payload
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
         and lease_token = $20
         and fence = $21
       returning outbox_id`,
      [...values, expectedClaim.leaseToken, expectedClaim.fence]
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
                   payload = excluded.payload
     where platform_governed_write_execution_outbox.lease_token is null
        or platform_governed_write_execution_outbox.lease_until <= now()
     returning outbox_id`,
    values
  );
  if (!result.rowCount) {
    throw new Error(
      expectedClaim
        ? `Governed write outbox '${outbox.outboxId}' completion rejected by stale claim fence.`
        : `Governed write outbox '${outbox.outboxId}' is held by an active worker lease.`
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
  if (filters.projectId) {
    params.push(filters.projectId);
    where.push(`${columnPrefix}project_id = $${params.length}`);
  }
  if (filters.resourceId) {
    params.push(filters.resourceId);
    where.push(`${columnPrefix}resource_id = $${params.length}`);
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
