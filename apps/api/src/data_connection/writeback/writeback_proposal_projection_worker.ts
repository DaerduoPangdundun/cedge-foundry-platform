import type { DataConnectionWriteBackProposalExecutionResponse } from "#shared/data-connection";
import { persistenceNamespace } from "../../core/persistence/platform_persistence_helpers.js";
import type { PlatformStorageOptions } from "../../core/persistence/platform_storage.js";
import type { PlatformProjectionWorker } from "../../core/persistence/platform_projection_workers.js";
import {
  runPlatformProjectionLeaseTask,
  type PlatformProjectionBatchPersistence,
  type PlatformProjectionRunResult
} from "../../core/persistence/platform_projection_runner.js";
import type { DataConnectionProjectScope } from "../scope/project_scope.js";
import type { DataConnectionService } from "../service_contract.js";

const DATA_CONNECTION_AREA = "data-connection";
const WRITEBACK_PROPOSAL_STREAM = "writeback-proposals";
const WRITEBACK_PROPOSAL_PROJECTION_ID = "data-connection.writeback-proposals";
const DEFAULT_WORKER_ACTOR = "platform.data-connection.writeback-worker";
const DEFAULT_WORKER_REASON = "Scheduled Data Connection writeback proposal outbox drain.";

export interface DataConnectionWriteBackProposalProjectionWorkerClock {
  now(): Date;
}

export interface DataConnectionWriteBackProposalProjectionWorkerOptions {
  dataConnection: Pick<DataConnectionService, "drainWriteBackProposals">;
  persistence: Pick<PlatformProjectionBatchPersistence, "claimProjectionLease" | "releaseProjectionLease">;
  storage?: PlatformStorageOptions;
  workerId: string;
  leaseMs?: number;
  limit?: number;
  actor?: string;
  reason?: string;
  scope?: DataConnectionProjectScope;
  clock?: DataConnectionWriteBackProposalProjectionWorkerClock;
  leaseTokenFactory?: () => string;
}

export function createDataConnectionWriteBackProposalProjectionWorker(
  options: DataConnectionWriteBackProposalProjectionWorkerOptions
): PlatformProjectionWorker<DataConnectionWriteBackProposalExecutionResponse> {
  const namespace = persistenceNamespace(options.storage?.namespace);
  return {
    workerId: options.workerId,
    label: "Data Connection writeback proposal outbox",
    namespace,
    area: DATA_CONNECTION_AREA,
    stream: WRITEBACK_PROPOSAL_STREAM,
    projectionId: WRITEBACK_PROPOSAL_PROJECTION_ID,
    runBatch: () => runDataConnectionWriteBackProposalProjectionBatch(options)
  };
}

export async function runDataConnectionWriteBackProposalProjectionBatch(
  options: DataConnectionWriteBackProposalProjectionWorkerOptions
): Promise<PlatformProjectionRunResult<DataConnectionWriteBackProposalExecutionResponse>> {
  if (!options.dataConnection.drainWriteBackProposals) {
    throw new Error("Data Connection writeback proposal drain service is unavailable.");
  }

  const namespace = persistenceNamespace(options.storage?.namespace);
  return runPlatformProjectionLeaseTask<DataConnectionWriteBackProposalExecutionResponse>({
    persistence: options.persistence,
    namespace,
    area: DATA_CONNECTION_AREA,
    stream: WRITEBACK_PROPOSAL_STREAM,
    projectionId: WRITEBACK_PROPOSAL_PROJECTION_ID,
    workerId: options.workerId,
    leaseMs: options.leaseMs ?? 30_000,
    ...(options.scope?.organizationId ? { organizationId: options.scope.organizationId } : {}),
    ...(options.scope?.spaceId ? { spaceId: options.scope.spaceId } : {}),
    ...(options.clock ? { clock: options.clock } : {}),
    ...(options.leaseTokenFactory ? { leaseTokenFactory: options.leaseTokenFactory } : {}),
    task: async () => {
      const drain = await options.dataConnection.drainWriteBackProposals!({
        actor: options.actor ?? DEFAULT_WORKER_ACTOR,
        reason: options.reason ?? DEFAULT_WORKER_REASON,
        limit: boundedLimit(options.limit)
      }, options.scope);
      return {
        status: drain.summary.completed > 0 ? "completed" : "empty",
        transactionCount: drain.executions.length
      };
    }
  });
}

function boundedLimit(value: number | undefined): number {
  if (!Number.isFinite(value)) return 10;
  return Math.max(1, Math.min(Math.floor(value ?? 10), 50));
}
