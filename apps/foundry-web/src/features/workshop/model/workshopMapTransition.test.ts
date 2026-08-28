import { describe, expect, it } from "vitest";
import { workshopFullMapState } from "./workshopMapTransition";

describe("Workshop full Map transition", () => {
  it("preserves automatic Function domains when transitioning to full Map", () => {
    const source = {
      type: "function" as const,
      functionId: "risk-style",
      version: "2.1.0",
      objectInputId: "objects",
      outputId: "riskByObject",
      identityPath: "objectId"
    };
    const state = workshopFullMapState({ center: [0, 0], zoom: 3 }, [{
      id: "vessels",
      name: "Vessels",
      objectTypeId: "Vessel",
      inputObjectSetVariableId: "vessels",
      visible: true,
      locked: false,
      legendVisible: true,
      colorStyle: {
        mode: "continuous",
        valueSource: source,
        domainMode: "automatic",
        startColor: "#000000",
        endColor: "#ffffff"
      },
      color: "#137cbd",
      records: [{
        id: "v1", objectTypeId: "Vessel", title: "V1", properties: {}, createdAt: "2026-01-01"
      }, {
        id: "v2", objectTypeId: "Vessel", title: "V2", properties: {}, createdAt: "2026-01-01"
      }],
      selectedObjectIds: new Set(),
      displays: [{
        id: "position",
        kind: "point",
        geometrySource: { type: "geopoint", bindingId: "position" },
        sizeStyle: {
          mode: "property",
          valueSource: source,
          mapping: "scaled",
          domainMode: "automatic",
          outputMin: 8,
          outputMax: 32
        }
      }],
      tileMembership: "unavailable"
    }], [], "project", {
      vessels: {
        "risk-style:2.1.0:objects:riskByObject:objectId": { v1: 20, v2: 80 }
      }
    });

    expect(state.layers[0]?.style).toMatchObject({
      color: { valueSource: source, min: 20, max: 80 },
      displays: [{ radiusStyle: { inputMin: 20, inputMax: 80 } }]
    });
  });

  it("materializes time-series domains at the selected Map time", () => {
    const source = { type: "time-series" as const, propertyId: "speed" };
    const records = [10, 30].map((value, index) => ({
      id: `v${index + 1}`,
      objectTypeId: "Vessel",
      title: `V${index + 1}`,
      properties: {},
      timeSeries: {
        properties: { speed: [{ timestamp: "2026-01-01T00:00:00.000Z", value }] }
      },
      createdAt: "2026-01-01"
    }));
    const state = workshopFullMapState({ center: [0, 0], zoom: 3 }, [{
      id: "vessels",
      name: "Vessels",
      objectTypeId: "Vessel",
      inputObjectSetVariableId: "vessels",
      visible: true,
      locked: false,
      legendVisible: true,
      colorStyle: {
        mode: "continuous",
        valueSource: source,
        domainMode: "automatic",
        startColor: "#000000",
        endColor: "#ffffff"
      },
      color: "#137cbd",
      records,
      selectedObjectIds: new Set(),
      displays: [{
        id: "position",
        kind: "point",
        geometrySource: { type: "geopoint", bindingId: "position" }
      }],
      tileMembership: "unavailable"
    }], [], "project", {}, Date.parse("2026-01-01T00:30:00.000Z"));

    expect(state.layers[0]?.style?.color).toMatchObject({
      valueSource: source,
      min: 10,
      max: 30
    });
  });

  it("materializes project-scoped object and overlay layers", () => {
    const state = workshopFullMapState({ center: [114.1, 22.3], zoom: 9 }, [{
      id: "vessels",
      name: "Vessels",
      objectTypeId: "Vessel",
      inputObjectSetVariableId: "vessels",
      visible: true,
      locked: false,
      legendVisible: true,
      opacity: 0.45,
      colorStyle: {
        mode: "continuous",
        propertyId: "speed",
        domainMode: "manual",
        min: 0,
        max: 30,
        startColor: "#2d72d2",
        endColor: "#c23030"
      },
      tooltipPropertyIds: ["name", "status"],
      color: "#137cbd",
      records: [{
        id: "v1",
        objectTypeId: "Vessel",
        title: "V1",
        properties: {},
        createdAt: "2026-01-01T00:00:00.000Z"
      }],
      selectedObjectIds: new Set(),
      displays: [{
        id: "position",
        kind: "point",
        geometrySource: { type: "geopoint", bindingId: "position" },
        size: 18,
        sizeStyle: {
          mode: "property",
          propertyId: "speed",
          mapping: "scaled",
          domainMode: "manual",
          inputMin: 0,
          inputMax: 30,
          outputMin: 8,
          outputMax: 32
        },
        zoom: { min: 3, max: 15 },
        legendVisible: false
      }],
      tileMembership: "unavailable"
    }], [{ resourceId: "weather", opacity: 0.4 }], "project");

    expect(state.viewport).toEqual({ longitude: 114.1, latitude: 22.3, zoom: 9 });
    expect(state.layers[0]).toMatchObject({ objectTypeId: "Vessel", includedObjectIds: ["v1"] });
    expect(state.layers[0]?.style).toMatchObject({
      opacity: 0.45,
      color: {
        mode: "continuous",
        valueSource: { type: "property", propertyId: "speed" },
        domainMode: "manual",
        min: 0,
        max: 30,
        startColor: "#2d72d2",
        endColor: "#c23030"
      },
      displays: [{
        id: "position",
        type: "circle",
        radius: 9,
        radiusStyle: {
          mode: "value",
          valueSource: { type: "property", propertyId: "speed" },
          mapping: "scaled",
          inputMin: 0,
          inputMax: 30,
          outputMin: 4,
          outputMax: 16
        },
        geometrySource: { type: "geopoint", bindingId: "position" },
        label: {
          visibility: "hover",
          rows: [
            { type: "property", propertyId: "name" },
            { type: "property", propertyId: "status" }
          ]
        }
      }],
      legend: { visible: true, hiddenEntryIds: ["position"] }
    });
    expect(state.overlays).toEqual([{
      projectId: "project",
      resourceId: "weather",
      visible: true,
      opacity: 0.4
    }]);
  });

  it("carries rich layer tooltip rows into the full Map label contract", () => {
    const state = workshopFullMapState({ center: [0, 0], zoom: 6 }, [{
      id: "vessels",
      name: "Vessels",
      objectTypeId: "Vessel",
      inputObjectSetVariableId: "vessels",
      visible: true,
      locked: false,
      legendVisible: true,
      tooltip: {
        visibility: "hover",
        presentation: "card",
        enableHeader: true,
        showMissingData: false,
        rows: [{ type: "property", propertyId: "status", showTitle: true }, {
          type: "series",
          propertyId: "speed"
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
      color: "#137cbd",
      records: [{ id: "v1", objectTypeId: "Vessel", title: "V1", properties: {}, createdAt: "" }],
      selectedObjectIds: new Set(),
      displays: [{
        id: "position",
        kind: "point",
        geometrySource: { type: "geopoint", bindingId: "position" }
      }],
      tileMembership: "unavailable"
    }], [], "project");

    expect(state.layers[0]?.style?.displays[0]).toMatchObject({
      label: {
        visibility: "hover",
        presentation: "card",
        enableHeader: true,
        rows: [{ type: "property", propertyId: "status", showTitle: true }, {
          type: "series",
          propertyId: "speed"
        }, { type: "function" }, { type: "linked-object-count" }]
      }
    });
  });

  it("preserves advanced point and heatmap displays when transitioning", () => {
    const state = workshopFullMapState({ center: [0, 0], zoom: 4 }, [{
      id: "vessels",
      name: "Vessels",
      objectTypeId: "Vessel",
      inputObjectSetVariableId: "vessels",
      visible: true,
      locked: false,
      legendVisible: true,
      color: "#137cbd",
      records: [],
      selectedObjectIds: new Set(),
      displays: [{
        id: "icons",
        kind: "point",
        geometrySource: { type: "geopoint", bindingId: "position" },
        markerShape: "icon",
        iconSource: { type: "fixed", icon: "ship" },
        rotation: { mode: "fixed", degrees: 45 }
      }, {
        id: "clusters",
        kind: "point",
        geometrySource: { type: "geopoint", bindingId: "position" },
        markerShape: "circle",
        cluster: {
          enabled: true,
          radius: 55,
          maxZoom: 13,
          aggregation: "average",
          propertyId: "speed",
          colorByValue: true,
          radiusByValue: true
        }
      }, {
        id: "density",
        kind: "heatmap",
        geometrySource: { type: "geopoint", bindingId: "position" },
        heatmap: { intensity: 2, radius: 28, weightPropertyId: "risk" }
      }],
      tileMembership: "unavailable"
    }], [], "project");
    expect(state.layers[0]?.style?.displays).toEqual(expect.arrayContaining([
      expect.objectContaining({
        id: "icons",
        type: "icon",
        iconSource: { type: "fixed", icon: "ship" },
        rotation: { mode: "fixed", degrees: 45 }
      }),
      expect.objectContaining({
        id: "clusters",
        cluster: expect.objectContaining({ enabled: true, aggregation: "average", propertyId: "speed" })
      }),
      expect.objectContaining({
        id: "density",
        type: "heatmap",
        intensity: 2,
        radius: 28,
        weightPropertyId: "risk"
      })
    ]));
  });

  it("preserves line segment and H3 displays when transitioning", () => {
    const state = workshopFullMapState({ center: [103.8, 1.3], zoom: 8 }, [{
      id: "routes",
      name: "Routes",
      objectTypeId: "Route",
      inputObjectSetVariableId: "routes",
      visible: true,
      locked: false,
      legendVisible: true,
      color: "#137cbd",
      records: [],
      selectedObjectIds: new Set(),
      displays: [{
        id: "journey",
        kind: "line-segment",
        sourceBindingId: "origin",
        targetBindingId: "destination",
        width: 4,
        strokeStyle: "dashed",
        arrows: true
      }, {
        id: "grid",
        kind: "h3-hexagon",
        h3BindingId: "service-grid",
        width: 3,
        strokeStyle: "dotted",
        fill: false
      }],
      tileMembership: "unavailable"
    }], [], "project");

    expect(state.layers[0]?.style?.displays).toEqual(expect.arrayContaining([
      expect.objectContaining({
        id: "journey",
        type: "line-segment",
        sourceBindingId: "origin",
        targetBindingId: "destination",
        arrows: true
      }),
      expect.objectContaining({
        id: "grid",
        type: "h3-hexagon",
        h3BindingId: "service-grid",
        fill: false
      })
    ]));
  });

  it("preserves governed Choropleth displays when transitioning", () => {
    const state = workshopFullMapState({ center: [0, 0], zoom: 4 }, [{
      id: "facts",
      name: "Facts",
      objectTypeId: "Observation",
      inputObjectSetVariableId: "facts",
      visible: true,
      locked: false,
      legendVisible: true,
      color: "#137cbd",
      records: [],
      selectedObjectIds: new Set(),
      displays: [{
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
        width: 1
      }],
      tileMembership: "unavailable"
    }], [], "project");

    expect(state.layers[0]?.style?.displays[0]).toMatchObject({
      id: "regions",
      type: "choropleth",
      regionObjectTypeId: "Region",
      value: { kind: "standard", metric: { operation: "count" } }
    });
  });
});
