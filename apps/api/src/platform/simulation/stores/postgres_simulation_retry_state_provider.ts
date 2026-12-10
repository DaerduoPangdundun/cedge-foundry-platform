import pg from "pg";
import type { SimulationProjectScope } from "#shared/simulation";
import {
  queryPostgresTenant
} from "../../../core/persistence/postgres/platform_persistence_postgres_tenant.js";
import { platformTenantScope } from "../../tenancy/platform_tenant_scope.js";
import { clone } from "./postgres_simulation_store_helpers.js";
import {
  type SimulationWorkerPendingRecoveryRetryState,
  type SimulationWorkerPendingRecoveryRetryStateProvider
} from "../workers/recovery/simulation_worker_pending_commit_retry_state.js";

interface PayloadRow<T> extends pg.QueryResultRow {
  payload: T;
}

export interface PostgresSimulationRetryStateProviderOptions {
  pool: pg.Pool;
  ready?: () => Promise<void>;
  scope?: SimulationProjectScope;
}

export function createPostgresSimulationWorkerPendingRecoveryRetryStateProvider(
  options: PostgresSimulationRetryStateProviderOptions
): SimulationWorkerPendingRecoveryRetryStateProvider {
  return new PostgresSimulationWorkerPendingRecoveryRetryStateProvider(options);
}

export class PostgresSimulationWorkerPendingRecoveryRetryStateProvider
  implements SimulationWorkerPendingRecoveryRetryStateProvider {
  private readonly pool: pg.Pool;
  private readonly ready: () => Promise<void>;
  private readonly scope: SimulationProjectScope;

  constructor(options: PostgresSimulationRetryStateProviderOptions) {
    this.pool = options.pool;
    this.ready = options.ready ?? (async () => undefined);
    this.scope = options.scope ?? {};
  }

  async getRetryState(
    resultId: string,
    scope?: SimulationProjectScope
  ): Promise<SimulationWorkerPendingRecoveryRetryState | undefined> {
    await this.ready();
    const tenantScope = this.tenantScope(scope);
    const tenant = platformTenantScope(tenantScope);
    const result = await queryPostgresTenant<PayloadRow<SimulationWorkerPendingRecoveryRetryState>>(
      this.pool,
      tenantScope,
      `select payload
       from platform_simulation_retry_state
       where organization_id = $1 and space_id = $2 and result_id = $3`,
      [tenant.organizationId, tenant.spaceId, resultId]
    );
    const state = result.rows[0]?.payload;
    return state ? clone(state) : undefined;
  }

  async listDueRetryStates(
    now: string,
    limit: number,
    scope?: SimulationProjectScope
  ): Promise<SimulationWorkerPendingRecoveryRetryState[]> {
    if (limit <= 0) return [];
    await this.ready();
    const tenantScope = this.tenantScope(scope);
    const tenant = platformTenantScope(tenantScope);
    const result = await queryPostgresTenant<PayloadRow<SimulationWorkerPendingRecoveryRetryState>>(
      this.pool,
      tenantScope,
      `select payload
       from platform_simulation_retry_state
       where organization_id = $1
         and space_id = $2
         and status = 'retry_wait'
         and next_retry_at is not null
         and next_retry_at <= $3::timestamptz
       order by next_retry_at asc, result_id asc
       limit $4`,
      [tenant.organizationId, tenant.spaceId, now, limit]
    );
    return result.rows.map((row) => clone(row.payload));
  }

  async putRetryState(
    state: SimulationWorkerPendingRecoveryRetryState,
    scope?: SimulationProjectScope
  ): Promise<SimulationWorkerPendingRecoveryRetryState> {
    await this.ready();
    const tenantScope = this.tenantScope(scope);
    const tenant = platformTenantScope(tenantScope);
    const stored = cleanState(state);
    const result = await queryPostgresTenant<PayloadRow<SimulationWorkerPendingRecoveryRetryState>>(
      this.pool,
      tenantScope,
      `insert into platform_simulation_retry_state
        (organization_id, space_id, result_id, status, attempt_count, next_retry_at,
         last_decision, last_diagnostic_code, dead_letter_reason, payload, updated_at)
       values ($1, $2, $3, $4, $5, $6::timestamptz, $7, $8, $9, $10::jsonb, $11::timestamptz)
       on conflict (organization_id, space_id, result_id)
       do update set status = excluded.status,
                     attempt_count = excluded.attempt_count,
                     next_retry_at = excluded.next_retry_at,
                     last_decision = excluded.last_decision,
                     last_diagnostic_code = excluded.last_diagnostic_code,
                     dead_letter_reason = excluded.dead_letter_reason,
                     payload = excluded.payload,
                     updated_at = excluded.updated_at
       returning payload`,
      [
        tenant.organizationId,
        tenant.spaceId,
        stored.resultId,
        stored.status,
        stored.attemptCount,
        stored.nextRetryAt ?? null,
        stored.lastDecision ?? null,
        stored.lastDiagnosticCode ?? null,
        stored.deadLetterReason ?? null,
        JSON.stringify(stored),
        stored.lastUpdatedAt
      ]
    );
    return clone(result.rows[0]!.payload);
  }

  private tenantScope(scope: SimulationProjectScope = {}): SimulationProjectScope {
    return { ...this.scope, ...scope };
  }
}

function cleanState(
  state: SimulationWorkerPendingRecoveryRetryState
): SimulationWorkerPendingRecoveryRetryState {
  return {
    attemptCount: state.attemptCount,
    ...(state.deadLetterReason ? { deadLetterReason: state.deadLetterReason } : {}),
    ...(state.lastDecision ? { lastDecision: state.lastDecision } : {}),
    ...(state.lastDiagnosticCode ? { lastDiagnosticCode: state.lastDiagnosticCode } : {}),
    lastUpdatedAt: state.lastUpdatedAt,
    ...(state.nextRetryAt ? { nextRetryAt: state.nextRetryAt } : {}),
    resultId: state.resultId,
    status: state.status
  };
}
