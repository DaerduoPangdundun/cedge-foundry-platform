import pg from "pg";
import type {
  SimulationProjectScope,
  SimulationWorkerResultEnvelope
} from "#shared/simulation";
import {
  queryPostgresTenant
} from "../../../core/persistence/postgres/platform_persistence_postgres_tenant.js";
import { platformTenantScope } from "../../tenancy/platform_tenant_scope.js";
import {
  normalizeSimulationWorkerResultEnvelope,
  type NormalizedSimulationWorkerResultEnvelope
} from "../workers/contracts/simulation_worker_contract.js";
import {
  type SimulationWorkerOutputReplaySource,
  type SimulationWorkerOutputReplaySourceQuery
} from "../workers/replay/simulation_worker_output_replay_source.js";
import { clone } from "./postgres_simulation_store_helpers.js";

interface PayloadRow<T> extends pg.QueryResultRow {
  payload: T;
}

export interface PostgresSimulationWorkerOutputReplaySourceOptions {
  pool: pg.Pool;
  ready?: () => Promise<void>;
  scope?: SimulationProjectScope;
  sourceId?: string;
}

export interface PutPostgresSimulationWorkerOutputReplayInput {
  receivedAt: string;
  replayedResult: SimulationWorkerResultEnvelope;
  resultId: string;
}

export function createPostgresSimulationWorkerOutputReplaySource(
  options: PostgresSimulationWorkerOutputReplaySourceOptions
): PostgresSimulationWorkerOutputReplaySource {
  return new PostgresSimulationWorkerOutputReplaySource(options);
}

export class PostgresSimulationWorkerOutputReplaySource
  implements SimulationWorkerOutputReplaySource {
  private readonly pool: pg.Pool;
  private readonly ready: () => Promise<void>;
  private readonly scope: SimulationProjectScope;
  private readonly sourceId: string;

  constructor(options: PostgresSimulationWorkerOutputReplaySourceOptions) {
    this.pool = options.pool;
    this.ready = options.ready ?? (async () => undefined);
    this.scope = options.scope ?? {};
    this.sourceId = options.sourceId ?? "postgres-worker-output-replay";
  }

  async loadWorkerOutput(
    query: SimulationWorkerOutputReplaySourceQuery,
    scope?: SimulationProjectScope
  ) {
    try {
      await this.ready();
      const tenantScope = { ...this.scope, ...scope };
      const tenant = platformTenantScope(tenantScope);
      const result = await queryPostgresTenant<PayloadRow<NormalizedSimulationWorkerResultEnvelope>>(
        this.pool,
        tenantScope,
        `select payload
         from platform_simulation_worker_output_replays
         where organization_id = $1
           and space_id = $2
           and result_id = $3
           and job_id = $4
           and run_id = $5
           and tick_index = $6
           and output_hash = $7`,
        [
          tenant.organizationId,
          tenant.spaceId,
          query.resultId,
          query.jobId,
          query.runId,
          query.tickIndex,
          query.outputHash
        ]
      );
      const replayedResult = result.rows[0]?.payload;
      return replayedResult
        ? {
            kind: "found" as const,
            replayedResult: clone(replayedResult),
            sourceId: this.sourceId
          }
        : {
            kind: "not_found" as const,
            sourceId: this.sourceId
          };
    } catch (error) {
      return {
        kind: "unavailable" as const,
        reason: error instanceof Error ? error.message : "PostgreSQL output replay source is unavailable",
        sourceId: this.sourceId
      };
    }
  }

  async putWorkerOutputReplay(
    input: PutPostgresSimulationWorkerOutputReplayInput,
    scope?: SimulationProjectScope
  ): Promise<NormalizedSimulationWorkerResultEnvelope> {
    await this.ready();
    const replayedResult = normalizeSimulationWorkerResultEnvelope(input.replayedResult, {
      jobId: input.replayedResult.jobId,
      runId: input.replayedResult.runId,
      tickIndex: input.replayedResult.tickIndex
    });
    const tenantScope = { ...this.scope, ...scope };
    const tenant = platformTenantScope(tenantScope);
    const result = await queryPostgresTenant<PayloadRow<NormalizedSimulationWorkerResultEnvelope>>(
      this.pool,
      tenantScope,
      `insert into platform_simulation_worker_output_replays
        (organization_id, space_id, result_id, job_id, run_id, tick_index,
         output_hash, worker_version, payload, created_at, updated_at)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb, $10::timestamptz, $10::timestamptz)
       on conflict (organization_id, space_id, result_id)
       do update set job_id = excluded.job_id,
                     run_id = excluded.run_id,
                     tick_index = excluded.tick_index,
                     output_hash = excluded.output_hash,
                     worker_version = excluded.worker_version,
                     payload = excluded.payload,
                     updated_at = excluded.updated_at
       returning payload`,
      [
        tenant.organizationId,
        tenant.spaceId,
        input.resultId,
        replayedResult.jobId,
        replayedResult.runId,
        replayedResult.tickIndex,
        replayedResult.outputHash,
        replayedResult.workerVersion,
        JSON.stringify(replayedResult),
        input.receivedAt
      ]
    );
    return clone(result.rows[0]!.payload);
  }
}
