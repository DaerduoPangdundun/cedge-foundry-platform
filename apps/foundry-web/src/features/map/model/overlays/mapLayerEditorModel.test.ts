import { describe, expect, it } from "vitest";
import {
  defaultMapLayerEditorDraft,
  mapLayerEditorBinding,
  mapLayerEditorDraftFromResource,
  mapLayerEditorReturnUrl,
  mapLayerEditorUrl,
  validateMapLayerEditorDraft
} from "./mapLayerEditorModel";

describe("Map Layer Editor model", () => {
  it("validates GeoJSON URL and inline configurations", () => {
    const urlDraft = defaultMapLayerEditorDraft();
    urlDraft.sourceUrl = "https://example.test/ports.geojson";
    expect(validateMapLayerEditorDraft(urlDraft).configuration?.source).toEqual({
      type: "geojson",
      data: "https://example.test/ports.geojson"
    });
    const inlineDraft = {
      ...urlDraft,
      useInlineGeoJson: true,
      inlineGeoJson: '{"type":"FeatureCollection","features":[]}'
    };
    expect(validateMapLayerEditorDraft(inlineDraft).errors).toEqual([]);
  });

  it("requires a vector source layer and produces MVT configuration", () => {
    const draft = defaultMapLayerEditorDraft();
    draft.sourceType = "vector";
    draft.sourceUrl = "https://example.test/tiles/{z}/{x}/{y}.pbf";
    expect(validateMapLayerEditorDraft(draft).errors).toContain("sourceLayerRequired");
    draft.displays[0]!.sourceLayer = "ports";
    expect(validateMapLayerEditorDraft(draft).configuration).toMatchObject({
      source: { type: "vector", minZoom: 0, maxZoom: 22 },
      displays: [{ sourceLayer: "ports", minZoom: 0, maxZoom: 24 }]
    });
  });

  it("restores a published raster editor draft", () => {
    const draft = mapLayerEditorDraftFromResource({
      projectId: "project-one",
      resourceId: "weather",
      name: "Weather",
      kind: "workspace",
      resourceType: "runtime-map-layer",
      status: "active",
      icon: "layers",
      section: "map",
      tags: [],
      metadata: {
        mapLayer: {
          schemaVersion: 1,
          source: {
            type: "raster",
            tiles: ["https://example.test/{z}/{x}/{y}.png"],
            tileSize: 512,
            minZoom: 2,
            maxZoom: 18
          },
          displays: [{
            id: "weather",
            type: "raster",
            opacity: 0.7,
            sampling: "nearest",
            minZoom: 3,
            maxZoom: 17
          }]
        }
      },
      createdAt: "",
      createdBy: "",
      updatedAt: "",
      updatedBy: ""
    });
    expect(draft).toMatchObject({
      sourceType: "raster",
      tileSize: 512,
      displays: [{ sampling: "nearest", opacity: 0.7 }]
    });
  });

  it("restores the object type for object-property sources", () => {
    const draft = mapLayerEditorDraftFromResource({
      projectId: "project-one",
      resourceId: "weather-layer",
      name: "Weather",
      kind: "workspace",
      resourceType: "runtime-map-layer",
      status: "active",
      icon: "layers",
      section: "map",
      tags: [],
      metadata: {
        mapLayer: {
          schemaVersion: 1,
          source: {
            type: "object-properties",
            objectTypeId: "WeatherObservation",
            longitudePropertyId: "longitude",
            latitudePropertyId: "latitude",
            labelPropertyId: "areaName",
            colorPropertyId: "airTemperatureCelsius",
            sizePropertyId: "windSpeedKnots",
            heatmapPropertyId: "rainfallMm",
            directionPropertyId: "windDirectionDegrees"
          },
          displays: []
        }
      },
      createdAt: "",
      createdBy: "",
      updatedAt: "",
      updatedBy: ""
    });
    expect(draft).toMatchObject({
      sourceType: "object-properties",
      objectTypeId: "WeatherObservation",
      longitudePropertyId: "longitude",
      latitudePropertyId: "latitude",
      labelPropertyId: "areaName",
      colorPropertyId: "airTemperatureCelsius",
      sizePropertyId: "windSpeedKnots",
      heatmapPropertyId: "rainfallMm",
      directionPropertyId: "windDirectionDegrees"
    });
  });

  it("validates Ontology object sources against the governed filter contract", () => {
    const draft = defaultMapLayerEditorDraft();
    draft.sourceType = "object";
    draft.objectTypeId = "Vessel";
    draft.objectBindingId = "current-position";
    draft.objectGeometryType = "point";
    draft.objectFilterJson = JSON.stringify({
      kind: "property",
      propertyId: "status",
      operator: "equals",
      value: "active"
    });
    expect(validateMapLayerEditorDraft(draft).configuration?.source).toMatchObject({
      type: "object",
      objectTypeId: "Vessel",
      geometryBindingId: "current-position",
      geometryType: "point"
    });
    draft.objectFilterJson = '{"kind":"unsupported"}';
    expect(validateMapLayerEditorDraft(draft).errors).toContain("invalidConfiguration");
  });

  it("builds a generic object-property source from UI selections", () => {
    const draft = defaultMapLayerEditorDraft();
    draft.sourceType = "object-properties";
    draft.displays = [];
    draft.objectTypeId = "Observation";
    draft.longitudePropertyId = "longitude";
    draft.latitudePropertyId = "latitude";
    draft.labelPropertyId = "stationName";
    draft.colorPropertyId = "temperature";
    draft.sizePropertyId = "windSpeed";
    draft.heatmapPropertyId = "rainfall";
    draft.directionPropertyId = "windDirection";
    expect(validateMapLayerEditorDraft(draft)).toMatchObject({
      errors: [],
      configuration: {
        source: {
          type: "object-properties",
          objectTypeId: "Observation",
          longitudePropertyId: "longitude",
          latitudePropertyId: "latitude",
          labelPropertyId: "stationName",
          colorPropertyId: "temperature",
          sizePropertyId: "windSpeed",
          heatmapPropertyId: "rainfall",
          directionPropertyId: "windDirection"
        },
        displays: []
      }
    });
  });

  it("accepts only valid Mapbox source and layer fragments", () => {
    const draft = defaultMapLayerEditorDraft();
    draft.sourceType = "mapbox";
    draft.displays = [];
    draft.mapboxJson = JSON.stringify({
      sources: {
        lanes: {
          type: "vector",
          tiles: ["https://example.test/{z}/{x}/{y}.pbf"]
        }
      },
      layers: [{
        id: "lanes",
        type: "line",
        source: "lanes",
        "source-layer": "shipping_lanes",
        paint: { "line-color": "#137cbd" }
      }]
    });
    expect(validateMapLayerEditorDraft(draft)).toMatchObject({
      errors: [],
      configuration: {
        source: { type: "mapbox" },
        displays: []
      }
    });
    draft.mapboxJson = "{";
    expect(validateMapLayerEditorDraft(draft).errors).toContain("invalidMapboxJson");
  });

  it("builds project file and Saved ObjectSet source references", () => {
    const fileDraft = defaultMapLayerEditorDraft();
    fileDraft.sourceType = "project-file";
    fileDraft.projectFileProjectId = "project-one";
    fileDraft.projectFileResourceId = "dataset-one";
    fileDraft.projectFileId = "ports-file";
    fileDraft.projectFileName = "ports.geojson";
    expect(validateMapLayerEditorDraft(fileDraft).configuration?.source).toEqual({
      type: "project-file",
      projectId: "project-one",
      resourceId: "dataset-one",
      fileId: "ports-file",
      fileName: "ports.geojson"
    });

    const objectSetDraft = defaultMapLayerEditorDraft();
    objectSetDraft.sourceType = "saved-object-set";
    objectSetDraft.savedObjectSetId = "saved-vessels";
    objectSetDraft.objectTypeId = "Vessel";
    objectSetDraft.objectBindingId = "current-position";
    expect(validateMapLayerEditorDraft(objectSetDraft).configuration?.source).toMatchObject({
      type: "saved-object-set",
      objectSetId: "saved-vessels",
      objectTypeId: "Vessel",
      geometryBindingId: "current-position"
    });
  });

  it("binds only Map Layer resources from URL or Files selection", () => {
    expect(mapLayerEditorBinding(null, "?projectId=p1&resourceId=l1&resourceType=runtime-map-layer"))
      .toEqual({ projectId: "p1", resourceId: "l1" });
    expect(mapLayerEditorBinding({
      payload: {
        projectId: "p2",
        resourceId: "l2",
        resourceType: "runtime-map-layer"
      }
    }, "")).toEqual({ projectId: "p2", resourceId: "l2" });
    expect(mapLayerEditorBinding({
      payload: { projectId: "p2", resourceId: "m2", resourceType: "runtime-map" }
    }, "")).toBeNull();
  });

  it("round-trips a same-origin map return URL through the editor", () => {
    const current = "http://127.0.0.1:5174/foundry/?section=map&projectId=p1&resourceId=map1&resourceType=runtime-map";
    const editor = mapLayerEditorUrl(
      current,
      { projectId: "p1", resourceId: "layer1" },
      current
    );
    expect(mapLayerEditorReturnUrl(`http://127.0.0.1:5174${editor}`)).toBe(
      "/foundry/?section=map&projectId=p1&resourceId=map1&resourceType=runtime-map"
    );
  });
});
