import { describe, expect, it } from "vitest";
import type { LinkType, ObjectType, OntologyCatalogResponse } from "../../../../shared/types";
import { mapSearchAroundRelationships } from "./mapLinkMerge";

const spatial = (id: string): ObjectType => ({
  id, label: id, description: "", category: "test", primaryKey: "id",
  displayField: "name", dataSources: [], properties: [], tools: [],
  spatial: { pointBindings: [{ bindingId: "point", longitudePropertyId: "lon", latitudePropertyId: "lat" }] }
} as ObjectType);
const link = (id: string, from: string, to: string): LinkType => ({
  id, from, to, label: id, description: "", cardinality: "many_to_many",
  dataSources: [], resolverTools: [], implemented: true
});

describe("Map link merged Search Around discovery", () => {
  it("replaces an always-merged intermediary with governed transitive targets", () => {
    const source = spatial("Pond");
    const event = { ...spatial("Observation"), spatial: undefined,
      searchAround: { linkMergeAlways: true } } as ObjectType;
    const target = spatial("Sensor");
    const catalog = { canonicalObjectTypes: [source, event, target], draftObjectTypes: [],
      links: [link("pond-observation", "Pond", "Observation"), link("observation-sensor", "Observation", "Sensor")] } as unknown as OntologyCatalogResponse;
    expect(mapSearchAroundRelationships(catalog, "Pond")).toMatchObject([{
      kind: "merged", intermediaryObjectType: { id: "Observation" },
      targetObjectType: { id: "Sensor" }
    }]);
  });

  it("requires both configured traversal lists and keeps unrelated direct links", () => {
    const source = spatial("Pond");
    const intermediary = { ...spatial("Inspection"), spatial: undefined, searchAround: {
      incomingLinkTypeIdsToMerge: ["pond-inspection"],
      outgoingLinkTypeIdsToMerge: ["inspection-finding"]
    } } as ObjectType;
    const finding = spatial("Finding");
    const owner = spatial("Owner");
    const catalog = { canonicalObjectTypes: [source, intermediary, finding, owner], draftObjectTypes: [], links: [
      link("pond-inspection", "Pond", "Inspection"),
      link("inspection-finding", "Inspection", "Finding"),
      link("pond-owner", "Pond", "Owner")
    ] } as unknown as OntologyCatalogResponse;
    expect(mapSearchAroundRelationships(catalog, "Pond").map((item) => ({
      kind: item.kind, target: item.targetObjectType.id
    }))).toEqual([{ kind: "direct", target: "Owner" }, { kind: "merged", target: "Finding" }]);
  });

  it("does not infer two-step traversal without a published capability", () => {
    const catalog = { canonicalObjectTypes: [spatial("Pond"), spatial("Inspection"), spatial("Finding")],
      draftObjectTypes: [], links: [link("a", "Pond", "Inspection"), link("b", "Inspection", "Finding")] } as unknown as OntologyCatalogResponse;
    expect(mapSearchAroundRelationships(catalog, "Pond").map((item) => item.kind)).toEqual(["direct"]);
  });

  it("never exposes an always-merged intermediary when no spatial target is available", () => {
    const intermediary = { ...spatial("Inspection"), spatial: undefined,
      searchAround: { linkMergeAlways: true } } as ObjectType;
    const catalog = { canonicalObjectTypes: [spatial("Pond"), intermediary], draftObjectTypes: [],
      links: [link("inspection", "Pond", "Inspection")] } as unknown as OntologyCatalogResponse;
    expect(mapSearchAroundRelationships(catalog, "Pond")).toEqual([]);
  });
});
