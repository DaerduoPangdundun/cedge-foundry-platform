import type {
  PlatformDatasetKernelProjectionLedgerPayload,
  PlatformDatasetKernelProjectionLedgerQuery
} from "./platform_dataset_kernel_projection_model.js";
import {
  PLATFORM_DATASET_KERNEL_PROJECTION_AREA,
  PLATFORM_DATASET_KERNEL_PROJECTION_STREAM
} from "./platform_dataset_kernel_projection_model.js";
import {
  persistenceNamespace
} from "./platform_persistence_helpers.js";
import type {
  PlatformPersistenceTransaction
} from "./platform_persistence_primitives.js";
import type {
  PlatformPersistenceService
} from "./platform_persistence_service.js";

export async function listPlatformDatasetKernelProjectionLedgerEntries(
  persistence: Partial<Pick<PlatformPersistenceService, "listTransactions">>,
  query: PlatformDatasetKernelProjectionLedgerQuery = {}
): Promise<Array<PlatformPersistenceTransaction<PlatformDatasetKernelProjectionLedgerPayload>>> {
  if (!persistence.listTransactions) return [];
  return persistence.listTransactions<PlatformDatasetKernelProjectionLedgerPayload>({
    namespace: persistenceNamespace(query.namespace),
    area: PLATFORM_DATASET_KERNEL_PROJECTION_AREA,
    stream: PLATFORM_DATASET_KERNEL_PROJECTION_STREAM,
    ...(query.organizationId ? { organizationId: query.organizationId } : {}),
    ...(query.spaceId ? { spaceId: query.spaceId } : {}),
    ...(query.transactionId ? { transactionId: query.transactionId } : {}),
    ...(query.afterSeq === undefined ? {} : { afterSeq: query.afterSeq }),
    ...(query.limit === undefined ? {} : { limit: query.limit })
  });
}

export async function listAllPlatformDatasetKernelProjectionLedgerEntries(
  persistence: Partial<Pick<PlatformPersistenceService, "listTransactions">>,
  query: PlatformDatasetKernelProjectionLedgerQuery = {}
): Promise<Array<PlatformPersistenceTransaction<PlatformDatasetKernelProjectionLedgerPayload>>> {
  const entries: Array<PlatformPersistenceTransaction<PlatformDatasetKernelProjectionLedgerPayload>> = [];
  const pageLimit = boundedProjectionLedgerPageLimit(query.limit);
  let afterSeq = query.afterSeq;
  const seenAfterSeq = new Set<number | undefined>();

  for (;;) {
    if (seenAfterSeq.has(afterSeq)) break;
    seenAfterSeq.add(afterSeq);

    const page = await listPlatformDatasetKernelProjectionLedgerEntries(persistence, {
      ...query,
      ...(afterSeq === undefined ? {} : { afterSeq }),
      limit: pageLimit
    });
    entries.push(...page);

    if (page.length < pageLimit) break;
    const nextAfterSeq = page[page.length - 1]?.transactionSeq;
    if (nextAfterSeq === undefined || nextAfterSeq === afterSeq) break;
    afterSeq = nextAfterSeq;
  }

  return entries;
}

function boundedProjectionLedgerPageLimit(value: number | undefined): number {
  if (value === undefined || !Number.isFinite(value)) return 500;
  return Math.max(1, Math.min(500, Math.floor(value)));
}
