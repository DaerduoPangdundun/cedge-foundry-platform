import { describe, expect, it } from "vitest";
import type { OntologyLinkDefinition, OntologyRegistryResponse } from "#shared/ontology";
import { analyzeOntologyLinkChange } from "./platform_ontology_link_change_impact.js";
import { validateOntologyLinkChangeImpactSnapshots } from "./platform_ontology_link_change_impact_validation.js";

describe("Link Type change-impact promotion gate", () => {
  it("blocks an update that bypasses the authoritative impact snapshot", () => {
    const registry = activeRegistry();
    const issues = validateOntologyLinkChangeImpactSnapshots({
      kind: "ontology",
      payload: { projectId: "project-one", links: [{ ...registry.links[0], label: "Changed" }] }
    }, registry);
    expect(issues).toEqual([
      expect.objectContaining({
        severity: "error",
        field: "governance",
        message: expect.stringContaining("requires a server-authoritative change-impact snapshot")
      })
    ]);
  });

  it("accepts an exact snapshot and rejects baseline or candidate drift", () => {
    const registry = activeRegistry();
    const candidate = { ...registry.links[0], label: "Changed" };
    const snapshot = analyzeOntologyLinkChange({
      projectId: "project-one",
      linkTypeId: candidate.id,
      registry,
      candidate
    });
    const draft = {
      kind: "ontology",
      payload: {
        projectId: "project-one",
        links: [candidate],
        linkChangeImpact: snapshot
      }
    };
    expect(validateOntologyLinkChangeImpactSnapshots(draft, registry)).toEqual([]);
    expect(validateOntologyLinkChangeImpactSnapshots(draft, activeRegistry({ sampleCount: 42 }))).toEqual([]);

    const baselineDrift = activeRegistry({ description: "Changed concurrently" });
    expect(validateOntologyLinkChangeImpactSnapshots(draft, baselineDrift)[0]?.message)
      .toContain("active baseline changed");

    const candidateDrift = {
      ...draft,
      payload: { ...draft.payload, links: [{ ...candidate, label: "Changed again" }] }
    };
    expect(validateOntologyLinkChangeImpactSnapshots(candidateDrift, registry)[0]?.message)
      .toContain("candidate changed");
  });

  it("blocks API-name changes on an active Link Type even with an exact impact snapshot", () => {
    const registry = activeRegistry();
    const candidate = {
      ...registry.links[0],
      fromSide: { ...registry.links[0]!.fromSide!, apiName: "currentPort" }
    };
    const snapshot = analyzeOntologyLinkChange({
      projectId: "project-one",
      linkTypeId: candidate.id,
      registry,
      candidate
    });

    const issues = validateOntologyLinkChangeImpactSnapshots({
      kind: "ontology",
      payload: {
        projectId: "project-one",
        links: [candidate],
        linkChangeImpact: snapshot
      }
    }, registry);

    expect(issues).toEqual([expect.objectContaining({
      severity: "error",
      message: expect.stringContaining("API names are immutable: from-side apiName")
    })]);
  });
});

function activeRegistry(overrides: Partial<OntologyLinkDefinition> = {}): OntologyRegistryResponse {
  const link: OntologyLinkDefinition = {
    id: "vessel-at-port",
    label: "Vessel at port",
    description: "Current port",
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
      apiName: "vessels",
      visibility: "normal"
    },
    joinMethod: "foreign_key",
    cardinality: "many_to_one",
    sourceProperty: "portId",
    targetProperty: "id",
    dataSources: [],
    resolverTools: [],
    implemented: true,
    developmentStatus: "active",
    projectId: "project-one",
    ...overrides
  };
  return {
    links: [link],
    objectTypes: [
      { id: "Vessel", projectId: "project-one" },
      { id: "Port", projectId: "project-one" }
    ]
  } as OntologyRegistryResponse;
}
