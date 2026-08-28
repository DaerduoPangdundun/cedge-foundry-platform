import { describe, expect, it } from "vitest";
import type { MapOverlayDefinition } from "./mapOverlays";
import {
  filterMapOverlayDefinitions,
  mapOverlayCreatorFacets,
  mapOverlayTagFacets
} from "./mapOverlayDiscovery";

const overlays: MapOverlayDefinition[] = [
  overlay("shipping", "Shipping lanes", ["Maritime", "Operations"], "user-one", "/Maritime/Operations"),
  overlay("weather", "Weather radar", ["Weather", "Operations"], "user-two", "/Maritime/Weather"),
  overlay("restricted", "Restricted areas", ["Maritime", "Safety"], "user-one")
];

describe("Map Overlay discovery", () => {
  it("keeps name search independent from tag values", () => {
    expect(filter({ query: "shipping" }).map(({ resourceId }) => resourceId)).toEqual(["shipping"]);
    expect(filter({ query: "operations" })).toEqual([]);
  });

  it("combines path, creator, and all selected tags", () => {
    expect(filter({
      createdBy: "user-one",
      path: "/maritime/oper",
      tags: new Set(["maritime", "operations"])
    }).map(({ resourceId }) => resourceId)).toEqual(["shipping"]);
  });

  it("fails closed when a requested resource fact is absent", () => {
    expect(filter({ path: "restricted" })).toEqual([]);
    expect(filter({ createdBy: "unknown-user" })).toEqual([]);
  });

  it("builds factual, counted tag and creator facets", () => {
    expect(mapOverlayTagFacets(overlays, "en-US")).toEqual([
      { value: "Maritime", count: 2 },
      { value: "Operations", count: 2 },
      { value: "Safety", count: 1 },
      { value: "Weather", count: 1 }
    ]);
    expect(mapOverlayCreatorFacets(overlays, "en-US")).toEqual([
      { value: "user-one", count: 2 },
      { value: "user-two", count: 1 }
    ]);
  });
});

function filter(overrides: Partial<{
  createdBy: string;
  path: string;
  query: string;
  tags: ReadonlySet<string>;
}>): MapOverlayDefinition[] {
  return filterMapOverlayDefinitions(overlays, {
    createdBy: "",
    path: "",
    query: "",
    tags: new Set(),
    ...overrides
  }, "en-US");
}

function overlay(
  resourceId: string,
  name: string,
  tags: string[],
  createdBy: string,
  path?: string
): MapOverlayDefinition {
  return {
    projectId: "project-one",
    resourceId,
    name,
    tags,
    discovery: { createdBy, ...(path ? { path } : {}) },
    source: { type: "geojson", data: { type: "FeatureCollection", features: [] } },
    displays: [{
      id: `${resourceId}-display`,
      type: "line",
      color: "#137cbd",
      width: 2,
      opacity: 1,
      minZoom: 0,
      maxZoom: 24
    }]
  };
}
