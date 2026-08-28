import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { PlatformProjectResourceFileBlob } from "./platform_project_resource_file_persistence.js";
import { platformProjectResourceFileWriteOperations } from "./platform_project_resource_file_operations.js";

describe("platform project resource file operations", () => {
  it("builds no persistence operations when resource file persistence is unavailable", () => {
    assert.deepEqual(platformProjectResourceFileWriteOperations({
      files: [fileBlob()],
      namespace: "foundry-platform",
      projectId: "project-1",
      resourceId: "resource-1",
      supportsResourceFilePersistence: false
    }), []);
  });

  it("builds replace operations for uploaded files", () => {
    const files = [fileBlob()];

    assert.deepEqual(platformProjectResourceFileWriteOperations({
      files,
      namespace: "foundry-platform",
      projectId: "project-1",
      resourceId: "resource-1",
      supportsResourceFilePersistence: true
    }), [{
      kind: "project-resource-files.replace",
      namespace: "foundry-platform",
      projectId: "project-1",
      resourceId: "resource-1",
      files
    }]);
  });

  it("builds append operations for uploaded files", () => {
    const files = [fileBlob()];

    assert.deepEqual(platformProjectResourceFileWriteOperations({
      files,
      namespace: "foundry-platform",
      projectId: "project-1",
      resourceId: "resource-1",
      supportsResourceFilePersistence: true,
      writeMode: "append"
    }), [{
      kind: "project-resource-files.append",
      namespace: "foundry-platform",
      projectId: "project-1",
      resourceId: "resource-1",
      files
    }]);
  });

  it("carries explicit transaction identity for dataset-kernel projection append writes", () => {
    const files = [fileBlob()];

    assert.deepEqual(platformProjectResourceFileWriteOperations({
      files,
      namespace: "foundry-platform",
      projectId: "project-1",
      resourceId: "resource-1",
      supportsResourceFilePersistence: true,
      transactionId: "tx-append-1",
      committedAt: "2026-06-22T00:00:00.000Z",
      writeMode: "append"
    }), [{
      kind: "project-resource-files.append",
      namespace: "foundry-platform",
      projectId: "project-1",
      resourceId: "resource-1",
      transactionId: "tx-append-1",
      committedAt: "2026-06-22T00:00:00.000Z",
      files
    }]);
  });

  it("carries explicit transaction identity for dataset-kernel projection replace writes", () => {
    const files = [fileBlob()];

    assert.deepEqual(platformProjectResourceFileWriteOperations({
      files,
      namespace: "foundry-platform",
      projectId: "project-1",
      resourceId: "resource-1",
      supportsResourceFilePersistence: true,
      transactionId: "tx-snapshot-1",
      committedAt: "2026-06-22T00:00:00.000Z"
    }), [{
      kind: "project-resource-files.replace",
      namespace: "foundry-platform",
      projectId: "project-1",
      resourceId: "resource-1",
      transactionId: "tx-snapshot-1",
      committedAt: "2026-06-22T00:00:00.000Z",
      files
    }]);
  });

  it("prefers delete operations when deleting resource files", () => {
    assert.deepEqual(platformProjectResourceFileWriteOperations({
      deleteFiles: true,
      deletedBy: "operator",
      files: [fileBlob()],
      namespace: "foundry-platform",
      projectId: "project-1",
      resourceId: "resource-1",
      supportsResourceFilePersistence: true,
      transactionId: "tx-delete-1",
      committedAt: "2026-06-22T00:00:00.000Z"
    }), [{
      kind: "project-resource-files.delete",
      namespace: "foundry-platform",
      projectId: "project-1",
      resourceId: "resource-1",
      transactionId: "tx-delete-1",
      committedAt: "2026-06-22T00:00:00.000Z",
      deletedBy: "operator"
    }]);
  });
});

function fileBlob(): PlatformProjectResourceFileBlob {
  return {
    projectId: "project-1",
    resourceId: "resource-1",
    fileId: "file-1",
    fileName: "file.txt",
    sizeBytes: 4,
    sha256: "sha",
    content: Buffer.from("file"),
    createdAt: "2026-05-24T00:00:00.000Z",
    createdBy: "tester"
  };
}
