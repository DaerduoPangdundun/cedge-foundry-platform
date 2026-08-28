import assert from "node:assert/strict";
import { test } from "node:test";
import { createMemoryPlatformPersistence } from "../../core/persistence/platform_persistence_memory.test_support.js";
import type { PlatformPersistenceService } from "../../core/persistence/platform_persistence_service.js";
import { createPlatformProjectService } from "./platform_projects.js";

test("data connection source archive commits its dependent configurations atomically", async () => {
  const storage = { namespace: "project-data-connection-cascade-atomic" };
  const basePersistence = createMemoryPlatformPersistence();
  const setup = createPlatformProjectService(process.cwd(), storage, basePersistence);
  const project = (await setup.createProject({ name: "Atomic cascade", actor: "owner" })).project;
  assert.ok(project);
  const source = (await setup.createResource(project.projectId, {
    resourceId: "source-atomic",
    name: "Atomic source",
    kind: "link",
    resourceType: "data-connection-source",
    sourceUrl: "https://source.example.test",
    status: "active",
    actor: "owner"
  })).resource;
  const dependent = (await setup.createResource(project.projectId, {
    resourceId: "sync-atomic",
    name: "Atomic sync",
    kind: "file",
    resourceType: "data-connection-sync-configuration",
    status: "active",
    actor: "owner",
    metadata: { configuration: { sourceId: source.resourceId } }
  })).resource;
  let archivedResourceIds: string[] = [];
  const persistence: PlatformPersistenceService = {
    ...basePersistence,
    writeBatch: async (operations) => {
      archivedResourceIds = operations.flatMap((operation) => (
        operation.kind === "project-resource.upsert" && operation.resource.status === "archived"
          ? [operation.resource.resourceId]
          : []
      ));
      throw new Error("cascade batch rejected");
    }
  };
  const service = createPlatformProjectService(process.cwd(), storage, persistence);

  await assert.rejects(
    service.archiveResource(project.projectId, source.resourceId, { actor: "owner" }),
    /cascade batch rejected/
  );

  assert.deepEqual(archivedResourceIds.sort(), [dependent.resourceId, source.resourceId].sort());
  assert.equal((await setup.getResource!(project.projectId, source.resourceId, { actor: "owner" })).resource.status, "active");
  assert.equal((await setup.getResource!(project.projectId, dependent.resourceId, { actor: "owner" })).resource.status, "active");
});
