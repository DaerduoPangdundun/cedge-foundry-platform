import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { createMemoryPlatformPersistence } from "../../core/persistence/platform_persistence_memory.test_support.js";
import {
  createPlatformProjectService as createRawPlatformProjectService,
  PlatformProjectError
} from "./platform_projects.js";
import type { PlatformProjectService } from "./platform_project_contract.js";

const PROJECT_FILE_REPLACE_TEST_TENANT = {
  organizationId: "org-project-file-replace-test",
  spaceId: "space-project-file-replace-test"
};

function createPlatformProjectService(
  ...args: Parameters<typeof createRawPlatformProjectService>
): PlatformProjectService {
  const service = createRawPlatformProjectService(...args);
  return new Proxy(service, {
    get(target, property, receiver) {
      const value = Reflect.get(target, property, receiver);
      if (typeof value !== "function") return value;
      return (...callArgs: unknown[]) => {
        const last = callArgs.at(-1);
        if (last && typeof last === "object" && !Array.isArray(last)) {
          callArgs[callArgs.length - 1] = { ...PROJECT_FILE_REPLACE_TEST_TENANT, ...last };
        } else {
          callArgs.push(PROJECT_FILE_REPLACE_TEST_TENANT);
        }
        return Reflect.apply(value, target, callArgs);
      };
    }
  });
}

describe("project resource file replacement", () => {
  it("writes optimistic SNAPSHOT versions and preserves historical file content", async () => {
    const appRoot = await mkdtemp(join(tmpdir(), "foundry-file-replace-"));
    try {
      const service = createPlatformProjectService(
        appRoot,
        { namespace: "project-file-replace-test" },
        createMemoryPlatformPersistence()
      );
      const project = (await service.createProject({
        name: "Replace Uploads",
        actor: "upload-owner"
      })).project;
      assert.ok(project);
      const upload = await service.createResource(project.projectId, {
        name: "Relationship Snapshot",
        resourceType: "upload-files",
        kind: "file",
        actor: "upload-owner",
        files: [uploadFile("old.csv", "left,right\nA,1\n")]
      });
      assert.ok(service.replaceResourceFiles);

      await assert.rejects(
        () => service.replaceResourceFiles!(project.projectId, upload.resource.resourceId, {
          actor: "upload-owner",
          expectedUpdatedAt: "2026-01-01T00:00:00.000Z",
          files: [uploadFile("current.csv", "left,right\nB,2\n")]
        }),
        (error) => error instanceof PlatformProjectError && error.status === 409
      );

      const replaced = await service.replaceResourceFiles(
        project.projectId,
        upload.resource.resourceId,
        {
          actor: "upload-owner",
          expectedUpdatedAt: upload.resource.updatedAt,
          files: [uploadFile("current.csv", "left,right\nB,2\n")]
        }
      );
      assert.equal(replaced.total, 1);
      assert.equal(replaced.items[0]?.fileName, "current.csv");
      assert.equal(replaced.writeProjection.transactions[0]?.operation, "snapshot");
      assert.equal(replaced.writeProjection.activeView.fileCount, 1);

      const listed = await service.listResourceFiles(
        project.projectId,
        upload.resource.resourceId,
        { actor: "upload-owner" }
      );
      assert.deepEqual(listed.items.map((file) => file.fileName), ["current.csv"]);
      assert.ok(service.listResourceFileTransactions);
      const history = await service.listResourceFileTransactions(
        project.projectId,
        upload.resource.resourceId,
        { actor: "upload-owner" }
      );
      assert.deepEqual(
        history.items.map((transaction) => transaction.transactionType),
        ["SNAPSHOT", "SNAPSHOT"]
      );

      assert.ok(service.readResourceFileAtTransaction);
      const originalSnapshot = history.items[1];
      assert.ok(originalSnapshot);
      const originalFiles = await service.listResourceFiles(
        project.projectId,
        upload.resource.resourceId,
        {
          actor: "upload-owner",
          endTransactionId: originalSnapshot.transactionId
        }
      );
      const originalFile = originalFiles.items[0];
      assert.ok(originalFile);
      const historical = await service.readResourceFileAtTransaction(
        project.projectId,
        upload.resource.resourceId,
        originalSnapshot.transactionId,
        originalFile.fileId,
        { actor: "upload-owner" }
      );
      assert.equal(historical.content.toString("utf8"), "left,right\nA,1\n");
    } finally {
      await rm(appRoot, { recursive: true, force: true });
    }
  });

  it("stages candidate snapshots without changing the active file view", async () => {
    const appRoot = await mkdtemp(join(tmpdir(), "foundry-file-candidate-"));
    try {
      const service = createPlatformProjectService(
        appRoot,
        { namespace: "project-file-candidate-test" },
        createMemoryPlatformPersistence()
      );
      const project = (await service.createProject({
        name: "Candidate Uploads",
        actor: "upload-owner"
      })).project;
      assert.ok(project);
      const upload = await service.createResource(project.projectId, {
        name: "Published Relationships",
        resourceType: "upload-files",
        kind: "file",
        actor: "upload-owner",
        files: [uploadFile("active.csv", "left,right\nA,1\n")]
      });
      assert.ok(service.stageResourceFiles);
      const candidate = await service.stageResourceFiles(
        project.projectId,
        upload.resource.resourceId,
        {
          actor: "upload-owner",
          expectedUpdatedAt: upload.resource.updatedAt,
          files: [uploadFile("candidate.csv", "left,right\nB,2\n")]
        }
      );
      assert.equal(candidate.transaction.transactionType, "SNAPSHOT");
      assert.match(candidate.branchName, /^candidate\//);

      const active = await service.listResourceFiles(
        project.projectId,
        upload.resource.resourceId,
        { actor: "upload-owner" }
      );
      assert.deepEqual(active.items.map((file) => file.fileName), ["active.csv"]);
      const resource = await service.getResource?.(
        project.projectId,
        upload.resource.resourceId,
        { actor: "upload-owner" }
      );
      assert.equal(resource?.resource.updatedAt, upload.resource.updatedAt);

      const staged = await service.listResourceFiles(
        project.projectId,
        upload.resource.resourceId,
        {
          actor: "upload-owner",
          endTransactionId: candidate.transaction.transactionId
        }
      );
      assert.deepEqual(staged.items.map((file) => file.fileName), ["candidate.csv"]);
      const content = await service.readResourceFileAtTransaction?.(
        project.projectId,
        upload.resource.resourceId,
        candidate.transaction.transactionId,
        staged.items[0]!.fileId,
        { actor: "upload-owner" }
      );
      assert.equal(content?.content.toString("utf8"), "left,right\nB,2\n");
    } finally {
      await rm(appRoot, { recursive: true, force: true });
    }
  });
});

function uploadFile(fileName: string, content: string) {
  return {
    fileName,
    mimeType: "text/csv",
    contentBase64: Buffer.from(content).toString("base64")
  };
}
