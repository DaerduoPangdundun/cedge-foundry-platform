import type { PlatformPersistenceService } from "./platform_persistence_service.js";
import { mapWithConcurrency } from "../limits/platform_concurrency.js";
import type {
  PlatformProjectionBatchPersistence,
  PlatformProjectionRunResult
} from "./platform_projection_runner.js";

const PLATFORM_PROJECTION_WORKER_CONCURRENCY = 4;

export type PlatformProjectionWorkerRunStatus =
  | PlatformProjectionRunResult["status"]
  | "error";

export interface PlatformProjectionWorkerDescriptor {
  workerId: string;
  label: string;
  namespace: string;
  area: string;
  stream: string;
  projectionId: string;
}

export interface PlatformProjectionWorker<TTransactionPayload = unknown, TCheckpointState = unknown>
  extends PlatformProjectionWorkerDescriptor {
  runBatch(): Promise<PlatformProjectionRunResult<TTransactionPayload, TCheckpointState>>;
}

export interface PlatformProjectionWorkerRunRecord {
  workerId: string;
  status: PlatformProjectionWorkerRunStatus;
  transactionCount: number;
  checkpointSeq?: number;
  error?: string;
}

export interface PlatformProjectionWorkerDrainResult {
  ok: true;
  generatedAt: string;
  maxBatchesPerWorker: number;
  workers: PlatformProjectionWorkerRunRecord[];
  summary: {
    workers: number;
    batches: number;
    completed: number;
    empty: number;
    notAcquired: number;
    lostLease: number;
    errors: number;
    transactions: number;
  };
}

export interface PlatformProjectionWorkerService {
  listWorkers(): PlatformProjectionWorkerDescriptor[];
  runWorker(workerId: string): Promise<PlatformProjectionWorkerRunRecord>;
  drain(options?: { maxBatchesPerWorker?: number }): Promise<PlatformProjectionWorkerDrainResult>;
}

export function requirePlatformProjectionWorkerPersistence(
  persistence: PlatformPersistenceService
): PlatformProjectionBatchPersistence & PlatformPersistenceService {
  if (typeof persistence.claimProjectionLease !== "function") {
    throw new Error("platform projection workers require claimProjectionLease persistence support");
  }
  if (typeof persistence.claimProjectionBatch !== "function") {
    throw new Error("platform projection workers require claimProjectionBatch persistence support");
  }
  if (typeof persistence.completeProjectionBatch !== "function") {
    throw new Error("platform projection workers require completeProjectionBatch persistence support");
  }
  if (typeof persistence.releaseProjectionLease !== "function") {
    throw new Error("platform projection workers require releaseProjectionLease persistence support");
  }
  return persistence as PlatformProjectionBatchPersistence & PlatformPersistenceService;
}

export function createPlatformProjectionWorkerService(
  workers: PlatformProjectionWorker[]
): PlatformProjectionWorkerService {
  const workerMap = new Map<string, PlatformProjectionWorker>();
  for (const worker of workers) {
    if (workerMap.has(worker.workerId)) {
      throw new Error(`duplicate platform projection worker id: ${worker.workerId}`);
    }
    workerMap.set(worker.workerId, worker);
  }

  return {
    listWorkers: () => workers.map(describeProjectionWorker),
    runWorker: async (workerId) => {
      const worker = workerMap.get(workerId);
      if (!worker) {
        throw new Error(`platform projection worker not found: ${workerId}`);
      }
      return runProjectionWorkerBatch(worker);
    },
    drain: async (options = {}) => {
      const maxBatchesPerWorker = boundedMaxBatches(options.maxBatchesPerWorker);
      const workerRecords = await mapWithConcurrency(
        workers,
        PLATFORM_PROJECTION_WORKER_CONCURRENCY,
        (worker) => drainProjectionWorker(worker, maxBatchesPerWorker)
      );
      const records = workerRecords.flat();
      return {
        ok: true,
        generatedAt: new Date().toISOString(),
        maxBatchesPerWorker,
        workers: records,
        summary: summarizeProjectionWorkerRuns(records)
      };
    }
  };
}

async function drainProjectionWorker(
  worker: PlatformProjectionWorker,
  maxBatchesPerWorker: number
): Promise<PlatformProjectionWorkerRunRecord[]> {
  const records: PlatformProjectionWorkerRunRecord[] = [];
  for (let batch = 0; batch < maxBatchesPerWorker; batch += 1) {
    const record = await runProjectionWorkerBatch(worker);
    records.push(record);
    if (record.status !== "completed") break;
  }
  return records;
}

async function runProjectionWorkerBatch(worker: PlatformProjectionWorker): Promise<PlatformProjectionWorkerRunRecord> {
  try {
    const result = await worker.runBatch();
    return {
      workerId: worker.workerId,
      status: result.status,
      transactionCount: result.transactionCount,
      ...(result.checkpoint ? { checkpointSeq: result.checkpoint.checkpointSeq } : {})
    };
  } catch (error) {
    return {
      workerId: worker.workerId,
      status: "error",
      transactionCount: 0,
      error: error instanceof Error ? error.message : String(error)
    };
  }
}

function summarizeProjectionWorkerRuns(records: PlatformProjectionWorkerRunRecord[]): PlatformProjectionWorkerDrainResult["summary"] {
  return {
    workers: new Set(records.map((record) => record.workerId)).size,
    batches: records.length,
    completed: records.filter((record) => record.status === "completed").length,
    empty: records.filter((record) => record.status === "empty").length,
    notAcquired: records.filter((record) => record.status === "not_acquired").length,
    lostLease: records.filter((record) => record.status === "lost_lease").length,
    errors: records.filter((record) => record.status === "error").length,
    transactions: records.reduce((total, record) => total + record.transactionCount, 0)
  };
}

function describeProjectionWorker(worker: PlatformProjectionWorker): PlatformProjectionWorkerDescriptor {
  return {
    workerId: worker.workerId,
    label: worker.label,
    namespace: worker.namespace,
    area: worker.area,
    stream: worker.stream,
    projectionId: worker.projectionId
  };
}

function boundedMaxBatches(value: number | undefined): number {
  if (!Number.isFinite(value)) return 10;
  return Math.max(1, Math.min(Math.floor(value ?? 10), 100));
}
