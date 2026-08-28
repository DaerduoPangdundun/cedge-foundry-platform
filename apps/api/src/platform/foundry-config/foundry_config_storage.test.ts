import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createMemoryPlatformPersistence } from "../../core/persistence/platform_persistence_memory.test_support.js";
import type { PlatformPersistenceService } from "../../core/persistence/platform_persistence_service.js";
import { appendFoundryConfigAuditEvent } from "./foundry_config_audit.js";
import {
  foundryConfigOntologyOverlayApprovalOperation,
  listFoundryConfigOntologyOverlayApprovals,
  resolveFoundryConfigOntologyOverlayImportApproval
} from "./foundry_config_overlay_approvals.js";
import { writeFoundryConfigOntologyOverlayImportPlan } from "./foundry_config_overlay_import_writes.js";
import {
  getFoundryConfigDraftRecord,
  getFoundryConfigPublishedDraftRecord,
  listFoundryConfigDraftRecords,
  listPublishedFoundryConfigDrafts,
  listPublishedFoundryConfigOntologyDrafts,
  writeFoundryConfigDraftRecord,
  writeFoundryConfigPublishedDraftRecord
} from "./foundry_config_draft_store.js";
import {
  getFoundryConfigWorkspaceLatestPublished,
  setFoundryConfigWorkspaceLatestPublished
} from "./foundry_config_workspace.js";
import type {
  FoundryConfigDraftRecord,
  FoundryConfigOntologyOverlayApprovalRecord,
  FoundryConfigOntologyOverlayArtifactEvaluation
} from "./foundry_config_types.js";

const STORAGE = { namespace: "foundry-config-storage-test" };

describe("foundry config PostgreSQL storage", () => {
  it("requires PostgreSQL persistence for drafts, workspace, and audit", async () => {
    const draft = draftRecord();

    await assert.rejects(
      () => writeFoundryConfigDraftRecord("unused", draft, STORAGE),
      /PostgreSQL persistence is required for Foundry Config draft storage/
    );
    await assert.rejects(
      () => getFoundryConfigDraftRecord("unused", draft.draftId, STORAGE),
      /PostgreSQL persistence is required for Foundry Config draft storage/
    );
    await assert.rejects(
      () => listFoundryConfigDraftRecords("unused", {}, STORAGE),
      /PostgreSQL persistence is required for Foundry Config draft storage/
    );
    await assert.rejects(
      () => setFoundryConfigWorkspaceLatestPublished("unused", { draftId: draft.draftId }, STORAGE),
      /PostgreSQL persistence is required for Foundry Config workspace storage/
    );
    await assert.rejects(
      () => getFoundryConfigWorkspaceLatestPublished("unused", STORAGE),
      /PostgreSQL persistence is required for Foundry Config workspace storage/
    );
    await assert.rejects(
      () => appendFoundryConfigAuditEvent("unused", { event: "draft.created", draftId: draft.draftId }, STORAGE),
      /PostgreSQL persistence is required for Foundry Config audit storage/
    );
    await assert.rejects(
      () => listFoundryConfigOntologyOverlayApprovals("unused", {}, STORAGE),
      /PostgreSQL persistence is required for Foundry Config overlay approvals/
    );
    await assert.rejects(
      () => writeFoundryConfigOntologyOverlayImportPlan({
        appRoot: "unused",
        importedAt: "2026-06-06T00:00:00.000Z",
        importedBy: "admin",
        items: [],
        lifecycleEvent: { event: "ontology_overlays.import_skipped" },
        storage: STORAGE
      }),
      /PostgreSQL persistence is required for Foundry Config ontology overlay import writes/
    );
  });

  it("stores drafts, published ontology drafts, workspace value, and audit through persistence", async () => {
    const persistence = createMemoryPlatformPersistence();
    const draft = draftRecord();
    const published = {
      ...draft,
      status: "published" as const,
      publishedAt: "2026-06-06T00:00:00.000Z",
      publishedBy: "admin",
      publishedVersion: "v1"
    };

    await writeFoundryConfigDraftRecord("unused", draft, STORAGE, persistence);
    await writeFoundryConfigPublishedDraftRecord("unused", published, "draft-one-v1", published.updatedAt, STORAGE, persistence);
    await setFoundryConfigWorkspaceLatestPublished("unused", { draftId: draft.draftId, version: "v1" }, STORAGE, persistence);
    await appendFoundryConfigAuditEvent("unused", { event: "draft.published", draftId: draft.draftId }, STORAGE, persistence);

    const fetchedDraft = await getFoundryConfigDraftRecord("unused", draft.draftId, STORAGE, persistence);
    assert.equal(fetchedDraft.title, "Asset object");

    const listedDrafts = await listFoundryConfigDraftRecords("unused", { projectId: "project-one" }, STORAGE, persistence);
    assert.equal(listedDrafts.length, 1);
    assert.equal(listedDrafts[0]?.draftId, draft.draftId);

    const fetchedPublished = await getFoundryConfigPublishedDraftRecord("unused", "draft-one-v1", STORAGE, persistence);
    assert.equal(fetchedPublished?.status, "published");

    const ontologyDrafts = await listPublishedFoundryConfigOntologyDrafts("unused", STORAGE, persistence);
    assert.equal(ontologyDrafts.length, 1);
    assert.equal(ontologyDrafts[0]?.publishedVersion, "v1");

    const workspace = await getFoundryConfigWorkspaceLatestPublished("unused", STORAGE, persistence);
    assert.deepEqual(workspace, { draftId: draft.draftId, version: "v1" });

    const summary = await persistence.summary();
    assert.equal(summary.totals.records, 2);
    assert.equal(summary.totals.values, 1);
    assert.equal(summary.totals.events, 1);

    const transactions = await persistence.listTransactions?.({
      namespace: STORAGE.namespace,
      area: "foundry-config",
      stream: "foundry-config"
    });
    assert.equal(transactions?.length, 4);
    assert.deepEqual(
      transactions?.map((transaction) => transaction.transactionType),
      ["APPEND", "SNAPSHOT", "UPDATE", "APPEND"]
    );
    assert.deepEqual(
      transactions?.map((transaction) => transaction.subjectId),
      [draft.draftId, draft.draftId, "workspace", draft.draftId]
    );
  });

  it("treats untagged historical drafts as main-branch drafts", async () => {
    const persistence = createMemoryPlatformPersistence();
    await writeFoundryConfigDraftRecord("unused", draftRecord({ draftId: "legacy-main" }), STORAGE, persistence);
    await writeFoundryConfigDraftRecord(
      "unused",
      draftRecord({ draftId: "feature-draft", branchId: "ontology-branch-feature" }),
      STORAGE,
      persistence
    );

    const mainDrafts = await listFoundryConfigDraftRecords("unused", {
      projectId: "project-one",
      branchId: "main"
    }, STORAGE, persistence);
    const featureDrafts = await listFoundryConfigDraftRecords("unused", {
      projectId: "project-one",
      branchId: "ontology-branch-feature"
    }, STORAGE, persistence);

    assert.deepEqual(mainDrafts.map((draft) => draft.draftId), ["legacy-main"]);
    assert.deepEqual(featureDrafts.map((draft) => draft.draftId), ["feature-draft"]);
  });

  it("pages Foundry Config draft records through persistence cursors", async () => {
    const persistence = createMemoryPlatformPersistence();
    for (let index = 0; index < 102; index += 1) {
      await writeFoundryConfigDraftRecord("unused", draftRecord({
        draftId: `draft-page-${String(index).padStart(3, "0")}`,
        title: `Draft page ${index}`,
        updatedAt: new Date(Date.UTC(2026, 5, 6, 0, 0, index)).toISOString()
      }), STORAGE, persistence);
    }
    const cursorCalls: Array<string | undefined> = [];
    const originalFoundryConfig = persistence.foundryConfig;
    if (!originalFoundryConfig) throw new Error("expected Foundry Config persistence");
    const instrumentedPersistence = {
      ...persistence,
      foundryConfig: {
        ...originalFoundryConfig,
        listDrafts: async (...args: Parameters<typeof originalFoundryConfig.listDrafts>) => {
          const [, options] = args;
          cursorCalls.push(options?.cursor);
          return originalFoundryConfig.listDrafts(...args);
        }
      }
    } as PlatformPersistenceService;

    const drafts = await listFoundryConfigDraftRecords("unused", { limit: 101 }, STORAGE, instrumentedPersistence);

    assert.equal(drafts.length, 101);
    assert.equal(cursorCalls.length, 2);
    assert.equal(cursorCalls[0], undefined);
    assert.equal(typeof cursorCalls[1], "string");

  });

  it("pages published Foundry Config drafts through persistence cursors", async () => {
    const persistence = createMemoryPlatformPersistence();
    for (let index = 0; index < 501; index += 1) {
      const draft = draftRecord({
        draftId: `published-page-${String(index).padStart(3, "0")}`,
        title: `Published page ${index}`,
        status: "published",
        updatedAt: new Date(Date.UTC(2026, 5, 6, 0, 0, index)).toISOString(),
        publishedAt: new Date(Date.UTC(2026, 5, 6, 0, 0, index)).toISOString(),
        publishedBy: "admin",
        publishedVersion: "v1"
      });
      await writeFoundryConfigPublishedDraftRecord("unused", draft, `${draft.draftId}-v1`, draft.updatedAt, STORAGE, persistence);
    }
    const cursorCalls: Array<string | undefined> = [];
    const originalFoundryConfig = persistence.foundryConfig;
    if (!originalFoundryConfig) throw new Error("expected Foundry Config persistence");
    const instrumentedPersistence = {
      ...persistence,
      foundryConfig: {
        ...originalFoundryConfig,
        listPublishedDrafts: async (...args: Parameters<NonNullable<typeof originalFoundryConfig.listPublishedDrafts>>) => {
          const [, options] = args;
          cursorCalls.push(options?.cursor);
          return originalFoundryConfig.listPublishedDrafts!(...args);
        }
      }
    } as PlatformPersistenceService;

    const drafts = await listPublishedFoundryConfigDrafts("unused", { kind: "ontology_object_type" }, STORAGE, instrumentedPersistence);

    assert.equal(drafts.length, 501);
    assert.equal(cursorCalls.length, 2);
    assert.equal(cursorCalls[0], undefined);
    assert.equal(typeof cursorCalls[1], "string");

    cursorCalls.length = 0;
    const limited = await listPublishedFoundryConfigDrafts(
      "unused",
      { kind: "ontology_object_type", limit: 7 },
      STORAGE,
      instrumentedPersistence
    );
    assert.equal(limited.length, 7);
    assert.equal(cursorCalls.length, 1);
  });

  it("fails closed when the published draft cursor does not advance", async () => {
    const persistence = createMemoryPlatformPersistence();
    const foundryConfig = persistence.foundryConfig;
    assert.ok(foundryConfig);
    const repeatedPage = Array.from({ length: 500 }, (_, index) => draftRecord({
      draftId: `published-stalled-${String(index).padStart(3, "0")}`,
      status: "published",
      updatedAt: "2026-07-22T00:00:00.000Z",
      publishedAt: "2026-07-22T00:00:00.000Z",
      publishedBy: "admin",
      publishedVersion: "v1"
    }));
    foundryConfig.listPublishedDrafts = async () => repeatedPage;

    await assert.rejects(
      listPublishedFoundryConfigDrafts("unused", {}, STORAGE, persistence),
      /published draft pagination cursor did not advance/
    );
  });

  it("resolves matching ontology overlay approvals beyond the first persistence page", async () => {
    const persistence = createMemoryPlatformPersistence();
    const artifact = overlayArtifact("artifact-target", "digest-target");
    await persistence.writeBatch(Array.from({ length: 120 }, (_value, index) => {
      const updatedAt = new Date(Date.UTC(2026, 5, 6, 0, 0, 120 - index)).toISOString();
      const isTarget = index === 119;
      return foundryConfigOntologyOverlayApprovalOperation(overlayApprovalRecord({
        approvalId: `approval-page-${String(index).padStart(3, "0")}`,
        artifact: isTarget ? artifact : overlayArtifact(`artifact-${index}`, `digest-${index}`),
        createdAt: updatedAt,
        updatedAt,
        approvedAt: updatedAt
      }), STORAGE);
    }));
    const pageCalls: Array<string | undefined> = [];
    const originalFoundryConfig = persistence.foundryConfig;
    if (!originalFoundryConfig) throw new Error("expected Foundry Config persistence");
    const instrumentedPersistence = {
      ...persistence,
      foundryConfig: {
        ...originalFoundryConfig,
        listOverlayApprovalsPage: async (...args: Parameters<typeof originalFoundryConfig.listOverlayApprovalsPage>) => {
          const [, options] = args;
          pageCalls.push(options?.cursor?.approvalId);
          return originalFoundryConfig.listOverlayApprovalsPage(...args);
        }
      }
    } as PlatformPersistenceService;

    const resolved = await resolveFoundryConfigOntologyOverlayImportApproval(
      "unused",
      { requireApproval: true },
      artifact,
      STORAGE,
      instrumentedPersistence,
      "importer-1"
    );

    assert.equal(resolved.errors.length, 0);
    assert.equal(resolved.approval?.approvalId, "approval-page-119");
    assert.equal(pageCalls.length, 2);
    assert.equal(pageCalls[0], undefined);
    assert.equal(pageCalls[1], "approval-page-099");
  });

  it("fails closed when ontology overlay approval pagination stalls", async () => {
    const persistence = createMemoryPlatformPersistence();
    const foundryConfig = persistence.foundryConfig;
    assert.ok(foundryConfig);
    const stalledCursor = {
      updatedAt: "2026-07-22T00:00:00.000Z",
      approvalId: "approval-stalled"
    };
    foundryConfig.listOverlayApprovalsPage = async () => ({
      approvals: [],
      nextCursor: stalledCursor
    });

    await assert.rejects(
      resolveFoundryConfigOntologyOverlayImportApproval(
        "unused",
        { requireApproval: true },
        overlayArtifact("artifact-stalled", "digest-stalled"),
        STORAGE,
        persistence,
        "importer-1"
      ),
      /overlay approval pagination cursor did not advance/
    );
  });
});

function draftRecord(overrides: Partial<FoundryConfigDraftRecord> = {}): FoundryConfigDraftRecord {
  return {
    draftId: "draft-one",
    kind: "ontology_object_type",
    title: "Asset object",
    status: "draft",
    payload: {
      id: "Asset",
      label: "Asset"
    },
    projectId: "project-one",
    resourceId: "resource-one",
    resourceType: "ontology-object-type",
    createdAt: "2026-06-06T00:00:00.000Z",
    createdBy: "admin",
    updatedAt: "2026-06-06T00:00:00.000Z",
    revision: 1,
    validation: {
      ok: true,
      checkedAt: "2026-06-06T00:00:00.000Z",
      errors: [],
      warnings: []
    },
    notes: [],
    ...overrides
  };
}

function overlayArtifact(
  artifactId = "artifact-1",
  digest = "digest-1"
): FoundryConfigOntologyOverlayArtifactEvaluation {
  return {
    artifactId,
    digestAlgorithm: "sha256",
    digest,
    digestVerified: true,
    signaturePolicy: "required",
    signatureConfigured: true,
    signatureProvided: true,
    signatureVerified: true
  };
}

function overlayApprovalRecord(
  overrides: Partial<FoundryConfigOntologyOverlayApprovalRecord> = {}
): FoundryConfigOntologyOverlayApprovalRecord {
  return {
    approvalId: "approval-1",
    kind: "foundry_config_ontology_overlay_approval",
    status: "approved",
    createdAt: "2026-06-06T00:00:00.000Z",
    updatedAt: "2026-06-06T00:00:00.000Z",
    approvedAt: "2026-06-06T00:00:00.000Z",
    approvedBy: "approver-1",
    notes: [],
    artifact: overlayArtifact(),
    preview: {
      generatedAt: "2026-06-06T00:00:00.000Z",
      overlays: 1,
      promoted: {
        objectTypeIds: ["Asset"],
        linkIds: [],
        dataSourceIds: [],
        sourceMappingIds: [],
        queryPatternIds: [],
        sharedPropertyIds: [],
        groupIds: [],
        interfaceIds: [],
        valueTypeIds: [],
        ontologyCodeRepositoryIds: []
      },
      diff: {
        added: 1,
        updated: 0,
        deleted: 0,
        unchanged: 0,
        total: 1
      },
      warnings: []
    },
    ...overrides
  };
}
