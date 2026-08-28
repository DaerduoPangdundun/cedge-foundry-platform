import { describe, expect, it } from "vitest";
import { defaultMapLayerStyle, type MapLayerState } from "../../model/shared/mapTypes";
import { mapObjectRecordRuntimeDependencyKey } from "./useMapObjectRecordRuntime";
import {
  mapLayerWaitsForObjectTileDecision,
  mapObjectTileBindingIds
} from "../../model/layers/mapLoadingMethod";

describe("Map object record runtime scheduling", () => {
  it("does not cancel an active detail request when its own loading state changes", () => {
    const idle = layer("idle");
    const loading = {
      ...idle,
      objectRecordsStatus: "loading" as const,
      status: "loading" as const
    };
    const ready = {
      ...idle,
      records: [{ objectId: "vessel-1" }] as MapLayerState["records"],
      objectRecordsStatus: "ready" as const,
      status: "ready" as const
    };
    const scope = { projectId: "project-one" };

    expect(mapObjectRecordRuntimeDependencyKey([loading], scope)).toBe(
      mapObjectRecordRuntimeDependencyKey([idle], scope)
    );
    expect(mapObjectRecordRuntimeDependencyKey([ready], scope)).toBe(
      mapObjectRecordRuntimeDependencyKey([idle], scope)
    );
  });

  it("does reschedule when the tile decision or display contract changes", () => {
    const idle = layer("idle");
    const scope = { projectId: "project-one" };
    expect(mapObjectRecordRuntimeDependencyKey([{
      ...idle,
      objectTileProviderStatus: "ready"
    }], scope)).not.toBe(mapObjectRecordRuntimeDependencyKey([idle], scope));
    expect(mapObjectRecordRuntimeDependencyKey([{
      ...idle,
      style: { ...idle.style, opacity: 0.4 }
    }], scope)).not.toBe(mapObjectRecordRuntimeDependencyKey([idle], scope));
  });

  it("waits only for a compatible Auto or Tile decision", () => {
    const auto = {
      ...layer("idle"),
      objectTileProviderStatus: "loading" as const,
      style: {
        ...defaultMapLayerStyle,
        displays: [{
          ...defaultMapLayerStyle.displays[0]!,
          loadingMethod: "auto" as const
        }]
      }
    };
    expect(mapLayerWaitsForObjectTileDecision(auto)).toBe(true);
    const explicitObject = {
      ...auto,
      style: {
        ...auto.style,
        displays: auto.style.displays.map((display) => ({
          ...display,
          loadingMethod: "object" as const
        }))
      }
    };
    expect(mapLayerWaitsForObjectTileDecision(explicitObject)).toBe(false);
    expect(mapObjectTileBindingIds(explicitObject)).toEqual(["position"]);
    expect(mapObjectTileBindingIds({
      ...explicitObject,
      previewMode: "validated_draft"
    })).toEqual([]);
    expect(mapLayerWaitsForObjectTileDecision({
      ...auto,
      style: {
        ...auto.style,
        color: {
          mode: "continuous" as const,
          valueSource: {
            type: "function" as const,
            functionId: "recommended-speed",
            version: "1.0.0",
            objectInputId: "vessel",
            outputId: "speed",
            identityPath: "objectId"
          },
          min: 0,
          max: 20,
          startColor: "#137c8b",
          endColor: "#d9822b"
        }
      }
    })).toBe(false);
  });
});

function layer(objectRecordsStatus: MapLayerState["objectRecordsStatus"]): MapLayerState {
  return {
    id: "vessels",
    name: "Vessels",
    objectType: {
      id: "Vessel",
      spatial: {
        pointBindings: [{
          bindingId: "position",
          longitudePropertyId: "longitude",
          latitudePropertyId: "latitude",
          searchable: true
        }]
      }
    } as MapLayerState["objectType"],
    records: [],
    points: [],
    excludedObjectIds: [],
    membershipMode: "all",
    objectRecordsStatus,
    objectTileProviderStatus: "error",
    objectTileAutoThreshold: 1_000,
    status: "loading",
    visible: true,
    locked: false,
    color: "#2d72d2",
    style: defaultMapLayerStyle
  };
}
