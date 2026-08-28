import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { createMemoryPlatformPersistence } from "../../core/persistence/platform_persistence_memory.test_support.js";
import { PlatformPersistenceConflictError } from "../../core/persistence/platform_persistence_helpers.js";
import { createPlatformProjectService } from "./platform_projects.js";

describe("project resource atomic updates", () => {
  it("commits a multi-resource update in one persistence batch", async () => {
    await withAtomicProject(async ({ service, projectId, resourceIds }) => {
      const result = await service.updateResourcesAtomically!(projectId, resourceIds.map((resourceId) => ({
        resourceId,
        request: { status: "active" }
      })), {
        actor: "atomic-owner",
        execution: {
          transactionId: "release_tx_atomic_test",
          releaseId: "release_atomic_test",
          action: "publish",
          approvalId: "approval_atomic_test",
          startedAt: "2026-07-15T10:00:00.000Z"
        }
      });

      assert.equal(result.resources.length, 2);
      assert.equal(result.operationCount, 5);
      assert.equal(result.transaction?.transactionId, "release_tx_atomic_test");
      assert.deepEqual(result.resources.map((resource) => resource.status), ["active", "active"]);
      const listed = await service.listResources(projectId, { actor: "atomic-owner" });
      assert.deepEqual(listed.items.map((resource) => resource.status), ["active", "active"]);
      const executions = await service.listResourceReleaseExecutions!(
        projectId,
        "release_atomic_test",
        { actor: "atomic-owner" }
      );
      assert.equal(executions.length, 1);
      assert.equal(executions[0]?.operationCount, 5);
      assert.equal(executions[0]?.sequence, 1);
    });
  });

  it("checks every version before writing and leaves the whole batch unchanged on conflict", async () => {
    await withAtomicProject(async ({ service, persistence, projectId, resourceIds }) => {
      const first = await service.getResourceUpdateOperations!(projectId, resourceIds[0]!, {
        status: "active",
        actor: "atomic-owner"
      });
      const second = await service.getResourceUpdateOperations!(projectId, resourceIds[1]!, {
        status: "active",
        actor: "atomic-owner"
      });
      await service.updateResource(projectId, resourceIds[0]!, { name: "Concurrent change", actor: "atomic-owner" });

      const auditOperation = {
        kind: "transaction.append" as const,
        transaction: {
          namespace: "default",
          area: "projects",
          transactionId: "release_tx_conflict_test",
          stream: `project-resource-releases:${projectId}`,
          transactionType: "UPDATE" as const,
          subjectId: "release_conflict_test",
          payload: {
            transactionId: "release_tx_conflict_test",
            releaseId: "release_conflict_test",
            projectId,
            action: "publish" as const,
            outcome: "committed" as const,
            mode: "atomic" as const,
            actor: "atomic-owner",
            approvalId: "approval_conflict_test",
            resourceIds,
            resourceCount: 2,
            operationCount: first.operations.length + second.operations.length + 1,
            startedAt: "2026-07-15T10:00:00.000Z",
            completedAt: "2026-07-15T10:01:00.000Z"
          },
          createdAt: "2026-07-15T10:01:00.000Z",
          createdBy: "atomic-owner"
        }
      };

      await assert.rejects(
        () => persistence.writeBatch([...second.operations, auditOperation, ...first.operations]),
        (error: unknown) => error instanceof PlatformPersistenceConflictError
      );
      const unchangedSecond = await service.getResource!(projectId, resourceIds[1]!, { actor: "atomic-owner" });
      assert.equal(unchangedSecond.resource.status, "draft");
      const executions = await service.listResourceReleaseExecutions!(
        projectId,
        "release_conflict_test",
        { actor: "atomic-owner" }
      );
      assert.deepEqual(executions, []);
    });
  });

  it("finds release execution history after more than one thousand project transactions", async () => {
    await withAtomicProject(async ({ service, persistence, projectId }) => {
      for (let index = 0; index < 1000; index += 1) {
        await persistence.appendTransaction!({
          namespace: "default",
          area: "projects",
          stream: `project-resource-releases:${projectId}`,
          transactionId: `filler-${index}`,
          transactionType: "UPDATE",
          subjectId: `filler-release-${index}`,
          payload: { filler: index },
          createdAt: "2026-07-15T10:00:00.000Z",
          createdBy: "atomic-owner"
        });
      }
      await persistence.appendTransaction!({
        namespace: "default",
        area: "projects",
        stream: `project-resource-releases:${projectId}`,
        transactionId: "release-late-execution",
        transactionType: "UPDATE",
        subjectId: "release-late",
        payload: {
          transactionId: "release-late-execution",
          releaseId: "release-late",
          projectId,
          action: "publish",
          outcome: "committed",
          mode: "atomic",
          actor: "atomic-owner",
          approvalId: "release-late-approval",
          resourceIds: [],
          resourceCount: 0,
          operationCount: 1,
          startedAt: "2026-07-15T10:00:00.000Z",
          completedAt: "2026-07-15T10:01:00.000Z"
        },
        createdAt: "2026-07-15T10:01:00.000Z",
        createdBy: "atomic-owner"
      });

      const executions = await service.listResourceReleaseExecutions!(projectId, "release-late", {
        actor: "atomic-owner"
      });
      assert.equal(executions.length, 1);
      assert.equal(executions[0]?.transactionId, "release-late-execution");
    });
  });
});

async function withAtomicProject(
  run: (fixture: {
    service: ReturnType<typeof createPlatformProjectService>;
    persistence: ReturnType<typeof createMemoryPlatformPersistence>;
    projectId: string;
    resourceIds: string[];
  }) => Promise<void>
): Promise<void> {
  const appRoot = await mkdtemp(join(tmpdir(), "platform-project-atomic-"));
  const persistence = createMemoryPlatformPersistence();
  const service = createPlatformProjectService(appRoot, {}, persistence);
  try {
    const project = (await service.createProject({
      name: "Atomic resource updates",
      actor: "atomic-owner",
      members: [{ principalId: "atomic-owner", role: "owner" }]
    })).project;
    assert.ok(project);
    const first = await service.createResource(project.projectId, {
      name: "Atomic first",
      resourceType: "folder",
      status: "draft",
      actor: "atomic-owner"
    });
    const second = await service.createResource(project.projectId, {
      name: "Atomic second",
      resourceType: "folder",
      status: "draft",
      actor: "atomic-owner"
    });
    await run({
      service,
      persistence,
      projectId: project.projectId,
      resourceIds: [first.resource.resourceId, second.resource.resourceId]
    });
  } finally {
    await rm(appRoot, { recursive: true, force: true });
  }
}
