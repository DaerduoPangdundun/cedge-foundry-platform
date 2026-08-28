import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { createLocalPlatformBlobStore } from "../../core/persistence/platform_blob_store.js";
import { createMemoryPlatformPersistence } from "../../core/persistence/platform_persistence_memory.test_support.js";
import { createPlatformProjectService } from "./platform_projects.js";
import {
  cleanupProjectResourceFileOrphanBlobs,
  projectResourceFileBlobCollection
} from "./platform_projects_helpers.js";

describe("platform projects PostgreSQL storage", () => {
  it("requires PostgreSQL persistence for Project storage", async () => {
    const service = createPlatformProjectService("unused");

    await assert.rejects(
      () => service.listProjects(),
      /PostgreSQL persistence is required for Project storage/
    );
    await assert.rejects(
      () => service.createProject({ name: "Project without persistence", actor: "admin" }),
      /PostgreSQL persistence is required for Project storage/
    );
  });

  it("stores projects, resources, and resource files only through persistence", async () => {
    const persistence = createMemoryPlatformPersistence();
    const service = createPlatformProjectService("unused", { namespace: "project-storage-test" }, persistence);

    const project = (await service.createProject({
      name: "Storage Project",
      actor: "admin"
    })).project;
    assert.ok(project);

    const resource = (await service.createResource(project.projectId, {
      name: "Uploaded Evidence",
      resourceType: "upload-files",
      kind: "file",
      actor: "admin",
      files: [{
        fileName: "evidence.txt",
        mimeType: "text/plain",
        contentBase64: Buffer.from("project evidence").toString("base64")
      }]
    })).resource;
    assert.equal(resource.fileCount, 1);
    assert.equal(resource.files?.[0]?.fileName, "evidence.txt");

    const files = await service.listResourceFiles(project.projectId, resource.resourceId, { actor: "admin" });
    assert.equal(files.total, 1);
    assert.equal(files.items[0]?.fileName, "evidence.txt");

    const content = await service.readResourceFile(project.projectId, resource.resourceId, files.items[0]!.fileId, { actor: "admin" });
    assert.equal(content.content.toString("utf8"), "project evidence");

    await service.archiveResource(project.projectId, resource.resourceId, { actor: "admin" });
    await assert.rejects(
      () => service.listResourceFiles(project.projectId, resource.resourceId, { actor: "admin" }),
      /resource archived/
    );

    const summary = await persistence.summary();
    assert.equal(summary.totals.projectResources, 1);
    assert.equal(summary.totals.projectResourceFiles, 0);
  });

  it("cleans only orphaned project resource file blobs after manifest deletion", async () => {
    const appRoot = await mkdtemp(join(tmpdir(), "project-file-blob-cleanup-"));
    try {
      const namespace = "project-storage-test";
      const persistence = createMemoryPlatformPersistence();
      const service = createPlatformProjectService(appRoot, { namespace }, persistence);
      const project = (await service.createProject({
        name: "Blob Cleanup Project",
        actor: "admin"
      })).project;
      assert.ok(project);

      const upload = await service.createResource(project.projectId, {
        name: "Blob Cleanup Evidence",
        resourceType: "upload-files",
        kind: "file",
        actor: "admin",
        files: [{
          fileName: "cleanup.txt",
          mimeType: "text/plain",
          contentBase64: Buffer.from("cleanup evidence").toString("base64")
        }]
      });
      const file = upload.resource.files?.[0];
      assert.ok(file);
      const persisted = await persistence.projectResourceFiles?.readFile(namespace, project.projectId, upload.resource.resourceId, file.fileId);
      const blobRef = persisted?.storage?.blobRef;
      assert.ok(blobRef);
      const blobStore = createLocalPlatformBlobStore(appRoot, { namespace });
      const scopedCollection = projectResourceFileBlobCollection(project.projectId, upload.resource.resourceId);

      assert.deepEqual(await cleanupProjectResourceFileOrphanBlobs(appRoot, project.projectId, upload.resource.resourceId, { namespace }, persistence), {
        activeManifestBlobRefs: 1,
        deletedBlobRefs: [],
        deletedBlobs: 0,
        orphanCandidates: 0,
        remainingBlobs: 1,
        scannedBlobs: 1
      });
      assert.equal((await blobStore.read(blobRef)).toString("utf8"), "cleanup evidence");

      await service.archiveResource(project.projectId, upload.resource.resourceId, { actor: "admin" });
      assert.deepEqual(await cleanupProjectResourceFileOrphanBlobs(appRoot, project.projectId, upload.resource.resourceId, { namespace }, persistence), {
        activeManifestBlobRefs: 0,
        deletedBlobRefs: [blobRef],
        deletedBlobs: 1,
        orphanCandidates: 1,
        remainingBlobs: 0,
        scannedBlobs: 1
      });
      await assert.rejects(
        () => blobStore.read(blobRef),
        /ENOENT/
      );
      assert.deepEqual(await blobStore.list({ collection: scopedCollection }), []);
    } finally {
      await rm(appRoot, { recursive: true, force: true });
    }
  });

  it("stops reading a resource blob when its bytes exceed the persisted manifest", async () => {
    const appRoot = await mkdtemp(join(tmpdir(), "project-file-blob-integrity-"));
    try {
      const namespace = "project-storage-integrity";
      const persistence = createMemoryPlatformPersistence();
      const service = createPlatformProjectService(appRoot, { namespace }, persistence);
      const project = (await service.createProject({
        name: "Blob Integrity Project",
        actor: "admin"
      })).project;
      assert.ok(project);
      const upload = await service.createResource(project.projectId, {
        name: "Blob Integrity Evidence",
        resourceType: "upload-files",
        kind: "file",
        actor: "admin",
        files: [{
          fileName: "integrity.txt",
          mimeType: "text/plain",
          contentBase64: Buffer.from("expected").toString("base64")
        }]
      });
      const file = upload.resource.files?.[0];
      assert.ok(file);
      const collection = projectResourceFileBlobCollection(project.projectId, upload.resource.resourceId);
      await writeFile(join(
        appRoot,
        ".platform",
        "runtimes",
        namespace,
        "blobs",
        collection,
        file.sha256.slice(0, 2),
        file.sha256.slice(2, 4),
        file.sha256
      ), Buffer.from("expected with unexpected trailing bytes"));

      await assert.rejects(
        () => service.readResourceFile(project.projectId, upload.resource.resourceId, file.fileId, { actor: "admin" }),
        /resource file integrity check failed/
      );
    } finally {
      await rm(appRoot, { recursive: true, force: true });
    }
  });

  it("does not delete blobs when file manifest pagination stalls", async () => {
    const appRoot = await mkdtemp(join(tmpdir(), "project-file-blob-cleanup-stalled-"));
    try {
      const namespace = "project-storage-stalled-cleanup";
      const persistence = createMemoryPlatformPersistence();
      const service = createPlatformProjectService(appRoot, { namespace }, persistence);
      const project = (await service.createProject({
        name: "Stalled Blob Cleanup Project",
        actor: "admin"
      })).project;
      assert.ok(project);
      const upload = await service.createResource(project.projectId, {
        name: "Protected Cleanup Evidence",
        resourceType: "upload-files",
        kind: "file",
        actor: "admin",
        files: [{
          fileName: "protected.txt",
          mimeType: "text/plain",
          contentBase64: Buffer.from("protected cleanup evidence").toString("base64")
        }]
      });
      const file = upload.resource.files?.[0];
      assert.ok(file);
      const persisted = await persistence.projectResourceFiles?.readFile(
        namespace,
        project.projectId,
        upload.resource.resourceId,
        file.fileId
      );
      const blobRef = persisted?.storage?.blobRef;
      assert.ok(blobRef);
      await service.archiveResource(project.projectId, upload.resource.resourceId, { actor: "admin" });

      const projectResourceFiles = persistence.projectResourceFiles;
      assert.ok(projectResourceFiles);
      const stalledCursor = "project-file-cursor-stalled";
      const guardedPersistence = {
        ...persistence,
        projectResourceFiles: {
          ...projectResourceFiles,
          listFiles: async () => ({
            files: [],
            total: 0,
            totalMode: "exact" as const,
            limit: 500,
            nextCursor: stalledCursor
          })
        }
      };

      await assert.rejects(
        cleanupProjectResourceFileOrphanBlobs(
          appRoot,
          project.projectId,
          upload.resource.resourceId,
          { namespace },
          guardedPersistence
        ),
        /project resource file blob cleanup pagination cursor did not advance/
      );

      const blobStore = createLocalPlatformBlobStore(appRoot, { namespace });
      assert.equal((await blobStore.read(blobRef)).toString("utf8"), "protected cleanup evidence");
    } finally {
      await rm(appRoot, { recursive: true, force: true });
    }
  });

  it("does not delete active blobs from other tenants or projects during cleanup", async () => {
    const appRoot = await mkdtemp(join(tmpdir(), "project-file-blob-cleanup-isolation-"));
    try {
      const namespace = "project-storage-test";
      const tenantA = { organizationId: "org-a", spaceId: "space-a" };
      const tenantB = { organizationId: "org-b", spaceId: "space-b" };
      const persistence = createMemoryPlatformPersistence();
      const service = createPlatformProjectService(appRoot, { namespace }, persistence);
      const projectA = (await service.createProject({
        name: "Blob Cleanup Tenant A",
        actor: "admin-a",
        ...tenantA
      })).project;
      const projectB = (await service.createProject({
        name: "Blob Cleanup Tenant B",
        actor: "admin-b",
        ...tenantB
      })).project;
      assert.ok(projectA);
      assert.ok(projectB);
      const uploadA = await service.createResource(projectA.projectId, {
        name: "Cleanup Candidate",
        resourceType: "upload-files",
        kind: "file",
        actor: "admin-a",
        ...tenantA,
        files: [{
          fileName: "cleanup-a.txt",
          mimeType: "text/plain",
          contentBase64: Buffer.from("cleanup tenant a").toString("base64")
        }]
      });
      const uploadB = await service.createResource(projectB.projectId, {
        name: "Protected Active File",
        resourceType: "upload-files",
        kind: "file",
        actor: "admin-b",
        ...tenantB,
        files: [{
          fileName: "protected-b.txt",
          mimeType: "text/plain",
          contentBase64: Buffer.from("protected tenant b").toString("base64")
        }]
      });
      const fileA = uploadA.resource.files?.[0];
      const fileB = uploadB.resource.files?.[0];
      assert.ok(fileA);
      assert.ok(fileB);
      const persistedA = await persistence.projectResourceFiles?.readFile(
        namespace,
        projectA.projectId,
        uploadA.resource.resourceId,
        fileA.fileId,
        tenantA
      );
      const persistedB = await persistence.projectResourceFiles?.readFile(
        namespace,
        projectB.projectId,
        uploadB.resource.resourceId,
        fileB.fileId,
        tenantB
      );
      const blobRefA = persistedA?.storage?.blobRef;
      const blobRefB = persistedB?.storage?.blobRef;
      assert.ok(blobRefA);
      assert.ok(blobRefB);
      assert.notEqual(blobRefA, blobRefB);
      const blobStore = createLocalPlatformBlobStore(appRoot, { namespace });

      await service.archiveResource(projectA.projectId, uploadA.resource.resourceId, {
        actor: "admin-a",
        ...tenantA
      });
      assert.deepEqual(await cleanupProjectResourceFileOrphanBlobs(
        appRoot,
        projectA.projectId,
        uploadA.resource.resourceId,
        { namespace },
        persistence,
        tenantA
      ), {
        activeManifestBlobRefs: 0,
        deletedBlobRefs: [blobRefA],
        deletedBlobs: 1,
        orphanCandidates: 1,
        remainingBlobs: 0,
        scannedBlobs: 1
      });

      await assert.rejects(
        () => blobStore.read(blobRefA),
        /ENOENT/
      );
      assert.equal((await blobStore.read(blobRefB)).toString("utf8"), "protected tenant b");
      const protectedRead = await service.readResourceFile(projectB.projectId, uploadB.resource.resourceId, fileB.fileId, {
        actor: "admin-b",
        ...tenantB
      });
      assert.equal(protectedRead.content.toString("utf8"), "protected tenant b");
      assert.deepEqual(
        (await blobStore.list({
          collection: projectResourceFileBlobCollection(projectB.projectId, uploadB.resource.resourceId, tenantB)
        })).map((blob) => blob.blobRef),
        [blobRefB]
      );
    } finally {
      await rm(appRoot, { recursive: true, force: true });
    }
  });
});
