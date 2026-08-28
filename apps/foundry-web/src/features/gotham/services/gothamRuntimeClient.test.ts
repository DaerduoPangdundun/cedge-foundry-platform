import type {
  PlatformApplicationDetail,
  PlatformApplicationSummary,
  PlatformOperationalApplicationBootstrapResponse
} from "#shared/applications";
import { describe, expect, it } from "vitest";
import { gothamBootstrapMatchesApplication, gothamBootstrapPath } from "./gothamRuntimeClient";

function application(overrides: Partial<PlatformApplicationSummary> = {}): PlatformApplicationSummary {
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
    projectBinding: {
      projectId: "project-one",
      resourceId: "resource-one",
      resourceType: "runtime-workshop"
    },
    status: "published",
    publishedAt: "2026-07-20T00:00:00.000Z",
    publishedBy: "publisher",
    version: 2,
    references: {
      ontologyObjectTypes: [],
      savedObjectSets: [],
      actionTypes: [],
      tools: []
    },
    assetReferences: [],
    counts: {
      objectTypes: 0,
      savedObjectSets: 0,
      actionTypes: 0,
      tools: 0,
      variables: 0,
      widgets: 0
    },
    source: {
      kind: "workshop_published_app",
      route: "/api/workshop/apps/operations-app",
      capabilityId: "core.workshop"
    },
    ...overrides
  };
}

function bootstrap(app: PlatformApplicationSummary): PlatformOperationalApplicationBootstrapResponse {
  return {
    ok: true,
    kind: "platform_operational_application_bootstrap",
    generatedAt: "2026-07-20T00:00:00.000Z",
    application: {
      ...app,
      dependencies: [],
      versionHistory: [],
      producerDetailRoute: app.source.route
    } as PlatformApplicationDetail,
    scope: {
      projectId: app.projectId,
      resourceId: app.resourceId,
      resourceType: app.resourceType
    },
    manifest: {
      schemaVersion: "platform.operational-application/v1",
      applicationId: app.applicationId,
      applicationVersion: app.version,
      producer: app.producer,
      producerAppId: app.producerAppId,
      scope: {
        projectId: app.projectId,
        ...(app.resourceId ? { resourceId: app.resourceId } : {}),
        ...(app.resourceType ? { resourceType: app.resourceType } : {})
      },
      entrypoint: {
        capabilityId: app.source.capabilityId,
        route: app.source.route
      },
      assets: app.references
    },
    readiness: {
      state: "ready",
      required: 0,
      available: 0,
      declared: 0,
      unavailable: 0
    },
    dependencies: [],
    diagnostics: []
  };
}

describe("Gotham runtime bootstrap client", () => {
  it("builds a project and resource scoped bootstrap path", () => {
    expect(gothamBootstrapPath(application())).toBe(
      "/api/operational-apps/workshop%3Aoperations-app/bootstrap?projectId=project-one&resourceId=resource-one&resourceType=runtime-workshop"
    );
  });

  it("rejects bootstrap responses from another project scope", () => {
    const app = application();
    expect(gothamBootstrapMatchesApplication(bootstrap(app), app)).toBe(true);
    expect(gothamBootstrapMatchesApplication({
      ...bootstrap(app),
      scope: { ...bootstrap(app).scope, projectId: "project-two" }
    }, app)).toBe(false);
  });
});
