import { describe, expect, it } from "vitest";
import type { MapLayerState } from "../../model/shared/mapTypes";
import { mapCategoricalCountSources } from "./useMapCategoricalCounts";

describe("Map categorical counts", () => {
  it("collects only ready property-backed categorical styles", () => {
    const layers = [
      {
        id: "vessels",
        status: "ready",
        records: [{ objectId: "vessel-one" }],
        objectType: { id: "Vessel" },
        style: {
          opacity: 1,
          displays: [],
          color: {
            mode: "categorical",
            valueSource: { type: "property", propertyId: "vesselType" }
          }
        }
      },
      {
        id: "ports",
        status: "loading",
        objectType: { id: "Port" },
        style: {
          opacity: 1,
          displays: [],
          color: {
            mode: "categorical",
            valueSource: { type: "property", propertyId: "status" }
          }
        }
      },
      {
        id: "risk",
        status: "ready",
        objectType: { id: "Vessel" },
        style: {
          opacity: 1,
          displays: [],
          color: {
            mode: "categorical",
            valueSource: {
              type: "function",
              functionId: "risk",
              version: "1.0.0",
              objectInputId: "vessels",
              outputId: "riskByVessel",
              identityPath: "objectId"
            }
          }
        }
      }
    ] as unknown as MapLayerState[];

    expect(mapCategoricalCountSources(layers)).toEqual([{
      layerId: "vessels",
      objectTypeId: "Vessel",
      propertyId: "vesselType",
      filterExpression: {
        kind: "object_ids",
        objectIds: ["vessel-one"]
      }
    }]);
  });
});
