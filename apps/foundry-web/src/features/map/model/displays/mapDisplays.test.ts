import { describe, expect, it } from "vitest";
import {
  defaultMapLayerStyle,
  type MapGeorectifiedImageDisplay,
  type MapGeoshapeDisplay,
  type MapH3HexagonDisplay,
  type MapPointDisplay
} from "../shared/mapTypes";
import {
  createMapDisplay,
  removeMapDisplay,
  resolvedMapDisplays,
  updateMapDisplay
} from "./mapDisplays";

describe("map point display model", () => {
  const first = defaultMapLayerStyle.displays[0] as MapPointDisplay;
  const pointObjectType = {
    id: "Point",
    spatial: {
      pointBindings: [{
        bindingId: "position",
        longitudePropertyId: "longitude",
        latitudePropertyId: "latitude"
      }]
    }
  } as Parameters<typeof createMapDisplay>[2];

  it("creates and resolves a system-backed Choropleth display", () => {
    const facts = {
      id: "PortCall",
      properties: [{ id: "countryCode", label: "Country", type: "string" }]
    } as unknown as Parameters<typeof createMapDisplay>[2];
    const regions = {
      id: "CountryRegion",
      properties: [{ id: "isoCode", label: "ISO", type: "string" }],
      spatial: {
        pointBindings: [],
        shapeBindings: [{ bindingId: "boundary", propertyId: "geometry" }]
      }
    } as unknown as Parameters<typeof createMapDisplay>[2];
    const display = createMapDisplay("choropleth", [], facts, [regions]);
    expect(display).toMatchObject({
      type: "choropleth",
      regionPropertyId: "countryCode",
      regionObjectTypeId: "CountryRegion",
      regionIdentityPropertyId: "isoCode",
      regionShapeBindingId: "boundary",
      value: { kind: "standard", metric: { operation: "count" } }
    });
    expect(resolvedMapDisplays({
      opacity: 1,
      displays: [display!]
    })[0]).toMatchObject({
      type: "choropleth",
      startColor: "#d6e4ff",
      endColor: "#0f4c81",
      zoom: { min: 0, max: 24 }
    });
  });

  it("resolves multiple displays independently", () => {
    const displays = resolvedMapDisplays({
      ...defaultMapLayerStyle,
      displays: [
        first,
        {
          id: "icon-1",
          type: "icon",
          visible: true,
          radius: 99,
          shape: "pin",
          iconSource: { type: "fixed", icon: "diamond" },
          rotation: { mode: "fixed", degrees: 45 },
          zoom: { min: 7, max: 13 },
          loadingMethod: "object",
          label: {
            visibility: "always",
            presentation: "minimal",
            rows: [{ type: "property", propertyId: "name" }],
            enableHeader: false,
            showMissingData: false
          }
        }
      ]
    });
    expect(displays).toHaveLength(2);
    expect(displays[1]).toMatchObject({
      id: "icon-1",
      type: "icon",
      radius: 24,
      shape: "pin",
      iconSource: { type: "fixed", icon: "diamond" },
      rotation: { mode: "fixed", degrees: 45 },
      zoom: { min: 7, max: 13 },
      loadingMethod: "object",
      label: {
        visibility: "always",
        rows: [{ type: "property", propertyId: "name" }]
      }
    });
  });

  it("resolves bounded clustering only for circle displays", () => {
    const [circle, icon] = resolvedMapDisplays({
      ...defaultMapLayerStyle,
      displays: [
        {
          ...first,
          cluster: {
            enabled: true,
            radius: 500,
            maxZoom: -2,
            aggregation: "count",
            colorByValue: false,
            radiusByValue: true
          }
        },
        {
          id: "icon-cluster",
          type: "icon",
          visible: true,
          radius: 8,
          cluster: {
            enabled: true,
            radius: 40,
            maxZoom: 12,
            aggregation: "sum",
            propertyId: "weight",
            colorByValue: true,
            radiusByValue: false
          }
        }
      ]
    });
    expect((circle as MapPointDisplay | undefined)?.cluster).toEqual({
      enabled: true,
      radius: 100,
      maxZoom: 0,
      aggregation: "count",
      colorByValue: false,
      radiusByValue: true
    });
    expect((icon as MapPointDisplay | undefined)?.cluster).toEqual({
      enabled: false,
      radius: 40,
      maxZoom: 12,
      aggregation: "sum",
      propertyId: "weight",
      colorByValue: true,
      radiusByValue: false
    });
  });

  it("resolves only valid numeric radius mappings", () => {
    const [scaled, direct, invalid] = resolvedMapDisplays({
      ...defaultMapLayerStyle,
      displays: [
        {
          ...first,
          id: "scaled",
          radiusStyle: {
            mode: "value",
            valueSource: { type: "property", propertyId: "speed" },
            mapping: "scaled",
            inputMin: 0,
            inputMax: 30,
            outputMin: 3,
            outputMax: 21
          }
        },
        {
          ...first,
          id: "direct",
          radiusStyle: {
            mode: "value",
            valueSource: { type: "property", propertyId: "weight" },
            mapping: "none"
          }
        },
        {
          ...first,
          id: "invalid",
          radiusStyle: {
            mode: "value",
            valueSource: { type: "property", propertyId: "speed" },
            mapping: "scaled",
            inputMin: 30,
            inputMax: 10,
            outputMin: 3,
            outputMax: 21
          }
        }
      ]
    });
    expect((scaled as MapPointDisplay).radiusStyle).toMatchObject({
      mode: "value",
      valueSource: { type: "property", propertyId: "speed" },
      mapping: "scaled"
    });
    expect((direct as MapPointDisplay).radiusStyle).toEqual({
      mode: "value",
      valueSource: { type: "property", propertyId: "weight" },
      mapping: "none"
    });
    expect((invalid as MapPointDisplay).radiusStyle).toEqual({ mode: "fixed" });
  });

  it("preserves a valid time-series radius source without derived values", () => {
    const [display] = resolvedMapDisplays({
      ...defaultMapLayerStyle,
      displays: [{
        ...first,
        radiusStyle: {
          mode: "value",
          valueSource: { type: "time-series", propertyId: "oxygen" },
          mapping: "scaled",
          inputMin: 0,
          inputMax: 10,
          outputMin: 2,
          outputMax: 12
        }
      }]
    });
    expect((display as MapPointDisplay).radiusStyle).toEqual({
      mode: "value",
      valueSource: { type: "time-series", propertyId: "oxygen" },
      mapping: "scaled",
      inputMin: 0,
      inputMax: 10,
      outputMin: 2,
      outputMax: 12
    });
  });

  it("creates stable ids and preserves at least one display", () => {
    const icon = createMapDisplay("icon", [first], pointObjectType) as MapPointDisplay;
    const next = updateMapDisplay([first, icon], icon.id, { radius: 12 });
    expect(icon.id).toBe("icon-1");
    expect((next[1] as MapPointDisplay | undefined)?.radius).toBe(12);
    expect(removeMapDisplay(next, icon.id)).toEqual([first]);
    expect(removeMapDisplay([first], first.id)).toEqual([first]);
  });

  it("creates and bounds a heatmap from point or track geometry", () => {
    const heatmap = createMapDisplay("heatmap", [first], pointObjectType);
    expect(heatmap).toMatchObject({
      id: "heatmap-1",
      type: "heatmap",
      intensity: 1,
      radius: 24,
      geometrySource: { type: "geopoint" },
      zoom: { min: 0, max: 24 }
    });
    expect(resolvedMapDisplays({
      ...defaultMapLayerStyle,
      displays: [{
        id: "density",
        type: "heatmap",
        visible: true,
        intensity: 10,
        radius: 2,
        weightPropertyId: "traffic",
        zoom: { min: 4, max: 16 }
      }]
    })[0]).toMatchObject({
      type: "heatmap",
      intensity: 3,
      radius: 5,
      weightPropertyId: "traffic",
      zoom: { min: 4, max: 16 }
    });
    expect(createMapDisplay("heatmap", [first], {
      ...pointObjectType,
      spatial: { pointBindings: [] }
    })).toBeNull();
    expect(createMapDisplay("heatmap", [first], {
      ...pointObjectType,
      spatial: {
        pointBindings: [],
        trackBindings: [{
          bindingId: "reported-track",
          latitudeTimeSeriesPropertyId: "latitudeSeries",
          longitudeTimeSeriesPropertyId: "longitudeSeries"
        }]
      }
    })).toMatchObject({
      type: "heatmap",
      geometrySource: {
        type: "track",
        bindingId: "reported-track",
        interpolationMode: "linear",
        maxTimeGapSeconds: 3600
      }
    });
  });

  it("creates point displays from an official Ontology GeoPoint property", () => {
    const ontologyGeopointType = {
      ...pointObjectType,
      properties: [{ id: "areaGeoPoint", label: "Area GeoPoint", type: "geopoint" }],
      spatial: undefined
    };

    expect(createMapDisplay("circle", [], ontologyGeopointType)).toMatchObject({
      type: "circle",
      geometrySource: {
        type: "geopoint",
        bindingId: "ontology-geopoint:areaGeoPoint"
      }
    });
    expect(createMapDisplay("heatmap", [], ontologyGeopointType)).toMatchObject({
      type: "heatmap",
      geometrySource: {
        type: "geopoint",
        bindingId: "ontology-geopoint:areaGeoPoint"
      }
    });
  });

  it("creates circles from the governed Ontology radius capability", () => {
    expect(createMapDisplay("circle", [], {
      ...pointObjectType,
      properties: [{ id: "radiusMeters", label: "Radius", type: "double" }],
      spatial: {
        ...pointObjectType.spatial!,
        radiusPropertyId: "radiusMeters"
      }
    })).toMatchObject({
      type: "circle",
      radiusStyle: { mode: "ontology-meters", propertyId: "radiusMeters" }
    });
  });

  it("creates a line segment only when two real point bindings exist", () => {
    expect(createMapDisplay("line-segment", [first], pointObjectType)).toBeNull();
    const line = createMapDisplay("line-segment", [first], {
      ...pointObjectType,
      spatial: {
        pointBindings: [
          ...pointObjectType.spatial!.pointBindings,
          {
            bindingId: "destination",
            longitudePropertyId: "destinationLongitude",
            latitudePropertyId: "destinationLatitude"
          }
        ]
      }
    });
    expect(line).toMatchObject({
      type: "line-segment",
      sourceBindingId: "position",
      targetBindingId: "destination"
    });
  });

  it("creates a timeline event only from a declared datetime property", () => {
    expect(createMapDisplay("timeline-event", [first], pointObjectType)).toBeNull();
    const timelineEvent = createMapDisplay("timeline-event", [first], {
      ...pointObjectType,
      properties: [
        { id: "observedAt", label: "Observed at", type: "datetime" }
      ]
    });
    expect(timelineEvent).toEqual({
      id: "timeline-event-1",
      type: "timeline-event",
      visible: true,
      timePropertyId: "observedAt",
      shape: "diamond",
      color: { mode: "fixed" }
    });
  });

  it("resolves only explicit diamond or complete bar timeline contracts", () => {
    expect(resolvedMapDisplays({
      ...defaultMapLayerStyle,
      displays: [{
        id: "maintenance-window",
        type: "timeline-event",
        visible: true,
        shape: "bar",
        startPropertyId: "startedAt",
        endPropertyId: "endedAt",
        color: {
          mode: "categorical",
          propertyId: "eventType",
          palette: ["#112233", "#abcdef"]
        }
      }]
    })).toEqual([{
      id: "maintenance-window",
      type: "timeline-event",
      visible: true,
      shape: "bar",
      startPropertyId: "startedAt",
      endPropertyId: "endedAt",
      color: {
        mode: "categorical",
        propertyId: "eventType",
        palette: ["#112233", "#abcdef"]
      }
    }]);
    expect(resolvedMapDisplays({
      ...defaultMapLayerStyle,
      displays: [{
        id: "incomplete-window",
        type: "timeline-event",
        visible: true,
        shape: "bar",
        startPropertyId: "startedAt",
        endPropertyId: ""
      }]
    })).toEqual([]);
  });

  it("creates track displays only from an explicit Ontology track binding", () => {
    expect(createMapDisplay("track-line", [first], pointObjectType)).toBeNull();
    const track = createMapDisplay("track-line", [first], {
      ...pointObjectType,
      spatial: {
        pointBindings: [],
        trackBindings: [{
          bindingId: "reported-track",
          latitudeTimeSeriesPropertyId: "latitudeSeries",
          longitudeTimeSeriesPropertyId: "longitudeSeries"
        }]
      }
    });
    expect(track).toMatchObject({
      id: "track-line-1",
      type: "track-line",
      trackBindingId: "reported-track",
      interpolationMode: "linear",
      maxTimeGapSeconds: 3600
    });
  });

  it("creates a point display from a track geometry source with automatic rotation", () => {
    const trackObjectType = {
      ...pointObjectType,
      spatial: {
        pointBindings: [],
        trackBindings: [{
          bindingId: "reported-track",
          latitudeTimeSeriesPropertyId: "latitudeSeries",
          longitudeTimeSeriesPropertyId: "longitudeSeries"
        }]
      }
    };
    const icon = createMapDisplay("icon", [], trackObjectType) as MapPointDisplay;
    expect(icon).toMatchObject({
      type: "icon",
      geometrySource: {
        type: "track",
        bindingId: "reported-track",
        interpolationMode: "linear",
        maxTimeGapSeconds: 3600
      },
      rotation: { mode: "automatic" }
    });
    expect(resolvedMapDisplays({
      opacity: 1,
      displays: [icon]
    })[0]).toMatchObject({
      geometrySource: { type: "track", bindingId: "reported-track" },
      rotation: { mode: "automatic" }
    });
  });

  it("creates and resolves a geoshape display from a published shape binding", () => {
    const display = createMapDisplay("geoshape", [first], {
      ...pointObjectType,
      spatial: {
        pointBindings: [],
        shapeBindings: [{ bindingId: "boundary-shape", propertyId: "boundary" }]
      }
    }) as MapGeoshapeDisplay;
    expect(display).toMatchObject({
      id: "geoshape-1",
      type: "geoshape",
      shapeBindingId: "boundary-shape",
      fill: true,
      strokeStyle: "solid"
    });
    expect(resolvedMapDisplays({
      opacity: 0.9,
      displays: [{
        ...display,
        width: 99,
        strokeStyle: "dotted",
        zoom: { min: 5, max: 15 }
      }]
    })[0]).toMatchObject({
      type: "geoshape",
      width: 20,
      strokeStyle: "dotted",
      zoom: { min: 5, max: 15 }
    });
  });

  it("creates and resolves H3 hexagons from a published H3 binding", () => {
    const display = createMapDisplay("h3-hexagon", [first], {
      id: "PondReading",
      spatial: {
        pointBindings: [],
        h3Bindings: [{ bindingId: "observation-grid", propertyId: "h3Cell" }]
      }
    } as unknown as Parameters<typeof createMapDisplay>[2]) as MapH3HexagonDisplay;
    expect(display).toMatchObject({
      id: "h3-hexagon-1",
      type: "h3-hexagon",
      h3BindingId: "observation-grid",
      fill: true
    });
    expect(resolvedMapDisplays({ opacity: 1, displays: [{
      ...display,
      width: 99,
      strokeStyle: "dashed",
      zoom: { min: -4, max: 50 }
    }]})).toEqual([expect.objectContaining({
      type: "h3-hexagon",
      width: 20,
      strokeStyle: "dashed",
      zoom: { min: 0, max: 24 }
    })]);
  });

  it("creates and resolves georectified imagery from the Ontology type class pair", () => {
    const display = createMapDisplay("georectified-image", [first], {
      ...pointObjectType,
      properties: [
        { id: "image_url", label: "Image URL", type: "string" },
        {
          id: "image_bounds",
          label: "Image bounds",
          type: "geoshape",
          typeClasses: [{ kind: "geo", name: "bounds.image_url" }]
        }
      ],
      spatial: {
        pointBindings: [],
        shapeBindings: [{ bindingId: "image-bounds", propertyId: "image_bounds" }]
      }
    }) as MapGeorectifiedImageDisplay;
    expect(display).toMatchObject({
      id: "georectified-image-1",
      type: "georectified-image",
      imageUrlPropertyId: "image_url",
      boundsPropertyId: "image_bounds",
      shapeBindingId: "image-bounds"
    });
    expect(resolvedMapDisplays({
      opacity: 0.8,
      displays: [{ ...display, zoom: { min: 4, max: 17 } }]
    })[0]).toMatchObject({
      type: "georectified-image",
      zoom: { min: 4, max: 17 }
    });
  });
});

