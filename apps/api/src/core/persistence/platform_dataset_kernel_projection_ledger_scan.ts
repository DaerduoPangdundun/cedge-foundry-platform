import type {
  PlatformDatasetKernelProjectionLedgerPayload,
  PlatformDatasetKernelProjectionLedgerQuery
} from "./platform_dataset_kernel_projection_model.js";
import type { PlatformPersistenceTransaction } from "./platform_persistence_primitives.js";
import type { PlatformPersistenceService } from "./platform_persistence_service.js";
import { listPlatformDatasetKernelProjectionLedgerEntries } from "./platform_dataset_kernel_projection_ledger_reader.js";

export type PlatformDatasetKernelProjectionLedgerPage = Array<
  PlatformPersistenceTransaction<PlatformDatasetKernelProjectionLedgerPayload>
>;

export async function visitAllPlatformDatasetKernelProjectionLedgerPages(
  persistence: Partial<Pick<PlatformPersistenceService, "listTransactions">>,
  query: PlatformDatasetKernelProjectionLedgerQuery,
  visit: (page: PlatformDatasetKernelProjectionLedgerPage) => Promise<void> | void
): Promise<void> {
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
    await visit(page);
    if (page.length < pageLimit) break;
    const nextAfterSeq = page[page.length - 1]?.transactionSeq;
    if (nextAfterSeq === undefined || nextAfterSeq === afterSeq) break;
    afterSeq = nextAfterSeq;
  }
}

function boundedProjectionLedgerPageLimit(value: number | undefined): number {
  if (value === undefined || !Number.isFinite(value)) return 100;
  return Math.max(1, Math.min(500, Math.floor(value)));
}
