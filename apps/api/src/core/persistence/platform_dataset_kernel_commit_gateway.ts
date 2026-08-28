import type {
  PlatformDatasetKernelTransactionProjectionReadModel
} from "#shared/platform-dataset-kernel";
import {
  executePlatformDatasetKernelReadPlan,
  planPlatformDatasetKernelGovernedActiveViewRead
} from "./platform_dataset_kernel_read_planner.js";
import {
  platformDatasetKernelProjectionPublishResultFromActiveView,
  platformDatasetKernelProjectionPublishWriteOperations,
  type PlatformDatasetKernelProjectionPublishOptions,
  type PlatformDatasetKernelProjectionPublishResult
} from "./platform_dataset_kernel_projection_writer.js";
import type {
  PlatformPersistenceService,
  PlatformPersistenceWriteOperation
} from "./platform_persistence_service.js";

export type PlatformDatasetKernelProjectionCommitOptions =
  PlatformDatasetKernelProjectionPublishOptions & {
    alreadyPublishedActiveView?: PlatformDatasetKernelProjectionPublishResult["activeView"];
    confirmActiveView?: boolean;
  };

export type PlatformDatasetKernelProjectionCommitResult =
  PlatformDatasetKernelProjectionPublishResult;

export async function commitPlatformDatasetKernelProjectionWriteBatch(
  persistence: PlatformPersistenceService,
  operations: PlatformPersistenceWriteOperation[],
  writeProjection: PlatformDatasetKernelTransactionProjectionReadModel,
  options: PlatformDatasetKernelProjectionCommitOptions = {}
): Promise<PlatformDatasetKernelProjectionPublishResult> {
  const { alreadyPublishedActiveView, confirmActiveView = true, ...publishOptions } = options;
  if (!writeProjection) {
    throw new Error("DatasetKernel projection publish blocked for commit_gateway: projection_missing");
  }
  if (alreadyPublishedActiveView) {
    return platformDatasetKernelProjectionPublishResultFromActiveView(
      writeProjection,
      alreadyPublishedActiveView,
      "already_published"
    );
  }
  await persistence.writeBatch([
    ...operations,
    ...platformDatasetKernelProjectionPublishWriteOperations(writeProjection, publishOptions)
  ]);
  if (!confirmActiveView) {
    return platformDatasetKernelProjectionPublishResultFromActiveView(writeProjection, undefined);
  }
  const committedActiveView = await readCommittedPlatformDatasetKernelActiveView(
    persistence,
    writeProjection,
    publishOptions
  );
  return platformDatasetKernelProjectionPublishResultFromActiveView(
    writeProjection,
    committedActiveView
  );
}

async function readCommittedPlatformDatasetKernelActiveView(
  persistence: PlatformPersistenceService,
  writeProjection: PlatformDatasetKernelTransactionProjectionReadModel,
  options: PlatformDatasetKernelProjectionPublishOptions
): Promise<PlatformDatasetKernelProjectionPublishResult["activeView"] | undefined> {
  const readPlan = planPlatformDatasetKernelGovernedActiveViewRead(
    writeProjection.activeView.dataset,
    {
      namespace: options.namespace,
      ...(options.organizationId ? { organizationId: options.organizationId } : {}),
      ...(options.spaceId ? { spaceId: options.spaceId } : {}),
      transactionId: writeProjection.activeView.transactionId,
      limit: 1
    },
    { proofMode: "projection_head" }
  );
  return (await executePlatformDatasetKernelReadPlan(persistence, readPlan)).read.activeView;
}
