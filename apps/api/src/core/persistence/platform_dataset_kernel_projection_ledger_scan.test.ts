import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { PlatformPersistenceService } from "./platform_persistence_service.js";
import { visitAllPlatformDatasetKernelProjectionLedgerPages } from "./platform_dataset_kernel_projection_ledger_scan.js";

describe("platform dataset kernel projection ledger scan", () => {
  it("visits every cursor page without retaining a global ledger array", async () => {
    const calls: Array<number | undefined> = [];
    const persistence = {
      listTransactions: async (query: { afterSeq?: number }) => {
        calls.push(query.afterSeq);
        const sequences = query.afterSeq === undefined ? [5, 4] : query.afterSeq === 4 ? [3, 2] : [1];
        return sequences.map((transactionSeq) => ({ transactionSeq }));
      }
    } as unknown as PlatformPersistenceService;
    const visited: number[] = [];
    const pageSizes: number[] = [];

    await visitAllPlatformDatasetKernelProjectionLedgerPages(persistence, { limit: 2 }, (page) => {
      pageSizes.push(page.length);
      visited.push(...page.map((entry) => entry.transactionSeq!));
    });

    assert.deepEqual(calls, [undefined, 4, 2]);
    assert.deepEqual(pageSizes, [2, 2, 1]);
    assert.deepEqual(visited, [5, 4, 3, 2, 1]);
  });
});
