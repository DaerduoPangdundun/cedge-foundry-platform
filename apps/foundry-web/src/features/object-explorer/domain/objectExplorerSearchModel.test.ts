import { describe, expect, it } from "vitest";
import type { PlatformSearchResponse } from "../../../shared/types";
import type { ObjectTypeCardModel, ObjectTypeGroupModel } from "./objectExplorerModel";
import {
  objectExplorerSearchCounts,
  objectExplorerSearchFacets,
  uniqueArtifactResults,
  uniqueObjectTypeCards
} from "./objectExplorerSearchModel";

const card = (id: string): ObjectTypeCardModel => ({
  id,
  label: id,
  description: "",
  icon: "cube",
  color: "#2d72d2",
  countStatus: "ready",
  groupIds: [],
  propertyCount: 0,
  source: { id } as ObjectTypeCardModel["source"]
});

const group = (id: string, objectTypes: ObjectTypeCardModel[]): ObjectTypeGroupModel => ({
  id,
  label: id,
  description: "",
  objectTypes
});

const result = (kind: string, id: string): PlatformSearchResponse["results"][number] => ({
  kind,
  id,
  title: id,
  context: "",
  text: id,
  score: 1,
  raw: {}
});

describe("Object Explorer search model", () => {
  it("deduplicates object types that appear in multiple Ontology groups", () => {
    const shared = card("WeatherObservation");
    expect(uniqueObjectTypeCards([group("weather", [shared]), group("licensed", [shared])])).toEqual([shared]);
  });

  it("deduplicates artifacts and excludes application and object-type search hits", () => {
    const dataset = result("ontology_data_source", "weather");
    expect(uniqueArtifactResults([
      dataset,
      dataset,
      result("application", "map"),
      result("ontology_object_type", "WeatherObservation")
    ])).toEqual([dataset]);
  });

  it("computes official search tab totals from the deduplicated result sets", () => {
    expect(objectExplorerSearchCounts({
      groups: [group("weather", [card("WeatherObservation")])],
      objectTotal: 61,
      platformResults: [result("ontology_data_source", "weather")]
    })).toEqual({ all: 63, objects: 61, objectTypes: 1, artifacts: 1 });
  });

  it("builds facets for the official search sidebar", () => {
    const facets = objectExplorerSearchFacets({
      groups: [group("weather", [card("WeatherObservation"), card("Port")])],
      objectRecords: [
        { objectId: "1", objectTypeId: "WeatherObservation", properties: {} },
        { objectId: "2", objectTypeId: "WeatherObservation", properties: {} }
      ] as never,
      platformResults: [
        result("dataset", "d1"),
        result("dataset", "d2"),
        result("ontology_object_type", "WeatherObservation")
      ]
    });

    expect(facets.objectTypes[0]).toMatchObject({ id: "WeatherObservation", count: 2 });
    expect(facets.groups).toEqual([{ id: "weather", label: "weather", count: 2 }]);
    expect(facets.artifacts).toEqual([{ id: "dataset", label: "Dataset", count: 2 }]);
  });
});
