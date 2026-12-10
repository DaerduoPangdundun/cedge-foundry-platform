import type pg from "pg";
import type { SimulationProjectScope } from "#shared/simulation";
import { queryPostgresTenant } from "../../../core/persistence/postgres/platform_persistence_postgres_tenant.js";
import { platformTenantScope } from "../../tenancy/platform_tenant_scope.js";
import {
  leaseState,
  simulationWorkerFleetSamplerPublicState,
  completedState,
  failedState,
  type SimulationWorkerFleetSamplerCoordinator,
  type SimulationWorkerFleetSamplerLease,
  type SimulationWorkerFleetSamplerState
} from "../workers/fleet/simulation_worker_fleet_sampler_coordinator.js";

interface PayloadRow extends pg.QueryResultRow {
  payload: SimulationWorkerFleetSamplerLease;
}

const DEFAULT_SCHEDULER_KEY = "worker_fleet_telemetry_sampler";

export function createPostgresSimulationWorkerFleetSamplerCoordinator(options: {
  pool: pg.Pool;
  ready?: () => Promise<void>;
  schedulerKey?: string;
  scope?: SimulationProjectScope;
}): SimulationWorkerFleetSamplerCoordinator {
  const ready = options.ready ?? (async () => undefined);
  const scope = options.scope ?? {};
  const tenant = platformTenantScope(scope);
  const schedulerKey = options.schedulerKey ?? DEFAULT_SCHEDULER_KEY;

  async function query<T extends pg.QueryResultRow = pg.QueryResultRow>(sql: string, values: unknown[]) {
    await ready();
    return queryPostgresTenant<T>(options.pool, scope, sql, values);
  }

  async function readState(): Promise<SimulationWorkerFleetSamplerLease | undefined> {
    const result = await query<PayloadRow>(
      `select payload from platform_simulation_scheduler_state
       where organization_id = $1 and space_id = $2 and scheduler_key = $3`,
      [tenant.organizationId, tenant.spaceId, schedulerKey]
    );
    return result.rows[0] ? clone(result.rows[0].payload) : undefined;
  }

  return {
    async acquire(input) {
      const next = leaseState(input);
      const result = await query<PayloadRow>(
        `insert into platform_simulation_scheduler_state
           (organization_id, space_id, scheduler_key, in_progress, last_started_at,
            last_completed_at, last_error, payload, updated_at)
         values ($1, $2, $3, true, $4::timestamptz, null, null, $5::jsonb, $4::timestamptz)
         on conflict (organization_id, space_id, scheduler_key) do update set
           in_progress = true,
           last_started_at = excluded.last_started_at,
           last_error = null,
           payload = platform_simulation_scheduler_state.payload || excluded.payload,
           updated_at = excluded.updated_at
         where (platform_simulation_scheduler_state.in_progress = false
                and coalesce((platform_simulation_scheduler_state.payload ->> 'nextEligibleAt')::timestamptz, '-infinity'::timestamptz) <= $4::timestamptz)
            or (platform_simulation_scheduler_state.in_progress = true
                and coalesce((platform_simulation_scheduler_state.payload ->> 'leaseExpiresAt')::timestamptz, '-infinity'::timestamptz) <= $4::timestamptz)
         returning payload`,
        [tenant.organizationId, tenant.spaceId, schedulerKey, input.now, JSON.stringify(next)]
      );
      if (result.rows[0]) return { acquired: true, state: clone(result.rows[0].payload) };
      const state = await readState();
      const reason = state?.inProgress && Date.parse(state.leaseExpiresAt) > Date.parse(input.now)
        ? "lease_held"
        : "backoff";
      return {
        acquired: false,
        reason,
        ...(state ? { state: simulationWorkerFleetSamplerPublicState(state) } : {})
      };
    },
    async complete(input) {
      const current = await readState();
      if (!current?.inProgress || current.leaseToken !== input.leaseToken) return undefined;
      const next = completedState(current, input);
      const result = await query<PayloadRow>(
        `update platform_simulation_scheduler_state set
           in_progress = false,
           last_completed_at = $5::timestamptz,
           last_error = null,
           payload = $6::jsonb,
           updated_at = $5::timestamptz
         where organization_id = $1 and space_id = $2 and scheduler_key = $3
           and in_progress = true and payload ->> 'leaseToken' = $4
         returning payload`,
        [tenant.organizationId, tenant.spaceId, schedulerKey, input.leaseToken, input.completedAt, JSON.stringify(next)]
      );
      return result.rows[0] ? simulationWorkerFleetSamplerPublicState(result.rows[0].payload) : undefined;
    },
    async fail(input) {
      const current = await readState();
      if (!current?.inProgress || current.leaseToken !== input.leaseToken) return undefined;
      const next = failedState(current, input);
      const result = await query<PayloadRow>(
        `update platform_simulation_scheduler_state set
           in_progress = false,
           last_error = $6,
           payload = $7::jsonb,
           updated_at = $5::timestamptz
         where organization_id = $1 and space_id = $2 and scheduler_key = $3
           and in_progress = true and payload ->> 'leaseToken' = $4
         returning payload`,
        [tenant.organizationId, tenant.spaceId, schedulerKey, input.leaseToken, input.failedAt, input.error, JSON.stringify(next)]
      );
      return result.rows[0] ? simulationWorkerFleetSamplerPublicState(result.rows[0].payload) : undefined;
    },
    async read() {
      const state = await readState();
      return state ? simulationWorkerFleetSamplerPublicState(state) : undefined;
    }
  };
}

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}
