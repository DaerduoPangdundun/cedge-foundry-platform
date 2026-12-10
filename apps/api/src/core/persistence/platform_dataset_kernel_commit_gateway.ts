import { isDeepStrictEqual } from "node:util";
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
import { listPlatformDatasetKernelProjectionLedgerEntries } from "./platform_dataset_kernel_projection_ledger_reader.js";
import { platformDatasetKernelProjectionLedgerTransaction } from "./platform_dataset_kernel_projection_transaction.js";
import type {
  PlatformPersistenceService,
  PlatformPersistenceWriteOperation
} from "./platform_persistence_service.js";

export type PlatformDatasetKernelProjectionCommitOptions =
  PlatformDatasetKernelProjectionPublishOptions & {
    alreadyPublishedActiveView?: PlatformDatasetKernelProjectionPublishResult["activeView"];
    confirmActiveView?: boolean;
    allowSupersededActiveView?: boolean;
  };

export type PlatformDatasetKernelProjectionCommitResult =
  PlatformDatasetKernelProjectionPublishResult;

export async function commitPlatformDatasetKernelProjectionWriteBatch(
  persistence: PlatformPersistenceService,
  operations: PlatformPersistenceWriteOperation[],
  writeProjection: PlatformDatasetKernelTransactionProjectionReadModel,
  options: PlatformDatasetKernelProjectionCommitOptions = {}
): Promise<PlatformDatasetKernelProjectionPublishResult> {
  const { alreadyPublishedActiveView, confirmActiveView = true, allowSupersededActiveView, ...publishOptions } = options;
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
  if (!committedActiveView && allowSupersededActiveView) {
    // The current view can advance after commit. Confirm the original immutable ledger entry.
    const expected = platformDatasetKernelProjectionLedgerTransaction(writeProjection, publishOptions);
    const [committed] = await listPlatformDatasetKernelProjectionLedgerEntries(persistence, {
      namespace: expected.namespace,
      organizationId: expected.organizationId,
      spaceId: expected.spaceId,
      transactionId: expected.transactionId,
      limit: 1
    });
    if (committed && isDeepStrictEqual(
      JSON.parse(JSON.stringify(committed.payload)),
      JSON.parse(JSON.stringify(expected.payload))
    )) {
      return platformDatasetKernelProjectionPublishResultFromActiveView(writeProjection, writeProjection.activeView);
    }
  }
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

/** Plan a projection inside an owning multi-resource atomic batch; callers must submit the returned operations together. */
export function planPlatformDatasetKernelProjectionWriteBatch(
  operations: PlatformPersistenceWriteOperation[],
  writeProjection: PlatformDatasetKernelTransactionProjectionReadModel,
  options: PlatformDatasetKernelProjectionPublishOptions = {}
): PlatformPersistenceWriteOperation[] {
  if (!writeProjection) throw new Error("DatasetKernel projection batch requires a write projection");
  return [...operations, ...platformDatasetKernelProjectionPublishWriteOperations(writeProjection, options)];
}
