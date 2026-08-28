import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  platformDatasetKernelTransactionFromProvider
} from "../platform_dataset_kernel.js";
import {
  platformStorageKernelTransactionFromDatasetTransaction,
  platformStorageKernelTransactionHeadViewFromEntries,
  platformStorageKernelTransactionLedgerEntriesFromRecords,
  platformStorageKernelTransactionRefFromView,
  platformStorageKernelTransactionRefUpdateLedgerCheckpointFromEntries,
  platformStorageKernelTransactionRefUpdateLedgerCheckpointReconciliationGateFromEntries,
  platformStorageKernelTransactionRefUpdateLedgerEntriesFromManifests,
  platformStorageKernelTransactionRefUpdateManifest,
  platformStorageKernelTransactionViewFromEntries
} from "../platform_storage_kernel.js";
import {
  platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefDriftAudit,
  platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefFromView,
  platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefUpdateManifest
} from "../platform_storage_kernel_proof_surface_refs.js";

describe("platform storage kernel transaction refs", () => {
  it("derives StorageKernel transaction refs and final proof view refs as compact stable pointers", () => {
    const firstRecord = platformStorageKernelTransactionFromDatasetTransaction(
      platformDatasetKernelTransactionFromProvider("project_resource_files", {
        transactionId: "tx-ref-1",
        dataset: {
          datasetId: "project-resource:demo:parts",
          projectId: "demo",
          resourceId: "parts"
        },
        operation: "snapshot",
        status: "committed",
        committedAt: "2026-06-22T12:00:00.000Z",
        source: {
          sourceId: "files:demo",
          runId: "tx-ref-1"
        }
      })
    );
    const secondRecord = platformStorageKernelTransactionFromDatasetTransaction(
      platformDatasetKernelTransactionFromProvider("project_resource_files", {
        transactionId: "tx-ref-2",
        dataset: {
          datasetId: "project-resource:demo:parts",
          projectId: "demo",
          resourceId: "parts"
        },
        operation: "append",
        status: "committed",
        committedAt: "2026-06-22T12:01:00.000Z",
        source: {
          sourceId: "files:demo",
          runId: "tx-ref-2"
        }
      })
    );
    const entries = platformStorageKernelTransactionLedgerEntriesFromRecords([
      firstRecord,
      secondRecord
    ]);
    const headView = platformStorageKernelTransactionHeadViewFromEntries({ entries });
    const rollbackView = platformStorageKernelTransactionViewFromEntries({
      entries,
      target: {
        kind: "transaction",
        transactionId: firstRecord.id
      }
    });
    const headRef = platformStorageKernelTransactionRefFromView({
      view: headView,
      refName: "main",
      refType: "branch",
      updatedAt: "2026-06-22T12:02:00.000Z"
    });
    const rollbackRef = platformStorageKernelTransactionRefFromView({
      view: rollbackView,
      refName: "rollback:tx-ref-1",
      refType: "rollback_preview",
      updatedAt: "2026-06-22T12:03:00.000Z"
    });
    const driftedUpdateManifest = platformStorageKernelTransactionRefUpdateManifest({
      expectedRef: {
        ...headRef,
        digest: "stale-transaction-ref"
      },
      currentRef: headRef,
      candidateRef: headRef,
      requestedAt: "2026-06-22T12:04:00.000Z"
    });
    const refUpdateLedgerEntries = platformStorageKernelTransactionRefUpdateLedgerEntriesFromManifests([
      platformStorageKernelTransactionRefUpdateManifest({
        expectedRef: rollbackRef,
        currentRef: rollbackRef,
        candidateRef: headRef,
        requestedAt: "2026-06-22T12:05:00.000Z"
      }),
      driftedUpdateManifest
    ]);
    const refUpdateLedgerGate = platformStorageKernelTransactionRefUpdateLedgerCheckpointReconciliationGateFromEntries({
      entries: refUpdateLedgerEntries,
      expectedCheckpoint: platformStorageKernelTransactionRefUpdateLedgerCheckpointFromEntries({
        entries: refUpdateLedgerEntries
      })
    });
    const proofView = {
      id: "platform_storage_kernel.active_view_read_receipt_ref_read_receipt_view_ref_read_receipt_view.head.demo",
      kind: "platform_storage_kernel_active_view_read_receipt_ref_read_receipt_view_ref_read_receipt_view",
      status: "ready",
      targetKind: "head",
      checkpoint: { checkpointDigest: "proof-receipt-ledger-checkpoint" },
      viewDigest: "proof-receipt-view-digest",
      receiptLedgerCheckpointDecision: "accept",
      headReceiptId: "platform_storage_kernel.active_view_read_receipt_ref_read_receipt_view_ref_read_receipt.accepted",
      visibleReceiptIds: [
        "platform_storage_kernel.active_view_read_receipt_ref_read_receipt_view_ref_read_receipt.accepted",
        "platform_storage_kernel.active_view_read_receipt_ref_read_receipt_view_ref_read_receipt.blocked"
      ],
      acceptedReceiptIds: [
        "platform_storage_kernel.active_view_read_receipt_ref_read_receipt_view_ref_read_receipt.accepted"
      ],
      blockedReceiptIds: [
        "platform_storage_kernel.active_view_read_receipt_ref_read_receipt_view_ref_read_receipt.blocked"
      ],
      issues: []
    } as any;
    const proofViewGate = {
      status: "ready",
      decision: "accept",
      blockerCount: 0,
      blockers: []
    } as any;
    const proofViewRef = platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefFromView({
      view: proofView,
      viewGate: proofViewGate
    });
    const blockedProofViewRef = platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefFromView({
      view: {
        ...proofView,
        status: "partial",
        visibleReceiptIds: []
      },
      viewGate: {
        ...proofViewGate,
        status: "partial",
        decision: "block"
      }
    });
    const proofViewRefDrift = platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefDriftAudit({
      expectedRef: {
        ...proofViewRef,
        digest: "stale-proof-view-ref"
      },
      actualRef: proofViewRef
    });
    const blockedProofViewRefUpdate = platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefUpdateManifest({
      expectedRef: proofViewRef,
      currentRef: proofViewRef,
      candidateRef: blockedProofViewRef,
      requestedAt: "2026-06-23T09:02:00.000Z"
    });

    assert.equal(headRef.id, "platform_storage_kernel.transaction_ref.branch.main");
    assert.equal(headRef.headTransactionId, secondRecord.id);
    assert.equal(rollbackRef.headTransactionId, firstRecord.id);
    assert.equal(driftedUpdateManifest.decision, "block");
    assert.deepEqual(driftedUpdateManifest.blockers, [{
      blockerType: "ref_drift",
      issueCount: 1
    }]);
    assert.equal(refUpdateLedgerEntries.length, 2);
    assert.equal(refUpdateLedgerEntries[1]?.previousLedgerDigest, refUpdateLedgerEntries[0]?.ledgerDigest);
    assert.equal(refUpdateLedgerGate.decision, "accept");
    assert.equal(proofViewRef.status, "ready");
    assert.equal(proofViewRef.refType, "head");
    assert.equal(proofViewRef.visibleReceiptCount, 2);
    assert.equal(blockedProofViewRef.status, "partial");
    assert.equal(blockedProofViewRef.visibleReceiptCount, 0);
    assert.equal(proofViewRefDrift.status, "partial");
    assert.equal(proofViewRefDrift.changedRefCount, 1);
    assert.equal(blockedProofViewRefUpdate.decision, "block");
    assert.deepEqual(blockedProofViewRefUpdate.blockers, [{
      blockerType: "candidate_not_ready",
      issueCount: 1
    }]);
  });
});
