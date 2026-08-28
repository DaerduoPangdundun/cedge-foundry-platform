import { describe, expect, it } from "vitest";
import type { Source } from "../domain/sourceCreationModel";
import {
  dataConnectionAllHomeSources,
  dataConnectionHomeSources,
  dataConnectionHomeViews
} from "./useDataConnectionHomeController";

describe("dataConnectionHomeSources", () => {
  it("exposes only persisted home views", () => {
    expect(dataConnectionHomeViews).toEqual(["recent", "all"]);
  });

  it("keeps the recent view empty without authoritative access records", () => {
    const saved = source({
      id: "data-connection-codebeamer-rest-tracker:3253",
      name: "PTC Codebeamer",
      projectBindings: [{
        projectId: "official-demo-project",
        resourceId: "data-connection-codebeamer-rest-tracker:3253",
        resourceType: "data-connection-source",
        origin: "configured_source"
      }]
    });

    expect(dataConnectionHomeSources({
      projectId: "official-demo-project",
      sourceAccesses: [],
      sources: [source({ id: "source-codebeamer-rest" }), saved]
    })).toEqual([]);
  });

  it("uses persisted access ordering and timestamps without health-time substitution", () => {
    const saved = source({
      id: "saved-source",
      name: "Saved source",
      health: { ...baseHealth(), lastCheckedAt: "2026-06-25T20:20:54.925Z" },
      projectBindings: [{
        projectId: "official-demo-project",
        resourceId: "saved-source",
        resourceType: "data-connection-source",
        origin: "configured_source"
      }]
    });
    const opened = source({ id: "opened-source", name: "Opened source" });

    expect(dataConnectionHomeSources({
      projectId: "official-demo-project",
      sourceAccesses: [
        access("opened-source", "2026-07-12T08:31:00.000Z"),
        access("saved-source", "2026-07-12T08:30:00.000Z")
      ],
      sources: [saved, opened]
    })).toEqual([
      { source: opened, lastViewedAt: "2026-07-12T08:31:00.000Z" },
      { source: saved, lastViewedAt: "2026-07-12T08:30:00.000Z" }
    ]);
  });

  it("does not show saved sources from another project", () => {
    expect(dataConnectionHomeSources({
      projectId: "official-demo-project",
      sourceAccesses: [access("other-project-source", "2026-07-12T08:31:00.000Z")],
      sources: [source({
        id: "other-project-source",
        projectBindings: [{
          projectId: "other-project",
          resourceId: "other-project-source",
          resourceType: "data-connection-source",
          origin: "configured_source"
        }]
      })]
    })).toEqual([]);
  });

  it("ignores access records whose source is not visible in the current project", () => {
    expect(dataConnectionHomeSources({
      projectId: "official-demo-project",
      sourceAccesses: [access("other-project-source", "2026-07-12T08:31:00.000Z")],
      sources: [
        source({
          id: "other-project-source",
          projectBindings: [{
            projectId: "other-project",
            resourceId: "other-project-source",
            resourceType: "data-connection-source",
            origin: "configured_source"
          }]
        }),
        source({
          id: "source-windchill-wrs-core",
          name: "Windchill WRS/OData",
          kind: "windchill-wrs",
          system: "PTC Windchill"
        })
      ]
    })).toEqual([]);
  });

  it("ignores access records from another project", () => {
    expect(dataConnectionHomeSources({
      projectId: "official-demo-project",
      sourceAccesses: [{
        ...access("source-windchill-wrs-core", "2026-07-12T08:31:00.000Z"),
        projectId: "other-project"
      }],
      sources: [
        source({
          id: "other-project-source",
          projectBindings: [{
            projectId: "other-project",
            resourceId: "other-project-source",
            resourceType: "data-connection-source",
            origin: "configured_source"
          }]
        }),
        source({
          id: "source-windchill-wrs-core",
          name: "Windchill WRS/OData",
          kind: "windchill-wrs",
          system: "PTC Windchill"
        })
      ]
    })).toEqual([]);
  });

  it("shows globally visible connector sources in the all view", () => {
    expect(dataConnectionAllHomeSources({
      projectId: "official-demo-project",
      sourceAccesses: [],
      sources: [
        source({
          id: "other-project-source",
          projectBindings: [{
            projectId: "other-project",
            resourceId: "other-project-source",
            resourceType: "data-connection-source",
            origin: "configured_source"
          }]
        }),
        source({
          id: "source-windchill-wrs-core",
          name: "Windchill WRS/OData",
          kind: "windchill-wrs",
          system: "PTC Windchill"
        })
      ]
    }).map((item) => item.source.id)).toEqual(["source-windchill-wrs-core"]);
  });
});

function access(sourceId: string, lastViewedAt: string) {
  return {
    projectId: "official-demo-project",
    sourceId,
    actor: "user_admin",
    lastViewedAt
  };
}

function source(patch: Partial<Source> = {}): Source {
  return {
    id: "source-codebeamer-rest",
    name: "Codebeamer",
    kind: "codebeamer-rest",
    status: "ready",
    runtime: "external_http",
    system: "PTC Codebeamer",
    description: "Codebeamer source",
    owner: "Platform",
    authMode: "basic",
    ontologyDataSources: [],
    capabilities: [],
    syncIds: [],
    agentIds: [],
    webhookIds: [],
    health: baseHealth(),
    ...patch
  };
}

function baseHealth(): Source["health"] {
  return {
    configured: true,
    lastCheckedAt: "2026-06-25T20:00:00.000Z",
    summary: "Ready",
    diagnostics: []
  };
}
