import pg from "pg";
import type { SimulationProjectScope, SimulationWorkerRegistrationRecord } from "#shared/simulation";
import { queryPostgresTenant } from "../../../core/persistence/postgres/platform_persistence_postgres_tenant.js";
import { platformTenantScope } from "../../tenancy/platform_tenant_scope.js";
import { SimulationServiceError } from "../contracts/simulation_errors.js";
import type { SimulationWorkerRegistrationStore } from "./simulation_worker_store.js";

interface PayloadRow extends pg.QueryResultRow { payload: SimulationWorkerRegistrationRecord; }
interface SummaryRow extends pg.QueryResultRow { total: string; ready: string; draining: string; blocked: string; expired: string; }

export function createPostgresSimulationWorkerRegistrationStore(options: {
  pool: pg.Pool;
  ready?: () => Promise<void>;
  scope?: SimulationProjectScope;
}): SimulationWorkerRegistrationStore {
  const ready = options.ready ?? (async () => undefined);
  const effective = (scope?: SimulationProjectScope) => ({ ...(options.scope ?? {}), ...(scope ?? {}) });
  return {
    async getRegistration(workerId, scope) {
      await ready();
      const current = effective(scope);
      const tenant = platformTenantScope(current);
      const result = await queryPostgresTenant<PayloadRow>(options.pool, tenant,
        `select payload from platform_simulation_worker_registrations
         where organization_id = $1 and space_id = $2 and project_id = $3 and worker_id = $4`,
        [tenant.organizationId, tenant.spaceId, requiredProjectId(current), workerId]);
      return result.rows[0]?.payload ? structuredClone(result.rows[0].payload) : null;
    },
    async listRegistrationPage(query, scope) {
      await ready();
      const current = effective(scope);
      const tenant = platformTenantScope(current);
      const params: unknown[] = [tenant.organizationId, tenant.spaceId, requiredProjectId(current)];
      const where = ["organization_id = $1", "space_id = $2", "project_id = $3"];
      if (query.afterWorkerId) { params.push(query.afterWorkerId); where.push(`worker_id > $${params.length}`); }
      params.push(query.limit);
      const result = await queryPostgresTenant<PayloadRow>(options.pool, tenant,
        `select payload from platform_simulation_worker_registrations
         where ${where.join(" and ")} order by worker_id asc limit $${params.length}`,
        params);
      return result.rows.map((row) => structuredClone(row.payload));
    },
    async summarizeRegistrations(now, scope) {
      await ready();
      const current = effective(scope);
      const tenant = platformTenantScope(current);
      const result = await queryPostgresTenant<SummaryRow>(options.pool, tenant,
        `select count(*)::text as total,
          count(*) filter (where lease_expires_at > $4::timestamptz and status = 'ready')::text as ready,
          count(*) filter (where lease_expires_at > $4::timestamptz and status = 'draining')::text as draining,
          count(*) filter (where lease_expires_at > $4::timestamptz and status = 'blocked')::text as blocked,
          count(*) filter (where lease_expires_at <= $4::timestamptz)::text as expired
         from platform_simulation_worker_registrations
         where organization_id = $1 and space_id = $2 and project_id = $3`,
        [tenant.organizationId, tenant.spaceId, requiredProjectId(current), now]);
      const row = result.rows[0];
      return { total: Number(row?.total ?? 0), ready: Number(row?.ready ?? 0), draining: Number(row?.draining ?? 0), blocked: Number(row?.blocked ?? 0), expired: Number(row?.expired ?? 0) };
    },
    async putRegistration(record, expectedUpdatedAt, scope) {
      await ready();
      const current = effective(scope);
      const tenant = platformTenantScope(current);
      const projectId = requiredProjectId(current);
      if (record.projectId !== projectId) throw new SimulationServiceError("simulation worker registration project scope mismatch", 409);
      const base = [tenant.organizationId, tenant.spaceId, projectId, record.workerId, record.principalId, record.status, record.lease.leaseId, record.lease.expiresAt, record.lastHeartbeatAt ?? null, record.capabilityKeys, JSON.stringify(record), record.registeredAt, record.updatedAt];
      const result = expectedUpdatedAt === undefined
        ? await queryPostgresTenant<PayloadRow>(options.pool, tenant,
            `insert into platform_simulation_worker_registrations
              (organization_id, space_id, project_id, worker_id, principal_id, status, lease_id, lease_expires_at, last_heartbeat_at, capability_keys, payload, registered_at, updated_at)
             values ($1,$2,$3,$4,$5,$6,$7,$8::timestamptz,$9::timestamptz,$10::text[],$11::jsonb,$12::timestamptz,$13::timestamptz)
             on conflict (organization_id, space_id, project_id, worker_id) do nothing returning payload`, base)
        : await queryPostgresTenant<PayloadRow>(options.pool, tenant,
            `update platform_simulation_worker_registrations set principal_id=$5,status=$6,lease_id=$7,lease_expires_at=$8::timestamptz,last_heartbeat_at=$9::timestamptz,capability_keys=$10::text[],payload=$11::jsonb,registered_at=$12::timestamptz,updated_at=$13::timestamptz
             where organization_id=$1 and space_id=$2 and project_id=$3 and worker_id=$4 and updated_at=$14::timestamptz returning payload`, [...base, expectedUpdatedAt]);
      if (!result.rows[0]?.payload) throw new SimulationServiceError("simulation worker registration changed concurrently", 409);
      return structuredClone(result.rows[0].payload);
    }
  };
}

function requiredProjectId(scope: SimulationProjectScope): string {
  const projectId = scope.projectId?.trim();
  if (!projectId) throw new SimulationServiceError("simulation worker registration projectId is required", 400);
  return projectId;
}
