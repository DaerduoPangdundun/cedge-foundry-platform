import { describe, expect, it } from "vitest";
import { savedMapState } from "./mapResource";

describe("saved Map H3 display", () => {
  it("restores a bounded H3 display contract", () => {
    const state = savedMapState({
      mapState: {
        schemaVersion: 3,
        viewport: { latitude: 1.3, longitude: 103.8, zoom: 10 },
        layers: [{
          id: "pond-grid",
          objectTypeId: "PondReading",
          name: "Pond grid",
          visible: true,
          color: "#2d72d2",
          style: {
            opacity: 0.8,
            displays: [{
              id: "h3-grid",
              type: "h3-hexagon",
              visible: true,
              h3BindingId: "observation-grid",
              width: 99,
              strokeStyle: "dashed",
              fill: false,
              zoom: { min: -5, max: 30 }
            }]
          }
        }]
      }
    });
    expect(state?.layers[0]?.style?.displays[0]).toEqual({
      id: "h3-grid",
      type: "h3-hexagon",
      visible: true,
      h3BindingId: "observation-grid",
      width: 20,
      strokeStyle: "dashed",
      fill: false,
      zoom: { min: -5, max: 30 }
    });
  });

  it("rejects an H3 display without a governed binding", () => {
    const state = savedMapState({
      mapState: {
        schemaVersion: 3,
        viewport: { latitude: 1.3, longitude: 103.8, zoom: 10 },
        layers: [{
          id: "invalid-grid",
          objectTypeId: "PondReading",
          visible: true,
          color: "#2d72d2",
          style: {
            opacity: 1,
            displays: [{ id: "invalid", type: "h3-hexagon", visible: true }]
          }
        }]
      }
    });
    expect(state?.layers[0]?.style).toBeUndefined();
  });
});
