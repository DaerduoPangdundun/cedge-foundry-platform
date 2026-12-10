import pg from "pg";
import type { SimulationProjectScope } from "#shared/simulation";
import {
  queryPostgresTenant
} from "../../../core/persistence/postgres/platform_persistence_postgres_tenant.js";
import { platformTenantScope } from "../../tenancy/platform_tenant_scope.js";
import {
  type SimulationWorkerPendingRecoverySchedulerState,
  type SimulationWorkerPendingRecoverySchedulerStateStore
} from "../workers/recovery/simulation_worker_pending_commit_recovery_scheduler_state.js";
import { clone } from "./postgres_simulation_store_helpers.js";

interface PayloadRow<T> extends pg.QueryResultRow {
  payload: T;
}

export interface PostgresSimulationSchedulerStateStoreOptions {
  pool: pg.Pool;
  ready?: () => Promise<void>;
  schedulerKey?: string;
  scope?: SimulationProjectScope;
}

export function createPostgresSimulationPendingRecoverySchedulerStateStore(
  options: PostgresSimulationSchedulerStateStoreOptions
): SimulationWorkerPendingRecoverySchedulerStateStore {
  return new PostgresSimulationPendingRecoverySchedulerStateStore(options);
}

export class PostgresSimulationPendingRecoverySchedulerStateStore
  implements SimulationWorkerPendingRecoverySchedulerStateStore {
  private readonly pool: pg.Pool;
  private readonly ready: () => Promise<void>;
  private readonly schedulerKey: string;
  private readonly scope: SimulationProjectScope;

  constructor(options: PostgresSimulationSchedulerStateStoreOptions) {
    this.pool = options.pool;
    this.ready = options.ready ?? (async () => undefined);
    this.schedulerKey = options.schedulerKey ?? "pending_recovery";
    this.scope = options.scope ?? {};
  }

  async getPendingRecoverySchedulerState(): Promise<
    SimulationWorkerPendingRecoverySchedulerState | undefined
  > {
    await this.ready();
    const tenant = platformTenantScope(this.scope);
    const result = await queryPostgresTenant<PayloadRow<SimulationWorkerPendingRecoverySchedulerState>>(
      this.pool,
      this.scope,
      `select payload
       from platform_simulation_scheduler_state
       where organization_id = $1 and space_id = $2 and scheduler_key = $3`,
      [tenant.organizationId, tenant.spaceId, this.schedulerKey]
    );
    const state = result.rows[0]?.payload;
    return state ? clone(state) : undefined;
  }

  async putPendingRecoverySchedulerState(
    state: SimulationWorkerPendingRecoverySchedulerState
  ): Promise<SimulationWorkerPendingRecoverySchedulerState> {
    await this.ready();
    const tenant = platformTenantScope(this.scope);
    const result = await queryPostgresTenant<PayloadRow<SimulationWorkerPendingRecoverySchedulerState>>(
      this.pool,
      this.scope,
      `insert into platform_simulation_scheduler_state
        (organization_id, space_id, scheduler_key, in_progress, last_started_at,
         last_completed_at, last_error, payload, updated_at)
       values ($1, $2, $3, $4, $5::timestamptz, $6::timestamptz, $7, $8::jsonb, $9::timestamptz)
       on conflict (organization_id, space_id, scheduler_key)
       do update set in_progress = excluded.in_progress,
                     last_started_at = excluded.last_started_at,
                     last_completed_at = excluded.last_completed_at,
                     last_error = excluded.last_error,
                     payload = excluded.payload,
                     updated_at = excluded.updated_at
       returning payload`,
      [
        tenant.organizationId,
        tenant.spaceId,
        this.schedulerKey,
        state.inProgress,
        state.lastStartedAt ?? null,
        state.lastCompletedAt ?? null,
        state.lastError ?? null,
        JSON.stringify(state),
        state.updatedAt
      ]
    );
    return clone(result.rows[0]!.payload);
  }
}
