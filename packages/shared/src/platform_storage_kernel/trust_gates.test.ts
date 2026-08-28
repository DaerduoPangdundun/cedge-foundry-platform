import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefFromView
} from "../platform_storage_kernel_proof_surface_refs.js";
import {
  platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefTrustGate
} from "../platform_storage_kernel_proof_surface_refs.js";

describe("platform storage kernel trust gates", () => {
  it("accepts final proof receipt view refs only when view and ledger checkpoints agree", () => {
    const proofView = {
      id: "platform_storage_kernel.active_view_read_receipt_ref_read_receipt_view_ref_read_receipt_view.head.demo",
      kind: "platform_storage_kernel_active_view_read_receipt_ref_read_receipt_view_ref_read_receipt_view",
      status: "ready",
      targetKind: "head",
      entryCount: 2,
      candidateEntryCount: 2,
      hiddenEntryCount: 0,
      receiptLedgerCheckpointDecision: "accept",
      receiptLedgerCheckpointBlockerCount: 0,
      checkpoint: { checkpointDigest: "proof-receipt-ledger-checkpoint" },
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
      issueCount: 0,
      issues: [],
      viewDigest: "proof-receipt-view-digest"
    } as any;
    const proofViewGate = {
      status: "ready",
      decision: "accept",
      blockerCount: 0,
      blockers: []
    } as any;
    const receiptViewCheckpointGate = {
      status: "ready",
      decision: "accept",
      blockerCount: 0,
      blockers: []
    } as any;
    const refUpdateCheckpointGate = {
      status: "ready",
      decision: "accept",
      blockerCount: 0,
      blockers: []
    } as any;
    const proofViewRef = platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefFromView({
      view: proofView,
      viewGate: proofViewGate
    });
    const acceptedGate = platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefTrustGate({
      ref: proofViewRef,
      view: proofView,
      receiptViewCheckpointGate,
      refUpdateCheckpointGate
    });
    const blockedGate = platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefTrustGate({
      ref: {
        ...proofViewRef,
        status: "partial",
        viewDigest: "stale-proof-receipt-view"
      },
      view: {
        ...proofView,
        status: "partial"
      },
      receiptViewCheckpointGate: {
        ...receiptViewCheckpointGate,
        decision: "block",
        blockerCount: 2
      },
      refUpdateCheckpointGate: {
        ...refUpdateCheckpointGate,
        decision: "block",
        blockerCount: 1
      }
    });

    assert.equal(acceptedGate.status, "ready");
    assert.equal(acceptedGate.decision, "accept");
    assert.equal(acceptedGate.blockerCount, 0);
    assert.equal(acceptedGate.expectedViewId, proofView.id);
    assert.equal(acceptedGate.actualViewDigest, proofView.viewDigest);
    assert.ok(acceptedGate.id.length < 260);
    assert.ok(acceptedGate.gateDigest.length < 600);
    assert.equal(blockedGate.status, "partial");
    assert.equal(blockedGate.decision, "block");
    assert.deepEqual(blockedGate.blockers, [{
      blockerType: "ref_not_ready",
      issueCount: 1
    }, {
      blockerType: "view_not_ready",
      issueCount: 1
    }, {
      blockerType: "ref_view_mismatch",
      issueCount: 1
    }, {
      blockerType: "receipt_view_checkpoint_not_trusted",
      issueCount: 2
    }, {
      blockerType: "ref_update_checkpoint_not_trusted",
      issueCount: 1
    }]);
  });
});
