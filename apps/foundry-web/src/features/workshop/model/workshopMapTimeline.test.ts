import { describe, expect, it } from "vitest";
import type { WorkshopMapGeoshape, WorkshopMapPoint } from "./mapRuntime";
import type { WorkshopLocalMapLayerRuntime } from "./localMapRuntime";
import {
  workshopMapGeoshapesAtTime,
  workshopMapPointsAtTime,
  workshopMapTimelineData
} from "./workshopMapTimeline";

const firstTimestamp = "2026-01-01T00:00:00.000Z";
const secondTimestamp = "2026-01-01T00:01:00.000Z";
const thirdTimestamp = "2026-01-01T00:02:00.000Z";

describe("Workshop Map timeline", () => {
  it("builds one governed track binding and avoids duplicate line samples", () => {
    const data = workshopMapTimelineData(points(), lines(), { Vessel: "Vessels" });

    expect(data.bindings).toEqual([expect.objectContaining({
      shape: "track",
      objectTypeId: "Vessel",
      objectTypeName: "Vessels",
      trackBindingId: "reported-track"
    })]);
    expect(data.entries).toHaveLength(3);
    expect(data.entries.map((entry) => entry.timestamp)).toEqual([
      Date.parse(firstTimestamp),
      Date.parse(secondTimestamp),
      Date.parse(thirdTimestamp)
    ]);
    expect(data.extent).toEqual({
      start: Date.parse(firstTimestamp),
      end: Date.parse(thirdTimestamp)
    });
  });

  it("clips breadcrumbs and track lines at the selected time", () => {
    const selectedTime = Date.parse(secondTimestamp);

    expect(workshopMapPointsAtTime(points(), selectedTime).map((point) => point.timestamp)).toEqual([
      firstTimestamp,
      secondTimestamp
    ]);
    expect(workshopMapGeoshapesAtTime(lines(), selectedTime)).toEqual([
      expect.objectContaining({
        geometry: {
          type: "LineString",
          coordinates: [[103.8, 1.2], [103.9, 1.3]]
        },
        trackTimestamps: [firstTimestamp, secondTimestamp]
      })
    ]);
    expect(workshopMapGeoshapesAtTime(lines(), Date.parse(firstTimestamp))).toEqual([]);
  });

  it("leaves non-track geometry unchanged", () => {
    const regularPoint: WorkshopMapPoint = {
      objectId: "port",
      objectTypeId: "Port",
      title: "Port",
      position: [103.7, 1.1]
    };
    const regularShape: WorkshopMapGeoshape = {
      objectId: "zone",
      objectTypeId: "Zone",
      title: "Zone",
      geometry: { type: "Point", coordinates: [103.7, 1.1] }
    };

    expect(workshopMapPointsAtTime([regularPoint], Date.parse(firstTimestamp))).toEqual([regularPoint]);
    expect(workshopMapGeoshapesAtTime([regularShape], Date.parse(firstTimestamp))).toEqual([regularShape]);
  });

  it("adds Ontology instant and interval events to the Workshop timeline", () => {
    const eventPoint: WorkshopMapPoint = {
      objectId: "call-one",
      objectTypeId: "PortCall",
      title: "Port call one",
      layerId: "port-calls",
      position: [103.8, 1.2]
    };
    const layer = {
      id: "port-calls",
      name: "Port calls",
      objectTypeId: "PortCall",
      inputObjectSetVariableId: "port-calls",
      visible: true,
      locked: false,
      legendVisible: true,
      color: "#0f9960",
      records: [{
        id: "call-one",
        objectTypeId: "PortCall",
        title: "Port call one",
        properties: {
          arrival: firstTimestamp,
          departure: thirdTimestamp
        },
        createdAt: firstTimestamp
      }],
      selectedObjectIds: new Set<string>(),
      displays: [{ id: "position", kind: "point" }],
      tileMembership: "unavailable"
    } satisfies WorkshopLocalMapLayerRuntime;
    const data = workshopMapTimelineData(
      [eventPoint],
      [],
      { PortCall: "Port calls" },
      [layer],
      [{
        id: "PortCall",
        label: { default: "Port call" },
        properties: [
          { id: "arrival", type: "timestamp" },
          { id: "departure", type: "timestamp" }
        ],
        event: { startTimePropertyId: "arrival", endTimePropertyId: "departure" }
      } as never]
    );

    expect(data.bindings).toEqual([expect.objectContaining({
      shape: "bar",
      objectTypeName: "Port calls",
      displayId: "__ontology-event"
    })]);
    expect(data.entries).toEqual([expect.objectContaining({
      shape: "bar",
      timestamp: Date.parse(firstTimestamp),
      endTimestamp: Date.parse(thirdTimestamp),
      coordinate: [103.8, 1.2]
    })]);
    expect(data.extent).toEqual({
      start: Date.parse(firstTimestamp),
      end: Date.parse(thirdTimestamp)
    });
  });
});

function points(): WorkshopMapPoint[] {
  return [firstTimestamp, secondTimestamp, thirdTimestamp].map((timestamp, index) => ({
    objectId: "vessel-one",
    objectTypeId: "Vessel",
    title: "Vessel one",
    layerId: "vessels",
    displayId: "breadcrumbs",
    trackBindingId: "reported-track",
    trackBreadcrumb: true,
    timestamp,
    position: [103.8 + index * 0.1, 1.2 + index * 0.1],
    color: "#2d72d2"
  }));
}

function lines(): WorkshopMapGeoshape[] {
  return [{
    objectId: "vessel-one",
    objectTypeId: "Vessel",
    title: "Vessel one",
    layerId: "vessels",
    displayId: "line",
    trackBindingId: "reported-track",
    trackTimestamps: [firstTimestamp, secondTimestamp, thirdTimestamp],
    geometry: {
      type: "LineString",
      coordinates: [[103.8, 1.2], [103.9, 1.3], [104, 1.4]]
    },
    color: "#2d72d2"
  }];
}
