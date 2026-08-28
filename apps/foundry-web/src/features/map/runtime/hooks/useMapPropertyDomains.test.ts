import { describe, expect, it } from "vitest";
import type { MapLayerState } from "../../model/shared/mapTypes";
import {
  mapNumericPropertyDomainSources,
  mapPropertyDomainKey
} from "./useMapPropertyDomains";

describe("Map property domains", () => {
  it("requests only numeric Ontology properties used by active rendering styles", () => {
    const layers = [
      {
        id: "vessels",
        status: "ready",
        visible: false,
        records: [{ objectId: "vessel-one" }],
        objectType: {
          id: "Vessel",
          properties: [
            { id: "name", type: "string" },
            { id: "grossTonnage", type: "long" },
            { id: "speed", type: "double" },
            { id: "severity", type: "double" },
            { id: "eventMagnitude", type: "double" },
            { id: "observedAt", type: "timestamp" }
          ]
        },
        style: {
          opacity: 1,
          color: {
            mode: "continuous",
            valueSource: { type: "property", propertyId: "grossTonnage" },
            min: 0,
            max: 1,
            startColor: "#000000",
            endColor: "#ffffff"
          },
          displays: [{
            id: "point",
            type: "circle",
            visible: true,
            radius: 5,
            radiusStyle: {
              mode: "value",
              valueSource: { type: "property", propertyId: "speed" },
              mapping: "scaled",
              inputMin: 0,
              inputMax: 1,
              outputMin: 2,
              outputMax: 10
            }
          }, {
            id: "route",
            type: "line-segment",
            visible: true,
            sourceBindingId: "origin",
            targetBindingId: "destination",
            width: 2,
            widthStyle: {
              mode: "value",
              valueSource: { type: "property", propertyId: "severity" },
              mapping: "scaled",
              inputMin: 0,
              inputMax: 100,
              outputMin: 1,
              outputMax: 10
            },
            strokeStyle: "solid",
            arrows: false
          }, {
            id: "event",
            type: "timeline-event",
            visible: true,
            shape: "diamond",
            timePropertyId: "observedAt",
            color: {
              mode: "continuous",
              propertyId: "eventMagnitude",
              min: 0,
              max: 1,
              startColor: "#000000",
              endColor: "#ffffff"
            }
          }]
        }
      },
      {
        id: "weather",
        status: "loading",
        objectType: {
          id: "Weather",
          properties: [{ id: "windSpeed", type: "float" }]
        }
      }
    ] as unknown as MapLayerState[];

    expect(mapNumericPropertyDomainSources(layers)).toEqual([
      {
        layerId: "vessels",
        objectTypeId: "Vessel",
        propertyId: "grossTonnage",
        filterExpression: {
          kind: "object_ids",
          objectIds: ["vessel-one"]
        }
      },
      {
        layerId: "vessels",
        objectTypeId: "Vessel",
        propertyId: "speed",
        filterExpression: {
          kind: "object_ids",
          objectIds: ["vessel-one"]
        }
      },
      {
        layerId: "vessels",
        objectTypeId: "Vessel",
        propertyId: "severity",
        filterExpression: {
          kind: "object_ids",
          objectIds: ["vessel-one"]
        }
      },
      {
        layerId: "vessels",
        objectTypeId: "Vessel",
        propertyId: "eventMagnitude",
        filterExpression: {
          kind: "object_ids",
          objectIds: ["vessel-one"]
        }
      }
    ]);
    expect(mapPropertyDomainKey("vessels", "speed")).toBe("vessels\u0000speed");
  });

  it("does not prefetch unrelated numeric properties", () => {
    const layers = [{
      id: "vessels",
      status: "ready",
      records: [],
      objectType: {
        id: "Vessel",
        properties: [
          { id: "grossTonnage", type: "long" },
          { id: "speed", type: "double" }
        ]
      },
      style: {
        opacity: 1,
        color: { mode: "fixed" },
        displays: []
      }
    }] as unknown as MapLayerState[];

    expect(mapNumericPropertyDomainSources(layers)).toEqual([]);
  });
});
