import { describe, expect, it } from "vitest";
import { createI18n } from "../../../../i18n";
import type { MapLayerState, MapSelection } from "../shared/mapTypes";
import {
  combineMapTimeExtents,
  mapPinnedTimeSeriesForSelection,
  mapTimeSeriesExtent,
  mapTimeSeriesValueAt,
  resolveMapPinnedTimeSeries
} from "./mapTimeSeries";

const samples = [
  { timestamp: "2026-08-01T00:00:00.000Z", value: 27.4 },
  { timestamp: "2026-08-01T01:00:00.000Z", value: 28.1 },
  { timestamp: "invalid", value: 99 }
];

describe("Map governed time series", () => {
  it("uses the latest real sample at or before the selected time", () => {
    expect(mapTimeSeriesValueAt(samples, Date.parse("2026-08-01T00:30:00.000Z"))?.value)
      .toBe(27.4);
    expect(mapTimeSeriesValueAt(samples, Date.parse("2026-07-31T23:00:00.000Z")))
      .toBeNull();
  });

  it("creates and resolves pins only for Ontology-declared series", () => {
    const { layer, selection } = fixture();
    const pin = mapPinnedTimeSeriesForSelection(selection, "temperature", [layer]);
    expect(pin).toMatchObject({
      layerId: "ponds",
      objectTypeId: "PondSensor",
      objectId: "sensor-7",
      propertyId: "temperature"
    });
    expect(mapPinnedTimeSeriesForSelection(selection, "undeclared", [layer])).toBeNull();
    expect(resolveMapPinnedTimeSeries([pin!], [layer], createI18n("en-US"))[0])
      .toMatchObject({ label: "Water temperature", objectLabel: "Sensor 7" });
  });

  it("derives and combines extents from valid samples without fabricated bounds", () => {
    const { layer, selection } = fixture();
    const pin = mapPinnedTimeSeriesForSelection(selection, "temperature", [layer])!;
    const resolved = resolveMapPinnedTimeSeries([pin], [layer], createI18n("en-US"));
    const extent = mapTimeSeriesExtent(resolved);
    expect(extent).toEqual({
      start: Date.parse("2026-08-01T00:00:00.000Z"),
      end: Date.parse("2026-08-01T01:00:00.000Z")
    });
    expect(combineMapTimeExtents({ start: 1, end: 2 }, { start: 0, end: 3 }))
      .toEqual({ start: 0, end: 3 });
  });
});

function fixture(): { layer: MapLayerState; selection: MapSelection } {
  const record = {
    objectTypeId: "PondSensor",
    objectId: "sensor-7",
    properties: { name: "Sensor 7" },
    timeSeries: { properties: { temperature: samples } }
  };
  const layer = {
    id: "ponds",
    name: "Pond sensors",
    color: "#2d72d2",
    objectType: {
      id: "PondSensor",
      displayField: "name",
      properties: [{ id: "temperature", label: "Water temperature", type: "double" }],
      timeSeriesProperties: [{ propertyId: "temperature", valueType: "number" }]
    },
    records: [record],
    points: [],
    excludedObjectIds: [],
    membershipMode: "all",
    status: "ready",
    visible: true,
    locked: false,
    style: { opacity: 1, displays: [] }
  } as unknown as MapLayerState;
  const point = {
    id: "ponds:sensor-7:location",
    objectTypeId: "PondSensor",
    objectId: "sensor-7",
    displayName: "Sensor 7",
    bindingId: "location",
    longitude: 103.8,
    latitude: 1.3
  };
  layer.points.push(point);
  const selection = {
    layerId: layer.id,
    objectTypeId: "PondSensor",
    objectId: "sensor-7",
    displayName: "Sensor 7",
    bindingId: "location",
    renderSource: "object",
    record,
    point
  } as unknown as MapSelection;
  return { layer, selection };
}
