import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  platformStorageKernelReadSurface,
  platformStorageKernelReadSurfaceContract,
  platformStorageKernelReadSurfaceRefDriftAudit,
  platformStorageKernelReadSurfaceRefFromSurface,
  platformStorageKernelReadSurfaceRefUpdateManifest
} from "../platform_storage_kernel.js";
import { storageReadSurfaceScenario } from "./read_surface_fixtures.js";

describe("platform storage kernel read surface refs", () => {
  it("keeps product-facing read-surface pointers stable and gated", () => {
    const { proofView, acceptedGate, acceptedSurface, gateBlockedSurface } = storageReadSurfaceScenario();
    const acceptedContractDigest = readSurfaceContractDigest(acceptedSurface);
    const acceptedSurfaceRef = platformStorageKernelReadSurfaceRefFromSurface({
      surface: acceptedSurface,
      contractDigest: acceptedContractDigest,
      refName: "global-search.results.head"
    });
    const successorSurface = platformStorageKernelReadSurface({
      proofGate: acceptedGate,
      proofView,
      surfaceId: "global-search.results",
      readerId: "reader:demo",
      generatedAt: "2026-06-23T11:03:00.000Z",
      requestId: "read-surface-2"
    });
    const successorSurfaceRef = platformStorageKernelReadSurfaceRefFromSurface({
      surface: successorSurface,
      contractDigest: readSurfaceContractDigest(successorSurface),
      refName: "global-search.results.head",
      refId: acceptedSurfaceRef.id
    });
    const driftedSurfaceRef = platformStorageKernelReadSurfaceRefFromSurface({
      surface: {
        ...acceptedSurface,
        surfaceDigest: "drifted-read-surface-digest"
      },
      contractDigest: acceptedContractDigest,
      refName: "global-search.results.head",
      refId: acceptedSurfaceRef.id
    });
    const contractDriftedSurfaceRef = platformStorageKernelReadSurfaceRefFromSurface({
      surface: acceptedSurface,
      contractDigest: "drifted-read-surface-contract-digest",
      refName: "global-search.results.head",
      refId: acceptedSurfaceRef.id
    });
    const blockedSurfaceRef = platformStorageKernelReadSurfaceRefFromSurface({
      surface: gateBlockedSurface,
      contractDigest: readSurfaceContractDigest(gateBlockedSurface),
      refName: "global-search.results.head",
      refId: acceptedSurfaceRef.id
    });
    const acceptedUpdateManifest = platformStorageKernelReadSurfaceRefUpdateManifest({
      expectedRef: acceptedSurfaceRef,
      currentRef: acceptedSurfaceRef,
      candidateRef: successorSurfaceRef,
      requestedAt: "2026-06-23T11:04:00.000Z"
    });
    const driftBlockedUpdateManifest = platformStorageKernelReadSurfaceRefUpdateManifest({
      expectedRef: acceptedSurfaceRef,
      currentRef: driftedSurfaceRef,
      candidateRef: successorSurfaceRef,
      requestedAt: "2026-06-23T11:05:00.000Z"
    });
    const candidateBlockedUpdateManifest = platformStorageKernelReadSurfaceRefUpdateManifest({
      expectedRef: acceptedSurfaceRef,
      currentRef: acceptedSurfaceRef,
      candidateRef: blockedSurfaceRef,
      requestedAt: "2026-06-23T11:06:00.000Z"
    });

    assert.equal(acceptedSurfaceRef.kind, "platform_storage_kernel_read_surface_ref");
    assert.equal(acceptedSurfaceRef.status, "ready");
    assert.equal(acceptedSurfaceRef.decision, "accept");
    assert.equal(acceptedSurfaceRef.trusted, true);
    assert.equal(acceptedSurfaceRef.targetReadSurfaceId, acceptedSurface.id);
    assert.equal(acceptedSurfaceRef.headProofReceiptId, proofView.headReceiptId);
    assert.equal(acceptedSurfaceRef.contractDigest, acceptedContractDigest);
    assert.equal(acceptedSurfaceRef.proofReceiptCount, 2);
    assert.equal(acceptedSurfaceRef.acceptedProofReceiptCount, 1);
    assert.equal(acceptedSurfaceRef.blockedProofReceiptCount, 1);
    assert.ok(acceptedSurfaceRef.id.length < 260);
    assert.deepEqual(platformStorageKernelReadSurfaceRefDriftAudit({
      actualRef: acceptedSurfaceRef
    }), {
      status: "ready",
      expectedRefDigest: acceptedSurfaceRef.digest,
      actualRefDigest: acceptedSurfaceRef.digest,
      issueCount: 0,
      changedRefCount: 0,
      issues: []
    });
    assert.deepEqual(platformStorageKernelReadSurfaceRefDriftAudit({
      expectedRef: acceptedSurfaceRef,
      actualRef: driftedSurfaceRef
    }), {
      status: "partial",
      refId: acceptedSurfaceRef.id,
      refDigest: acceptedSurfaceRef.digest,
      expectedRefDigest: acceptedSurfaceRef.digest,
      actualRefDigest: driftedSurfaceRef.digest,
      issueCount: 1,
      changedRefCount: 1,
      issues: [{
        issueType: "changed_ref",
        expectedDigest: acceptedSurfaceRef.digest,
        actualDigest: driftedSurfaceRef.digest,
        expectedSurfaceDigest: acceptedSurface.surfaceDigest,
        actualSurfaceDigest: "drifted-read-surface-digest",
        expectedContractDigest: acceptedContractDigest,
        actualContractDigest: acceptedContractDigest,
        expectedHeadProofReceiptId: proofView.headReceiptId,
        actualHeadProofReceiptId: proofView.headReceiptId
      }]
    });
    assert.deepEqual(platformStorageKernelReadSurfaceRefDriftAudit({
      expectedRef: acceptedSurfaceRef,
      actualRef: contractDriftedSurfaceRef
    }), {
      status: "partial",
      refId: acceptedSurfaceRef.id,
      refDigest: acceptedSurfaceRef.digest,
      expectedRefDigest: acceptedSurfaceRef.digest,
      actualRefDigest: contractDriftedSurfaceRef.digest,
      issueCount: 1,
      changedRefCount: 1,
      issues: [{
        issueType: "changed_ref",
        expectedDigest: acceptedSurfaceRef.digest,
        actualDigest: contractDriftedSurfaceRef.digest,
        expectedSurfaceDigest: acceptedSurface.surfaceDigest,
        actualSurfaceDigest: acceptedSurface.surfaceDigest,
        expectedContractDigest: acceptedContractDigest,
        actualContractDigest: "drifted-read-surface-contract-digest",
        expectedHeadProofReceiptId: proofView.headReceiptId,
        actualHeadProofReceiptId: proofView.headReceiptId
      }]
    });
    assert.equal(acceptedUpdateManifest.status, "ready");
    assert.equal(acceptedUpdateManifest.decision, "accept");
    assert.equal(acceptedUpdateManifest.refId, acceptedSurfaceRef.id);
    assert.equal(acceptedUpdateManifest.expectedRefDigest, acceptedSurfaceRef.digest);
    assert.equal(acceptedUpdateManifest.currentRefDigest, acceptedSurfaceRef.digest);
    assert.equal(acceptedUpdateManifest.candidateRefDigest, successorSurfaceRef.digest);
    assert.equal(acceptedUpdateManifest.currentTargetReadSurfaceId, acceptedSurface.id);
    assert.equal(acceptedUpdateManifest.candidateTargetReadSurfaceId, successorSurface.id);
    assert.equal(acceptedUpdateManifest.currentContractDigest, acceptedContractDigest);
    assert.equal(acceptedUpdateManifest.candidateContractDigest, successorSurfaceRef.contractDigest);
    assert.equal(acceptedUpdateManifest.blockerCount, 0);
    assert.deepEqual(acceptedUpdateManifest.blockers, []);
    assert.ok(acceptedUpdateManifest.updateDigest.includes("accept"));
    assert.equal(driftBlockedUpdateManifest.status, "partial");
    assert.equal(driftBlockedUpdateManifest.decision, "block");
    assert.deepEqual(driftBlockedUpdateManifest.blockers, [{
      blockerType: "ref_drift",
      issueCount: 1
    }]);
    assert.equal(candidateBlockedUpdateManifest.status, "partial");
    assert.equal(candidateBlockedUpdateManifest.decision, "block");
    assert.deepEqual(candidateBlockedUpdateManifest.blockers, [{
      blockerType: "candidate_not_ready",
      issueCount: 1
    }]);
  });
});

function readSurfaceContractDigest(surface: ReturnType<typeof platformStorageKernelReadSurface>) {
  return platformStorageKernelReadSurfaceContract({
    surfaceId: surface.surfaceId,
    readerId: surface.readerId,
    generatedAt: surface.generatedAt
  }).contractDigest;
}
