import { describe, expect, it } from "vitest";
import type {
  MapFunctionValueSource,
  MapLayerState,
  MapSelection
} from "../../model/shared/mapTypes";
import {
  mapFunctionLayerStyleSourcesForLayer,
  mapFunctionRecordsForSource,
  mapFunctionSelectedFieldSourcesForLayer,
  mapFunctionStyleSourcesForLayer
} from "./useMapFunctionStyleRuntime";

describe("Map Function style runtime", () => {
  it("collects distinct explicit Function sources across color, size, and rotation", () => {
    const speed = source("speed");
    const risk = source("risk");
    const layer = {
      style: {
        opacity: 1,
        color: {
          mode: "continuous",
          valueSource: speed,
          min: 0,
          max: 30,
          startColor: "#000000",
          endColor: "#ffffff"
        },
        displays: [
          {
            id: "circle-1",
            type: "circle",
            visible: true,
            radius: 7,
            radiusStyle: {
              mode: "value",
              valueSource: speed,
              mapping: "none"
            }
          },
          {
            id: "circle-2",
            type: "circle",
            visible: true,
            radius: 7,
            radiusStyle: {
              mode: "value",
              valueSource: risk,
              mapping: "none"
            }
          },
          {
            id: "icon-1",
            type: "icon",
            visible: true,
            radius: 8,
            rotation: {
              mode: "value",
              valueSource: risk,
              mapping: "none"
            }
          }
        ]
      }
    } as unknown as MapLayerState;

    expect(mapFunctionStyleSourcesForLayer(layer)).toEqual([speed, risk]);
  });

  it("collects persisted computed fields without executing duplicate sources", () => {
    const speed = source("speed");
    const layer = {
      style: {
        opacity: 1,
        computedFields: [{ id: "recommended-speed", valueSource: speed }],
        color: {
          mode: "continuous",
          valueSource: speed,
          min: 0,
          max: 30,
          startColor: "#000000",
          endColor: "#ffffff"
        },
        displays: []
      }
    } as unknown as MapLayerState;

    expect(mapFunctionStyleSourcesForLayer(layer)).toEqual([speed]);
  });

  it("runs a computed-field-only Function for selected objects instead of the whole layer", () => {
    const speed = source("speed");
    const selectedRecord = {
      objectId: "vessel-two",
      objectTypeId: "Vessel",
      properties: { name: "Two" }
    };
    const layer = {
      id: "vessels",
      objectType: { id: "Vessel" },
      records: [
        { objectId: "vessel-one", objectTypeId: "Vessel", properties: { name: "One" } },
        selectedRecord,
        { objectId: "vessel-three", objectTypeId: "Vessel", properties: { name: "Three" } }
      ],
      points: [],
      style: {
        opacity: 1,
        computedFields: [{ id: "recommended-speed", valueSource: speed }],
        color: { mode: "fixed", color: "#137cbd" },
        displays: []
      }
    } as unknown as MapLayerState;
    const selection = {
      layerId: "vessels",
      objectId: "vessel-two",
      objectTypeId: "Vessel",
      bindingId: "position",
      displayName: "Two",
      record: selectedRecord
    } as unknown as MapSelection;

    expect(mapFunctionRecordsForSource(layer, speed, [layer], [selection]))
      .toEqual([selectedRecord]);
  });

  it("keeps whole-layer execution when the same Function also drives visual styling", () => {
    const speed = source("speed");
    const layer = {
      id: "vessels",
      objectType: { id: "Vessel" },
      records: [
        { objectId: "vessel-one", objectTypeId: "Vessel", properties: {} },
        { objectId: "vessel-two", objectTypeId: "Vessel", properties: {} }
      ],
      points: [],
      style: {
        opacity: 1,
        computedFields: [{ id: "recommended-speed", valueSource: speed }],
        color: {
          mode: "continuous",
          valueSource: speed,
          min: 0,
          max: 30,
          startColor: "#000000",
          endColor: "#ffffff"
        },
        displays: []
      }
    } as unknown as MapLayerState;

    expect(mapFunctionRecordsForSource(layer, speed, [layer], []))
      .toEqual(layer.records);
  });

  it("keeps visual-style Functions out of the selection-dependent request group", () => {
    const speed = source("speed");
    const risk = source("risk");
    const layer = {
      style: {
        opacity: 1,
        computedFields: [
          { id: "recommended-speed", valueSource: speed },
          { id: "selected-risk", valueSource: risk }
        ],
        color: {
          mode: "continuous",
          valueSource: speed,
          min: 0,
          max: 30,
          startColor: "#000000",
          endColor: "#ffffff"
        },
        displays: []
      }
    } as unknown as MapLayerState;

    expect(mapFunctionSelectedFieldSourcesForLayer(layer)).toEqual([risk]);
  });

  it("treats label Functions as whole-layer visual styling", () => {
    const risk = source("risk");
    const layer = {
      style: {
        opacity: 1,
        color: { mode: "fixed" },
        displays: [{
          id: "circle-1",
          type: "circle",
          label: {
            visibility: "hover",
            rows: [{ type: "function", valueSource: risk }]
          }
        }]
      }
    } as unknown as MapLayerState;

    expect(mapFunctionLayerStyleSourcesForLayer(layer)).toEqual([risk]);
    expect(mapFunctionSelectedFieldSourcesForLayer(layer)).toEqual([]);
  });

  it("treats stroke-width Functions as whole-layer visual styling", () => {
    const width = source("width");
    const layer = {
      style: {
        opacity: 1,
        color: { mode: "fixed" },
        displays: [{
          id: "route-lines",
          type: "line-segment",
          widthStyle: { mode: "value", valueSource: width, mapping: "none" }
        }]
      }
    } as unknown as MapLayerState;

    expect(mapFunctionLayerStyleSourcesForLayer(layer)).toEqual([width]);
    expect(mapFunctionRecordsForSource(layer, width, [layer], [])).toEqual(layer.records);
  });
});

function source(outputId: string): MapFunctionValueSource {
  return {
    type: "function",
    functionId: `vessel-${outputId}`,
    version: "1.0.0",
    objectInputId: "vessels",
    outputId,
    identityPath: "objectId"
  };
}
