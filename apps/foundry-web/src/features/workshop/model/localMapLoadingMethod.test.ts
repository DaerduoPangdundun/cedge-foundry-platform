import { describe, expect, it } from "vitest";
import type { PlatformMapObjectTileProvider } from "#shared/map-object-tiles";
import type { WorkshopMapGeometryDisplay } from "#shared/workshop";
import type { ObjectType } from "../../../shared/types";
import { mapLoadingMethodCapability } from "../../map/model/layers/mapLoadingMethod";
import { mapFunctionValueSourceKey } from "../../map/model/functions/mapFunctionStyle";
import {
  resolveWorkshopMapH3Binding,
  resolveWorkshopMapLineSegmentBindings,
  resolveWorkshopMapPointBinding,
  resolveWorkshopMapShapeBinding,
  workshopLocalMapTileLayerCandidate,
  workshopLocalMapTileLayerCandidates,
  workshopLocalMapStyleLayerCandidate,
  workshopLocalMapStyleLayerCandidates,
  workshopMapDisplayFromConfiguration,
  workshopMapLoadingMethodCapability
} from "./localMapLoadingMethod";

const display = (loadingMethod: "auto" | "tile" | "object" = "auto") => ({
  id: "position",
  kind: "point",
  geometrySource: { type: "geopoint", bindingId: "position" },
  loadingMethod
}) satisfies WorkshopMapGeometryDisplay;

function objectType(searchable = true, duplicate = false): ObjectType {
  const binding = {
    bindingId: "position",
    longitudePropertyId: "longitude",
    latitudePropertyId: "latitude",
    searchable
  };
  return {
    id: "Vessel",
    label: { default: "Vessel" },
    description: { default: "" },
    category: "entity",
    primaryKey: "id",
    displayField: "name",
    dataSources: [],
    properties: [],
    tools: [],
    spatial: {
      pointBindings: duplicate ? [binding, { ...binding }] : [binding, {
        bindingId: "destination",
        longitudePropertyId: "destinationLongitude",
        latitudePropertyId: "destinationLatitude",
        searchable
      }],
      shapeBindings: [{
        bindingId: "zone-shape",
        propertyId: "shape",
        searchable
      }],
      h3Bindings: [{ bindingId: "service-grid", propertyId: "h3Cell" }]
    }
  } as ObjectType;
}

const provider: PlatformMapObjectTileProvider = {
  providerId: "provider-one",
  objectSetId: "set-one",
  objectSetGeneratedAt: "2026-08-02T00:00:00.000Z",
  objectTypeId: "Vessel",
  bindingIds: ["position"],
  sourceId: "vessel-tiles",
  sourceLayer: "objects",
  urlTemplate: "/api/object-tiles/Vessel/{z}/{x}/{y}.mvt",
  minZoom: 0,
  maxZoom: 22,
  featureLimit: 20_000,
  refreshAfterSeconds: 30,
  coverage: {
    objectSetMembers: 2_000,
    indexedObjects: 2_000,
    spatialObjects: 2_000,
    spatialFeatures: 2_000,
    state: "available"
  }
};

describe("Workshop Map published point binding", () => {
  it("resolves an explicit canonical binding and a unique legacy property pair", () => {
    const type = objectType();
    expect(resolveWorkshopMapPointBinding(type, display())).toMatchObject({ state: "ready" });
    expect(resolveWorkshopMapPointBinding(type, {
      longitudePropertyId: "longitude",
      latitudePropertyId: "latitude"
    })).toMatchObject({ state: "ready", binding: { bindingId: "position" } });
  });

  it("resolves exact line segment and H3 bindings", () => {
    expect(resolveWorkshopMapLineSegmentBindings(objectType(), {
      sourceBindingId: "position",
      targetBindingId: "destination"
    })).toMatchObject({
      state: "ready",
      sourceBinding: { bindingId: "position" },
      targetBinding: { bindingId: "destination" }
    });
    expect(resolveWorkshopMapLineSegmentBindings(objectType(), {
      sourceBindingId: "position",
      targetBindingId: "position"
    })).toEqual({ state: "missing" });
    expect(resolveWorkshopMapH3Binding(objectType(), {
      h3BindingId: "service-grid"
    })).toMatchObject({ state: "ready", binding: { propertyId: "h3Cell" } });
  });

  it("fails closed for missing and ambiguous published bindings", () => {
    expect(resolveWorkshopMapPointBinding(objectType(), {
      geometrySource: { type: "geopoint", bindingId: "missing" }
    })).toEqual({ state: "missing" });
    expect(resolveWorkshopMapPointBinding(objectType(true, true), {
      longitudePropertyId: "longitude",
      latitudePropertyId: "latitude"
    })).toEqual({ state: "ambiguous" });
    expect(resolveWorkshopMapPointBinding(objectType(), {
      geometrySource: { type: "geoshape", bindingId: "zone-shape" }
    })).toEqual({ state: "missing" });
  });

  it("resolves canonical and legacy Geoshape bindings and rejects mismatches or non-WGS84", () => {
    expect(resolveWorkshopMapShapeBinding(objectType(), {
      geometrySource: { type: "geoshape", bindingId: "zone-shape" }
    })).toMatchObject({ state: "ready", binding: { propertyId: "shape" } });
    expect(resolveWorkshopMapShapeBinding(objectType(), {
      geoshapePropertyId: "shape"
    })).toMatchObject({ state: "ready", binding: { bindingId: "zone-shape" } });
    expect(resolveWorkshopMapShapeBinding(objectType(), {
      geometrySource: { type: "geopoint", bindingId: "position" }
    })).toEqual({ state: "missing" });
    const ambiguous = objectType();
    ambiguous.spatial!.shapeBindings!.push({
      bindingId: "other-zone-shape",
      propertyId: "shape",
      searchable: true
    });
    expect(resolveWorkshopMapShapeBinding(ambiguous, {
      geoshapePropertyId: "shape"
    })).toEqual({ state: "ambiguous" });
    expect(resolveWorkshopMapShapeBinding(objectType(), {
      geometrySource: { type: "geoshape", bindingId: "missing" }
    })).toEqual({ state: "missing" });
    const invalid = objectType();
    invalid.spatial!.shapeBindings![0]!.spatialReference = { srid: 3857 };
    expect(resolveWorkshopMapShapeBinding(invalid, {
      geometrySource: { type: "geoshape", bindingId: "zone-shape" }
    })).toEqual({ state: "invalid_spatial_reference" });
  });
});

describe("Workshop Map loading method capability", () => {
  const capability = (
    configured: "auto" | "tile" | "object",
    overrides: Partial<Parameters<typeof workshopMapLoadingMethodCapability>[0]> = {}
  ) => workshopMapLoadingMethodCapability({
    canonicalObjectType: objectType(),
    display: display(configured),
    layerId: "vessels",
    layerName: "Vessels",
    projectId: "project-one",
    tileProvider: provider,
    ...overrides
  });

  it("makes explicit Tile unavailable when Searchable is false", () => {
    expect(capability("tile", { canonicalObjectType: objectType(false) })).toMatchObject({
      effective: "unavailable",
      tileSupported: false,
      blockers: ["unsearchable_geometry"]
    });
  });

  it("makes explicit Tile unavailable when governed prerequisites are missing", () => {
    expect(capability("tile", { projectId: undefined })).toMatchObject({
      effective: "unavailable",
      blockers: expect.arrayContaining(["missing_project"])
    });
    expect(capability("tile", { canonicalObjectType: undefined })).toMatchObject({
      effective: "unavailable",
      blockers: expect.arrayContaining(["missing_canonical_object_type"])
    });
    expect(capability("tile", { tileProvider: undefined })).toMatchObject({
      effective: "unavailable",
      blockers: expect.arrayContaining(["missing_object_tile_provider"])
    });
  });

  it("lets Auto fall back to Object while Object is always available", () => {
    expect(capability("auto", { tileProvider: undefined })).toMatchObject({ effective: "object" });
    expect(capability("object", {
      canonicalObjectType: undefined,
      projectId: undefined,
      tileProvider: undefined
    })).toMatchObject({ effective: "object" });
  });
});

describe("Workshop Map tile layer adapter", () => {
  const runtimeLayer = (membership: "complete_explicit" | "unavailable") => ({
    id: "vessels",
    name: "Vessels",
    objectTypeId: "Vessel",
    inputObjectSetVariableId: "vessels",
    visible: true,
    locked: false,
    legendVisible: true,
    color: "#137cbd",
    records: [{
      id: "vessel-1",
      objectTypeId: "Vessel",
      title: "Vessel 1",
      properties: { longitude: "103.9", latitude: "1.2" },
      createdAt: "2026-08-02T00:00:00.000Z"
    }],
    selectedObjectIds: new Set<string>(),
    displays: [display("tile")],
    tileMembership: membership
  });

  it("uses complete Saved ObjectSet IDs as explicit provider membership", () => {
    expect(workshopLocalMapTileLayerCandidate(
      runtimeLayer("complete_explicit"),
      objectType()
    )).toMatchObject({
      membershipMode: "explicit",
      records: [{ objectId: "vessel-1", objectTypeId: "Vessel" }]
    });
  });

  it("does not request object tiles for visible labels or custom tooltips", () => {
    const labeledLayer = {
      ...runtimeLayer("complete_explicit"),
      displays: [{
        ...display("tile"),
        label: {
          visibility: "always" as const,
          presentation: "minimal" as const,
          rows: [{ type: "display-name" as const }],
          enableHeader: false,
          showMissingData: false
        }
      }]
    };
    expect(workshopLocalMapTileLayerCandidate(labeledLayer, objectType())).toBeNull();
    expect(workshopLocalMapStyleLayerCandidates(
      [labeledLayer],
      [objectType()],
      "project-one"
    )[0]?.style.displays).toHaveLength(1);

    expect(workshopLocalMapTileLayerCandidate({
      ...runtimeLayer("complete_explicit"),
      tooltipPropertyIds: ["status"]
    }, objectType())).toBeNull();
  });

  it("projects opacity by time and excludes it from Tile loading", () => {
    const timeLayer = {
      ...runtimeLayer("complete_explicit"),
      opacity: 0.8,
      opacityStyle: {
        mode: "time" as const,
        activeOpacity: 1,
        inactiveOpacity: 0.15,
        activeBufferSeconds: 60,
        fadeDurationSeconds: 300,
        hideUntilOccurred: true
      },
      displays: [display("tile")]
    };
    expect(workshopLocalMapStyleLayerCandidate(timeLayer, objectType())?.style)
      .toMatchObject({ opacity: 0.8, opacityStyle: timeLayer.opacityStyle });
    expect(workshopLocalMapTileLayerCandidate(timeLayer, objectType())).toBeNull();
  });

  it("preserves property-driven color style in the tile candidate", () => {
    const candidate = workshopLocalMapTileLayerCandidate({
      ...runtimeLayer("complete_explicit"),
      colorStyle: {
        mode: "categorical" as const,
        propertyId: "status",
        mapping: "manual" as const,
        manualColors: { Active: "#00a396" }
      }
    }, objectType());
    expect(candidate?.style.color).toEqual({
      mode: "categorical",
      valueSource: { type: "property", propertyId: "status" },
      mapping: "manual",
      manualColors: { Active: "#00a396" }
    });
  });

  it("preserves property-driven point radius in the tile candidate", () => {
    const candidate = workshopLocalMapTileLayerCandidate({
      ...runtimeLayer("complete_explicit"),
      displays: [{
        ...display("tile"),
        sizeStyle: {
          mode: "property" as const,
          propertyId: "speed",
          mapping: "scaled" as const,
          domainMode: "manual" as const,
          inputMin: 0,
          inputMax: 20,
          outputMin: 8,
          outputMax: 32
        }
      }]
    }, objectType());
    expect(candidate?.style.displays[0]).toMatchObject({
      type: "circle",
      radiusStyle: {
        mode: "value",
        valueSource: { type: "property", propertyId: "speed" },
        mapping: "scaled",
        inputMin: 0,
        inputMax: 20,
        outputMin: 4,
        outputMax: 16
      }
    });
  });

  it("projects cluster, icon rotation, and heatmap displays into canonical Map semantics", () => {
    const candidate = workshopLocalMapStyleLayerCandidates([{
      ...runtimeLayer("complete_explicit"),
      displays: [{
        ...display("auto"),
        markerShape: "icon" as const,
        iconSource: { type: "fixed" as const, icon: "ship" as const },
        rotation: {
          mode: "value" as const,
          valueSource: { type: "property" as const, propertyId: "heading" },
          mapping: "none" as const
        }
      }, {
        ...display("auto"),
        id: "clustered",
        markerShape: "circle" as const,
        cluster: {
          enabled: true,
          radius: 60,
          maxZoom: 12,
          aggregation: "sum" as const,
          propertyId: "risk",
          colorByValue: true,
          radiusByValue: false
        }
      }, {
        ...display("auto"),
        id: "risk-heatmap",
        kind: "heatmap" as const,
        heatmap: { intensity: 1.5, radius: 30, weightPropertyId: "risk" }
      }]
    }], [objectType()], "project-one")[0];
    expect(candidate?.style.displays).toEqual(expect.arrayContaining([
      expect.objectContaining({
        id: "position",
        type: "icon",
        iconSource: { type: "fixed", icon: "ship" },
        rotation: {
          mode: "value",
          valueSource: { type: "property", propertyId: "heading" },
          mapping: "none"
        }
      }),
      expect.objectContaining({
        id: "clustered",
        cluster: expect.objectContaining({
          enabled: true,
          radius: 60,
          maxZoom: 12,
          aggregation: "sum",
          propertyId: "risk",
          colorByValue: true,
          radiusByValue: false
        })
      }),
      expect.objectContaining({
        id: "risk-heatmap",
        type: "heatmap",
        intensity: 1.5,
        radius: 30,
        weightPropertyId: "risk"
      })
    ]));
  });

  it("projects line segment and H3 displays into canonical Map semantics", () => {
    expect(workshopMapDisplayFromConfiguration({
      id: "journey",
      kind: "line-segment",
      sourceBindingId: "position",
      targetBindingId: "destination",
      width: 4,
      strokeStyle: "dashed",
      arrows: true
    })).toMatchObject({
      id: "journey",
      type: "line-segment",
      sourceBindingId: "position",
      targetBindingId: "destination",
      width: 4,
      strokeStyle: "dashed",
      arrows: true
    });
    expect(workshopMapDisplayFromConfiguration({
      id: "grid",
      kind: "h3-hexagon",
      h3BindingId: "service-grid",
      width: 3,
      strokeStyle: "dotted",
      fill: false
    })).toMatchObject({
      id: "grid",
      type: "h3-hexagon",
      h3BindingId: "service-grid",
      width: 3,
      strokeStyle: "dotted",
      fill: false
    });
  });

  it("projects Workshop track interpolation into canonical Map semantics", () => {
    expect(workshopMapDisplayFromConfiguration({
      id: "reported-track",
      kind: "track-line",
      geometrySource: { type: "track", bindingId: "reported-track" },
      interpolationMode: "last-known",
      maxTimeGapSeconds: 900,
      loadingMethod: "object"
    })).toMatchObject({
      id: "reported-track",
      type: "track-line",
      trackBindingId: "reported-track",
      interpolationMode: "last-known",
      maxTimeGapSeconds: 900
    });
    expect(workshopMapDisplayFromConfiguration({
      id: "current-position",
      kind: "point",
      geometrySource: { type: "track", bindingId: "reported-track" },
      interpolationMode: "linear",
      maxTimeGapSeconds: 600,
      loadingMethod: "object"
    })).toMatchObject({
      id: "current-position",
      geometrySource: {
        type: "track",
        bindingId: "reported-track",
        interpolationMode: "linear",
        maxTimeGapSeconds: 600
      }
    });
  });

  it("projects automatic Function-driven stroke widths into canonical numeric styling", () => {
    const source = {
      type: "function" as const,
      functionId: "traffic-width",
      version: "1.0.0",
      objectInputId: "objects",
      outputId: "trafficByObject",
      identityPath: "objectId",
      argumentBindings: { threshold: "traffic-threshold" }
    };
    const records = [{
      objectTypeId: "Vessel",
      id: "vessel-1",
      title: "Vessel 1",
      createdAt: "2026-08-13T00:00:00.000Z",
      properties: {}
    }, {
      objectTypeId: "Vessel",
      id: "vessel-2",
      title: "Vessel 2",
      createdAt: "2026-08-13T00:00:00.000Z",
      properties: {}
    }];
    const values = {
      [mapFunctionValueSourceKey(source)]: { "vessel-1": 10, "vessel-2": 40 }
    };
    expect(workshopMapDisplayFromConfiguration({
      id: "journey",
      kind: "line-segment",
      sourceBindingId: "position",
      targetBindingId: "destination",
      widthStyle: {
        mode: "value",
        valueSource: source,
        mapping: "scaled",
        domainMode: "automatic",
        outputMin: 2,
        outputMax: 12
      }
    }, records, values)).toMatchObject({
      widthStyle: {
        mode: "value",
        valueSource: expect.objectContaining({
          functionId: "traffic-width",
          argumentBindings: { threshold: "traffic-threshold" }
        }),
        mapping: "scaled",
        inputMin: 10,
        inputMax: 40,
        outputMin: 2,
        outputMax: 12
      }
    });
  });

  it("projects Workshop label rows into the canonical Map label runtime", () => {
    expect(workshopMapDisplayFromConfiguration({
      id: "position",
      kind: "point",
      geometrySource: { type: "geopoint", bindingId: "position" },
      label: {
        visibility: "always",
        presentation: "card",
        enableHeader: true,
        showMissingData: true,
        zoom: { min: 3, max: 20 },
        rows: [{ type: "display-name" }, {
          type: "property",
          propertyId: "status",
          displayName: "Status",
          showTitle: true
        }, {
          type: "function",
          valueSource: {
            type: "function",
            functionId: "risk-style",
            version: "2.1.0",
            objectInputId: "objects",
            outputId: "riskByObject",
            identityPath: "objectId",
            argumentBindings: { threshold: "risk-threshold" }
          }
        }]
      }
    })).toMatchObject({
      type: "circle",
      label: {
        visibility: "always",
        presentation: "card",
        enableHeader: true,
        showMissingData: true,
        zoom: { min: 3, max: 20 },
        rows: [
          { type: "display-name" },
          { type: "property", propertyId: "status", showTitle: true },
          { type: "function", valueSource: expect.objectContaining({ functionId: "risk-style" }) }
        ]
      }
    });
  });

  it("projects governed Choropleth displays into canonical Map semantics", () => {
    expect(workshopMapDisplayFromConfiguration({
      id: "regions",
      kind: "choropleth",
      regionPropertyId: "regionCode",
      regionObjectTypeId: "Region",
      regionIdentityPropertyId: "code",
      regionShapeBindingId: "boundary",
      value: { kind: "standard", metric: { operation: "count" } },
      startColor: "#d6e4ff",
      endColor: "#0f4c81",
      noDataColor: "#d8e1e8",
      strokeColor: "#ffffff",
      width: 2
    })).toMatchObject({
      id: "regions",
      type: "choropleth",
      regionPropertyId: "regionCode",
      regionObjectTypeId: "Region",
      regionIdentityPropertyId: "code",
      regionShapeBindingId: "boundary",
      value: { kind: "standard", metric: { operation: "count" } },
      width: 2
    });
  });

  it("preserves governed Function sources in canonical Map styles", () => {
    const source = {
      type: "function" as const,
      functionId: "risk-style",
      version: "2.1.0",
      objectInputId: "objects",
      outputId: "riskByObject",
      identityPath: "objectId"
    };
    const candidate = workshopLocalMapTileLayerCandidate({
      ...runtimeLayer("complete_explicit"),
      colorStyle: {
        mode: "categorical" as const,
        valueSource: source,
        mapping: "automatic" as const
      },
      displays: [{
        ...display("auto"),
        sizeStyle: { mode: "property" as const, valueSource: source, mapping: "none" as const }
      }]
    }, objectType());
    expect(candidate?.style).toMatchObject({
      color: { mode: "categorical", valueSource: source },
      displays: [{ radiusStyle: { mode: "value", valueSource: source, mapping: "none" } }]
    });
    expect(mapLoadingMethodCapability(
      candidate!,
      "auto",
      candidate!.style.displays[0]!
    ).effective).toBe("object");
  });

  it("preserves selected-time sources and keeps them on object loading", () => {
    const source = { type: "time-series" as const, propertyId: "speed" };
    const candidate = workshopLocalMapTileLayerCandidate({
      ...runtimeLayer("complete_explicit"),
      colorStyle: {
        mode: "continuous" as const,
        valueSource: source,
        domainMode: "manual" as const,
        min: 0,
        max: 40,
        startColor: "#000000",
        endColor: "#ffffff"
      },
      displays: [{ ...display("auto"), sizeStyle: {
        mode: "property" as const,
        valueSource: source,
        mapping: "none" as const
      } }]
    }, objectType());
    expect(candidate?.style).toMatchObject({
      color: { valueSource: source },
      displays: [{ radiusStyle: { valueSource: source } }]
    });
    expect(mapLoadingMethodCapability(
      candidate!,
      "auto",
      candidate!.style.displays[0]!
    ).effective).toBe("object");
  });

  it("does not produce a provider candidate for partial membership or missing canonical type", () => {
    expect(workshopLocalMapTileLayerCandidate(
      runtimeLayer("unavailable"),
      objectType()
    )).toBeNull();
    expect(workshopLocalMapTileLayerCandidate(
      runtimeLayer("complete_explicit"),
      undefined
    )).toBeNull();
    expect(workshopLocalMapTileLayerCandidates(
      [runtimeLayer("complete_explicit")],
      [objectType()],
      undefined
    )).toEqual([]);
  });

  it("still projects object-rendered layers for governed Function execution", () => {
    const source = {
      type: "function" as const,
      functionId: "heading-style",
      version: "1.0.0",
      objectInputId: "objects",
      outputId: "headingByObject",
      identityPath: "objectId"
    };
    const candidates = workshopLocalMapStyleLayerCandidates(
      [{
        ...runtimeLayer("unavailable"),
        displays: [{
          ...display("object"),
          markerShape: "icon" as const,
          rotation: { mode: "value" as const, valueSource: source, mapping: "none" as const }
        }]
      }],
      [objectType()],
      "project-one"
    );
    expect(candidates).toHaveLength(1);
    expect(candidates[0]?.style.displays[0]).toMatchObject({
      type: "icon",
      loadingMethod: "object",
      rotation: { valueSource: source }
    });
  });

  it("lets an eligible fake provider drive Auto through the shared Tile capability", () => {
    const layer = workshopLocalMapTileLayerCandidate(
      { ...runtimeLayer("complete_explicit"), displays: [display("auto")] },
      objectType()
    )!;
    layer.objectTileProvider = provider;
    layer.objectTileProviderStatus = "ready";
    layer.objectTileAutoThreshold = 1;
    const tileDisplay = layer.style.displays[0]!;
    expect(mapLoadingMethodCapability(layer, "auto", tileDisplay)).toMatchObject({
      effective: "tile",
      tileSupported: true
    });
  });

  it("adapts an eligible published Geoshape binding to the shared tile runtime", () => {
    const layer = workshopLocalMapTileLayerCandidate({
      ...runtimeLayer("complete_explicit"),
      displays: [{
        id: "zone-shape",
        kind: "geoshape",
        geometrySource: { type: "geoshape", bindingId: "zone-shape" },
        geoshapePropertyId: "shape",
        zoom: { min: 4, max: 16 },
        loadingMethod: "auto"
      }]
    }, objectType())!;
    expect(layer.style.displays).toEqual([expect.objectContaining({
      id: "zone-shape",
      type: "geoshape",
      shapeBindingId: "zone-shape",
      zoom: { min: 4, max: 16 }
    })]);
    layer.objectTileProvider = { ...provider, bindingIds: ["zone-shape"] };
    layer.objectTileProviderStatus = "ready";
    layer.objectTileAutoThreshold = 1;
    expect(mapLoadingMethodCapability(layer, "auto", layer.style.displays[0]!)).toMatchObject({
      effective: "tile",
      tileSupported: true
    });
  });
});
