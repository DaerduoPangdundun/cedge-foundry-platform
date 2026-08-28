import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  createPlatformDatasetKernelDataConnectionActiveViewDigestAccumulator,
  createPlatformDatasetKernelFixedCollectionDigestAccumulator,
  platformDatasetKernelActiveView,
  platformDatasetKernelLineageFromDataset,
  platformDatasetKernelStreamingTransactionProjection,
  platformDatasetKernelTransactionFromProvider
} from "../platform_dataset_kernel.js";

describe("Dataset Kernel streaming transaction projection", () => {
  it("commits a fixed-size row-event proof without retaining the row-event collection", () => {
    const dataset = { datasetId: "dataset-one" };
    const rowIds = createPlatformDatasetKernelFixedCollectionDigestAccumulator(
      "dataset-kernel-row-event-record-ids"
    );
    const active = createPlatformDatasetKernelDataConnectionActiveViewDigestAccumulator();
    const count = 100_000;
    for (let index = 0; index < count; index += 1) {
      const rowId = `row-${index}`;
      rowIds.add(`event-${index}`);
      active.add(rowId, `content-${index}`);
    }
    const transaction = platformDatasetKernelTransactionFromProvider("data_connection_mirror", {
      transactionId: "run-one",
      dataset,
      operation: "snapshot",
      status: "committed",
      actor: "system:data_connection_mirror",
      createdAt: "2026-08-20T00:00:00.000Z",
      committedAt: "2026-08-20T00:00:01.000Z",
      source: {
        sourceId: "source-one",
        sourceSystem: "postgresql",
        mirrorId: "mirror-one",
        runId: "run-one"
      },
      metrics: { rowCount: count }
    });
    const activeView = platformDatasetKernelActiveView({
      dataset,
      viewId: "mirror-kernel:active-view:dataset-one",
      transactionId: "run-one",
      transactionCommittedAt: "2026-08-20T00:00:01.000Z",
      rowCount: active.rowCount,
      contentDigest: active.contentDigest(),
      generatedAt: "2026-08-20T00:00:01.000Z"
    });
    const projection = platformDatasetKernelStreamingTransactionProjection({
      provider: "data_connection_mirror",
      generatedAt: "2026-08-20T00:00:01.000Z",
      transaction,
      activeView,
      rowEventSummary: {
        count,
        recordIdsDigest: rowIds.digest()
      },
      lineage: platformDatasetKernelLineageFromDataset({
        dataset,
        upstream: [transaction.source],
        evidence: [active.contentDigest()]
      })
    });

    assert.deepEqual(projection.projectionPlan.blockers, []);
    assert.equal(projection.projectionPlan.status, "ready");
    assert.equal(projection.rowEventSummary.count, count);
    assert.equal(projection.projectionPlan.commitContract.rowEventCount, count);
    assert.equal(
      projection.projectionPlan.commitContract.rowEventRecordIdsDigest,
      projection.rowEventSummary.recordIdsDigest
    );
    assert.equal("rowEvents" in projection, false);
  });

  it("rejects a summary that does not match transaction metrics", () => {
    const dataset = { datasetId: "dataset-one" };
    const transaction = platformDatasetKernelTransactionFromProvider("data_connection_mirror", {
      transactionId: "run-one",
      dataset,
      operation: "snapshot",
      status: "committed",
      actor: "system:data_connection_mirror",
      committedAt: "2026-08-20T00:00:01.000Z",
      source: { sourceId: "source-one", sourceSystem: "postgresql", runId: "run-one" },
      metrics: { rowCount: 2 }
    });
    const activeView = platformDatasetKernelActiveView({
      dataset,
      viewId: "view-one",
      transactionId: "run-one",
      transactionCommittedAt: transaction.committedAt,
      rowCount: 1,
      contentDigest: "content-one",
      generatedAt: transaction.committedAt
    });
    const projection = platformDatasetKernelStreamingTransactionProjection({
      provider: "data_connection_mirror",
      generatedAt: transaction.committedAt,
      transaction,
      activeView,
      rowEventSummary: { count: 1, recordIdsDigest: "digest-one" },
      lineage: platformDatasetKernelLineageFromDataset({
        dataset,
        upstream: [transaction.source],
        evidence: ["evidence-one"]
      })
    });
    assert.equal(projection.projectionPlan.status, "blocked");
    assert.ok(projection.projectionPlan.blockers.includes("transaction_row_count_mismatch"));
    assert.equal(projection.projectionPlan.commitContract.decision, "reject");
  });
});
