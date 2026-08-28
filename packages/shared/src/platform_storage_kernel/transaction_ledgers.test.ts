import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  platformDatasetKernelRowEventFromProvider,
  platformDatasetKernelTransactionFromProvider
} from "../platform_dataset_kernel.js";
import {
  platformStorageKernelTransactionFromDatasetTransaction,
  platformStorageKernelTransactionFromRowEvent,
  platformStorageKernelTransactionLedgerChainAuditFromEntries,
  platformStorageKernelTransactionLedgerCheckpointDriftAuditFromEntries,
  platformStorageKernelTransactionLedgerCheckpointFromEntries,
  platformStorageKernelTransactionLedgerCheckpointReconciliationGateFromEntries,
  platformStorageKernelTransactionLedgerEntriesFromRecords
} from "../platform_storage_kernel.js";

describe("platform storage kernel transaction ledgers", () => {
  it("chains StorageKernel transaction records into append-only ledger checkpoints", () => {
    const transactionRecord = platformStorageKernelTransactionFromDatasetTransaction(
      platformDatasetKernelTransactionFromProvider("project_resource_files", {
        transactionId: "tx-ledger-1",
        dataset: {
          datasetId: "project-resource:demo:parts",
          projectId: "demo",
          resourceId: "parts"
        },
        operation: "append",
        status: "committed",
        committedAt: "2026-06-22T11:00:00.000Z",
        source: {
          sourceId: "files:demo",
          runId: "tx-ledger-1"
        },
        lineage: {
          upstream: [{
            provider: "project_resource_files",
            sourceId: "files:demo",
            runId: "tx-ledger-1"
          }],
          downstream: [{ datasetId: "project-resource:demo:parts" }],
          evidence: ["project-resource-file-transaction:tx-ledger-1"]
        }
      })
    );
    const rowEventRecord = platformStorageKernelTransactionFromRowEvent(
      platformDatasetKernelRowEventFromProvider("data_connection_mirror", {
        eventId: "row-event-ledger-1",
        rowId: "row-ledger-1",
        dataset: {
          datasetId: "mirror:demo:parts",
          objectTypeId: "Part"
        },
        operation: "upsert",
        transactionId: "mirror-ledger-run-1",
        payload: {
          id: "row-ledger-1",
          name: "Nut"
        },
        committedAt: "2026-06-22T11:01:00.000Z",
        source: {
          sourceId: "mirror:demo",
          runId: "mirror-ledger-run-1"
        },
        diagnostics: [],
        lineage: {
          upstream: [{
            provider: "data_connection_mirror",
            sourceId: "mirror:demo",
            runId: "mirror-ledger-run-1"
          }],
          downstream: [{ datasetId: "mirror:demo:parts" }],
          evidence: ["data-connection-row-event:row-event-ledger-1"]
        }
      })
    );

    const entries = platformStorageKernelTransactionLedgerEntriesFromRecords([
      rowEventRecord,
      transactionRecord
    ]);
    const staleCheckpoint = platformStorageKernelTransactionLedgerCheckpointFromEntries({
      entries: [entries[0]]
    });
    const checkpoint = platformStorageKernelTransactionLedgerCheckpointFromEntries({ entries });
    const checkpointDrift = platformStorageKernelTransactionLedgerCheckpointDriftAuditFromEntries({
      entries,
      expectedCheckpoint: staleCheckpoint
    });
    const checkpointGate = platformStorageKernelTransactionLedgerCheckpointReconciliationGateFromEntries({
      entries,
      expectedCheckpoint: staleCheckpoint
    });
    const corruptedEntries = [
      entries[0],
      {
        ...entries[1],
        sequence: 3,
        previousLedgerDigest: "broken-previous-ledger-digest",
        chainDigest: "broken-chain-digest"
      }
    ];
    const chainAudit = platformStorageKernelTransactionLedgerChainAuditFromEntries({ entries: corruptedEntries });

    assert.equal(entries[0].transactionId, transactionRecord.id);
    assert.equal(entries[0].sequence, 0);
    assert.equal(entries[1].transactionId, rowEventRecord.id);
    assert.equal(entries[1].sequence, 1);
    assert.equal(entries[1].previousLedgerDigest, entries[0].ledgerDigest);
    assert.equal(platformStorageKernelTransactionLedgerChainAuditFromEntries({ entries }).status, "ready");
    assert.equal(checkpoint.status, "ready");
    assert.equal(checkpoint.entryCount, 2);
    assert.equal(checkpoint.headSequence, 1);
    assert.equal(checkpoint.headChainDigest, entries[1].chainDigest);
    assert.equal(checkpointDrift.status, "partial");
    assert.equal(checkpointDrift.changedCheckpointCount, 1);
    assert.equal(checkpointGate.decision, "block");
    assert.deepEqual(checkpointGate.blockers, [{
      blockerType: "checkpoint_drift",
      issueCount: 1
    }]);
    assert.equal(chainAudit.status, "partial");
    assert.equal(chainAudit.nonContiguousSequenceCount, 1);
    assert.equal(chainAudit.brokenPreviousDigestCount, 1);
    assert.equal(chainAudit.brokenChainDigestCount, 1);
  });
});
