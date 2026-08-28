import assert from "node:assert/strict";
import { test } from "node:test";
import { createMemoryPlatformPersistence } from "../../core/persistence/platform_persistence_memory.test_support.js";
import { createPlatformProjectService } from "./platform_projects.js";

test("planned project resource creation uses an absence compare-and-set", async () => {
  const storage = { namespace: "project-resource-create-cas" };
  const persistence = createMemoryPlatformPersistence();
  const projects = createPlatformProjectService(process.cwd(), storage, persistence);
  const project = (await projects.createProject({ name: "Create CAS", actor: "owner" })).project;
  assert.ok(project);
  assert.ok(projects.getResourceCreateOperations);
  const request = {
    resourceId: "shared-resource-id",
    name: "First resource",
    kind: "workspace",
    resourceType: "runtime-logic",
    actor: "owner"
  };
  const first = await projects.getResourceCreateOperations(project.projectId, request);
  const staleConcurrent = await projects.getResourceCreateOperations(project.projectId, {
    ...request,
    name: "Conflicting resource"
  });

  assert.equal(
    first.operations.some((operation) => operation.kind === "project-resource.upsert" && operation.expectedUpdatedAt === null),
    true
  );
  await persistence.writeBatch(first.operations);
  await assert.rejects(
    persistence.writeBatch(staleConcurrent.operations),
    /changed before atomic write/
  );
  const stored = (await projects.getResource!(project.projectId, request.resourceId, { actor: "owner" })).resource;
  assert.equal(stored.name, "First resource");

  await assert.rejects(projects.createResource(project.projectId, {
    ...request,
    name: "Direct overwrite attempt"
  }), /changed before atomic write/);
  const preserved = (await projects.getResource!(project.projectId, request.resourceId, { actor: "owner" })).resource;
  assert.equal(preserved.name, "First resource");
});

test("plans a folder hierarchy atomically before any parent exists", async () => {
  const storage = { namespace: "project-resource-folder-batch" };
  const persistence = createMemoryPlatformPersistence();
  const projects = createPlatformProjectService(process.cwd(), storage, persistence);
  const project = (await projects.createProject({ name: "Folder batch", actor: "owner" })).project!;
  assert.ok(projects.getResourceBatchCreateOperations);
  const planned = await projects.getResourceBatchCreateOperations(project.projectId, [{
    resourceId: "folder-parent",
    name: "Parent",
    kind: "folder",
    resourceType: "folder",
    actor: "owner",
  }, {
    resourceId: "folder-child",
    name: "Child",
    kind: "folder",
    resourceType: "folder",
    actor: "owner",
    metadata: { parentFolderId: "folder-parent" },
  }]);
  await persistence.writeBatch(planned.operations);
  const child = (await projects.getResource!(project.projectId, "folder-child", { actor: "owner" })).resource;
  assert.equal(child.metadata?.parentFolderId, "folder-parent");
});
