import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createMemoryPlatformPersistence } from "../../core/persistence/platform_persistence_memory.test_support.js";
import { listPlatformProjectActivity } from "./platform_project_activity.js";

describe("platform project activity", () => {
  it("returns only tenant-scoped events for the requested project with cursor pagination", async () => {
    const persistence = createMemoryPlatformPersistence();
    const tenant = { organizationId: "org-one", spaceId: "space-one" };
    const append = async (
      projectId: string,
      eventType: string,
      resourceId: string,
      scope = tenant
    ) => persistence.appendEvent({
      namespace: "runtime-one",
      area: "projects",
      ...scope,
      eventType,
      recordId: resourceId,
      payload: {
        projectId,
        resourceId,
        resourceType: "dataset",
        updatedBy: "member-one",
        status: "active"
      }
    });

    await append("project-one", "project.resource.created", "resource-one");
    await append("project-two", "project.resource.created", "resource-two");
    await append("project-one", "project.resource.updated", "resource-one");
    await append("project-one", "project.resource.updated", "resource-other-tenant", {
      organizationId: "org-two",
      spaceId: "space-one"
    });

    const firstPage = await listPlatformProjectActivity(persistence, "project-one", {
      namespace: "runtime-one",
      ...tenant,
      limit: 1
    });
    assert.equal(firstPage.items.length, 1);
    assert.equal(firstPage.items[0]?.eventType, "project.resource.updated");
    assert.equal(firstPage.items[0]?.actor, "member-one");
    assert.equal(firstPage.page.nextCursor !== null, true);
    assert.ok(firstPage.page.nextCursor);

    const secondPage = await listPlatformProjectActivity(persistence, "project-one", {
      namespace: "runtime-one",
      ...tenant,
      limit: 1,
      cursor: firstPage.page.nextCursor
    });
    assert.equal(secondPage.items.length, 1);
    assert.equal(secondPage.items[0]?.eventType, "project.resource.created");
    assert.equal(secondPage.page.nextCursor !== null, false);
  });

  it("fails closed when event persistence is unavailable", async () => {
    await assert.rejects(
      () => listPlatformProjectActivity(undefined, "project-one", {
        organizationId: "org-one",
        spaceId: "space-one"
      }),
      /project activity persistence is unavailable/
    );
  });
});
