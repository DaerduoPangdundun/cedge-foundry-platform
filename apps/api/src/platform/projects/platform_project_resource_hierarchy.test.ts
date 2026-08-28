import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { createMemoryPlatformPersistence } from "../../core/persistence/platform_persistence_memory.test_support.js";
import type { PlatformProjectService } from "./platform_project_contract.js";
import { createPlatformProjectService } from "./platform_projects.js";

describe("platform project resource hierarchy", () => {
  it("moves resources between folders while rejecting invalid and cyclic destinations", async () => {
    await withProjectService(async (service) => {
      const project = (await service.createProject({
        name: "Folder Moves",
        actor: "operator-1",
        members: [{ principalId: "operator-1", role: "member" }]
      })).project;
      assert.ok(project);
      const parent = await service.createResource(project.projectId, {
        name: "Parent",
        kind: "folder",
        resourceType: "folder",
        status: "active",
        actor: "operator-1"
      });
      const child = await service.createResource(project.projectId, {
        name: "Child",
        kind: "folder",
        resourceType: "folder",
        status: "active",
        metadata: { parentFolderId: parent.resource.resourceId },
        actor: "operator-1"
      });
      const document = await service.createResource(project.projectId, {
        name: "Document",
        kind: "file",
        resourceType: "document",
        status: "active",
        actor: "operator-1"
      });

      const moved = await service.updateResource(project.projectId, document.resource.resourceId, {
        metadata: { parentFolderId: child.resource.resourceId },
        actor: "operator-1"
      });
      assert.equal(moved.resource.metadata?.parentFolderId, child.resource.resourceId);

      await assert.rejects(
        () => service.updateResource(project.projectId, parent.resource.resourceId, {
          metadata: { parentFolderId: child.resource.resourceId },
          actor: "operator-1"
        }),
        /hierarchy cannot contain a cycle/
      );
      await assert.rejects(
        () => service.updateResource(project.projectId, document.resource.resourceId, {
          metadata: { parentFolderId: document.resource.resourceId },
          actor: "operator-1"
        }),
        /cannot be moved into itself/
      );
      await assert.rejects(
        () => service.updateResource(project.projectId, document.resource.resourceId, {
          metadata: { parentFolderId: "missing-folder" },
          actor: "operator-1"
        }),
        /parent folder not found/
      );

      const movedToRoot = await service.updateResource(project.projectId, document.resource.resourceId, {
        metadata: {},
        actor: "operator-1"
      });
      assert.equal(movedToRoot.resource.metadata?.parentFolderId, undefined);
    });
  });

  it("patches directory metadata without replacing resource-owned metadata", async () => {
    await withProjectService(async (service) => {
      const project = (await service.createProject({
        name: "Resource Metadata Patch",
        actor: "operator-1",
        members: [{ principalId: "operator-1", role: "member" }]
      })).project;
      assert.ok(project);
      const folder = await service.createResource(project.projectId, {
        name: "Pinned Maps",
        kind: "folder",
        resourceType: "folder",
        status: "active",
        actor: "operator-1"
      });
      const map = await service.createResource(project.projectId, {
        name: "Port map",
        kind: "workspace",
        resourceType: "runtime-map",
        status: "active",
        metadata: {
          source: "map",
          mapState: {
            schemaVersion: 3,
            viewport: { latitude: 1.3, longitude: 103.8, zoom: 10 },
            layers: []
          }
        },
        actor: "operator-1"
      });

      const patched = await service.updateResource(project.projectId, map.resource.resourceId, {
        metadataPatch: {
          parentFolderId: folder.resource.resourceId,
          pinned: true
        },
        actor: "operator-1"
      });
      assert.equal(patched.resource.metadata?.source, "map");
      assert.deepEqual(patched.resource.metadata?.mapState, map.resource.metadata?.mapState);
      assert.equal(patched.resource.metadata?.parentFolderId, folder.resource.resourceId);
      assert.equal(patched.resource.metadata?.pinned, true);

      const movedToRoot = await service.updateResource(project.projectId, map.resource.resourceId, {
        metadataPatch: { parentFolderId: null },
        actor: "operator-1"
      });
      assert.equal(movedToRoot.resource.metadata?.parentFolderId, undefined);
      assert.deepEqual(movedToRoot.resource.metadata?.mapState, map.resource.metadata?.mapState);
      assert.equal(movedToRoot.resource.metadata?.pinned, true);

      await assert.rejects(
        () => service.updateResource(project.projectId, map.resource.resourceId, {
          metadata: { pinned: false },
          metadataPatch: { pinned: true },
          actor: "operator-1"
        }),
        /metadata and metadataPatch cannot be updated together/
      );
      await assert.rejects(
        () => service.updateResource(project.projectId, map.resource.resourceId, {
          metadataPatch: [],
          actor: "operator-1"
        }),
        /metadataPatch must be an object/
      );
    });
  });
});

async function withProjectService(
  run: (service: PlatformProjectService) => Promise<void>
): Promise<void> {
  const appRoot = await mkdtemp(join(tmpdir(), "platform-project-hierarchy-"));
  try {
    await run(createPlatformProjectService(appRoot, {}, createMemoryPlatformPersistence()));
  } finally {
    await rm(appRoot, { recursive: true, force: true });
  }
}
