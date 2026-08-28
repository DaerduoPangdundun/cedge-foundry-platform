import { describe, expect, it, vi } from "vitest";
import type { ObjectType } from "../../../../shared/types";
import type {
  MapHistogramRow,
  MapHistogramSection
} from "../../model/histogram/mapHistogram";
import {
  defaultMapLayerStyle,
  type MapLayerState,
  type MapSelection
} from "../../model/shared/mapTypes";
import {
  loadMapHistogramSections,
  mapHistogramAggregationDependencyKey,
  projectMapHistogramSelection
} from "./useMapHistogramRuntime";

const aggregateMapObjectsMock = vi.hoisted(() => vi.fn());

vi.mock("../services/mapService", () => ({
  aggregateMapObjects: aggregateMapObjectsMock
}));

describe("Map histogram runtime performance", () => {
  it("does not invalidate system aggregations for selection-only changes", () => {
    const base = histogramOptions([]);
    expect(mapHistogramAggregationDependencyKey(base)).toBe(
      mapHistogramAggregationDependencyKey({
        ...base,
        selections: [selection("vessel-one")]
      })
    );
  });

  it("projects selected counts locally without changing aggregation rows", () => {
    const row = histogramRow();
    const sections: MapHistogramSection[] = [{
      id: "Vessel:type",
      objectTypeId: "Vessel",
      objectTypeLabel: "Vessel",
      propertyId: "type",
      propertyLabel: "Type",
      rows: [row]
    }];

    const projected = projectMapHistogramSelection(
      sections,
      [selection("vessel-one")]
    );
    expect(projected[0]?.rows[0]?.selectedCount).toBe(1);
    expect(projected[0]?.rows[0]?.count).toBe(25);
    expect(projected[0]?.rows[0]?.selections).toBe(row.selections);
    expect(projectMapHistogramSelection(projected, [selection("vessel-one")])).toBe(
      projected
    );
  });

  it("bounds aggregation across visible layers", async () => {
    const concurrency = aggregationConcurrencyFixture();
    aggregateMapObjectsMock.mockImplementation(concurrency.read);

    await loadMapHistogramSections({
      ...histogramOptions([]),
      layers: Array.from({ length: 8 }, (_, index) => histogramLayer(`layer-${index}`, 1))
    }, new AbortController().signal);

    expect(concurrency.calls()).toBe(16);
    expect(concurrency.maximum()).toBe(3);
  });

  it("bounds property aggregation within one layer", async () => {
    const concurrency = aggregationConcurrencyFixture();
    aggregateMapObjectsMock.mockImplementation(concurrency.read);

    await loadMapHistogramSections({
      ...histogramOptions([]),
      layers: [histogramLayer("wide-layer", 10)]
    }, new AbortController().signal);

    expect(concurrency.calls()).toBe(11);
    expect(concurrency.maximum()).toBe(4);
  });
});

function histogramOptions(selections: MapSelection[]) {
  return {
    enabled: true,
    binningBySection: {},
    filters: [],
    layers: [],
    locale: "en-US",
    objectTypePropertyLabel: "Object type",
    objectTypeLabel: () => "Vessel",
    propertyLabel: () => "Type",
    query: "",
    scope: { projectId: "project-one" },
    selections
  };
}

function histogramRow(): MapHistogramRow {
  return {
    id: "Vessel:type:string:Cargo",
    sectionId: "Vessel:type",
    objectTypeId: "Vessel",
    propertyId: "type",
    propertyLabel: "Type",
    valueKey: "string:Cargo",
    valueLabel: "Cargo",
    sortValue: "Cargo",
    match: { kind: "exact", valueKey: "string:Cargo" },
    count: 25,
    selectedCount: 0,
    selections: [selection("vessel-one"), selection("vessel-two")]
  };
}

function selection(objectId: string): MapSelection {
  return {
    objectTypeId: "Vessel",
    objectId,
    displayName: objectId,
    bindingId: "position",
    point: {
      id: `Vessel:${objectId}:position`,
      objectTypeId: "Vessel",
      objectId,
      displayName: objectId,
      bindingId: "position",
      longitude: 103.8,
      latitude: 1.3
    },
    record: {
      objectTypeId: "Vessel",
      objectId,
      properties: { type: "Cargo" }
    }
  };
}

function histogramLayer(id: string, propertyCount: number): MapLayerState {
  const objectType = {
    id: `ObjectType-${id}`,
    displayName: `Object type ${id}`,
    properties: Array.from({ length: propertyCount }, (_, index) => ({
      id: `property-${index}`,
      displayName: `Property ${index}`,
      type: "string"
    })),
    spatial: { pointBindings: [] }
  } as unknown as ObjectType;
  return {
    id,
    name: id,
    objectType,
    records: [],
    points: [],
    excludedObjectIds: [],
    status: "ready",
    visible: true,
    locked: false,
    color: "#2d72d2",
    style: defaultMapLayerStyle
  };
}

function aggregationConcurrencyFixture() {
  let active = 0;
  let maximumActive = 0;
  let callCount = 0;
  return {
    read: async () => {
      active += 1;
      callCount += 1;
      maximumActive = Math.max(maximumActive, active);
      try {
        await new Promise((resolve) => setTimeout(resolve, 4));
        return { totalObjects: 1, buckets: [] };
      } finally {
        active -= 1;
      }
    },
    calls: () => callCount,
    maximum: () => maximumActive
  };
}
