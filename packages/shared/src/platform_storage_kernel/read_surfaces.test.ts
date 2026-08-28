import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  PLATFORM_STORAGE_KERNEL_READ_SURFACE_CONTRACT_VERSION,
  platformStorageKernelReadSurfaceContract,
  platformStorageKernelReadSurfaceRuntimeSummary
} from "../platform_storage_kernel.js";
import { storageReadSurfaceScenario } from "./read_surface_fixtures.js";

describe("platform storage kernel read surfaces", () => {
  it("projects trusted final proof views into a short product-facing read contract", () => {
    const { proofView, acceptedGate, acceptedSurface, gateBlockedSurface, mismatchedSurface } =
      storageReadSurfaceScenario();

    assert.equal(acceptedSurface.status, "ready");
    assert.equal(acceptedSurface.decision, "accept");
    assert.equal(acceptedSurface.trusted, true);
    assert.equal(acceptedSurface.proofTrustGateId, acceptedGate.id);
    assert.equal(acceptedSurface.proofViewId, proofView.id);
    assert.equal(acceptedSurface.headProofReceiptId, proofView.headReceiptId);
    assert.deepEqual(acceptedSurface.proofReceiptIds, proofView.visibleReceiptIds);
    assert.deepEqual(acceptedSurface.acceptedProofReceiptIds, proofView.acceptedReceiptIds);
    assert.deepEqual(acceptedSurface.blockedProofReceiptIds, proofView.blockedReceiptIds);
    assert.equal(acceptedSurface.blockerCount, 0);
    assert.ok(acceptedSurface.id.length < 260);
    assert.ok(acceptedSurface.surfaceDigest.length < 700);
    assert.equal(gateBlockedSurface.status, "partial");
    assert.equal(gateBlockedSurface.decision, "block");
    assert.equal(gateBlockedSurface.trusted, false);
    assert.deepEqual(gateBlockedSurface.proofReceiptIds, []);
    assert.deepEqual(gateBlockedSurface.blockers, [{
      blockerType: "proof_gate_blocked",
      issueCount: 5
    }, {
      blockerType: "proof_view_not_ready",
      issueCount: 1
    }]);
    assert.equal(mismatchedSurface.decision, "block");
    assert.deepEqual(mismatchedSurface.blockers, [{
      blockerType: "proof_gate_view_mismatch",
      issueCount: 1
    }]);
  });

  it("declares the product-facing read surface runtime summary from StorageKernel", () => {
    assert.deepEqual(platformStorageKernelReadSurfaceRuntimeSummary(), {
      kind: "platform_storage_kernel_read_surface_runtime_summary",
      status: "ready",
      contractVersion: PLATFORM_STORAGE_KERNEL_READ_SURFACE_CONTRACT_VERSION,
      contractKind: "platform_storage_kernel_read_surface",
      publicImport: "#shared/platform-storage-kernel",
      productSurfacePolicy: "read_surface_only",
      proofChainInternalsExposed: false,
      requiredInputFields: ["proofGate", "proofView", "surfaceId", "readerId", "generatedAt"],
      trustedOutputFields: [
        "headProofReceiptId",
        "proofReceiptIds",
        "acceptedProofReceiptIds",
        "blockedProofReceiptIds",
        "surfaceDigest",
        "contractDigest"
      ],
      refOutputFields: ["readSurfaceRefId", "readSurfaceRefDigest"],
      blockerTypes: ["proof_gate_blocked", "proof_view_not_ready", "proof_gate_view_mismatch"],
      acceptedDecision: "accept",
      blockedDecision: "block",
      summaryDigest: [
        "ready",
        PLATFORM_STORAGE_KERNEL_READ_SURFACE_CONTRACT_VERSION,
        "platform_storage_kernel_read_surface",
        "#shared/platform-storage-kernel",
        "read_surface_only",
        "hidden",
        "proofGate|proofView|surfaceId|readerId|generatedAt",
        "headProofReceiptId|proofReceiptIds|acceptedProofReceiptIds|blockedProofReceiptIds|surfaceDigest|contractDigest",
        "readSurfaceRefId|readSurfaceRefDigest",
        "proof_gate_blocked|proof_view_not_ready|proof_gate_view_mismatch",
        "accept",
        "block"
      ].join("||")
    });
  });

  it("builds compact product response read-surface contracts inside StorageKernel", () => {
    assert.deepEqual(platformStorageKernelReadSurfaceContract({
      surfaceId: "global-search.results",
      readerId: "platform-core-runtime.search",
      generatedAt: "2026-06-23T00:00:00.000Z"
    }), {
      kind: "platform_storage_kernel_read_surface_contract",
      status: "ready",
      surfaceId: "global-search.results",
      readerId: "platform-core-runtime.search",
      generatedAt: "2026-06-23T00:00:00.000Z",
      contractVersion: PLATFORM_STORAGE_KERNEL_READ_SURFACE_CONTRACT_VERSION,
      publicImport: "#shared/platform-storage-kernel",
      productSurfacePolicy: "read_surface_only",
      proofChainInternalsExposed: false,
      requiredInputFields: ["proofGate", "proofView", "surfaceId", "readerId", "generatedAt"],
      trustedOutputFields: [
        "headProofReceiptId",
        "proofReceiptIds",
        "acceptedProofReceiptIds",
        "blockedProofReceiptIds",
        "surfaceDigest",
        "contractDigest"
      ],
      refOutputFields: ["readSurfaceRefId", "readSurfaceRefDigest"],
      contractDigest: [
        "ready",
        "global-search.results",
        "platform-core-runtime.search",
        "2026-06-23T00:00:00.000Z",
        PLATFORM_STORAGE_KERNEL_READ_SURFACE_CONTRACT_VERSION,
        "#shared/platform-storage-kernel",
        "read_surface_only",
        "hidden",
        "proofGate|proofView|surfaceId|readerId|generatedAt",
        "headProofReceiptId|proofReceiptIds|acceptedProofReceiptIds|blockedProofReceiptIds|surfaceDigest|contractDigest",
        "readSurfaceRefId|readSurfaceRefDigest"
      ].join("||")
    });
  });
});
