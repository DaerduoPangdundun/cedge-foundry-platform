import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import type {
  PlatformPersistenceService,
  PlatformPersistenceWriteOperation
} from "../core/persistence/platform_persistence_service.js";
import { createMemoryPlatformPersistence } from "../core/persistence/platform_persistence_memory.test_support.js";
import { createWorkshopService } from "../core/runtime/platform_core_services.js";
import type { PlatformProjectService } from "../platform/projects/platform_project_contract.js";
import { createPlatformProjectService } from "../platform/projects/platform_projects.js";

const NAMESPACE = "workshop-project-resource-atomic";

describe("Workshop project resource atomic creation", () => {
  it("submits the new project resource and Workshop draft in one rejected batch", async () => {
    await withHarness(async ({ appRoot, base, projectId, projects }) => {
      let rejectedOperations: PlatformPersistenceWriteOperation[] = [];
      const persistence: PlatformPersistenceService = {
        ...base,
        writeBatch: async (operations) => {
          rejectedOperations = operations;
          throw new Error("Workshop atomic batch failed");
        }
      };
      const directCreateCalls: string[] = [];
      const guardedProjects = withoutDirectResourceCreation(projects, directCreateCalls);
      const workshop = createWorkshopService(appRoot, { namespace: NAMESPACE }, persistence, guardedProjects);

      await assert.rejects(workshop.saveDraft("atomic-workshop", {
        appId: "workshop",
        projectId,
        title: "Atomic Workshop",
        savedBy: "foundry-web",
        draft: workshopPayload(projectId)
      }), /Workshop atomic batch failed/);

      assert.equal(rejectedOperations.some((operation) => operation.kind === "project-resource.upsert"), true);
      assert.equal(rejectedOperations.some((operation) => operation.kind === "workshop-draft.upsert"), true);
      assert.deepEqual(directCreateCalls, []);
      const resourceOperation = rejectedOperations.find((operation) => operation.kind === "project-resource.upsert");
      assert.ok(resourceOperation && resourceOperation.kind === "project-resource.upsert");
      assert.equal(
        await base.projectResources!.getResource(NAMESPACE, projectId, resourceOperation.resource.resourceId),
        null
      );
      assert.equal(
        await base.experience!.getWorkshopDraft(NAMESPACE, "atomic-workshop", {
          projectId,
          resourceId: resourceOperation.resource.resourceId,
          resourceType: "runtime-workshop"
        }),
        null
      );
    });
  });

  it("keeps both records committed when the atomic batch acknowledgement is lost", async () => {
    await withHarness(async ({ appRoot, base, projectId, projects }) => {
      const committedWriteBatch = base.writeBatch.bind(base);
      const persistence: PlatformPersistenceService = {
        ...base,
        writeBatch: async (operations) => {
          await committedWriteBatch(operations);
          throw new Error("Workshop acknowledgement lost");
        }
      };
      const workshop = createWorkshopService(appRoot, { namespace: NAMESPACE }, persistence, projects);

      await assert.rejects(workshop.saveDraft("acknowledged-workshop", {
        appId: "workshop",
        projectId,
        title: "Acknowledged Workshop",
        savedBy: "foundry-web",
        draft: workshopPayload(projectId)
      }), /Workshop acknowledgement lost/);

      const resources = await base.projectResources!.listResources(NAMESPACE, projectId, { resourceType: "runtime-workshop" });
      const resource = resources.find((candidate) => candidate.metadata?.draftId === "acknowledged-workshop");
      assert.ok(resource);
      assert.equal(
        (await base.experience!.getWorkshopDraft(NAMESPACE, "acknowledged-workshop", {
          projectId,
          resourceId: resource.resourceId,
          resourceType: "runtime-workshop"
        }))?.resourceId,
        resource.resourceId
      );
    });
  });

  it("rejects implicit resource creation without atomic planning support", async () => {
    await withHarness(async ({ appRoot, base, projectId, projects }) => {
      const nonAtomicProjects = {
        ...projects,
        getResourceCreateOperations: undefined
      } as unknown as PlatformProjectService;
      const workshop = createWorkshopService(appRoot, { namespace: NAMESPACE }, base, nonAtomicProjects);

      await assert.rejects(workshop.saveDraft("unsafe-workshop", {
        appId: "workshop",
        projectId,
        title: "Unsafe Workshop",
        savedBy: "foundry-web",
        draft: workshopPayload(projectId)
      }), /atomic Workshop project resource creation is unavailable/);
    });
  });

  it("deletes the canonical draft projection with its project resource", async () => {
    await withHarness(async ({ appRoot, base, projectId, projects }) => {
      const workshop = createWorkshopService(appRoot, { namespace: NAMESPACE }, base, projects);
      const saved = await workshop.saveDraft("deletable-workshop", {
        appId: "workshop",
        projectId,
        title: "Deletable Workshop",
        savedBy: "foundry-web",
        draft: workshopPayload(projectId),
      });
      assert.ok(saved.resourceId);
      await base.writeBatch([{
        kind: "saved-object-set.upsert",
        namespace: NAMESPACE,
        objectSet: {
          objectSetId: "deletable-workshop-port-calls",
          sourceObjectSetId: "deletable-workshop-port-calls-source",
          name: "Deletable Workshop port calls",
          projectId,
          resourceId: saved.resourceId,
          resourceType: "runtime-workshop",
          query: { objectTypeId: "PortCall" },
          objectTypeId: "PortCall",
          total: 1,
          objectIds: ["PC-1"],
          membershipVersion: "membership-v1:test",
          savedAt: "2026-08-13T00:00:00.000Z",
          updatedAt: "2026-08-13T00:00:00.000Z",
          securityPolicyId: "workshop-default",
        },
      }]);

      const deleted = await workshop.deleteDraft?.("deletable-workshop", {
        projectId,
        resourceId: saved.resourceId,
        resourceType: "runtime-workshop",
        actor: "foundry-web",
        deletedBy: "foundry-web",
      });

      assert.equal(deleted?.ok, true);
      assert.equal(await base.experience!.getWorkshopDraft(NAMESPACE, "deletable-workshop", {
        projectId,
        resourceId: saved.resourceId,
        resourceType: "runtime-workshop",
      }), null);
      assert.equal(await base.projectResources!.getResource(NAMESPACE, projectId, saved.resourceId), null);
      assert.equal(await base.objectIndex!.getSavedObjectSet(
        NAMESPACE,
        "deletable-workshop-port-calls",
      ), null);
    });
  });

  it("deletes an orphan draft projection after its project resource is already gone", async () => {
    await withHarness(async ({ appRoot, base, projectId, projects }) => {
      const workshop = createWorkshopService(appRoot, { namespace: NAMESPACE }, base, projects);
      const saved = await workshop.saveDraft("orphan-workshop", {
        appId: "workshop",
        projectId,
        title: "Orphan Workshop",
        savedBy: "foundry-web",
        draft: workshopPayload(projectId),
      });
      assert.ok(saved.resourceId);

      const missingResourceProjects = {
        ...projects,
        getResource: async () => {
          throw Object.assign(new Error("resource not found"), { status: 404 });
        },
        deleteResource: async () => {
          throw new Error("orphan cleanup must not attempt resource deletion");
        },
      } as PlatformProjectService;
      const orphanWorkshop = createWorkshopService(
        appRoot,
        { namespace: NAMESPACE },
        base,
        missingResourceProjects,
      );
      const deleted = await orphanWorkshop.deleteDraft?.("orphan-workshop", {
        projectId,
        resourceId: saved.resourceId,
        resourceType: "runtime-workshop",
        actor: "foundry-web",
        deletedBy: "foundry-web",
      });

      assert.equal(deleted?.ok, true);
      assert.equal(await base.experience!.getWorkshopDraft(NAMESPACE, "orphan-workshop", {
        projectId,
        resourceId: saved.resourceId,
        resourceType: "runtime-workshop",
      }), null);
    });
  });
});

async function withHarness(
  task: (harness: {
    appRoot: string;
    base: ReturnType<typeof createMemoryPlatformPersistence>;
    projectId: string;
    projects: PlatformProjectService;
  }) => Promise<void>
): Promise<void> {
  const appRoot = await mkdtemp(join(tmpdir(), "foundry-platform-workshop-atomic-"));
  try {
    const base = createMemoryPlatformPersistence();
    const projects = createPlatformProjectService(appRoot, { namespace: NAMESPACE }, base);
    const project = (await projects.createProject({ name: "Workshop Atomic Project", actor: "foundry-web" })).project;
    assert.ok(project);
    await task({ appRoot, base, projectId: project.projectId, projects });
  } finally {
    await rm(appRoot, { recursive: true, force: true });
  }
}

function withoutDirectResourceCreation(
  projects: PlatformProjectService,
  calls: string[]
): PlatformProjectService {
  return {
    ...projects,
    createResource: async () => {
      calls.push("createResource");
      throw new Error("Workshop must not commit project resources separately");
    }
  } as PlatformProjectService;
}

function workshopPayload(projectId: string) {
  return {
    schemaVersion: 1 as const,
    id: `atomic-workshop-${projectId}`,
    name: "Atomic Workshop",
    description: "Verify atomic project-resource creation.",
    variables: [],
    widgets: [],
    layout: {
      pages: [{
        id: "main",
        title: "Main",
        root: {
          id: "main-root",
          kind: "container" as const,
          direction: "columns" as const,
          children: [],
        },
      }],
      overlays: [],
    },
    events: [],
    settings: {
      defaultPageId: "main",
      routing: { enabled: true, preservePage: true },
      stateSaving: { enabled: false, preservePage: true },
    },
  };
}
