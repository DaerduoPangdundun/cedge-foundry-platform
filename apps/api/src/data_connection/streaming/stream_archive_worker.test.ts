import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { PlatformPersistenceService } from "../../core/persistence/platform_persistence_service.js";
import {
  createDataConnectionStreamArchiveProjectionWorker
} from "./stream_archive_worker.js";

describe("Data Connection Stream archive projection worker", () => {
  it("archives expired records for active projects within an explicit tenant", async () => {
    const archiveScopes: unknown[] = [];
    const worker = createDataConnectionStreamArchiveProjectionWorker({
      workerId: "archive-worker",
      storage: { namespace: "runtime-one" },
      scope: { organizationId: "org-one", spaceId: "space-one" },
      persistence: {
        projectResources: {
          listProjects: async () => [{
            projectId: "project-one",
            name: "Project one",
            status: "active"
          }]
        }
      } as unknown as PlatformPersistenceService,
      kernel: {
        listProjectStreams: async () => [{ streamId: "stream-one" }] as never,
        archive: async (scope) => {
          archiveScopes.push(scope);
          return { recordCount: 3 } as never;
        }
      }
    });

    const run = await worker.runBatch();

    assert.equal(run.status, "completed");
    assert.equal(run.transactionCount, 3);
    assert.deepEqual(archiveScopes, [{
      organizationId: "org-one",
      spaceId: "space-one",
      projectId: "project-one",
      streamId: "stream-one",
      limit: undefined
    }]);
  });

  it("fails closed without organization and space scope", async () => {
    const worker = createDataConnectionStreamArchiveProjectionWorker({
      workerId: "archive-worker",
      scope: {},
      persistence: {} as PlatformPersistenceService,
      kernel: {
        listProjectStreams: async () => [],
        archive: async () => null
      }
    });
    await assert.rejects(worker.runBatch(), /requires explicit organizationId and spaceId/);
  });
});
