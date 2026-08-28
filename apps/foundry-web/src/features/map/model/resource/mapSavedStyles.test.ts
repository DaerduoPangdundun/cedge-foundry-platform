import { describe, expect, it } from "vitest";
import type { MapLayerState } from "../shared/mapTypes";
import {
  MAP_DEFAULT_SAVED_STYLE_ID,
  applyMapSavedStyle,
  captureActiveMapSavedStyle,
  createMapSavedStyle
} from "./mapSavedStyles";

describe("map saved styles", () => {
  it("creates a default baseline and a named whole-map style", () => {
    const result = createMapSavedStyle(
      [],
      undefined,
      [layer("fleet", "#137cbd", 7), layer("ports", "#0f9960", 9)],
      "Traffic analysis",
      "style-traffic",
      "Default styling"
    );

    expect(result.activeSavedStyleId).toBe("style-traffic");
    expect(result.savedStyles.map(({ id, name }) => ({ id, name }))).toEqual([
      { id: MAP_DEFAULT_SAVED_STYLE_ID, name: "Default styling" },
      { id: "style-traffic", name: "Traffic analysis" }
    ]);
    expect(result.savedStyles[1]!.layers.map((snapshot) => snapshot.layerId)).toEqual([
      "fleet",
      "ports"
    ]);
  });

  it("captures edits in the active style before applying another style", () => {
    const layers = [layer("fleet", "#137cbd", 7)];
    const created = createMapSavedStyle(
      [],
      undefined,
      layers,
      "Large vessels",
      "style-large",
      "Default styling"
    );
    const edited = [layer("fleet", "#d9822b", 15)];
    const captured = captureActiveMapSavedStyle(
      created.savedStyles,
      created.activeSavedStyleId,
      edited
    );
    const restored = applyMapSavedStyle(edited, captured[0]!);

    expect(captured[1]!.layers[0]).toMatchObject({
      color: "#d9822b",
      style: { displays: [{ radius: 15 }] }
    });
    expect(restored[0]).toMatchObject({
      color: "#137cbd",
      style: { displays: [{ radius: 7 }] }
    });
  });

  it("preserves layers added after an older saved style was captured", () => {
    const base = createMapSavedStyle(
      [],
      undefined,
      [layer("fleet", "#137cbd", 7)],
      "Fleet",
      "style-fleet",
      "Default styling"
    );
    const current = [
      layer("fleet", "#d9822b", 12),
      layer("weather", "#8f398f", 5)
    ];
    const restored = applyMapSavedStyle(current, base.savedStyles[0]!);

    expect(restored[0]!.color).toBe("#137cbd");
    expect(restored[1]).toEqual(current[1]);
  });
});

function layer(
  id: string,
  color: string,
  radius: number
): MapLayerState {
  return {
    id,
    name: id,
    objectType: { id: "Vessel", properties: [] } as never,
    records: [],
    points: [],
    excludedObjectIds: [],
    status: "ready",
    visible: true,
    locked: false,
    color,
    style: {
      opacity: 1,
      displays: [{
        id: "circle-1",
        type: "circle",
        visible: true,
        radius
      }]
    }
  };
}
