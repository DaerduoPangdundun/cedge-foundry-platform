import {
  platformStorageKernelReadSurface
} from "../platform_storage_kernel.js";
import {
  platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefFromView
} from "../platform_storage_kernel_proof_surface_refs.js";
import {
  platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefTrustGate
} from "../platform_storage_kernel_proof_surface_refs.js";

export function storageReadSurfaceProofFixture() {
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

  return {
    proofView,
    proofViewRef,
    acceptedGate,
    receiptViewCheckpointGate,
    refUpdateCheckpointGate
  };
}

export function storageReadSurfaceScenario() {
  const {
    proofView,
    proofViewRef,
    acceptedGate,
    receiptViewCheckpointGate,
    refUpdateCheckpointGate
  } = storageReadSurfaceProofFixture();
  const acceptedSurface = platformStorageKernelReadSurface({
    proofGate: acceptedGate,
    proofView,
    surfaceId: "global-search.results",
    readerId: "reader:demo",
    generatedAt: "2026-06-23T11:00:00.000Z",
    requestId: "read-surface-1"
  });
  const gateBlockedSurface = platformStorageKernelReadSurface({
    proofGate: platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefTrustGate({
      ref: {
        ...proofViewRef,
        status: "partial",
        viewDigest: "stale-proof-receipt-view"
      },
      view: {
        ...proofView,
        status: "partial",
        issueCount: 1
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
    }),
    proofView: {
      ...proofView,
      status: "partial",
      issueCount: 1
    },
    surfaceId: "global-search.results",
    readerId: "reader:demo",
    generatedAt: "2026-06-23T11:01:00.000Z"
  });
  const mismatchedSurface = platformStorageKernelReadSurface({
    proofGate: acceptedGate,
    proofView: {
      ...proofView,
      viewDigest: "drifted-proof-receipt-view-digest"
    },
    surfaceId: "global-search.results",
    readerId: "reader:demo",
    generatedAt: "2026-06-23T11:02:00.000Z"
  });

  return {
    proofView,
    acceptedGate,
    acceptedSurface,
    gateBlockedSurface,
    mismatchedSurface
  };
}
