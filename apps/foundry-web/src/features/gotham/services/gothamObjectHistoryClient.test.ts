import type { PlatformApplicationSummary } from "#shared/applications";
import type { PlatformObjectHistoryResponse } from "#shared/objects";
import { describe, expect, it } from "vitest";
import {
  gothamObjectHistoryMatchesFocus,
  gothamObjectHistoryPath
} from "./gothamObjectHistoryClient";

const application: PlatformApplicationSummary = {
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

describe("Gotham object history client", () => {
  it("builds a bounded project-resource-scoped history path", () => {
    expect(gothamObjectHistoryPath(application, {
      objectTypeId: "Port Call",
      objectId: "SG/001"
    }, {
      limit: 500,
      from: "2026-07-01T00:00:00.000Z",
      cursor: "opaque",
      objectSetId: "set-explicit"
    })).toBe(
      "/api/objects/Port%20Call/SG%2F001/history?projectId=project-one&resourceId=resource-one&resourceType=runtime-workshop&limit=100&from=2026-07-01T00%3A00%3A00.000Z&cursor=opaque&objectSetId=set-explicit"
    );
    expect(gothamObjectHistoryPath(application, {
      objectTypeId: "PortCall",
      objectId: "SG-001",
      objectSetId: "set-focus"
    })).toContain("objectSetId=set-focus");
  });

  it("matches history to the focused ontology object", () => {
    const history = {
      objectTypeId: "PortCall",
      objectId: "SG-001"
    } as PlatformObjectHistoryResponse;
    expect(gothamObjectHistoryMatchesFocus(history, {
      objectTypeId: "PortCall",
      objectId: "SG-001"
    })).toBe(true);
    expect(gothamObjectHistoryMatchesFocus(history, {
      objectTypeId: "PortCall",
      objectId: "SG-002"
    })).toBe(false);
  });
});
