import type {
  PlatformApplicationSummary,
  PlatformOperationalApplicationSituationResponse
} from "#shared/applications";
import { describe, expect, it } from "vitest";
import {
  gothamSituationMatchesApplication,
  gothamSituationPath,
  OPERATIONAL_SITUATION_MAX_SOURCE_ITEMS
} from "./gothamSituationClient";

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

function situation(app: PlatformApplicationSummary): PlatformOperationalApplicationSituationResponse {
  return {
    ok: true,
    kind: "platform_operational_application_situation",
    generatedAt: "2026-07-20T00:00:00.000Z",
    applicationId: app.applicationId,
    applicationVersion: app.version,
    scope: { projectId: app.projectId, resourceId: app.resourceId, resourceType: app.resourceType },
    projection: { mode: "current", source: "saved_object_set_current", coverage: "available", ontology: "unavailable", diagnostics: [] },
    ontology: { mode: "current", coverage: "available", source: "unavailable", definitions: [], links: [], queryPatterns: [], diagnostics: [] },
    state: "ready",
    summary: { sources: 0, available: 0, unavailable: 0, total: 0, returned: 0 },
    performance: {
      totalMs: 12,
      applicationLookupMs: 2,
      ontologyProjectionMs: 3,
      sourceLoadMs: 7,
      sourceReferences: 0,
      uniqueSourceReads: 0,
      sourceCacheHits: 0,
      maxConcurrentSourceReads: 8,
      limitPerSource: 100
    },
    sources: [],
    diagnostics: []
  };
}

describe("Gotham situation client", () => {
  it("builds a bounded, project-resource-scoped situation path", () => {
    expect(OPERATIONAL_SITUATION_MAX_SOURCE_ITEMS).toBe(100);
    expect(gothamSituationPath(application(), 500)).toBe(
      "/api/operational-apps/workshop%3Aoperations-app/situation?projectId=project-one&resourceId=resource-one&resourceType=runtime-workshop&limitPerSource=100"
    );
    expect(gothamSituationPath(application(), 25, "2026-07-20T01:02:03Z")).toContain(
      "at=2026-07-20T01%3A02%3A03.000Z"
    );
    expect(gothamSituationPath(application(), 25, undefined, {
      objectSetId: "saved-object-set:readiness",
      objectTypeId: "PortCall",
      objectId: "port-call:one"
    })).toContain(
      "focusObjectSetId=saved-object-set%3Areadiness&focusObjectTypeId=PortCall&focusObjectId=port-call%3Aone"
    );
    expect(gothamSituationPath(application(), 25, undefined, {
      objectTypeId: "PortCall",
      objectId: "port-call:two"
    })).toContain(
      "focusObjectTypeId=PortCall&focusObjectId=port-call%3Atwo"
    );
  });

  it("rejects situation responses from another application version or scope", () => {
    const app = application();
    expect(gothamSituationMatchesApplication(situation(app), app)).toBe(true);
    expect(gothamSituationMatchesApplication({ ...situation(app), applicationVersion: 3 }, app)).toBe(false);
    expect(gothamSituationMatchesApplication({
      ...situation(app),
      scope: { ...situation(app).scope, projectId: "project-two" }
    }, app)).toBe(false);
    const historical = {
      ...situation(app),
      projection: {
        mode: "historical" as const,
        source: "object_index_snapshots" as const,
        coverage: "available" as const,
        requestedAt: "2026-07-20T01:02:03.000Z",
        ontology: "unavailable" as const,
        diagnostics: []
      }
    };
    expect(gothamSituationMatchesApplication(historical, app)).toBe(false);
    expect(gothamSituationMatchesApplication(historical, app, "2026-07-20T01:02:03Z")).toBe(true);
    expect(gothamSituationMatchesApplication({ ...historical, applicationVersion: 1 }, app, "2026-07-20T01:02:03Z")).toBe(true);
    expect(gothamSituationMatchesApplication({ ...historical, applicationVersion: null }, app, "2026-07-20T01:02:03Z")).toBe(true);
    expect(gothamSituationMatchesApplication(historical, app, "2026-07-20T01:02:04Z")).toBe(false);
  });
});
