import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { PlatformApplicationWorkbenchRecord } from "#shared/applications";
import { createMemoryPlatformPersistence } from "../../core/persistence/platform_persistence_memory.test_support.js";
import type { PlatformPersistenceService } from "../../core/persistence/platform_persistence_service.js";
import {
  createPlatformApplicationWorkbenchService,
  getApplicationWorkbenchRecord,
  listApplicationWorkbenchRecords
} from "./platform_application_workbench.js";
import { createPlatformApplicationRegistryService } from "./platform_applications.js";
import type { PlatformApplicationWorkbenchPageOptions } from "./platform_application_workbench_persistence.js";

describe("platform application workbench persistence", () => {
  it("requires PostgreSQL persistence for Application Workbench storage", async () => {
    const service = createPlatformApplicationWorkbenchService("unused");

    await assert.rejects(
      () => service.list(),
      /PostgreSQL persistence is required for Application Workbench storage/
    );
    await assert.rejects(
      () => service.create({ title: "Operations app", projectId: "project-one", actor: "admin" }),
      /PostgreSQL persistence is required for Application Workbench storage/
    );
    await assert.rejects(
      () => getApplicationWorkbenchRecord("unused", "app-one"),
      /PostgreSQL persistence is required for Application Workbench storage/
    );
    await assert.rejects(
      () => listApplicationWorkbenchRecords("unused"),
      /PostgreSQL persistence is required for Application Workbench storage/
    );
  });

  it("requires explicit project scope when creating workbench apps", async () => {
    const persistence = createMemoryPlatformPersistence();
    const service = createPlatformApplicationWorkbenchService("unused", { namespace: "app-workbench-project-test" }, persistence);

    await assert.rejects(
      () => service.create({ title: "Operations app", actor: "admin" }),
      /application workbench save requires projectId/
    );
  });

  it("stores application workbench records only through persistence", async () => {
    const persistence = createMemoryPlatformPersistence();
    const service = createPlatformApplicationWorkbenchService("unused", { namespace: "app-workbench-test" }, persistence);

    const created = await service.create({
      title: "Operations console",
      description: "Production operations workflow",
      projectId: "project-one",
      actor: "admin",
      bindings: [{
        kind: "tool",
        id: "tool.dispatch",
        label: "Dispatch",
        required: true
      }]
    });
    assert.ok(created.app);
    assert.equal(created.app.title, "Operations console");
    assert.equal(created.app.projectId, "project-one");
    assert.equal(created.app.createdBy, "admin");
    assert.deepEqual(created.app.references.tools, ["tool.dispatch"]);

    const updated = await service.update(created.app.applicationId, {
      title: "Operations console v2",
      actor: "ops-owner",
      references: {
        actionTypes: ["action.rebalance"]
      }
    });
    assert.ok(updated.app);
    assert.equal(updated.app.title, "Operations console v2");
    assert.equal(updated.app.updatedBy, "ops-owner");
    assert.equal(updated.app.draftVersion, 2);
    assert.deepEqual(updated.app.references.tools, ["tool.dispatch"]);
    assert.deepEqual(updated.app.references.actionTypes, ["action.rebalance"]);

    const published = await service.publish(created.app.applicationId, { actor: "publisher" });
    assert.ok(published.app);
    assert.equal(published.app.status, "published");
    assert.equal(published.app.version, 1);
    assert.equal(published.app.publishedBy, "publisher");

    const listed = await service.list({ status: "published" });
    assert.equal(listed.total, 1);
    assert.equal(listed.apps[0]?.applicationId, created.app.applicationId);

    const fetched = await service.getApplication(created.app.applicationId);
    assert.equal(fetched?.status, "published");
  });

  it("isolates workbench records by organization and space", async () => {
    const persistence = createMemoryPlatformPersistence();
    const storage = { namespace: "app-workbench-tenant-test" };
    const tenantA = { organizationId: "org-a", spaceId: "space-a" };
    const tenantB = { organizationId: "org-b", spaceId: "space-b" };
    const serviceA = createPlatformApplicationWorkbenchService("unused", storage, persistence, tenantA);
    const serviceB = createPlatformApplicationWorkbenchService("unused", storage, persistence, tenantB);

    const created = await serviceA.create({
      title: "Tenant A operations",
      projectId: "project-a",
      actor: "tenant-a-admin"
    });
    assert.ok(created.app);

    assert.equal((await serviceA.list()).total, 1);
    assert.equal((await serviceB.list()).total, 0);
    assert.equal(await serviceB.getApplication(created.app.applicationId), null);
    await serviceA.publish(created.app.applicationId, { actor: "tenant-a-publisher" });

    const sharedWorkbench = createPlatformApplicationWorkbenchService("unused", storage, persistence);
    const registry = createPlatformApplicationRegistryService({ workbench: sharedWorkbench });
    assert.equal((await registry.list({ producer: "workbench", projectId: "project-a", ...tenantA })).total, 1);
    assert.equal((await registry.list({ producer: "workbench", projectId: "project-a", ...tenantB })).total, 0);
    assert.equal((await registry.get(`workbench:${created.app.applicationId}`, { projectId: "project-a", ...tenantA })).app?.title, "Tenant A operations");
    assert.equal((await registry.get(`workbench:${created.app.applicationId}`, { projectId: "project-a", ...tenantB })).app, null);
  });

  it("lists published records beyond the first workbench app page", async () => {
    const namespace = "app-workbench-paged-list-test";
    const target = workbenchRecord({
      applicationId: "workbench-target-published",
      title: "Target published app",
      status: "published",
      updatedAt: "2026-06-20T00:00:00.000Z",
      publishedAt: "2026-06-20T00:00:00.000Z"
    });
    const pageCalls: unknown[] = [];
    const firstCursor = {
      updatedAt: "2026-06-21T00:00:00.000Z",
      applicationId: "workbench-before-target"
    };
    const persistence = {
      status: () => ({ enabled: true, backend: "postgres", state: "ready" }),
      applicationWorkbench: {
        getWorkbenchApp: async () => null,
        listWorkbenchApps: async () => {
          throw new Error("fixed-window workbench list should not be used");
        },
        listWorkbenchAppsPage: async (_queryNamespace: string, options: PlatformApplicationWorkbenchPageOptions = {}) => {
          pageCalls.push(options);
          return options.cursor
            ? { apps: [target] }
            : { apps: [], nextCursor: firstCursor };
        }
      }
    } as unknown as PlatformPersistenceService;
    const service = createPlatformApplicationWorkbenchService("unused", { namespace }, persistence);

    const records = await service.listApplications({ publishedOnly: true, limit: 25 });

    assert.deepEqual(records.map((record) => record.applicationId), [target.applicationId]);
    assert.equal(pageCalls.length, 2);
    assert.deepEqual(pageCalls[1], {
      status: "published",
      organizationId: "platform",
      spaceId: "platform-default",
      limit: 500,
      cursor: firstCursor
    });
  });

  it("fails closed when the workbench app cursor does not advance", async () => {
    const persistence = createMemoryPlatformPersistence();
    const workbench = persistence.applicationWorkbench;
    assert.ok(workbench);
    const repeatedCursor = {
      updatedAt: "2026-07-22T00:00:00.000Z",
      applicationId: "workbench-stalled"
    };
    workbench.listWorkbenchAppsPage = async () => ({
      apps: [],
      nextCursor: repeatedCursor
    });

    await assert.rejects(
      listApplicationWorkbenchRecords("unused", { limit: 25 }, {}, persistence),
      /application workbench pagination cursor did not advance/
    );
  });
});

function workbenchRecord(
  overrides: Partial<PlatformApplicationWorkbenchRecord> = {}
): PlatformApplicationWorkbenchRecord {
  const timestamp = "2026-06-20T00:00:00.000Z";
  return {
    applicationId: "workbench-app",
    title: "Workbench app",
    description: "Application Workbench test app",
    projectId: "project-one",
    status: "draft",
    icon: "applications",
    template: "operations",
    routePath: "/applications/workbench-app",
    previewUrl: "/applications/workbench-app/preview",
    createdAt: timestamp,
    createdBy: "tester",
    updatedAt: timestamp,
    updatedBy: "tester",
    draftVersion: 1,
    version: 0,
    references: {
      ontologyObjectTypes: [],
      savedObjectSets: [],
      actionTypes: [],
      tools: []
    },
    bindings: [],
    ...overrides
  };
}
