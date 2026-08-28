import assert from "node:assert/strict";
import test from "node:test";
import type { PlatformProjectRecord } from "../../platform/projects/platform_project_contract.js";
import { PlatformPersistenceConflictError } from "./platform_persistence_helpers.js";
import { createMemoryPlatformPersistence } from "./platform_persistence_memory.test_support.js";

function project(updatedAt: string, name = "Project one"): PlatformProjectRecord {
  return {
    projectId: "project-one",
    name,
    portfolio: "General",
    role: "owner",
    status: "active",
    icon: "folder",
    createdAt: "2026-08-12T00:00:00.000Z",
    createdBy: "owner-one",
    updatedAt,
    updatedBy: "owner-one",
    tags: [],
    members: [{
      principalId: "owner-one",
      role: "owner",
      addedAt: "2026-08-12T00:00:00.000Z",
      addedBy: "owner-one"
    }]
  };
}

test("memory project writes enforce create and update versions before applying a batch", async () => {
  const persistence = createMemoryPlatformPersistence();
  const initial = project("2026-08-12T00:00:00.000Z");
  await persistence.writeBatch([{
    kind: "project.upsert",
    namespace: "default",
    expectedUpdatedAt: null,
    project: initial
  }]);

  await assert.rejects(
    persistence.writeBatch([{
      kind: "project.upsert",
      namespace: "default",
      expectedUpdatedAt: "2026-08-11T23:59:59.000Z",
      project: project("2026-08-12T00:00:01.000Z", "Stale rename")
    }, {
      kind: "event.append",
      event: {
        namespace: "default",
        area: "projects",
        eventType: "project.updated",
        recordId: "project-one",
        payload: { name: "Stale rename" }
      }
    }]),
    PlatformPersistenceConflictError
  );
  await assert.rejects(
    persistence.writeBatch([{
      kind: "project.upsert",
      namespace: "default",
      expectedUpdatedAt: null,
      project: initial
    }]),
    PlatformPersistenceConflictError
  );

  assert.equal((await persistence.projectResources?.getProject("default", "project-one"))?.name, "Project one");
  assert.ok(persistence.listEvents);
  assert.equal((await persistence.listEvents({
    namespace: "default",
    area: "projects",
    eventTypes: ["project.updated"]
  })).length, 0);
});
