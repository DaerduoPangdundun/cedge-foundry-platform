import type { PlatformObjectRecord } from "#shared/objects";
import { describe, expect, it } from "vitest";
import {
  defaultMapLayerStyle,
  type MapPointDisplay,
  type MapLayerStyle
} from "../shared/mapTypes";
import {
  mapCategoricalLegendEntries,
  mapContinuousColorRenderDomain,
  mapFunctionRenderDomain,
  defaultMapLayerStyleForObjectType,
  mapIconGlyph,
  mapLineWidth,
  mapPointColor,
  mapPointIconGlyph,
  mapPointLabel,
  mapPointLabelContent,
  mapPointRadius,
  mapPointRotation,
  resolvedMapLayerStyle,
  resolvedMapZoomRange
} from "./mapLayerStyle";
import { mapFunctionValueSourceKey } from "../functions/mapFunctionStyle";

const record: PlatformObjectRecord = {
  objectTypeId: "Vessel",
  objectId: "vessel-1",
  displayName: "SEA TEST",
  properties: {
    callSign: "9VTEST",
    vesselType: "Cargo",
    speed: 10,
    nested: { ignored: true }
  }
};

function pointStyle(
  display: Partial<MapPointDisplay> = {},
  patch: Partial<MapLayerStyle> = {}
): MapLayerStyle {
  const baseDisplay = defaultMapLayerStyle.displays[0] as MapPointDisplay;
  return {
    ...defaultMapLayerStyle,
    ...patch,
    displays: [{
      ...baseDisplay,
      ...display
    }]
  };
}

describe("map layer style model", () => {
  it("defaults an official Ontology GeoPoint property to a point display", () => {
    expect(defaultMapLayerStyleForObjectType({
      id: "WeatherForecastArea",
      properties: [{ id: "areaGeoPoint", label: "Area GeoPoint", type: "geopoint" }]
    } as unknown as Parameters<typeof defaultMapLayerStyleForObjectType>[0])).toMatchObject({
      displays: [{
        type: "circle",
        geometrySource: {
          type: "geopoint",
          bindingId: "ontology-geopoint:areaGeoPoint"
        }
      }]
    });
  });

  it("defaults circles to the published Ontology radius property", () => {
    expect(defaultMapLayerStyleForObjectType({
      id: "ShrimpPond",
      properties: [{ id: "radiusMeters", label: "Radius", type: "double" }],
      spatial: {
        pointBindings: [{
          bindingId: "pond-location",
          longitudePropertyId: "longitude",
          latitudePropertyId: "latitude"
        }],
        radiusPropertyId: "radiusMeters"
      }
    } as unknown as Parameters<typeof defaultMapLayerStyleForObjectType>[0])).toMatchObject({
      displays: [{
        type: "circle",
        radiusStyle: { mode: "ontology-meters", propertyId: "radiusMeters" }
      }]
    });
  });

  it("defaults shape-only object types to a filled geoshape display", () => {
    expect(defaultMapLayerStyleForObjectType({
      id: "PortZone",
      spatial: {
        pointBindings: [],
        shapeBindings: [{ bindingId: "boundary-shape", propertyId: "boundary" }]
      }
    } as unknown as Parameters<typeof defaultMapLayerStyleForObjectType>[0])).toMatchObject({
      displays: [{
        type: "geoshape",
        shapeBindingId: "boundary-shape",
        fill: true
      }]
    });
  });

  it("normalizes invalid point display styles", () => {
    expect(resolvedMapLayerStyle(pointStyle({ radius: 99 }, { opacity: 0 }))).toMatchObject({
      radius: 24,
      opacity: 0.1,
      markerShape: "circle",
      markerZoom: { min: 0, max: 24 },
      markerLoadingMethod: "auto",
      label: { visibility: "hidden", zoom: { min: 0, max: 24 } },
      color: { mode: "fixed" }
    });
  });

  it("normalizes display zoom ranges independently", () => {
    expect(resolvedMapZoomRange({ min: -10, max: 99 })).toEqual({ min: 0, max: 24 });
    expect(resolvedMapZoomRange({ min: 12, max: 8 })).toEqual({ min: 7, max: 8 });
    expect(resolvedMapLayerStyle(pointStyle({
      zoom: { min: 4, max: 15 },
      label: {
        visibility: "always",
        presentation: "minimal",
        rows: [{ type: "display-name" }],
        enableHeader: false,
        showMissingData: false,
        zoom: { min: 10, max: 20 }
      }
    }, { opacity: 1 }))).toMatchObject({
      markerZoom: { min: 4, max: 15 },
      label: { zoom: { min: 10, max: 20 } }
    });
  });

  it("resolves configured scalar label rows without guessing nested values", () => {
    expect(mapPointLabel(record, pointStyle({
      label: {
        visibility: "always",
        presentation: "minimal",
        rows: [{ type: "property", propertyId: "callSign" }],
        enableHeader: false,
        showMissingData: false
      }
    }, { opacity: 1 }))).toBe("9VTEST");
    expect(mapPointLabel(record, pointStyle({
      label: {
        visibility: "always",
        presentation: "minimal",
        rows: [{ type: "property", propertyId: "nested" }],
        enableHeader: false,
        showMissingData: false
      }
    }, { opacity: 1 }))).toBe("");
  });

  it("renders ordered row titles from saved presentation metadata", () => {
    expect(mapPointLabelContent(record, pointStyle({
      label: {
        visibility: "always",
        presentation: "card",
        rows: [
          {
            type: "property",
            propertyId: "callSign",
            displayName: "Call sign",
            showTitle: true
          },
          { type: "display-name" }
        ],
        enableHeader: true,
        showMissingData: false
      }
    }))).toEqual({
      text: "Call sign: 9VTEST\nSEA TEST",
      header: "Call sign: 9VTEST",
      body: "SEA TEST"
    });
  });

  it("renders active linked Event counts supplied by the governed batch runtime", () => {
    const row = {
      type: "active-linked-event-count" as const,
      direction: "incoming" as const,
      linkTypeId: "portcall-vessel",
      linkedObjectTypeId: "PortCall"
    };
    expect(mapPointLabel(record, pointStyle({
      label: {
        visibility: "always",
        presentation: "minimal",
        rows: [row],
        enableHeader: false,
        showMissingData: false,
        zoom: { min: 0, max: 24 }
      }
    }), undefined, {
      "incoming:portcall-vessel:PortCall": {
        [record.objectId]: 3
      }
    })).toBe("3");
  });

  it("resolves only published time-series label values at the selected map time", () => {
    const seriesRecord: PlatformObjectRecord = {
      ...record,
      timeSeries: {
        properties: {
          oxygen: [
            { timestamp: "2026-07-28T00:00:00.000Z", value: 5.8 },
            { timestamp: "2026-07-28T01:00:00.000Z", value: 6.4 }
          ]
        }
      }
    };
    const style = pointStyle({
      label: {
        visibility: "always",
        presentation: "minimal",
        rows: [{ type: "series", propertyId: "oxygen" }],
        enableHeader: false,
        showMissingData: false
      }
    });
    const selectedTime = Date.parse("2026-07-28T00:30:00.000Z");
    expect(mapPointLabel(
      seriesRecord, style, undefined, undefined, selectedTime, new Set(["oxygen"])
    )).toBe("5.8");
    expect(mapPointLabel(
      seriesRecord, style, undefined, undefined, selectedTime, new Set()
    )).toBe("");
  });

  it("renders a versioned Function label only from governed runtime values", () => {
    const valueSource = {
      type: "function" as const,
      functionId: "vessel-risk",
      version: "1.0.0",
      objectInputId: "vessels",
      outputId: "riskByVessel",
      identityPath: "objectId"
    };
    const style = pointStyle({
      label: {
        visibility: "always",
        presentation: "minimal",
        rows: [{ type: "function", valueSource }],
        enableHeader: false,
        showMissingData: false
      }
    });
    expect(mapPointLabel(
      record,
      style,
      undefined,
      undefined,
      null,
      new Set(),
      { [mapFunctionValueSourceKey(valueSource)]: { [record.objectId]: "Elevated" } }
    )).toBe("Elevated");
    expect(mapPointLabel(record, style)).toBe("");
  });

  it("resolves official object-default, fixed, and property icon sources", () => {
    expect(mapIconGlyph("arrow-up")).toBe("▲");
    expect(mapPointIconGlyph(record, { icon: "ship" }, {
      iconSource: { type: "object-default" }
    })).toBe("⚓");
    expect(mapPointIconGlyph(record, { icon: "cube" }, {
      iconSource: { type: "fixed", icon: "diamond" }
    })).toBe("◆");
    expect(mapPointIconGlyph(record, { icon: "cube" }, {
      iconSource: { type: "property", propertyId: "vesselType" }
    })).toBe("●");
  });

  it("rotates icons from fixed and governed property values", () => {
    expect(mapPointRotation(record, {
      rotation: { mode: "fixed", degrees: -15 }
    })).toBe(345);
    expect(mapPointRotation(record, {
      rotation: {
        mode: "value",
        valueSource: { type: "property", propertyId: "speed" },
        mapping: "scaled",
        inputMin: 0,
        inputMax: 20,
        outputMin: 0,
        outputMax: 360
      }
    })).toBe(180);
  });

  it("uses stable data-driven colors and produces a matching categorical legend", () => {
    const style = pointStyle({}, {
      opacity: 1,
      color: {
        mode: "categorical" as const,
        valueSource: { type: "property" as const, propertyId: "vesselType" }
      }
    });
    const color = mapPointColor(record, style, "#000000");
    expect(color).toMatch(/^#[0-9a-f]{6}$/i);
    expect(mapCategoricalLegendEntries([
      record,
      { ...record, objectId: "vessel-2" }
    ], style, "#000000", undefined, { Cargo: 2 })).toEqual([{
      value: "Cargo",
      color,
      count: 2
    }]);
    expect(mapCategoricalLegendEntries([
      record,
      { ...record, objectId: "vessel-2" }
    ], style, "#000000")).toEqual([]);
  });

  it("supports official manual and direct categorical color mappings", () => {
    const manual = pointStyle({}, {
      opacity: 1,
      color: {
        mode: "categorical",
        valueSource: { type: "property", propertyId: "vesselType" },
        mapping: "manual",
        manualColors: {
          Cargo: "#123456",
          invalid: "red"
        }
      }
    });
    expect(mapPointColor(record, manual, "#000000")).toBe("#123456");
    expect(resolvedMapLayerStyle(manual).color).toEqual({
      mode: "categorical",
      valueSource: { type: "property", propertyId: "vesselType" },
      mapping: "manual",
      palette: expect.any(Array),
      manualColors: { Cargo: "#123456" }
    });
    expect(mapCategoricalLegendEntries(
      [record],
      manual,
      "#000000",
      undefined,
      { Cargo: 1, Tanker: 2 }
    )).toEqual([
      { value: "Cargo", color: "#123456", count: 1 },
      { value: "Tanker", color: "#000000", count: 2 }
    ]);

    const direct = pointStyle({}, {
      opacity: 1,
      color: {
        mode: "categorical",
        valueSource: { type: "property", propertyId: "vesselType" },
        mapping: "none"
      }
    });
    expect(mapPointColor({
      ...record,
      properties: { ...record.properties, vesselType: "#abcdef" }
    }, direct, "#000000")).toBe("#abcdef");
    expect(mapPointColor(record, direct, "#000000")).toBe("#000000");
  });

  it("interpolates numeric property colors from a system-provided domain", () => {
    const style = pointStyle({}, {
      opacity: 1,
      color: {
        mode: "continuous" as const,
        valueSource: { type: "property" as const, propertyId: "speed" },
        min: 0,
        max: 20,
        startColor: "#000000",
        endColor: "#ffffff"
      }
    });
    expect(mapPointColor(record, style, "#ff0000")).toBe("#808080");
  });

  it("infers automatic continuous domains from governed property, Function, and Measure data", () => {
    const automaticColor = {
      mode: "continuous" as const,
      domainMode: "automatic" as const,
      min: 0,
      max: 1,
      startColor: "#000000",
      endColor: "#ffffff"
    };
    const propertyStyle = pointStyle({}, {
      opacity: 1,
      color: {
        ...automaticColor,
        valueSource: { type: "property", propertyId: "speed" },
      }
    });
    const records = [record, {
      ...record,
      objectId: "vessel-2",
      properties: { ...record.properties, speed: 30 }
    }];
    expect(mapContinuousColorRenderDomain(records, propertyStyle)).toEqual([10, 30]);
    expect(mapContinuousColorRenderDomain(records, propertyStyle, undefined, new Set(), [0, 40]))
      .toEqual([0, 40]);

    const functionSource = {
      type: "function" as const,
      functionId: "recommended-speed",
      version: "1.0.0",
      objectInputId: "vessels",
      outputId: "speedByVessel",
      identityPath: "objectId"
    };
    const functionStyle = pointStyle({}, {
      opacity: 1,
      color: {
        ...automaticColor,
        valueSource: functionSource
      }
    });
    expect(mapContinuousColorRenderDomain(records, functionStyle, {
      [mapFunctionValueSourceKey(functionSource)]: { "vessel-1": 7, "vessel-2": 11 }
    })).toEqual([7, 11]);

    const measureRecords = records.map((candidate, index) => ({
      ...candidate,
      timeSeries: { properties: { oxygen: [{
        timestamp: `2026-07-28T0${index}:00:00.000Z`,
        value: index ? 8.4 : 5.6
      }] } }
    }));
    const measureStyle = pointStyle({}, {
      opacity: 1,
      color: {
        ...automaticColor,
        valueSource: { type: "time-series", propertyId: "oxygen" }
      }
    });
    expect(mapContinuousColorRenderDomain(
      measureRecords,
      measureStyle,
      undefined,
      new Set(["oxygen"])
    )).toEqual([5.6, 8.4]);
  });

  it("keeps an explicitly manual continuous domain stable", () => {
    const style = pointStyle({}, {
      opacity: 1,
      color: {
        mode: "continuous",
        valueSource: { type: "property", propertyId: "speed" },
        domainMode: "manual",
        min: 0,
        max: 20,
        startColor: "#000000",
        endColor: "#ffffff"
      }
    });
    expect(mapContinuousColorRenderDomain([record], style, undefined, new Set(), [10, 50]))
      .toEqual([0, 20]);
  });

  it("colors from only published time-series values at the selected map time", () => {
    const seriesRecord: PlatformObjectRecord = {
      ...record,
      timeSeries: {
        properties: {
          oxygen: [
            { timestamp: "2026-07-28T00:00:00.000Z", value: 5 },
            { timestamp: "2026-07-28T01:00:00.000Z", value: 9 }
          ]
        }
      }
    };
    const style = pointStyle({}, {
      opacity: 1,
      color: {
        mode: "continuous",
        valueSource: { type: "time-series", propertyId: "oxygen" },
        min: 0,
        max: 10,
        startColor: "#000000",
        endColor: "#ffffff"
      }
    });
    const colorAt = (timestamp: string, published = new Set(["oxygen"])) => mapPointColor(
      seriesRecord,
      style,
      "#ff0000",
      undefined,
      Date.parse(timestamp),
      published
    );
    expect(colorAt("2026-07-28T00:30:00.000Z")).toBe("#808080");
    expect(colorAt("2026-07-28T01:30:00.000Z")).toBe("#e6e6e6");
    expect(colorAt("2026-07-28T01:30:00.000Z", new Set())).toBe("#ff0000");
  });

  it("colors from an exact Function identity map without persisting derived values", () => {
    const valueSource = {
      type: "function" as const,
      functionId: "recommended-speed",
      version: "1.0.0",
      objectInputId: "vessels",
      outputId: "speedByVessel",
      identityPath: "objectId"
    };
    const style = pointStyle({}, {
      opacity: 1,
      color: {
        mode: "continuous",
        valueSource,
        min: 0,
        max: 20,
        startColor: "#000000",
        endColor: "#ffffff"
      }
    });
    const values = {
      [mapFunctionValueSourceKey(valueSource)]: { "vessel-1": 10 }
    };
    expect(mapPointColor(record, style, "#ff0000", values)).toBe("#808080");
    expect(mapFunctionRenderDomain(valueSource, values)).toEqual([10, 11]);
    expect(mapPointColor(record, style, "#ff0000")).toBe("#ff0000");
  });

  it("preserves Workshop Function argument bindings through style normalization", () => {
    const valueSource = {
      type: "function" as const,
      functionId: "recommended-speed",
      version: "1.0.0",
      objectInputId: "vessels",
      outputId: "speedByVessel",
      identityPath: "objectId",
      argumentBindings: { threshold: " threshold-variable ", empty: " " }
    };
    const style = resolvedMapLayerStyle(pointStyle({}, {
      opacity: 1,
      color: {
        mode: "continuous",
        valueSource,
        min: 0,
        max: 20,
        startColor: "#000000",
        endColor: "#ffffff"
      }
    }));

    expect(style.color).toMatchObject({
      mode: "continuous",
      valueSource: {
        type: "function",
        argumentBindings: { threshold: "threshold-variable" }
      }
    });
    expect(mapPointColor(record, style, "#ff0000", {
      [mapFunctionValueSourceKey({
        ...valueSource,
        argumentBindings: { threshold: "threshold-variable" }
      })]: { [record.objectId]: 10 }
    })).toBe("#808080");
  });

  it("maps Property, Function, and Measure values into bounded line widths", () => {
    expect(mapLineWidth(record, 2, {
      mode: "value",
      valueSource: { type: "property", propertyId: "speed" },
      mapping: "scaled",
      inputMin: 0,
      inputMax: 20,
      outputMin: 1,
      outputMax: 9
    })).toBe(5);
    const functionSource = {
      type: "function" as const,
      functionId: "line-width",
      version: "1.0.0",
      objectInputId: "objects",
      outputId: "widthByObject",
      identityPath: "objectId"
    };
    expect(mapLineWidth(record, 2, {
      mode: "value",
      valueSource: functionSource,
      mapping: "none"
    }, {
      [mapFunctionValueSourceKey(functionSource)]: { [record.objectId]: 25 }
    })).toBe(20);
    expect(mapLineWidth({
      ...record,
      timeSeries: { properties: { traffic: [{ timestamp: "2026-08-13T00:00:00Z", value: 7 }] } }
    }, 2, {
      mode: "value",
      valueSource: { type: "time-series", propertyId: "traffic" },
      mapping: "none"
    }, undefined, Date.parse("2026-08-13T01:00:00Z"), new Set(["traffic"]))).toBe(7);
  });

  it("sizes points from the same exact Function source cache", () => {
    const valueSource = {
      type: "function" as const,
      functionId: "recommended-speed",
      version: "1.0.0",
      objectInputId: "vessels",
      outputId: "speedByVessel",
      identityPath: "objectId"
    };
    const values = {
      [mapFunctionValueSourceKey(valueSource)]: { "vessel-1": 10 }
    };
    expect(mapPointRadius(record, {
      radius: 7,
      radiusStyle: {
        mode: "value",
        valueSource,
        mapping: "scaled",
        inputMin: 0,
        inputMax: 20,
        outputMin: 2,
        outputMax: 18
      }
    }, values)).toBe(10);
  });

  it("maps numeric properties to point radius with scaled and direct modes", () => {
    expect(mapPointRadius(record, {
      radius: 7,
      radiusStyle: {
        mode: "value",
        valueSource: { type: "property", propertyId: "speed" },
        mapping: "scaled",
        inputMin: 0,
        inputMax: 20,
        outputMin: 2,
        outputMax: 18
      }
    })).toBe(10);
    expect(mapPointRadius(record, {
      radius: 7,
      radiusStyle: {
        mode: "value",
        valueSource: { type: "property", propertyId: "speed" },
        mapping: "none"
      }
    })).toBe(10);
    expect(mapPointRadius(record, {
      radius: 7,
      radiusStyle: {
        mode: "value",
        valueSource: { type: "property", propertyId: "missing" },
        mapping: "none"
      }
    })).toBe(7);
  });

  it("uses governed Ontology radius meters and fails closed for invalid values", () => {
    expect(mapPointRadius({
      ...record,
      properties: { ...record.properties, radiusMeters: 125 }
    }, {
      radius: 7,
      radiusStyle: { mode: "ontology-meters", propertyId: "radiusMeters" }
    })).toBe(125);
    expect(mapPointRadius(record, {
      radius: 7,
      radiusStyle: { mode: "ontology-meters", propertyId: "radiusMeters" }
    })).toBe(0);
    expect(mapPointRadius({
      ...record,
      properties: { ...record.properties, radiusMeters: -5 }
    }, {
      radius: 7,
      radiusStyle: { mode: "ontology-meters", propertyId: "radiusMeters" }
    })).toBe(0);
  });

  it("sizes points from only published time-series values at the selected map time", () => {
    const seriesRecord: PlatformObjectRecord = {
      ...record,
      timeSeries: {
        properties: {
          oxygen: [
            { timestamp: "2026-07-28T00:00:00.000Z", value: 5 },
            { timestamp: "2026-07-28T01:00:00.000Z", value: 9 }
          ]
        }
      }
    };
    const display = {
      radius: 7,
      radiusStyle: {
        mode: "value" as const,
        valueSource: { type: "time-series" as const, propertyId: "oxygen" },
        mapping: "scaled" as const,
        inputMin: 0,
        inputMax: 10,
        outputMin: 2,
        outputMax: 12
      }
    };
    expect(mapPointRadius(
      seriesRecord,
      display,
      undefined,
      Date.parse("2026-07-28T00:30:00.000Z"),
      new Set(["oxygen"])
    )).toBe(7);
    expect(mapPointRadius(
      seriesRecord,
      display,
      undefined,
      Date.parse("2026-07-28T01:30:00.000Z"),
      new Set(["oxygen"])
    )).toBe(11);
    expect(mapPointRadius(
      seriesRecord,
      display,
      undefined,
      Date.parse("2026-07-28T01:30:00.000Z"),
      new Set()
    )).toBe(7);
  });
});

