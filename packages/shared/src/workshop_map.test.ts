import { describe, expect, it } from "vitest";
import {
  normalizeWorkshopMapEditedObjectLayer,
  normalizeWorkshopMapDrawing,
  normalizeWorkshopMapObjectLayers,
  normalizeWorkshopMapOverlayLayers,
  workshopMapDisplayObjectLoadingReasons
} from "./workshop_map.js";

describe("Workshop Map drawing contract", () => {
  it("keeps official labels and custom tooltips on Object loading", () => {
    const labeledPoint = {
      id: "position",
      kind: "point" as const,
      loadingMethod: "tile" as const,
      label: {
        visibility: "hover" as const,
        presentation: "minimal" as const,
        rows: [{ type: "display-name" as const }],
        enableHeader: false,
        showMissingData: false
      }
    };
    expect(workshopMapDisplayObjectLoadingReasons(labeledPoint)).toEqual(["label"]);
    expect(normalizeWorkshopMapEditedObjectLayer({
      id: "vessels",
      inputObjectSetVariableId: "vessels",
      displays: [labeledPoint]
    }).displays?.[0]?.loadingMethod).toBe("object");

    const tooltipLayer = normalizeWorkshopMapEditedObjectLayer({
      id: "vessels",
      inputObjectSetVariableId: "vessels",
      tooltipPropertyIds: ["status"],
      displays: [{ id: "position", kind: "point", loadingMethod: "tile" }, {
        id: "zone",
        kind: "geoshape",
        loadingMethod: "tile"
      }]
    });
    expect(tooltipLayer.displays?.map((display) => display.loadingMethod)).toEqual([
      "object",
      "object"
    ]);
  });

  it("preserves Auto while marking unsupported Tile geometry as object-only", () => {
    const heatmap = { id: "density", kind: "heatmap" as const, loadingMethod: "auto" as const };
    expect(workshopMapDisplayObjectLoadingReasons(heatmap)).toEqual([
      "unsupported_geometry_kind"
    ]);
    expect(normalizeWorkshopMapEditedObjectLayer({
      id: "vessels",
      inputObjectSetVariableId: "vessels",
      displays: [heatmap]
    }).displays?.[0]?.loadingMethod).toBe("auto");
    expect(workshopMapDisplayObjectLoadingReasons({
      id: "current-position",
      kind: "point",
      geometrySource: { type: "track", bindingId: "reported-track" },
      loadingMethod: "tile"
    })).toEqual(["unsupported_geometry_kind"]);
  });

  it("preserves the official clear-after-operation and measurement configuration", () => {
    expect(normalizeWorkshopMapDrawing({
      enabled: true,
      clearShapesAfterOperation: true,
      splitOnAntimeridian: true,
      shapeEditingEnabled: true,
      geospatialObjectSearchEnabled: true,
      trackSearchEnabled: true,
      trackBreadcrumbFilterEnabled: true,
      measurements: {
        enabled: true,
        line: "segments",
        polygonPerimeter: "total",
        polygonArea: true
      }
    })).toEqual({
      enabled: true,
      clearShapesAfterOperation: true,
      splitOnAntimeridian: true,
      shapeEditingEnabled: true,
      geospatialObjectSearchEnabled: true,
      trackSearchEnabled: true,
      trackBreadcrumbFilterEnabled: true,
      measurements: {
        enabled: true,
        line: "segments",
        polygonPerimeter: "total",
        polygonArea: true
      }
    });
  });

  it("normalizes published track-line and breadcrumb display bindings", () => {
    expect(normalizeWorkshopMapObjectLayers([{
      id: "vehicles",
      inputObjectSetVariableId: "vehicles",
      displays: [{
        id: "track",
        kind: "track-line",
        geometrySource: { type: "track", bindingId: "reported-track" },
        interpolationMode: "last-known",
        maxTimeGapSeconds: 900.4,
        loadingMethod: "object"
      }, {
        id: "breadcrumbs",
        kind: "track-breadcrumb",
        geometrySource: { type: "track", bindingId: "reported-track" }
      }]
    }])?.[0]?.displays).toEqual([
      expect.objectContaining({
        kind: "track-line",
        geometrySource: { type: "track", bindingId: "reported-track" },
        interpolationMode: "last-known",
        maxTimeGapSeconds: 900
      }),
      expect.objectContaining({ kind: "track-breadcrumb", geometrySource: { type: "track", bindingId: "reported-track" } })
    ]);
  });

  it("preserves Track interpolation for point and heatmap geometry sources", () => {
    const displays = normalizeWorkshopMapObjectLayers([{
      id: "vehicles",
      inputObjectSetVariableId: "vehicles",
      displays: [{
        id: "current-position",
        kind: "point",
        geometrySource: { type: "track", bindingId: "reported-track" },
        interpolationMode: "last-known",
        maxTimeGapSeconds: 600.2
      }, {
        id: "current-density",
        kind: "heatmap",
        geometrySource: { type: "track", bindingId: "reported-track" },
        interpolationMode: "linear",
        maxTimeGapSeconds: 900
      }]
    }])?.[0]?.displays;

    expect(displays).toEqual([
      expect.objectContaining({ interpolationMode: "last-known", maxTimeGapSeconds: 600 }),
      expect.objectContaining({ interpolationMode: "linear", maxTimeGapSeconds: 900 })
    ]);
  });

  it("normalizes shared opacity, property tooltips, and geometry legend visibility", () => {
    expect(normalizeWorkshopMapObjectLayers([{
      id: "vehicles",
      inputObjectSetVariableId: "vehicles",
      opacity: 1.4,
      tooltipPropertyIds: [" name ", "status", "name", ""],
      displays: [{
        id: "position",
        kind: "point",
        visible: false,
        legendVisible: false
      }]
    }])).toEqual([{
      id: "vehicles",
      inputObjectSetVariableId: "vehicles",
      opacity: 1,
      tooltipPropertyIds: ["name", "status"],
      displays: [{
        id: "position",
        kind: "point",
        visible: false,
        legendVisible: false
      }]
    }]);
  });

  it("normalizes official opacity-by-time settings and keeps them on Object loading", () => {
    const layer = normalizeWorkshopMapObjectLayers([{
      id: "events",
      inputObjectSetVariableId: "events",
      opacity: 0.8,
      opacityStyle: {
        mode: "time",
        activeOpacity: 1.2,
        inactiveOpacity: -0.1,
        activeBufferSeconds: 60.4,
        fadeDurationSeconds: 40000000,
        hideUntilOccurred: true
      },
      displays: [{ id: "position", kind: "point", loadingMethod: "tile" }]
    }])?.[0]!;
    expect(layer.opacityStyle).toEqual({
      mode: "time",
      activeOpacity: 1,
      inactiveOpacity: 0,
      activeBufferSeconds: 60,
      fadeDurationSeconds: 31_536_000,
      hideUntilOccurred: true
    });
    expect(workshopMapDisplayObjectLoadingReasons(layer.displays![0]!, false, true))
      .toContain("time_opacity");
    expect(normalizeWorkshopMapEditedObjectLayer(layer).displays?.[0]?.loadingMethod)
      .toBe("object");
  });

  it("normalizes categorical and continuous property color styles", () => {
    expect(normalizeWorkshopMapObjectLayers([{
      id: "vessels",
      inputObjectSetVariableId: "vessels",
      colorStyle: {
        mode: "categorical",
        propertyId: " status ",
        mapping: "manual",
        manualColors: { Active: "#00a396", Invalid: "red" }
      }
    }, {
      id: "weather",
      inputObjectSetVariableId: "weather",
      colorStyle: {
        mode: "continuous",
        propertyId: "temperature",
        domainMode: "manual",
        min: -10,
        max: 40,
        startColor: "#2d72d2",
        endColor: "#c23030"
      }
    }])).toEqual([expect.objectContaining({
      colorStyle: {
        mode: "categorical",
        propertyId: "status",
        mapping: "manual",
        manualColors: { Active: "#00a396" }
      }
    }), expect.objectContaining({
      colorStyle: expect.objectContaining({
        mode: "continuous",
        propertyId: "temperature",
        min: -10,
        max: 40
      })
    })]);
  });

  it("normalizes point property size styles and clamps pixel output", () => {
    expect(normalizeWorkshopMapObjectLayers([{
      id: "vessels",
      inputObjectSetVariableId: "vessels",
      displays: [{
        id: "position",
        kind: "point",
        sizeStyle: {
          mode: "property",
          propertyId: " speed ",
          mapping: "scaled",
          domainMode: "manual",
          inputMin: 0,
          inputMax: 30,
          outputMin: 1,
          outputMax: 80
        }
      }]
    }])?.[0]?.displays?.[0]).toMatchObject({
      sizeStyle: {
        mode: "property",
        propertyId: "speed",
        mapping: "scaled",
        domainMode: "manual",
        inputMin: 0,
        inputMax: 30,
        outputMin: 3,
        outputMax: 48
      }
    });
  });

  it("normalizes official point label rows, presentation, and Function bindings", () => {
    expect(normalizeWorkshopMapObjectLayers([{
      id: "vessels",
      inputObjectSetVariableId: "vessels",
      displays: [{
        id: "position",
        kind: "point",
        label: {
          visibility: "always",
          presentation: "card",
          enableHeader: true,
          showMissingData: true,
          zoom: { min: 4, max: 18 },
          rows: [{ type: "display-name", showTitle: true }, {
            type: "property",
            propertyId: " status ",
            displayName: " Status "
          }, {
            type: "series",
            propertyId: " speed "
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
          }, {
            type: "linked-object-count",
            linkTypeId: " vessel-port ",
            linkedObjectTypeId: " Port ",
            direction: "outgoing",
            displayName: " Ports "
          }]
        }
      }]
    }])?.[0]?.displays?.[0]).toMatchObject({
      label: {
        visibility: "always",
        presentation: "card",
        enableHeader: true,
        showMissingData: true,
        zoom: { min: 4, max: 18 },
        rows: [{ type: "display-name", showTitle: true }, {
          type: "property",
          propertyId: "status",
          displayName: "Status"
        }, {
          type: "series",
          propertyId: "speed"
        }, {
          type: "function",
          valueSource: expect.objectContaining({
            functionId: "risk-style",
            argumentBindings: { threshold: "risk-threshold" }
          })
        }, {
          type: "linked-object-count",
          linkTypeId: "vessel-port",
          linkedObjectTypeId: "Port",
          direction: "outgoing",
          displayName: "Ports"
        }]
      }
    });
  });

  it("normalizes layer rich tooltip rows and promotes Tile displays to Object loading", () => {
    const layer = normalizeWorkshopMapObjectLayers([{
      id: "vessels",
      inputObjectSetVariableId: "vessels",
      tooltip: {
        visibility: "hover",
        presentation: "card",
        enableHeader: false,
        showMissingData: false,
        rows: [{ type: "property", propertyId: " status " }, {
          type: "series",
          propertyId: " speed "
        }, {
          type: "function",
          valueSource: {
            type: "function",
            functionId: "risk-label",
            version: "1.0.0",
            objectInputId: "objects",
            outputId: "riskByObject",
            identityPath: "objectId"
          }
        }, {
          type: "linked-object-count",
          linkTypeId: "vessel-port",
          linkedObjectTypeId: "Port",
          direction: "outgoing"
        }]
      },
      displays: [{ id: "position", kind: "point", loadingMethod: "tile" }]
    }])?.[0];
    expect(layer?.tooltip).toMatchObject({
      visibility: "hover",
      rows: [{ type: "property", propertyId: "status" }, {
        type: "series",
        propertyId: "speed"
      }, { type: "function" }, { type: "linked-object-count" }]
    });
    expect(normalizeWorkshopMapEditedObjectLayer(layer!).displays?.[0]?.loadingMethod)
      .toBe("object");
  });

  it("normalizes Property, Function, and Measure-driven stroke width", () => {
    expect(normalizeWorkshopMapObjectLayers([{
      id: "routes",
      inputObjectSetVariableId: "routes",
      displays: [{
        id: "journey",
        kind: "line-segment",
        sourceBindingId: "origin",
        targetBindingId: "destination",
        widthStyle: {
          mode: "value",
          valueSource: { type: "time-series", propertyId: " traffic " },
          mapping: "scaled",
          domainMode: "manual",
          inputMin: 0,
          inputMax: 100,
          outputMin: -5,
          outputMax: 50
        }
      }]
    }])?.[0]?.displays?.[0]).toMatchObject({
      widthStyle: {
        mode: "value",
        valueSource: { type: "time-series", propertyId: "traffic" },
        mapping: "scaled",
        domainMode: "manual",
        inputMin: 0,
        inputMax: 100,
        outputMin: 1,
        outputMax: 20
      }
    });
  });

  it("normalizes governed Function value sources for color and size", () => {
    const valueSource = {
      type: "function",
      functionId: "risk-style",
      version: "2.1.0",
      objectInputId: "objects",
      outputId: "riskByObject",
      identityPath: "objectId",
      argumentBindings: { threshold: "risk-threshold" }
    };
    const layer = normalizeWorkshopMapObjectLayers([{
      id: "vessels",
      inputObjectSetVariableId: "vessels",
      colorStyle: {
        mode: "categorical",
        valueSource,
        mapping: "automatic"
      },
      displays: [{
        id: "position",
        kind: "point",
        sizeStyle: { mode: "property", valueSource, mapping: "none" }
      }]
    }])?.[0];

    expect(layer?.colorStyle).toEqual({
      mode: "categorical",
      valueSource,
      mapping: "automatic"
    });
    expect(layer?.displays?.[0]?.sizeStyle).toEqual({
      mode: "property",
      valueSource,
      mapping: "none"
    });
  });

  it("normalizes cluster, icon rotation, and heatmap display contracts", () => {
    const displays = normalizeWorkshopMapObjectLayers([{
      id: "vessels",
      inputObjectSetVariableId: "vessels",
      displays: [{
        id: "direction",
        kind: "point",
        markerShape: "icon",
        iconSource: { type: "fixed", icon: "ship" },
        rotation: {
          mode: "value",
          valueSource: { type: "property", propertyId: "heading" },
          mapping: "scaled",
          inputMin: 0,
          inputMax: 360,
          outputMin: -180,
          outputMax: 180
        }
      }, {
        id: "clusters",
        kind: "point",
        markerShape: "circle",
        cluster: {
          enabled: true,
          radius: 120,
          maxZoom: 30,
          aggregation: "sum",
          propertyId: "risk",
          colorByValue: true,
          radiusByValue: false
        }
      }, {
        id: "density",
        kind: "heatmap",
        heatmap: { intensity: 8, radius: 120, weightPropertyId: "risk" }
      }]
    }])?.[0]?.displays;
    expect(displays).toEqual([
      expect.objectContaining({
        markerShape: "icon",
        iconSource: { type: "fixed", icon: "ship" },
        rotation: expect.objectContaining({ mode: "value", mapping: "scaled" })
      }),
      expect.objectContaining({
        markerShape: "circle",
        cluster: expect.objectContaining({ radius: 100, maxZoom: 24, aggregation: "sum", propertyId: "risk" })
      }),
      expect.objectContaining({
        kind: "heatmap",
        heatmap: { intensity: 5, radius: 100, weightPropertyId: "risk" }
      })
    ]);
  });

  it("normalizes line segment and H3 display contracts", () => {
    const displays = normalizeWorkshopMapObjectLayers([{
      id: "routes",
      inputObjectSetVariableId: "routes",
      displays: [{
        id: "journey",
        kind: "line-segment",
        sourceBindingId: " origin ",
        targetBindingId: " destination ",
        width: 24,
        strokeStyle: "dashed",
        arrows: true
      }, {
        id: "grid",
        kind: "h3-hexagon",
        h3BindingId: " service-grid ",
        width: -2,
        strokeStyle: "dotted",
        fill: false
      }, {
        id: "invalid-line",
        kind: "line-segment",
        sourceBindingId: "position",
        targetBindingId: "position"
      }]
    }])?.[0]?.displays;

    expect(displays).toEqual([
      expect.objectContaining({
        kind: "line-segment",
        sourceBindingId: "origin",
        targetBindingId: "destination",
        width: 20,
        strokeStyle: "dashed",
        arrows: true
      }),
      expect.objectContaining({
        kind: "h3-hexagon",
        h3BindingId: "service-grid",
        width: 1,
        strokeStyle: "dotted",
        fill: false
      }),
      expect.not.objectContaining({ sourceBindingId: expect.anything() })
    ]);
  });

  it("normalizes governed Choropleth display contracts", () => {
    expect(normalizeWorkshopMapObjectLayers([{
      id: "observations",
      inputObjectSetVariableId: "observations",
      displays: [{
        id: "regions",
        kind: "choropleth",
        regionPropertyId: " regionCode ",
        regionObjectTypeId: "Region",
        regionIdentityPropertyId: "code",
        regionShapeBindingId: "boundary",
        value: { kind: "standard", metric: { operation: "average", propertyId: "risk" } },
        startColor: "#d6e4ff",
        endColor: "#0f4c81",
        noDataColor: "#d8e1e8",
        strokeColor: "#ffffff",
        width: 30
      }]
    }])?.[0]?.displays?.[0]).toMatchObject({
      kind: "choropleth",
      regionPropertyId: "regionCode",
      regionObjectTypeId: "Region",
      regionIdentityPropertyId: "code",
      regionShapeBindingId: "boundary",
      value: { kind: "standard", metric: { operation: "average", propertyId: "risk" } },
      width: 20
    });
  });

  it("normalizes numeric time-series sources and rejects categorical use", () => {
    const layers = normalizeWorkshopMapObjectLayers([{
      id: "vessels",
      inputObjectSetVariableId: "vessels",
      colorStyle: {
        mode: "continuous",
        valueSource: { type: "time-series", propertyId: "speed" },
        startColor: "#000000",
        endColor: "#ffffff"
      },
      displays: [{
        id: "position",
        kind: "point",
        sizeStyle: {
          mode: "property",
          valueSource: { type: "time-series", propertyId: "speed" },
          mapping: "scaled"
        }
      }]
    }, {
      id: "invalid",
      inputObjectSetVariableId: "vessels",
      colorStyle: {
        mode: "categorical",
        valueSource: { type: "time-series", propertyId: "status" }
      }
    }]);

    expect(layers?.[0]).toMatchObject({
      colorStyle: { valueSource: { type: "time-series", propertyId: "speed" } },
      displays: [{ sizeStyle: { valueSource: { type: "time-series", propertyId: "speed" } } }]
    });
    expect(layers?.[1]?.colorStyle).toBeUndefined();
  });

  it("fails closed for unsupported measurement modes without dropping valid fields", () => {
    expect(normalizeWorkshopMapDrawing({
      splitOnAntimeridian: "yes",
      shapeEditingEnabled: 1,
      geospatialObjectSearchEnabled: "yes",
      measurements: {
        enabled: true,
        line: "average",
        polygonPerimeter: "segments",
        polygonArea: "yes"
      }
    })).toEqual({
      measurements: {
        enabled: true,
        polygonPerimeter: "segments"
      }
    });
  });

  it("normalizes reusable Map Layer resource references", () => {
    expect(normalizeWorkshopMapOverlayLayers([
      { resourceId: " traffic ", visible: false, opacity: 1.4, legendVisible: false },
      { resourceId: "weather", opacity: 0.35 },
      { resourceId: "traffic", opacity: 0.8 },
      { resourceId: "", opacity: 0.2 }
    ])).toEqual([
      { resourceId: "traffic", opacity: 0.8 },
      { resourceId: "weather", opacity: 0.35 }
    ]);
  });
});
