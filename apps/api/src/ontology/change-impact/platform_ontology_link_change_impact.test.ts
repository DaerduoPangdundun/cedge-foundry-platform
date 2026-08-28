import { describe, expect, it } from "vitest";
import type { OntologyRegistryResponse } from "#shared/ontology";
import { analyzeOntologyLinkChange } from "./platform_ontology_link_change_impact.js";

describe("ontology Link Type change impact", () => {
  it("classifies metadata changes without inventing runtime rebuilds", () => {
    const registry = linkRegistry();
    const result = analyzeOntologyLinkChange({
      projectId: "project-one",
      linkTypeId: "vessel-at-port",
      registry,
      candidate: {
        links: [{ ...registry.links[0], label: "Vessel currently at port" }]
      },
      generatedAt: "2026-07-28T00:00:00.000Z"
    });
    expect(result.status).toBe("ready");
    expect(result.summary).toMatchObject({
      changeCount: 1,
      highestSeverity: "low",
      breaking: false,
      requiresObjectIndexRematerialization: false,
      publishable: true
    });
    expect(result.changes[0]).toMatchObject({ path: "label", category: "metadata" });
  });

  it("marks endpoint and join changes as critical relationship projection changes", () => {
    const registry = linkRegistry();
    const result = analyzeOntologyLinkChange({
      projectId: "project-one",
      linkTypeId: "vessel-at-port",
      registry,
      candidate: {
        ...registry.links[0],
        joinMethod: "dataset",
        cardinality: "many_to_many",
        datasetJoin: {
          dataSourceId: "join-table",
          fromColumn: "vessel_id",
          toColumn: "port_id",
          fromProperty: "id",
          toProperty: "id"
        },
        sourceProperty: undefined,
        targetProperty: undefined
      }
    });
    expect(result.summary.highestSeverity).toBe("critical");
    expect(result.summary.breaking).toBe(true);
    expect(result.summary.requiresObjectIndexRematerialization).toBe(true);
    expect(result.summary.requiresRuntimeRelationshipRebuild).toBe(true);
    expect(result.changes.map((change) => change.path)).toEqual(expect.arrayContaining([
      "joinMethod",
      "cardinality",
      "datasetJoin"
    ]));
  });

  it("fails closed for missing baselines, scope drift, and invalid endpoints", () => {
    const registry = linkRegistry();
    const result = analyzeOntologyLinkChange({
      projectId: "project-two",
      linkTypeId: "missing-link",
      registry,
      candidate: {
        ...registry.links[0],
        id: "different-link",
        from: "MissingObject",
        projectId: "project-one"
      }
    });
    expect(result.status).toBe("blocked");
    expect(result.ok).toBe(false);
    expect(result.summary.publishable).toBe(false);
    expect(result.summary.blockers.length).toBeGreaterThanOrEqual(4);
  });
});

function linkRegistry(): OntologyRegistryResponse {
  return {
    objectTypes: [
      {
        id: "Vessel",
        label: "Vessel",
        description: "Vessel",
        category: "entity",
        primaryKey: "id",
        displayField: "name",
        dataSources: [],
        properties: [
          { id: "id", label: "ID", description: "ID", type: "string", required: true }
        ],
        tools: [],
        projectId: "project-one"
      },
      {
        id: "Port",
        label: "Port",
        description: "Port",
        category: "entity",
        primaryKey: "id",
        displayField: "name",
        dataSources: [],
        properties: [
          { id: "id", label: "ID", description: "ID", type: "string", required: true }
        ],
        tools: [],
        projectId: "project-one"
      }
    ],
    links: [{
      id: "vessel-at-port",
      label: "Vessel at port",
      description: "Current port relationship",
      from: "Vessel",
      to: "Port",
      fromSide: {
        objectTypeId: "Vessel",
        displayName: "Port",
        apiName: "port",
        visibility: "normal"
      },
      toSide: {
        objectTypeId: "Port",
        displayName: "Vessels",
        pluralDisplayName: "Vessels",
        apiName: "vessels",
        visibility: "normal"
      },
      joinMethod: "foreign_key",
      cardinality: "many_to_one",
      sourceProperty: "port_id",
      targetProperty: "id",
      dataSources: [],
      resolverTools: [],
      implemented: true,
      projectId: "project-one"
    }],
    dataSources: [],
    queryPatterns: [],
    sharedProperties: [],
    groups: [],
    interfaces: [],
    valueTypes: [],
    ontologyCodeRepositories: []
  } as unknown as OntologyRegistryResponse;
}
