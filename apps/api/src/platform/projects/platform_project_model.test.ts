import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type {
  PlatformProjectResourceFileStorageKernelMetadata,
  PlatformProjectResourceFileStorageReadSurfaceSource,
  PlatformProjectResourceRecord
} from "./platform_project_contract.js";
import { PLATFORM_STORAGE_KERNEL_READ_SURFACE_CONTRACT_VERSION } from "#shared/platform-storage-kernel";
import { PlatformProjectError } from "./platform_project_errors.js";
import {
  applyResourceUpdate,
  applyProjectMemberUpdate,
  assertProjectResourcePermission,
  assertResourceFilesAvailable,
  boundedLimit,
  buildProjectRecord,
  buildResourceRecord,
  nextProjectUpdateTimestamp,
  normalizeProjectMembers,
  normalizeProjectOntologyResourceAccess,
  normalizeResourceStatus,
  normalizeStatus,
  projectListResponse,
  projectPrincipalOntologyCapabilities,
  projectPrincipalOntologyResourceCapabilities,
  PROJECT_ONTOLOGY_RESOURCE_ACCESS_MAX_GRANTS,
  resourceFileBranchListResponse,
  resourceFileBranchResponse,
  resourceFileCompactionProjectionPlan,
  resourceFileCompactionResponse,
  resourceFileListResponse,
  resourceFileTransactionListResponse,
  resourceTypeListResponse,
  withoutInlineResourceFiles,
  withoutResourceFileReferences
} from "./platform_project_model.js";

describe("platform project model", () => {
  it("advances optimistic update timestamps even within the same millisecond", () => {
    assert.equal(
      nextProjectUpdateTimestamp("2026-07-22T00:00:00.100Z", "2026-07-22T00:00:00.100Z"),
      "2026-07-22T00:00:00.101Z"
    );
    assert.equal(
      nextProjectUpdateTimestamp("2026-07-22T00:00:00.100Z", "2026-07-22T00:00:00.099Z"),
      "2026-07-22T00:00:00.101Z"
    );
  });

  it("normalizes project records and response hydration", () => {
    const project = buildProjectRecord({
      name: " Runtime Ops ",
      actor: " operator-1 ",
      tags: ["ops", "ops", ""],
      members: [{ principalId: "viewer-1", role: "unknown", displayName: " Viewer " }],
      metadata: { source: "test" }
    });

    assert.match(project.projectId, /^project-runtime-ops-[a-f0-9]{8}$/);
    assert.equal(project.name, "Runtime Ops");
    assert.equal(project.portfolio, "");
    assert.equal(project.createdBy, "operator-1");
    assert.deepEqual(project.tags, ["ops"]);
    assert.deepEqual(project.members.map((member) => [member.principalId, member.role]), [
      ["operator-1", "owner"],
      ["viewer-1", "viewer"]
    ]);
    assert.equal(project.metadata?.source, "test");

    const response = projectListResponse([{ ...project, role: "viewer", members: [] }]);
    assert.equal(response.total, 1);
    assert.equal(response.items[0]?.role, "viewer");
    assert.equal(response.items[0]?.members[0]?.role, "owner");
  });

  it("normalizes resource create and update requests", () => {
    const { resource, uploadedFiles } = buildResourceRecord("project-alpha", {
      name: " Spec Link ",
      kind: "link",
      resourceType: "web-link",
      sourceUrl: " https://example.test/spec ",
      status: "active",
      actor: " operator-1 ",
      tags: ["spec", "spec"],
      fileCount: 2.8
    });

    assert.match(resource.resourceId, /^project-alpha-web-link-[a-f0-9]{8}$/);
    assert.equal(resource.name, "Spec Link");
    assert.equal(resource.kind, "link");
    assert.equal(resource.status, "active");
    assert.equal(resource.sourceUrl, "https://example.test/spec");
    assert.equal(resource.fileCount, 2);
    assert.equal(resource.placement, "files");
    assert.deepEqual(resource.tags, ["spec"]);
    assert.deepEqual(uploadedFiles, []);

    const updated = applyResourceUpdate(resource, {
      name: " Updated ",
      kind: "repository",
      resourceType: "code-repository",
      status: "archived",
      section: null,
      fileCount: null,
      metadata: { updated: true },
      actor: "operator-2"
    });
    assert.equal(updated.name, "Updated");
    assert.equal(updated.kind, "repository");
    assert.equal(updated.resourceType, "code-repository");
    assert.equal(updated.status, "archived");
    assert.equal(updated.updatedBy, "operator-2");
    assert.equal(updated.section, undefined);
    assert.equal(updated.fileCount, undefined);
    assert.deepEqual(updated.metadata, { updated: true });
  });

  it("persists autosaved and governed reference placement without tag inference", () => {
    const autosaved = buildResourceRecord("project-alpha", {
      name: "Quick analysis",
      actor: "operator-1",
      placement: "autosaved"
    }).resource;
    assert.equal(autosaved.placement, "autosaved");
    assert.equal(autosaved.reference, undefined);

    const fileReference = buildResourceRecord("project-alpha", {
      name: "Upstream dataset",
      actor: "operator-1",
      placement: "reference",
      reference: {
        kind: "file",
        projectId: "project-source",
        resourceId: "dataset-source"
      }
    }).resource;
    assert.deepEqual(fileReference.reference, {
      kind: "file",
      projectId: "project-source",
      resourceId: "dataset-source"
    });

    const saved = applyResourceUpdate(autosaved, {
      actor: "operator-1",
      placement: "files"
    });
    assert.equal(saved.placement, "files");
    assert.equal(saved.reference, undefined);

    assert.throws(
      () => buildResourceRecord("project-alpha", {
        name: "Broken reference",
        actor: "operator-1",
        placement: "reference"
      }),
      (error) => error instanceof PlatformProjectError && error.status === 400
    );
    assert.throws(
      () => buildResourceRecord("project-alpha", {
        name: "Unsafe external reference",
        actor: "operator-1",
        placement: "reference",
        reference: { kind: "external", url: "javascript:alert(1)" }
      }),
      (error) => error instanceof PlatformProjectError && error.status === 400
    );
  });

  it("enforces resource permissions and archived file access", () => {
    const members = normalizeProjectMembers([{ principalId: "viewer", role: "viewer" }], "owner", "2026-05-26T00:00:00.000Z");
    const project = buildProjectRecord({ name: "Permissions", actor: "owner" });
    project.members = members;
    assert.doesNotThrow(() => assertProjectResourcePermission(project, "owner", "create"));
    assert.doesNotThrow(() => assertProjectResourcePermission(project, "owner", "read"));
    assert.doesNotThrow(() => assertProjectResourcePermission(project, "viewer", "read"));
    assert.throws(
      () => assertProjectResourcePermission(project, "viewer", "create"),
      (error) => error instanceof PlatformProjectError && error.status === 403
    );
    assert.throws(
      () => assertProjectResourcePermission(project, "outsider", "read"),
      (error) => error instanceof PlatformProjectError && error.status === 403
    );
    assert.throws(
      () => assertResourceFilesAvailable(resource({ status: "archived" })),
      (error) => error instanceof PlatformProjectError && error.status === 410
    );
    assert.deepEqual(withoutResourceFileReferences(resource({
      fileCount: 1,
      fileNames: ["a.txt"],
      files: []
    })), resource({}));
    assert.deepEqual(withoutInlineResourceFiles(resource({
      fileCount: 1,
      fileNames: ["a.txt"],
      files: [{
        projectId: "project-1",
        resourceId: "resource-1",
        fileId: "file-1",
        fileName: "a.txt",
        sizeBytes: 1,
        sha256: "sha",
        createdAt: "2026-05-26T00:00:00.000Z",
        createdBy: "owner"
      }]
    })), resource({
      fileCount: 1,
      fileNames: ["a.txt"]
    }));
  });

  it("stores project-scoped ontology capabilities and resolves direct and group grants", () => {
    const project = buildProjectRecord({ name: "Permissions", actor: "owner" });
    const updated = applyProjectMemberUpdate(project, "ontology-editors", {
      actor: "owner",
      role: "member",
      capabilities: ["ontology.edit", "ontology.publish", "unknown.permission"]
    });
    assert.deepEqual(
      updated.members.find((member) => member.principalId === "ontology-editors")?.capabilities,
      ["ontology.edit", "ontology.publish"]
    );
    assert.deepEqual(
      [...projectPrincipalOntologyCapabilities(updated, { actor: "user-one", groups: ["ontology-editors"] })],
      ["ontology.edit", "ontology.publish"]
    );
    assert.deepEqual(
      [...projectPrincipalOntologyCapabilities(updated, "unrelated-user")],
      []
    );
  });

  it("supports restricted Object Type capabilities for direct users and groups", () => {
    const project = buildProjectRecord({
      name: "Resource permissions",
      actor: "owner",
      ontologyResourceAccess: [{
        resourceKind: "object_type",
        resourceId: "SensitiveAsset",
        inheritance: "restricted",
        grants: [{
          principalId: "asset-readers",
          capabilities: ["view", "ontology.edit", "forged.permission"]
        }]
      }]
    });
    assert.deepEqual(project.ontologyResourceAccess, [{
      resourceKind: "object_type",
      resourceId: "SensitiveAsset",
      inheritance: "restricted",
      grants: [{ principalId: "asset-readers", capabilities: ["view", "ontology.edit"] }]
    }]);
    assert.deepEqual(
      [...projectPrincipalOntologyResourceCapabilities(project, {
        actor: "user-one",
        groups: ["asset-readers"]
      }, { resourceKind: "object_type", resourceId: "SensitiveAsset" })],
      ["view", "ontology.edit"]
    );
    assert.deepEqual(
      [...projectPrincipalOntologyResourceCapabilities(project, "unrelated-user", {
        resourceKind: "object_type",
        resourceId: "SensitiveAsset"
      })],
      []
    );
    assert.deepEqual(
      [...projectPrincipalOntologyResourceCapabilities(project, "unrelated-user", {
        resourceKind: "object_type",
        resourceId: "InheritedAsset"
      })],
      ["view"]
    );
    assert.deepEqual(normalizeProjectOntologyResourceAccess([{
      resourceKind: "object_type",
      resourceId: "InheritedAsset",
      inheritance: "project",
      grants: [{ principalId: "stale-reader", capabilities: ["view"] }]
    }])[0]?.grants, []);
    assert.throws(
      () => normalizeProjectOntologyResourceAccess([{
        resourceKind: "object_type",
        resourceId: "OverGrantedAsset",
        inheritance: "restricted",
        grants: Array.from({ length: PROJECT_ONTOLOGY_RESOURCE_ACCESS_MAX_GRANTS + 1 }, (_, index) => ({
          principalId: `principal-${index}`,
          capabilities: ["view"]
        }))
      }]),
      (error: unknown) => error instanceof PlatformProjectError
        && error.status === 400
        && error.message === "ontology resource access grant limit exceeded"
    );
  });

  it("normalizes status filters, limits, and resource type responses", () => {
    assert.equal(normalizeStatus("active"), "active");
    assert.equal(normalizeStatus("unknown"), undefined);
    assert.equal(normalizeResourceStatus("draft"), "draft");
    assert.equal(boundedLimit("2.8"), 2);
    assert.equal(boundedLimit(1000), 500);
    const response = resourceTypeListResponse([{
      id: "folder",
      category: "all",
      icon: "folder",
      titleKey: "title",
      descriptionKey: "description",
      createMode: "folder",
      actions: { create: true, rename: true, archive: true, delete: true }
    }]);
    assert.equal(response.total, 1);
    response.resourceTypes[0]!.actions.create = false;
    assert.equal(response.resourceTypes[0]!.actions.create, false);
  });

  it("summarizes resource file transactions as a dataset kernel read model", () => {
    const response = resourceFileTransactionListResponse({
      transactions: [{
        projectId: "project-1",
        resourceId: "parts",
        transactionId: "tx-1",
        transactionType: "SNAPSHOT",
        status: "committed",
        committedAt: "2026-06-22T00:00:00.000Z",
        createdAt: "2026-06-21T23:59:00.000Z",
        createdBy: "operator",
        fileCount: 2
      }],
      total: 1,
      totalMode: "exact",
      limit: 50
    });

    assert.equal(response.kernel?.contractVersion, "2026-06-22");
    assert.deepEqual(response.kernel?.transactions?.map((transaction) => transaction.transactionId), ["tx-1"]);
    assert.deepEqual(response.kernel?.transactions?.map((transaction) => transaction.dataset.datasetId), [
      "project-resource:project-1:parts"
    ]);
    assertProjectResourceFileReadSurface(response.storage, {
      source: "project_resource_file_transaction_log",
      surfaceId: "project-resource-files.transaction-log",
      readerId: "platform-projects.resource-files.transactions"
    });
  });

  it("summarizes resource file branches as dataset kernel active-view pointers", () => {
    const branch = {
      projectId: "project-1",
      resourceId: "parts",
      branchName: "feature/qa",
      transactionId: "tx-1",
      transactionCommittedAt: "2026-06-22T00:00:00.000Z",
      parentBranchName: "master",
      createdAt: "2026-06-22T00:00:01.000Z",
      createdBy: "operator",
      updatedAt: "2026-06-22T00:00:01.000Z",
      updatedBy: "operator"
    };

    const list = resourceFileBranchListResponse({
      branches: [branch],
      total: 1,
      totalMode: "exact",
      limit: 50
    });
    const created = resourceFileBranchResponse(branch);

    assert.equal(list.kernel?.contractVersion, "2026-06-22");
    assert.equal(list.items[0]?.kernel?.activeView?.branchName, "feature/qa");
    assert.equal(list.items[0]?.kernel?.activeView?.transactionId, "tx-1");
    assert.deepEqual(list.kernel?.lineage.downstream.map((ref) => ref.datasetId), [
      "project-resource:project-1:parts"
    ]);
    assert.deepEqual(list.kernel?.lineage.upstream.map((ref) => ref.runId), ["tx-1"]);
    assert.equal(created.kernel?.lineage.evidence[0], "project-resource-file-branch:project-1:parts:feature/qa");
    assert.equal(created.branch.kernel?.activeView?.dataset.resourceId, "parts");
    assertProjectResourceFileReadSurface(list.storage, {
      source: "project_resource_file_branch_lineage",
      surfaceId: "project-resource-files.branch-lineage",
      readerId: "platform-projects.resource-files.branches"
    });
    assertProjectResourceFileReadSurface(created.storage, {
      source: "project_resource_file_branch_view",
      surfaceId: "project-resource-files.branch-view",
      readerId: "platform-projects.resource-files.branch"
    });
  });

  it("exposes storage read surfaces for resource file active views and compaction", () => {
    const files = [{
      projectId: "project-1",
      resourceId: "parts",
      fileId: "file-1",
      fileName: "parts.csv",
      sizeBytes: 42,
      sha256: "sha-1",
      createdAt: "2026-06-22T00:00:00.000Z",
      createdBy: "operator"
    }];
    const compactionWriteProjection = resourceFileCompactionProjectionPlan({
      projectId: "project-1",
      resourceId: "parts",
      transactionId: "tx-compact-1",
      committedAt: "2026-06-22T00:00:01.000Z",
      compactedBy: "operator",
      files
    });

    const list = resourceFileListResponse(files);
    const compaction = resourceFileCompactionResponse({
      projectId: "project-1",
      resourceId: "parts",
      transactionId: "tx-compact-1",
      committedAt: "2026-06-22T00:00:01.000Z",
      createdBy: "operator",
      fileCount: 1,
      writeProjection: compactionWriteProjection,
      publishReceipt: {
        kind: "platform_dataset_kernel_projection_publish_receipt",
        status: "published",
        provider: "project_resource_files",
        dataset: compactionWriteProjection.activeView.dataset,
        transactionId: "tx-compact-1",
        ledgerTransactionId: "dataset-kernel:project_resource_files:tx-compact-1",
        rowEventCount: 1,
        activeView: {
          viewId: compactionWriteProjection.activeView.viewId,
          transactionId: "tx-compact-1",
          generatedAt: compactionWriteProjection.activeView.generatedAt
        }
      },
      activeView: compactionWriteProjection.activeView
    });

    assert.equal(list.kernel?.contractVersion, "2026-06-22");
    assert.equal(compaction.kernel?.transactionId, "tx-compact-1");
    assert.equal(compaction.writeProjection.projectionPlan.provider, "project_resource_files");
    assert.equal(compaction.writeProjection.transactions[0]?.operation, "compact");
    assert.equal(compaction.writeProjection.activeView.transactionId, "tx-compact-1");
    assertProjectResourceFileReadSurface(list.storage, {
      source: "project_resource_file_active_view",
      surfaceId: "project-resource-files.active-view",
      readerId: "platform-projects.resource-files.list"
    });
    assertProjectResourceFileReadSurface(compaction.storage, {
      source: "project_resource_file_compaction_transaction",
      surfaceId: "project-resource-files.compaction-transaction",
      readerId: "platform-projects.resource-files.compact"
    });
  });
});

function assertProjectResourceFileReadSurface(
  storage: PlatformProjectResourceFileStorageKernelMetadata | undefined,
  expected: {
    source: PlatformProjectResourceFileStorageReadSurfaceSource;
    surfaceId: string;
    readerId: string;
  }
): void {
  assert.equal(storage?.readSurface.kind, "platform_storage_kernel_read_surface_contract");
  assert.equal(storage?.readSurface.source, expected.source);
  assert.equal(storage?.readSurface.surfaceId, expected.surfaceId);
  assert.equal(storage?.readSurface.readerId, expected.readerId);
  assert.equal(storage?.readSurface.contractVersion, PLATFORM_STORAGE_KERNEL_READ_SURFACE_CONTRACT_VERSION);
  assert.equal(storage?.readSurface.proofChainInternalsExposed, false);
}

function resource(patch: Partial<PlatformProjectResourceRecord>): PlatformProjectResourceRecord {
  return {
    resourceId: "resource-1",
    projectId: "project-1",
    name: "Resource",
    kind: "file",
    resourceType: "file",
    status: "active",
    icon: "document",
    createdAt: "2026-05-26T00:00:00.000Z",
    createdBy: "owner",
    updatedAt: "2026-05-26T00:00:00.000Z",
    updatedBy: "owner",
    tags: [],
    ...patch
  };
}
