import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefFromView,
  platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefUpdateManifest
} from "../platform_storage_kernel_proof_surface_refs.js";
import {
  platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefUpdateLedgerChainAuditFromEntries,
  platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefUpdateLedgerCheckpointDriftAuditFromEntries,
  platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefUpdateLedgerCheckpointFromEntries,
  platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefUpdateLedgerCheckpointReconciliationGateFromEntries,
  platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefUpdateLedgerEntriesFromManifests
} from "../platform_storage_kernel_proof_surface_refs.js";

describe("platform storage kernel ref update ledgers", () => {
  it("chains final proof receipt view ref update manifests into compact audited checkpoints", () => {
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
    const acceptedUpdate = platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefUpdateManifest({
      expectedRef: proofViewRef,
      currentRef: proofViewRef,
      candidateRef: proofViewRef,
      requestedAt: "2026-06-23T10:00:00.000Z"
    });
    const driftedUpdate = platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefUpdateManifest({
      expectedRef: {
        ...proofViewRef,
        digest: "stale-final-proof-receipt-view-ref"
      },
      currentRef: proofViewRef,
      candidateRef: proofViewRef,
      requestedAt: "2026-06-23T10:01:00.000Z"
    });
    const entries = platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefUpdateLedgerEntriesFromManifests([
      driftedUpdate,
      acceptedUpdate
    ]);
    const checkpoint = platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefUpdateLedgerCheckpointFromEntries({
      entries
    });
    const corruptedChainAudit =
      platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefUpdateLedgerChainAuditFromEntries({
        entries: [
          entries[0]!,
          {
            ...entries[1]!,
            sequence: 3,
            previousLedgerDigest: "broken",
            chainDigest: "broken"
          }
        ]
      });
    const checkpointDrift =
      platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefUpdateLedgerCheckpointDriftAuditFromEntries({
        entries,
        expectedCheckpoint: {
          ...checkpoint,
          checkpointDigest: "stale-final-proof-receipt-view-ref-update-checkpoint"
        }
      });
    const readyGate =
      platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefUpdateLedgerCheckpointReconciliationGateFromEntries({
        entries,
        expectedCheckpoint: checkpoint
      });
    const driftedGate =
      platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefUpdateLedgerCheckpointReconciliationGateFromEntries({
        entries,
        expectedCheckpoint: {
          ...checkpoint,
          checkpointDigest: "stale-final-proof-receipt-view-ref-update-checkpoint"
        }
      });
    const corruptedGate =
      platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefUpdateLedgerCheckpointReconciliationGateFromEntries({
        entries: [
          entries[0]!,
          {
            ...entries[1]!,
            sequence: 3,
            previousLedgerDigest: "broken",
            chainDigest: "broken"
          }
        ],
        expectedCheckpoint: checkpoint
      });

    assert.equal(entries.length, 2);
    assert.equal(entries[0]?.manifestId, acceptedUpdate.id);
    assert.equal(entries[0]?.decision, "accept");
    assert.equal(entries[1]?.manifestId, driftedUpdate.id);
    assert.equal(entries[1]?.decision, "block");
    assert.equal(entries[1]?.previousLedgerDigest, entries[0]?.ledgerDigest);
    assert.ok(entries[0]!.ledgerDigest.length < 600);
    assert.ok(entries[1]!.chainDigest.length < 600);
    assert.equal(checkpoint.status, "ready");
    assert.equal(checkpoint.entryCount, 2);
    assert.equal(checkpoint.headSequence, 1);
    assert.equal(checkpoint.headEntryId, entries[1]?.id);
    assert.equal(corruptedChainAudit.status, "partial");
    assert.equal(corruptedChainAudit.nonContiguousSequenceCount, 1);
    assert.equal(corruptedChainAudit.brokenPreviousDigestCount, 1);
    assert.equal(corruptedChainAudit.brokenChainDigestCount, 1);
    assert.equal(checkpointDrift.status, "partial");
    assert.equal(checkpointDrift.changedCheckpointCount, 1);
    assert.equal(readyGate.decision, "accept");
    assert.equal(readyGate.blockerCount, 0);
    assert.equal(driftedGate.decision, "block");
    assert.deepEqual(driftedGate.blockers, [{
      blockerType: "checkpoint_drift",
      issueCount: 1
    }]);
    assert.equal(corruptedGate.decision, "block");
    assert.deepEqual(corruptedGate.blockers, [{
      blockerType: "ledger_chain_issue",
      issueCount: 3
    }, {
      blockerType: "checkpoint_drift",
      issueCount: 1
    }]);
  });
});
