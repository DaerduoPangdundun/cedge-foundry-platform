import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { WriteProposalRecord } from "#shared/actions";
import type { PlatformObjectService } from "../../core/runtime/platform_runtime_object_services.js";
import type { PlatformProjectAccessOptions, PlatformProjectService } from "../../platform/projects/platform_project_contract.js";
import { projectManageAccessElevation } from "../../platform/projects/platform_project_access_elevation.js";
import { listPlatformOutcomeEvidenceSources } from "./outcome_evidence_catalog.js";
import { platformOutcomeEvidenceDigest } from "./outcome_evidence_resolver.js";

describe("governed outcome evidence source catalog", () => {
  it("resolves a Proposal-bound object to its latest retained project-scoped version", async () => {
    const accesses: Array<{ projectId?: string; actor?: string }> = [];
    const record = {
      objectTypeId: "PortCall",
      objectId: "tenaga-baru-i",
      displayName: "TENAGA BARU I port call",
      properties: { status: "all_fast", delayMinutes: 42 }
    };
    const objects = {
      history: async (...args: Parameters<NonNullable<PlatformObjectService["history"]>>) => {
        const access = args[3];
        accesses.push({ projectId: access?.projectId, actor: access?.principal?.id });
        return {
          ok: true,
          kind: "object_history",
          generatedAt: "2026-07-22T10:01:00.000Z",
          objectTypeId: record.objectTypeId,
          objectId: record.objectId,
          source: "object_index_snapshots",
          coverage: "available",
          query: {},
          page: { limit: 100, nextCursor: null },
          items: [
            { snapshotId: "snapshot-41", indexedAt: "2026-07-22T09:00:00.000Z", state: "present", record: { ...record, properties: { status: "approaching" } } },
            { snapshotId: "snapshot-42", indexedAt: "2026-07-22T10:00:00.000Z", state: "present", record }
          ]
        } as const;
      }
    } as unknown as PlatformObjectService;

    const catalog = await listPlatformOutcomeEvidenceSources({ objects }, {
      proposal: proposal(),
      sourceKind: "ontology_object_version",
      scope: { projectId: "project-one", actor: "outcome-signer" }
    });

    assert.equal(catalog.total, 1);
    assert.equal(catalog.candidates[0]?.sourceId, "ontology-object:PortCall:tenaga-baru-i");
    assert.equal(catalog.candidates[0]?.sourceVersion, "snapshot-42");
    assert.equal(catalog.candidates[0]?.evidenceDigest, platformOutcomeEvidenceDigest(record));
    assert.deepEqual(accesses, [{ projectId: "project-one", actor: "outcome-signer" }]);
  });

  it("lists only active single-file Dataset releases from the Proposal project", async () => {
    const listedProjects: string[] = [];
    let capturedAccess: PlatformProjectAccessOptions | undefined;
    const file = {
      projectId: "project-one",
      resourceId: "actual-outcomes",
      fileId: "file-v1",
      fileName: "actual-outcomes.csv",
      sizeBytes: 42,
      sha256: "a".repeat(64),
      createdAt: "2026-07-22T10:00:00.000Z",
      createdBy: "pipeline"
    };
    const projects = {
      listResources: async (projectId: string, access: PlatformProjectAccessOptions) => {
        listedProjects.push(projectId);
        capturedAccess = access;
        return {
          items: [
            { projectId, resourceId: "actual-outcomes", name: "Actual outcomes", resourceType: "dataset", status: "active" },
            { projectId, resourceId: "not-a-dataset", name: "Workshop", resourceType: "workshop", status: "active" }
          ],
          page: { limit: 100, nextCursor: null }
        };
      },
      listResourceFiles: async () => ({
        total: 1, items: [file], page: { limit: 100, nextCursor: null }
      })
    } as unknown as PlatformProjectService;

    const issued = projectManageAccessElevation("outcome-signer");

    const catalog = await listPlatformOutcomeEvidenceSources({ projects }, {
      proposal: proposal(),
      sourceKind: "dataset_release",
      query: "actual",
      scope: { projectId: "project-one", actor: "outcome-signer", ...issued }
    });

    assert.deepEqual(listedProjects, ["project-one"]);
    assert.equal(catalog.total, 1);
    assert.equal(catalog.candidates[0]?.sourceId, "project-dataset:project-one:actual-outcomes");
    assert.equal(catalog.candidates[0]?.sourceVersion, "file-v1");
    assert.equal(catalog.candidates[0]?.evidenceDigest, `sha256:${"a".repeat(64)}`);
    assert.equal(capturedAccess?.elevation, issued.elevation);
  });

  it("fails closed when discovery scope does not match the Proposal project", async () => {
    await assert.rejects(() => listPlatformOutcomeEvidenceSources({ projects: {} as PlatformProjectService }, {
      proposal: proposal(),
      sourceKind: "dataset_release",
      scope: { projectId: "project-two", actor: "outcome-signer" }
    }), /Proposal project scope/i);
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
    target: "TENAGA BARU I",
    executionTarget: {
      kind: "saved_object_set",
      savedObjectSetId: "tenaga-port-call",
      total: 1,
      objectIdPreview: ["tenaga-baru-i"],
      objectPreview: [{ objectTypeId: "PortCall", objectId: "tenaga-baru-i", displayName: "TENAGA BARU I port call" }]
    },
    rationale: "test",
    evidencePreview: [],
    actions: [],
    approvalRequired: true,
    blockedReason: ""
  };
}
