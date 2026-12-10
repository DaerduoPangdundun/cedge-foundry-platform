import pg from "pg";
import type {
  SimulationProjectScope,
  SimulationWorkerOperationsResponse,
  SimulationWorkerRegistrationRecord,
  SimulationWorkerRegistrationStatus
} from "#shared/simulation";
import { queryPostgresTenant } from "../../../core/persistence/postgres/platform_persistence_postgres_tenant.js";
import { platformTenantScope } from "../../tenancy/platform_tenant_scope.js";
import { SimulationServiceError } from "../contracts/simulation_errors.js";
import type { SimulationWorkerOperationsStore } from "./simulation_worker_store.js";

interface WorkerRow extends pg.QueryResultRow {
  payload: SimulationWorkerRegistrationRecord;
  effective_status: SimulationWorkerRegistrationStatus;
  active_leases: string;
}

interface SummaryRow extends pg.QueryResultRow {
  registration_total: string;
  registration_ready: string;
  registration_draining: string;
  registration_blocked: string;
  registration_expired: string;
  declared_slots: string;
  available_slots: string;
  pools: string;
  saturated_workers: string;
  orphaned_active_leases: string;
  queued: string;
  leased: string;
  retry_wait: string;
  succeeded: string;
  failed: string;
  cancelled: string;
  expired: string;
  conflict: string;
  claimable: string;
  active_leases: string;
  stale_leases: string;
}

export function createPostgresSimulationWorkerOperationsStore(options: {
  pool: pg.Pool;
  ready?: () => Promise<void>;
  scope?: SimulationProjectScope;
}): SimulationWorkerOperationsStore {
  const ready = options.ready ?? (async () => undefined);
  const effective = (scope?: SimulationProjectScope) => ({ ...(options.scope ?? {}), ...(scope ?? {}) });
  return {
    async snapshot(input, scope) {
      await ready();
      const current = effective(scope);
      const tenant = platformTenantScope(current);
      const projectId = requiredProjectId(current);
      const summaryResult = await queryPostgresTenant<SummaryRow>(options.pool, tenant, summarySql(), [
        tenant.organizationId,
        tenant.spaceId,
        projectId,
        input.now
      ]);
      const summary = summaryResult.rows[0];
      const params: unknown[] = [tenant.organizationId, tenant.spaceId, projectId, input.now];
      const cursor = input.afterWorkerId?.trim();
      const cursorClause = cursor ? `and r.worker_id > $5` : "";
      if (cursor) params.push(cursor);
      params.push(input.limit + 1);
      const workerResult = await queryPostgresTenant<WorkerRow>(options.pool, tenant,
        `select r.payload,
                case when r.lease_expires_at <= $4::timestamptz then 'expired' else r.status end as effective_status,
                count(j.job_id) filter (
                  where j.status = 'leased' and j.lease_expires_at > $4::timestamptz
                )::text as active_leases
           from platform_simulation_worker_registrations r
           left join platform_simulation_worker_jobs j
             on j.organization_id = r.organization_id
            and j.space_id = r.space_id
            and j.payload->>'projectId' = r.project_id
            and j.lease_owner = r.worker_id
          where r.organization_id = $1 and r.space_id = $2 and r.project_id = $3
            ${cursorClause}
          group by r.organization_id, r.space_id, r.project_id, r.worker_id, r.payload,
                   r.lease_expires_at, r.status
          order by r.worker_id asc
          limit $${params.length}`,
        params);
      const hasMore = workerResult.rows.length > input.limit;
      const rows = workerResult.rows.slice(0, input.limit);
      const workers = rows.map((row) => operationWorker(row.payload, row.effective_status, Number(row.active_leases)));
      return {
        projectId,
        items: workers,
        page: {
          limit: input.limit,
          nextCursor: hasMore && workers.length > 0
            ? { workerId: workers[workers.length - 1]!.workerId }
            : null
        },
        summary: {
          registrations: {
            total: number(summary?.registration_total),
            ready: number(summary?.registration_ready),
            draining: number(summary?.registration_draining),
            blocked: number(summary?.registration_blocked),
            expired: number(summary?.registration_expired)
          },
          capacity: {
            declaredSlots: number(summary?.declared_slots),
            activeLeases: number(summary?.active_leases),
            availableSlots: number(summary?.available_slots),
            pools: number(summary?.pools),
            saturatedWorkers: number(summary?.saturated_workers),
            orphanedActiveLeases: number(summary?.orphaned_active_leases)
          },
          jobs: {
            queued: number(summary?.queued),
            leased: number(summary?.leased),
            retry_wait: number(summary?.retry_wait),
            succeeded: number(summary?.succeeded),
            failed: number(summary?.failed),
            cancelled: number(summary?.cancelled),
            expired: number(summary?.expired),
            conflict: number(summary?.conflict),
            claimable: number(summary?.claimable),
            activeLeases: number(summary?.active_leases),
            staleLeases: number(summary?.stale_leases)
          }
        }
      };
    }
  };
}

function summarySql(): string {
  return `with registrations as (
            select worker_id,
                   case when lease_expires_at <= $4::timestamptz then 'expired' else status end as effective_status,
                   greatest(1, coalesce((payload->>'maxConcurrency')::integer, 1)) as max_concurrency,
                   coalesce(payload#>>'{pool,ownerPrincipalId}', principal_id) as pool_owner_principal_id,
                   coalesce(payload#>>'{pool,poolId}', 'default') as pool_id
              from platform_simulation_worker_registrations
             where organization_id = $1 and space_id = $2 and project_id = $3
          ), active as (
            select lease_owner as worker_id, count(*)::integer as active_leases
              from platform_simulation_worker_jobs
             where organization_id = $1 and space_id = $2
               and payload->>'projectId' = $3
               and status = 'leased' and lease_expires_at > $4::timestamptz
             group by lease_owner
          ), jobs as (
            select
              count(*) filter (where status = 'queued')::text as queued,
              count(*) filter (where status = 'leased')::text as leased,
              count(*) filter (where status = 'retry_wait')::text as retry_wait,
              count(*) filter (where status = 'succeeded')::text as succeeded,
              count(*) filter (where status = 'failed')::text as failed,
              count(*) filter (where status = 'cancelled')::text as cancelled,
              count(*) filter (where status = 'expired')::text as expired,
              count(*) filter (where status = 'conflict')::text as conflict,
              count(*) filter (where status in ('queued','retry_wait'))::text as claimable,
              count(*) filter (where status = 'leased' and lease_expires_at > $4::timestamptz)::text as active_leases,
              count(*) filter (where status = 'leased' and (lease_expires_at is null or lease_expires_at <= $4::timestamptz))::text as stale_leases
            from platform_simulation_worker_jobs
            where organization_id = $1 and space_id = $2 and payload->>'projectId' = $3
          )
          select
            count(r.worker_id)::text as registration_total,
            count(r.worker_id) filter (where r.effective_status = 'ready')::text as registration_ready,
            count(r.worker_id) filter (where r.effective_status = 'draining')::text as registration_draining,
            count(r.worker_id) filter (where r.effective_status = 'blocked')::text as registration_blocked,
            count(r.worker_id) filter (where r.effective_status = 'expired')::text as registration_expired,
            coalesce(sum(r.max_concurrency) filter (where r.effective_status = 'ready'), 0)::text as declared_slots,
            coalesce(sum(greatest(0, r.max_concurrency - coalesce(a.active_leases, 0))) filter (where r.effective_status = 'ready'), 0)::text as available_slots,
            count(distinct (r.pool_owner_principal_id, r.pool_id))::text as pools,
            count(r.worker_id) filter (where r.effective_status = 'ready' and coalesce(a.active_leases, 0) >= r.max_concurrency)::text as saturated_workers,
            coalesce((select sum(active_leases) from active a2 where not exists (
              select 1 from registrations r2 where r2.worker_id = a2.worker_id and r2.effective_status = 'ready'
            )), 0)::text as orphaned_active_leases,
            j.*
          from registrations r
          left join active a on a.worker_id = r.worker_id
          cross join jobs j
          group by j.queued,j.leased,j.retry_wait,j.succeeded,j.failed,j.cancelled,j.expired,j.conflict,
                   j.claimable,j.active_leases,j.stale_leases`;
}

function operationWorker(
  registration: SimulationWorkerRegistrationRecord,
  status: SimulationWorkerRegistrationStatus,
  activeLeases: number
): SimulationWorkerOperationsResponse["items"][number] {
  const availableSlots = status === "ready" ? Math.max(0, registration.maxConcurrency - activeLeases) : 0;
  return {
    workerId: registration.workerId,
    workerVersion: registration.workerVersion,
    status,
    labels: structuredClone(registration.labels),
    pool: structuredClone(registration.pool),
    capabilityCount: registration.capabilityKeys.length,
    maxConcurrency: registration.maxConcurrency,
    activeLeases,
    availableSlots,
    utilizationPercent: status === "ready"
      ? Math.min(100, Math.round(activeLeases * 100 / registration.maxConcurrency))
      : 0,
    leaseExpiresAt: registration.lease.expiresAt,
    ...(registration.lastHeartbeatAt ? { lastHeartbeatAt: registration.lastHeartbeatAt } : {})
  };
}

function number(value: string | undefined): number {
  return Number(value ?? 0);
}

function requiredProjectId(scope: SimulationProjectScope): string {
  const projectId = scope.projectId?.trim();
  if (!projectId) throw new SimulationServiceError("simulation worker operations projectId is required", 400);
  return projectId;
}
