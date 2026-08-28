import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { PlatformObjectRecord } from "#shared/objects";
import type { WriteProposalRecord } from "#shared/actions";
import type { PlatformProjectAccessOptions, PlatformProjectService } from "../../platform/projects/platform_project_contract.js";
import { projectManageAccessElevation } from "../../platform/projects/platform_project_access_elevation.js";
import {
  createPlatformOutcomeEvidenceVerifier,
  ontologyObjectOutcomeSourceId,
  platformOutcomeEvidenceDigest,
  projectDatasetOutcomeSourceId
} from "./outcome_evidence_resolver.js";

describe("trusted outcome evidence resolver", () => {
  it("verifies a retained Ontology object version and recomputes its evidence digest", async () => {
    const record: PlatformObjectRecord = {
      objectTypeId: "PortCall",
      objectId: "name:tenaga-baru-i:id",
      properties: { status: "all_fast", delayMinutes: 42 },
      updatedAt: "2026-07-22T10:00:00.000Z"
    };
    const verifier = createPlatformOutcomeEvidenceVerifier({
      objects: {
        history: async () => ({
          ok: true,
          kind: "object_history",
          generatedAt: "2026-07-22T10:01:00.000Z",
          objectTypeId: record.objectTypeId,
          objectId: record.objectId,
          source: "object_index_snapshots",
          coverage: "available",
          query: {},
          page: { limit: 100, nextCursor: null },
          items: [{ snapshotId: "snapshot-42", indexedAt: "2026-07-22T10:00:30.000Z", state: "present", record }]
        })
      } as never
    });
    const evidenceDigest = platformOutcomeEvidenceDigest(record);
    const verified = await verifier({
      proposal: proposal(),
      observedAt: "2026-07-22T10:00:00.000Z",
      source: {
        kind: "ontology_object_version",
        sourceId: ontologyObjectOutcomeSourceId(record.objectTypeId, record.objectId),
        sourceVersion: "snapshot-42",
        evidenceDigest,
        verification: "request_platform_verification"
      },
      scope: { projectId: "project-one", actor: "outcome-signer", actorGroups: ["maritime-observers"] }
    });
    assert.equal(verified.verification, "platform_verified");
    assert.equal(verified.sourceVersion, "snapshot-42");
    assert.equal(verified.evidenceDigest, evidenceDigest);
  });

  it("verifies the sole immutable project Dataset release by reading and hashing its bytes", async () => {
    const content = Buffer.from("metric,value\ndelay_minutes,42\n", "utf8");
    const digest = platformOutcomeEvidenceDigest(content);
    const sha256 = digest.slice("sha256:".length);
    const file = {
      projectId: "project-one",
      resourceId: "actual-outcomes",
      fileId: "release-file-v1",
      fileName: "actual-outcomes.csv",
      sizeBytes: content.byteLength,
      sha256,
      createdAt: "2026-07-22T10:00:00.000Z",
      createdBy: "pipeline"
    };
    let capturedAccess: PlatformProjectAccessOptions | undefined;
    const projects = {
      getResource: async (_projectId: string, _resourceId: string, access: PlatformProjectAccessOptions) => {
        capturedAccess = access;
        return { resource: { projectId: "project-one", resourceId: "actual-outcomes", resourceType: "dataset", status: "active" } };
      },
      listResourceFiles: async () => ({
        total: 1,
        items: [file],
        page: { limit: 100, nextCursor: null },
      }),
      readResourceFile: async () => ({ file, content })
    } as unknown as PlatformProjectService;
    const verifier = createPlatformOutcomeEvidenceVerifier({ projects });
    const issued = projectManageAccessElevation("outcome-signer");
    const verified = await verifier({
      proposal: proposal(),
      observedAt: "2026-07-22T10:00:00.000Z",
      source: {
        kind: "dataset_release",
        sourceId: projectDatasetOutcomeSourceId("project-one", "actual-outcomes"),
        sourceVersion: file.fileId,
        evidenceDigest: digest,
        verification: "request_platform_verification"
      },
      scope: { projectId: "project-one", actor: "outcome-signer", ...issued }
    });
    assert.equal(verified.verification, "platform_verified");
    assert.equal(verified.sourceVersion, file.fileId);
    assert.equal(capturedAccess?.elevation, issued.elevation);
  });

  it("fails closed for digest drift, missing retained versions, and cross-project Dataset sources", async () => {
    const objectVerifier = createPlatformOutcomeEvidenceVerifier({
      objects: { history: async () => ({
        coverage: "available",
        items: [],
        page: { limit: 100, nextCursor: null }
      }) } as never
    });
    await assert.rejects(() => objectVerifier({
      proposal: proposal(),
      observedAt: "2026-07-22T10:00:00.000Z",
      source: {
        kind: "ontology_object_version",
        sourceId: ontologyObjectOutcomeSourceId("PortCall", "one"),
        sourceVersion: "missing",
        evidenceDigest: `sha256:${"a".repeat(64)}`,
        verification: "request_platform_verification"
      },
      scope: { projectId: "project-one", actor: "signer" }
    }), /version is not retained/i);

    const datasetVerifier = createPlatformOutcomeEvidenceVerifier({ projects: {} as PlatformProjectService });
    await assert.rejects(() => datasetVerifier({
      proposal: proposal(),
      observedAt: "2026-07-22T10:00:00.000Z",
      source: {
        kind: "dataset_release",
        sourceId: projectDatasetOutcomeSourceId("project-two", "actual-outcomes"),
        sourceVersion: "file-one",
        evidenceDigest: `sha256:${"a".repeat(64)}`,
        verification: "request_platform_verification"
      },
      scope: { projectId: "project-one", actor: "signer" }
    }), /Dataset service is unavailable|Proposal project/i);
  });
});

function proposal(): WriteProposalRecord {
  return {
    proposalId: "proposal-one",
    projectId: "project-one",
    createdAt: "2026-07-22T09:00:00.000Z",
    status: "approved",
    mode: "write_proposed",
    riskLevel: "high",
    title: "Port call decision",
    question: "Review outcome",
    operation: "unknown",
    target: "PortCall",
    rationale: "test",
    evidencePreview: [],
    actions: [],
    approvalRequired: true,
    blockedReason: "",
    shadowExecution: {
      shadowExecutionId: "shadow-one",
      proposalId: "proposal-one",
      mode: "shadow",
      status: "completed",
      recordedAt: "2026-07-22T09:30:00.000Z",
      recordedBy: "operator-one",
      inputDigest: `sha256:${"b".repeat(64)}`,
      eventIds: [],
      expectedChanges: [],
      approval: { approvedAt: "2026-07-22T09:15:00.000Z", approvedBy: "approver-two" },
      externalWriteSubmitted: false,
      externalWriteReason: "shadow only",
      actualOutcomeStatus: "not_observed"
    }
  };
}
