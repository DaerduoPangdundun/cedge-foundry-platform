import { describe, expect, it } from "vitest";
import { savedMapState } from "./mapResource";

describe("map timeline resource state", () => {
  it("parses explicit timeline geometry and governed categorical color", () => {
    const state = mapState([{
      id: "observed-events",
      type: "timeline-event",
      visible: true,
      timePropertyId: "observedAt",
      shape: "diamond",
      color: {
        mode: "categorical",
        propertyId: "forecast",
        palette: ["#112233", "invalid", "#abcdef"]
      }
    }]);
    expect(state?.layers[0]?.style?.displays[0]).toEqual({
      id: "observed-events",
      type: "timeline-event",
      visible: true,
      timePropertyId: "observedAt",
      shape: "diamond",
      color: {
        mode: "categorical",
        propertyId: "forecast",
        palette: ["#112233", "#abcdef"]
      }
    });
  });

  it("parses bar geometry and rejects incomplete timeline contracts", () => {
    expect(mapState([{
      id: "movement-window",
      type: "timeline-event",
      visible: true,
      shape: "bar",
      startPropertyId: "startedAt",
      endPropertyId: "endedAt",
      color: { mode: "fixed" }
    }])?.layers[0]?.style?.displays).toEqual([{
      id: "movement-window",
      type: "timeline-event",
      visible: true,
      shape: "bar",
      startPropertyId: "startedAt",
      endPropertyId: "endedAt",
      color: { mode: "fixed" }
    }]);
    expect(mapState([{
      id: "implicit-old-event",
      type: "timeline-event",
      visible: true,
      timePropertyId: "observedAt"
    }])?.layers[0]?.style).toBeUndefined();
  });

  it("persists a validated numeric timeline color domain", () => {
    expect(mapState([{
      id: "rainfall-events",
      type: "timeline-event",
      visible: true,
      shape: "diamond",
      timePropertyId: "observedAt",
      color: {
        mode: "continuous",
        propertyId: "rainfall",
        min: 0,
        max: 100,
        startColor: "#112233",
        endColor: "#abcdef"
      }
    }])?.layers[0]?.style?.displays[0]).toMatchObject({
      color: {
        mode: "continuous",
        propertyId: "rainfall",
        min: 0,
        max: 100,
        startColor: "#112233",
        endColor: "#abcdef"
      }
    });
  });
});

function mapState(displays: unknown[]) {
  return savedMapState({
    mapState: {
      schemaVersion: 3,
      viewport: { latitude: 1.3, longitude: 103.8, zoom: 10 },
      layers: [{
        id: "layer-weather",
        objectTypeId: "WeatherObservation",
        visible: true,
        locked: false,
        color: "#2d72d2",
        style: { opacity: 0.8, displays }
      }],
      drawings: []
    }
  });
}
