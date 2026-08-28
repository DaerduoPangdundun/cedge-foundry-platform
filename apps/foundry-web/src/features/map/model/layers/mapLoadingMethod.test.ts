import { describe, expect, it } from "vitest";
import {
  defaultMapLayerStyle,
  type MapLayerState,
  type MapPointDisplay
} from "../shared/mapTypes";
import {
  mapLayerRequiresObjectRecords,
  mapLoadingMethodCapability,
  normalizeMapEditedTileLoadingMethods
} from "./mapLoadingMethod";

function layer(withGeometry = true): Pick<MapLayerState, "objectType"> {
  return {
    objectType: {
      id: "Vessel",
      label: { default: "Vessel" },
      description: { default: "" },
      category: "entity",
      primaryKey: "id",
      displayField: "name",
      dataSources: [],
      properties: [],
      tools: [],
      ...(withGeometry
        ? {
            spatial: {
              pointBindings: [{
              bindingId: "position",
              longitudePropertyId: "longitude",
              latitudePropertyId: "latitude",
              searchable: true
              }]
            }
          }
        : {})
    }
  };
}

describe("mapLoadingMethodCapability", () => {
  it("uses object loading when Auto has no governed object-tile provider", () => {
    expect(mapLoadingMethodCapability(layer(), "auto")).toEqual({
      configured: "auto",
      effective: "object",
      objectSupported: true,
      tileSupported: false,
      tileBlockers: ["missing_object_tile_provider"]
    });
  });

  it("enables tile loading only with geometry and an object tile provider", () => {
    const provider = {
      providerId: "provider-one",
      objectSetId: "set-one",
      objectSetGeneratedAt: "2026-07-28T00:00:00.000Z",
      objectTypeId: "Vessel",
      bindingIds: ["position"],
      sourceId: "vessel-tiles",
      sourceLayer: "objects" as const,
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
        state: "available" as const
      }
    };
    expect(mapLoadingMethodCapability(layer(), "tile", undefined, provider)).toMatchObject({
      configured: "tile",
      effective: "tile",
      tileSupported: true,
      tileBlockers: [],
      tileProvider: provider
    });
    expect(mapLoadingMethodCapability(layer(), "object", undefined, provider)).toMatchObject({
      configured: "object",
      effective: "object",
      objectSupported: true,
      tileSupported: true
    });
  });

  it("does not infer object-tile support from a basemap", () => {
    expect(mapLoadingMethodCapability(layer(false), "tile")).toMatchObject({
      effective: "unavailable",
      tileSupported: false,
      tileBlockers: ["missing_geometry", "missing_object_tile_provider"]
    });
  });

  it("fails closed when the published geometry is not Searchable", () => {
    const unsearchable = layer() as MapLayerState;
    unsearchable.objectType.spatial!.pointBindings[0]!.searchable = false;
    expect(mapLoadingMethodCapability(
      unsearchable,
      "tile",
      defaultMapLayerStyle.displays[0],
      objectTileProvider(["position"])
    )).toMatchObject({
      effective: "unavailable",
      tileSupported: false,
      tileBlockers: ["unsearchable_geometry"]
    });
  });

  it("keeps meter-accurate Ontology circles out of tiles without scalar latitude", () => {
    const value = layer(false) as MapLayerState;
    value.objectType.properties = [
      { id: "location", label: "Location", type: "geopoint" },
      { id: "radiusMeters", label: "Radius", type: "double" }
    ];
    value.objectType.spatial = {
      pointBindings: [],
      radiusPropertyId: "radiusMeters"
    };
    const display = {
      ...defaultMapLayerStyle.displays[0]!,
      geometrySource: {
        type: "geopoint" as const,
        bindingId: "ontology-geopoint:location"
      },
      radiusStyle: { mode: "ontology-meters" as const, propertyId: "radiusMeters" }
    } as MapPointDisplay;
    const capability = mapLoadingMethodCapability(
      value,
      "auto",
      display,
      objectTileProvider(["ontology-geopoint:location"]),
      1
    );
    expect(capability).toMatchObject({
      effective: "object",
      tileSupported: false
    });
    expect(capability.tileBlockers).toContain("unsupported_style");
  });

  it("rejects Tile for track-backed point geometry", () => {
    const trackLayer = layer() as MapLayerState;
    trackLayer.objectType.spatial = {
      pointBindings: [],
      trackBindings: [{
        bindingId: "reported-track",
        latitudeTimeSeriesPropertyId: "latitudeSeries",
        longitudeTimeSeriesPropertyId: "longitudeSeries"
      }]
    };
    const display = {
      id: "moving-vessel",
      type: "icon" as const,
      visible: true,
      radius: 8,
      geometrySource: {
        type: "track" as const,
        bindingId: "reported-track",
        interpolationMode: "linear" as const,
        maxTimeGapSeconds: 3600
      },
      rotation: { mode: "automatic" as const }
    };
    expect(mapLoadingMethodCapability(
      trackLayer,
      "tile",
      display,
      objectTileProvider(["reported-track"])
    )).toMatchObject({
      effective: "unavailable",
      objectSupported: true,
      tileSupported: false,
      tileBlockers: ["unsupported_geometry_kind"]
    });
  });

  it("rejects Tile for Media image icons", () => {
    const mediaLayer = layer() as MapLayerState;
    mediaLayer.objectType.properties = [{
      id: "image",
      label: { default: "Image" },
      type: "media_reference",
      mediaSourceRid: "ri.mio.main.media-set.vessels"
    }] as never;
    const display = {
      ...(defaultMapLayerStyle.displays[0] as MapPointDisplay),
      type: "icon" as const,
      geometrySource: { type: "geopoint" as const, bindingId: "position" },
      iconSource: { type: "property" as const, propertyId: "image" }
    };
    expect(mapLoadingMethodCapability(
      mediaLayer,
      "tile",
      display,
      objectTileProvider(["position"])
    )).toMatchObject({
      effective: "unavailable",
      objectSupported: true,
      tileSupported: false,
      tileBlockers: ["unsupported_style"]
    });
  });

  it("supports governed geoshape tiles and property-backed styling", () => {
    const shapeLayer = layer() as MapLayerState;
    shapeLayer.objectType.spatial = {
      pointBindings: [],
      shapeBindings: [{
        bindingId: "operating-area",
        propertyId: "geometry",
        searchable: true
      }]
    };
    const provider = objectTileProvider(["operating-area"]);
    expect(mapLoadingMethodCapability(shapeLayer, "tile", {
      id: "shape-one",
      type: "geoshape",
      visible: true,
      shapeBindingId: "operating-area",
      width: 2,
      strokeStyle: "solid",
      fill: true,
      loadingMethod: "tile"
    }, provider)).toMatchObject({
      effective: "tile",
      tileSupported: true,
      tileBlockers: []
    });

    expect(mapLoadingMethodCapability(shapeLayer, "tile", {
      id: "shape-by-severity",
      type: "geoshape",
      visible: true,
      shapeBindingId: "operating-area",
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
      fill: true,
      loadingMethod: "tile"
    }, provider)).toMatchObject({
      effective: "unavailable",
      objectSupported: true,
      tileSupported: false,
      tileBlockers: ["unsupported_style"]
    });

    const styledLayer = {
      ...layer(),
      style: {
        ...defaultMapLayerStyle,
        color: {
          mode: "continuous" as const,
          valueSource: { type: "property" as const, propertyId: "tonnage" },
          min: 0,
          max: 100_000,
          startColor: "#2d72d2",
          endColor: "#c23030"
        }
      }
    } as MapLayerState;
    expect(mapLoadingMethodCapability(
      styledLayer,
      "tile",
      styledLayer.style.displays?.[0],
      objectTileProvider(["position"])
    )).toMatchObject({
      effective: "tile",
      tileSupported: true,
      tileBlockers: []
    });
  });

  it("rejects Function-backed styling on tiles", () => {
    const functionStyledLayer = {
      ...layer(),
      style: {
        ...defaultMapLayerStyle,
        color: {
          mode: "categorical" as const,
          valueSource: {
            type: "function" as const,
            functionId: "risk-color",
            version: "1.0.0",
            objectInputId: "vessel",
            outputId: "risk",
            identityPath: "objectId"
          }
        }
      }
    } as MapLayerState;
    const display = {
      ...functionStyledLayer.style.displays![0]!,
      label: {
        visibility: "always" as const,
        presentation: "minimal" as const,
        rows: [{ type: "display-name" as const }],
        enableHeader: false,
        showMissingData: false
      }
    };
    expect(mapLoadingMethodCapability(
      functionStyledLayer,
      "tile",
      functionStyledLayer.style.displays![0],
      objectTileProvider(["position"])
    )).toMatchObject({
      effective: "unavailable",
      tileSupported: false,
      tileBlockers: ["unsupported_style"]
    });
    expect(mapLoadingMethodCapability(
      functionStyledLayer,
      "tile",
      display,
      objectTileProvider(["position"])
    )).toMatchObject({
      effective: "unavailable",
      tileSupported: false,
      tileBlockers: ["unsupported_style"]
    });

    const geoshapeLayer = {
      ...functionStyledLayer,
      objectType: {
        ...functionStyledLayer.objectType,
        spatial: {
          pointBindings: [],
          shapeBindings: [{
            bindingId: "operating-area",
            propertyId: "geometry",
            searchable: true
          }]
        }
      }
    } as MapLayerState;
    expect(mapLoadingMethodCapability(
      geoshapeLayer,
      "tile",
      {
        id: "shape-one",
        type: "geoshape",
        visible: true,
        shapeBindingId: "operating-area",
        width: 2,
        strokeStyle: "solid",
        fill: true,
        loadingMethod: "tile"
      },
      objectTileProvider(["operating-area"])
    )).toMatchObject({
      effective: "unavailable",
      tileSupported: false,
      tileBlockers: ["unsupported_style"]
    });
  });

  it("keeps selected-time series coloring on full object records", () => {
    const seriesStyledLayer = {
      ...layer(),
      style: {
        ...defaultMapLayerStyle,
        color: {
          mode: "continuous" as const,
          valueSource: { type: "time-series" as const, propertyId: "oxygen" },
          min: 0,
          max: 10,
          startColor: "#2d72d2",
          endColor: "#c23030"
        }
      }
    } as MapLayerState;
    expect(mapLoadingMethodCapability(
      seriesStyledLayer,
      "tile",
      seriesStyledLayer.style.displays[0],
      objectTileProvider(["position"])
    )).toMatchObject({
      effective: "unavailable",
      tileSupported: false,
      tileBlockers: ["unsupported_style"]
    });
    expect(mapLoadingMethodCapability(
      seriesStyledLayer,
      "auto",
      seriesStyledLayer.style.displays[0],
      objectTileProvider(["position"]),
      1
    )).toMatchObject({
      effective: "object",
      tileSupported: false,
      tileBlockers: ["unsupported_style"]
    });
  });

  it("keeps selected-time series radius styling on full object records", () => {
    const seriesRadiusLayer = {
      ...layer(),
      style: {
        ...defaultMapLayerStyle,
        displays: [{
          ...defaultMapLayerStyle.displays[0]!,
          radiusStyle: {
            mode: "value" as const,
            valueSource: { type: "time-series" as const, propertyId: "oxygen" },
            mapping: "scaled" as const,
            inputMin: 0,
            inputMax: 10,
            outputMin: 2,
            outputMax: 12
          }
        }]
      }
    } as MapLayerState;
    expect(mapLoadingMethodCapability(
      seriesRadiusLayer,
      "tile",
      seriesRadiusLayer.style.displays[0],
      objectTileProvider(["position"])
    )).toMatchObject({
      effective: "unavailable",
      tileSupported: false,
      tileBlockers: ["unsupported_style"]
    });
  });

  it("rejects labels for Tile loading and keeps them on full objects", () => {
    const labeledLayer = {
      ...layer(),
      style: {
        ...defaultMapLayerStyle,
        displays: [{
          ...defaultMapLayerStyle.displays[0]!,
          label: {
            visibility: "hover" as const,
            presentation: "minimal" as const,
            rows: [{
              type: "active-linked-event-count" as const,
              linkTypeId: "vessel-port-calls",
              linkedObjectTypeId: "PortCall",
              direction: "outgoing" as const
            }],
            enableHeader: false,
            showMissingData: false
          }
        }]
      }
    } as MapLayerState;

    expect(mapLoadingMethodCapability(
      labeledLayer,
      "tile",
      labeledLayer.style.displays[0],
      objectTileProvider(["position"])
    )).toMatchObject({
      effective: "unavailable",
      tileSupported: false,
      tileBlockers: ["unsupported_style"]
    });
    expect(mapLoadingMethodCapability(
      labeledLayer,
      "auto",
      labeledLayer.style.displays[0],
      objectTileProvider(["position"]),
      1
    )).toMatchObject({
      effective: "object",
      tileSupported: false,
      tileBlockers: ["unsupported_style"]
    });
  });
});

describe("mapLayerRequiresObjectRecords", () => {
  it("keeps a large Auto layer on tiles without loading all records", () => {
    const value = {
      ...layer(),
      id: "vessels",
      name: "Vessels",
      records: [],
      points: [],
      excludedObjectIds: [],
      membershipMode: "all",
      status: "ready",
      visible: true,
      locked: false,
      color: "#2d72d2",
      style: defaultMapLayerStyle,
      objectTileProvider: objectTileProvider(["position"]),
      objectTileProviderStatus: "ready",
      objectTileAutoThreshold: 1_000
    } as MapLayerState;

    expect(mapLayerRequiresObjectRecords(value)).toBe(false);
  });

  it("uses object loading for Function-backed styling", () => {
    const value = {
      ...layer(),
      visible: true,
      style: {
        ...defaultMapLayerStyle,
        color: {
          mode: "continuous" as const,
          valueSource: {
            type: "function" as const,
            functionId: "recommended-speed",
            version: "1.0.0",
            objectInputId: "vessels",
            outputId: "speed",
            identityPath: "objectId"
          },
          min: 0,
          max: 20,
          startColor: "#137c8b",
          endColor: "#d9822b"
        }
      },
      objectTileProvider: objectTileProvider(["position"]),
      objectTileProviderStatus: "ready",
      objectTileAutoThreshold: 1_000
    } as MapLayerState;

    expect(mapLoadingMethodCapability(
      value,
      "auto",
      value.style.displays[0],
      value.objectTileProvider,
      1_000
    ).effective).toBe("object");
    expect(mapLayerRequiresObjectRecords(value)).toBe(true);
  });

  it("loads published time-series records for a track-backed point display", () => {
    const value = {
      ...layer(),
      visible: true,
      style: {
        ...defaultMapLayerStyle,
        displays: [{
          ...defaultMapLayerStyle.displays[0]!,
          geometrySource: {
            type: "track" as const,
            bindingId: "reported-track",
            interpolationMode: "linear" as const,
            maxTimeGapSeconds: 3600
          }
        }]
      }
    } as MapLayerState;
    value.objectType.spatial = {
      pointBindings: [],
      trackBindings: [{
        bindingId: "reported-track",
        latitudeTimeSeriesPropertyId: "latitudeSeries",
        longitudeTimeSeriesPropertyId: "longitudeSeries"
      }]
    };
    expect(mapLayerRequiresObjectRecords(value)).toBe(true);
  });

  it("uses objects for small Auto layers and tiles for large Auto layers", () => {
    const value = {
      ...layer(),
      id: "vessels",
      name: "Vessels",
      records: [],
      points: [],
      excludedObjectIds: [],
      membershipMode: "all",
      status: "ready",
      visible: true,
      locked: false,
      color: "#2d72d2",
      style: {
        ...defaultMapLayerStyle,
        displays: [...(defaultMapLayerStyle.displays ?? [])]
      },
      objectTileProvider: {
        ...objectTileProvider(["position"]),
        coverage: {
          ...objectTileProvider(["position"]).coverage,
          objectSetMembers: 500
        }
      },
      objectTileProviderStatus: "ready",
      objectTileAutoThreshold: 1_000
    } as MapLayerState;

    expect(mapLoadingMethodCapability(
      value,
      "auto",
      value.style.displays[0],
      value.objectTileProvider,
      1_000
    ).effective).toBe("object");
    expect(mapLayerRequiresObjectRecords(value)).toBe(true);
    value.objectTileProvider = objectTileProvider(["position"]);
    expect(mapLoadingMethodCapability(
      value,
      "auto",
      value.style.displays[0],
      value.objectTileProvider,
      1_000
    ).effective).toBe("tile");
    expect(mapLayerRequiresObjectRecords(value)).toBe(false);
  });
});

describe("normalizeMapEditedTileLoadingMethods", () => {
  it("commits labels and their required Object loading atomically", () => {
    const baseDisplay = defaultMapLayerStyle.displays[0]!;
    if (!("label" in baseDisplay)) throw new Error("Expected a point display");
    const value = {
      ...layer(),
      id: "vessels",
      name: "Vessels",
      records: [],
      points: [],
      excludedObjectIds: [],
      membershipMode: "all",
      status: "ready",
      visible: true,
      locked: false,
      color: "#2d72d2",
      style: {
        ...defaultMapLayerStyle,
        displays: [{
          ...baseDisplay,
          loadingMethod: "tile" as const,
          label: {
            ...baseDisplay.label!,
            visibility: "hover" as const
          }
        }]
      },
      objectTileProvider: objectTileProvider(["position"]),
      objectTileProviderStatus: "ready"
    } as MapLayerState;

    const [display] = normalizeMapEditedTileLoadingMethods(value).style.displays;
    expect(display && "loadingMethod" in display ? display.loadingMethod : undefined)
      .toBe("object");
  });

  it("commits Function styling and its required Object loading atomically", () => {
    const value = {
      ...layer(),
      id: "vessels",
      name: "Vessels",
      records: [],
      points: [],
      excludedObjectIds: [],
      membershipMode: "all",
      status: "ready",
      visible: true,
      locked: false,
      color: "#2d72d2",
      style: {
        ...defaultMapLayerStyle,
        displays: [{
          ...defaultMapLayerStyle.displays[0]!,
          loadingMethod: "tile" as const
        }],
        color: {
          mode: "continuous" as const,
          valueSource: {
            type: "function" as const,
            functionId: "recommended-speed",
            version: "1.0.0",
            objectInputId: "vessels",
            outputId: "speed",
            identityPath: "objectId"
          },
          min: 0,
          max: 20,
          startColor: "#137c8b",
          endColor: "#d9822b"
        }
      },
      objectTileProvider: objectTileProvider(["position"]),
      objectTileProviderStatus: "ready"
    } as MapLayerState;

    const normalized = normalizeMapEditedTileLoadingMethods(value);
    const [display] = normalized.style.displays;

    expect(display && "loadingMethod" in display ? display.loadingMethod : undefined).toBe("object");
    expect(normalized.style.color).toEqual(value.style.color);
  });

  it("keeps explicit Tile while its compatible provider is still being resolved", () => {
    const value = {
      ...layer(),
      id: "vessels",
      name: "Vessels",
      records: [],
      points: [],
      excludedObjectIds: [],
      membershipMode: "all",
      status: "loading",
      visible: true,
      locked: false,
      color: "#2d72d2",
      style: {
        ...defaultMapLayerStyle,
        displays: [{
          ...defaultMapLayerStyle.displays[0]!,
          loadingMethod: "tile" as const
        }]
      },
      objectTileProviderStatus: "loading"
    } as MapLayerState;

    expect(normalizeMapEditedTileLoadingMethods(value)).toBe(value);
  });

  it("switches an edited Tile display to Object for unsearchable geometry", () => {
    const value = {
      ...layer(),
      id: "vessels",
      name: "Vessels",
      records: [],
      points: [],
      excludedObjectIds: [],
      membershipMode: "all",
      status: "ready",
      visible: true,
      locked: false,
      color: "#2d72d2",
      style: {
        ...defaultMapLayerStyle,
        displays: [{
          ...defaultMapLayerStyle.displays[0]!,
          loadingMethod: "tile" as const
        }]
      },
      objectTileProvider: objectTileProvider(["position"]),
      objectTileProviderStatus: "ready"
    } as MapLayerState;
    value.objectType.spatial!.pointBindings[0]!.searchable = false;

    const [display] = normalizeMapEditedTileLoadingMethods(value).style.displays;
    expect(display && "loadingMethod" in display ? display.loadingMethod : undefined).toBe("object");
  });
});

function objectTileProvider(bindingIds: string[]) {
  return {
    providerId: "provider-one",
    objectSetId: "set-one",
    objectSetGeneratedAt: "2026-07-28T00:00:00.000Z",
    objectTypeId: "Vessel",
    bindingIds,
    sourceId: "vessel-tiles",
    sourceLayer: "objects" as const,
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
      state: "available" as const
    }
  };
}
