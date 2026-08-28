import type {
  DataConnectionMirrorStorageKernelMetadata,
  DataConnectionMirrorStorageReadSurfaceSource,
  DataConnectionSourceMirrorGovernanceResponse
} from "./data_connection.js";
import type {
  PlatformDatasetKernelActiveView,
  PlatformDatasetKernelReadModel
} from "./platform_dataset_kernel_core.js";
import type { PlatformMirrorKernelGovernanceSnapshot } from "./platform_mirror_kernel_core.js";
import {
  platformMirrorKernelGovernanceSnapshotFromProvider
} from "./platform_mirror_kernel_runtime.js";
import {
  platformStorageKernelReadSurfaceContract
} from "./platform_storage_kernel_read_surface.js";

export function platformMirrorKernelGovernanceFromDataConnection(
  governance: Pick<DataConnectionSourceMirrorGovernanceResponse, "generatedAt" | "health" | "summary">
): PlatformMirrorKernelGovernanceSnapshot {
  return platformMirrorKernelGovernanceSnapshotFromProvider("data_connection_source_mirror", {
    generatedAt: governance.generatedAt,
    health: {
      status: governance.health.status,
      staleAfterSeconds: governance.health.staleAfterSeconds,
      reasons: governance.health.reasons
    },
    mirrors: {
      total: governance.summary.mirrors.totalMirrors,
      healthy: governance.summary.mirrors.healthyMirrors,
      lagging: governance.summary.mirrors.laggingMirrors,
      failed: governance.summary.mirrors.failedMirrors,
      paused: governance.summary.mirrors.pausedMirrors,
      stale: governance.summary.mirrors.staleMirrors
    },
    checkpoints: {
      total: governance.summary.mirrors.checkpoints.total,
      ready: governance.summary.mirrors.checkpoints.ready,
      running: governance.summary.mirrors.checkpoints.running,
      replayRequired: governance.summary.mirrors.checkpoints.replayRequired,
      blocked: governance.summary.mirrors.checkpoints.blocked,
      paused: governance.summary.mirrors.checkpoints.paused,
      due: governance.summary.mirrors.checkpoints.due,
      retryDue: governance.summary.mirrors.checkpoints.retryDue,
      retryWaiting: governance.summary.mirrors.checkpoints.retryWaiting,
      circuitOpen: governance.summary.mirrors.checkpoints.circuitOpen,
      activeLeases: governance.summary.mirrors.checkpoints.activeLeases,
      expiredLeases: governance.summary.mirrors.checkpoints.expiredLeases,
      maxConsecutiveFailures: governance.summary.mirrors.checkpoints.maxConsecutiveFailures
    },
    schemaGovernance: {
      snapshots: governance.summary.schemaSnapshots.total,
      changedSnapshots: governance.summary.schemaSnapshots.changed,
      reviews: governance.summary.schemaReviews.total,
      pendingReviews: governance.summary.schemaReviews.pending,
      changedReviews: governance.summary.schemaReviews.changed
    }
  });
}

export function platformMirrorKernelDataConnectionReadSurfaceMetadata(input: {
  source: DataConnectionMirrorStorageReadSurfaceSource;
  generatedAt: string;
  activeView?: PlatformDatasetKernelActiveView;
}): DataConnectionMirrorStorageKernelMetadata {
  const contract = platformStorageKernelReadSurfaceContract({
    surfaceId: "data-connection.mirrored-dataset.rows",
    readerId: "data-connection.mirror-dataset.read",
    generatedAt: input.generatedAt
  });
  return {
    readSurface: {
      ...contract,
      source: input.source
    },
    ...(input.activeView ? { activeView: input.activeView } : {})
  };
}

export function platformMirrorKernelDataConnectionWithActiveView<T extends {
  kernel?: PlatformDatasetKernelReadModel;
  storage?: DataConnectionMirrorStorageKernelMetadata;
}>(
  envelope: T,
  activeView: PlatformDatasetKernelActiveView | undefined
): T {
  if (!activeView) return envelope;
  return {
    ...envelope,
    ...(envelope.kernel ? { kernel: { ...envelope.kernel, activeView } } : {}),
    ...(envelope.storage ? { storage: { ...envelope.storage, activeView } } : {})
  } as T;
}
