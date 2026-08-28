import type {
  PlatformApplicationSummary,
  PlatformOperationalApplicationActivityResponse
} from "#shared/applications";
import { describe, expect, it } from "vitest";
import { gothamActivityMatchesApplication, gothamActivityPath } from "./gothamActivityClient";

function application(): PlatformApplicationSummary {
  return {
    applicationId: "workshop:operations-app",
    producer: "workshop",
    producerAppId: "operations-app",
    selectionType: "platformApplication",
    title: "Operations",
    description: "Operational workspace",
    projectId: "project-one",
    resourceId: "resource-one",
    resourceType: "runtime-workshop",
    projectBinding: { projectId: "project-one", resourceId: "resource-one", resourceType: "runtime-workshop" },
    status: "published",
    publishedAt: "2026-07-20T00:00:00.000Z",
    publishedBy: "publisher",
    version: 2,
    references: { ontologyObjectTypes: [], savedObjectSets: [], actionTypes: [], tools: [] },
    assetReferences: [],
    counts: { objectTypes: 0, savedObjectSets: 0, actionTypes: 0, tools: 0, variables: 0, widgets: 0 },
    source: { kind: "workshop_published_app", route: "/api/workshop/apps/operations-app", capabilityId: "core.workshop" }
  };
}

function activity(app: PlatformApplicationSummary): PlatformOperationalApplicationActivityResponse {
  return {
    ok: true,
    kind: "platform_operational_application_activity",
    generatedAt: "2026-07-20T00:00:00.000Z",
    applicationId: app.applicationId,
    applicationVersion: app.version,
    scope: { projectId: app.projectId, resourceId: app.resourceId, resourceType: app.resourceType },
    state: "ready",
    summary: {
      total: 0,
      historicalAuditEvents: 0,
      applicationAuditEvents: 0,
      governanceAuditEvents: 0,
      objectSnapshots: 0
    },
    coverage: {
      applicationAudit: "available",
      governanceAudit: "available",
      objectSnapshots: "available"
    },
    replay: {
      mode: "audit_only",
      state: "empty",
      loadedEvents: 0,
      availableEvents: 0,
      objectHistory: "unavailable",
      excludedCurrentSnapshots: 0
    },
    query: {},
    page: { limit: 100, nextCursor: null },
    items: [],
    diagnostics: []
  };
}

describe("Gotham activity client", () => {
  it("builds a bounded, project-resource-scoped activity path", () => {
    expect(gothamActivityPath(application(), 500)).toBe(
      "/api/operational-apps/workshop%3Aoperations-app/activity?projectId=project-one&resourceId=resource-one&resourceType=runtime-workshop&limit=200"
    );
    expect(gothamActivityPath(application(), {
      limit: 25,
      from: "2026-07-01T00:00:00.000Z",
      to: "2026-07-20T00:00:00.000Z",
      cursor: "opaque-cursor"
    })).toBe(
      "/api/operational-apps/workshop%3Aoperations-app/activity?projectId=project-one&resourceId=resource-one&resourceType=runtime-workshop&limit=25&from=2026-07-01T00%3A00%3A00.000Z&to=2026-07-20T00%3A00%3A00.000Z&cursor=opaque-cursor"
    );
  });

  it("rejects activity responses from another application version or scope", () => {
    const app = application();
    expect(gothamActivityMatchesApplication(activity(app), app)).toBe(true);
    expect(gothamActivityMatchesApplication({ ...activity(app), applicationVersion: 3 }, app)).toBe(false);
    expect(gothamActivityMatchesApplication({
      ...activity(app),
      scope: { ...activity(app).scope, projectId: "project-two" }
    }, app)).toBe(false);
  });
});
