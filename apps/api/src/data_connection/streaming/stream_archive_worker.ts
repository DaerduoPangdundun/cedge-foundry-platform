import { persistenceNamespace } from "../../core/persistence/platform_persistence_helpers.js";
import type { PlatformPersistenceService } from "../../core/persistence/platform_persistence_service.js";
import type { PlatformStorageOptions } from "../../core/persistence/platform_storage.js";
import type { PlatformProjectionWorker } from "../../core/persistence/platform_projection_workers.js";
import type { PlatformProjectionRunResult } from "../../core/persistence/platform_projection_runner.js";
import { requireDataConnectionTenantScope } from "../scope/project_scope.js";
import type { DataConnectionProjectScope } from "../scope/project_scope.js";
import type { DataConnectionStreamKernel } from "./stream_kernel.js";

const DATA_CONNECTION_AREA = "data-connection";
const STREAM_ARCHIVE_STREAM = "stream-cold-storage";
const STREAM_ARCHIVE_PROJECTION_ID = "data-connection.stream-cold-storage";

export interface DataConnectionStreamArchiveSweepResponse {
  projectsScanned: number;
  streamsScanned: number;
  archivesCreated: number;
  recordsArchived: number;
}

export interface DataConnectionStreamArchiveProjectionWorkerOptions {
  persistence: PlatformPersistenceService;
  kernel: Pick<DataConnectionStreamKernel, "listProjectStreams" | "archive">;
  storage?: PlatformStorageOptions;
  workerId: string;
  scope: DataConnectionProjectScope;
  projectLimit?: number;
  archiveLimit?: number;
  clock?: { now(): Date };
}

export function createDataConnectionStreamArchiveProjectionWorker(
  options: DataConnectionStreamArchiveProjectionWorkerOptions
): PlatformProjectionWorker<DataConnectionStreamArchiveSweepResponse> {
  return {
    workerId: options.workerId,
    label: "Data Connection Stream cold storage",
    namespace: persistenceNamespace(options.storage?.namespace),
    area: DATA_CONNECTION_AREA,
    stream: STREAM_ARCHIVE_STREAM,
    projectionId: STREAM_ARCHIVE_PROJECTION_ID,
    runBatch: () => runDataConnectionStreamArchiveProjectionBatch(options)
  };
}

export async function runDataConnectionStreamArchiveProjectionBatch(
  options: DataConnectionStreamArchiveProjectionWorkerOptions
): Promise<PlatformProjectionRunResult<DataConnectionStreamArchiveSweepResponse>> {
  const tenant = requireDataConnectionTenantScope(options.scope);
  const projectPersistence = options.persistence.projectResources;
  if (!projectPersistence) throw new Error("Stream cold storage requires project persistence");
  const clock = options.clock ?? { now: () => new Date() };
  const claimedAt = clock.now().toISOString();
  const projects = (await projectPersistence.listProjects(
    persistenceNamespace(options.storage?.namespace),
    { status: "active", limit: Math.max(1, Math.min(1_000, options.projectLimit ?? 100)) },
    tenant
  )).filter((project) => project.status === "active");
  let streamsScanned = 0;
  let archivesCreated = 0;
  let recordsArchived = 0;
  for (const project of projects) {
    const streams = await options.kernel.listProjectStreams({
      ...tenant,
      projectId: project.projectId
    });
    for (const stream of streams) {
      streamsScanned += 1;
      const manifest = await options.kernel.archive({
        ...tenant,
        projectId: project.projectId,
        streamId: stream.streamId,
        limit: options.archiveLimit
      });
      if (!manifest) continue;
      archivesCreated += 1;
      recordsArchived += manifest.recordCount;
    }
  }
  const finishedAt = clock.now().toISOString();
  return {
    status: archivesCreated ? "completed" : "empty",
    claimedAt,
    leaseUntil: finishedAt,
    leaseToken: `data-connection-stream-archive:${claimedAt}`,
    transactionCount: recordsArchived,
    transactions: []
  };
}
