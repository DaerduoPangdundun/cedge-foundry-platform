import type { PlatformProjectResourceRecord } from "#shared/projects";
import { describe, expect, it } from "vitest";
import {
  MAP_OVERLAY_RESOURCE_TYPE,
  mapOverlayFromResource,
  mapOverlayState
} from "./mapOverlays";

function resource(metadata: Record<string, unknown>): PlatformProjectResourceRecord {
  return {
    projectId: "project-one",
    resourceId: "layer-one",
    resourceType: MAP_OVERLAY_RESOURCE_TYPE,
    name: "Shipping lanes",
    kind: "workspace",
    status: "active",
    icon: "map",
    tags: ["shipping"],
    createdAt: "2026-07-25T00:00:00.000Z",
    createdBy: "operator",
    updatedAt: "2026-07-25T00:00:00.000Z",
    updatedBy: "operator",
    metadata: {
      path: "/Maritime/Operations/Map layers/Shipping lanes",
      ...metadata
    }
  };
}

describe("map overlay resources", () => {
  it("parses a governed GeoJSON layer and bounds display styling", () => {
    const overlay = mapOverlayFromResource(resource({
      mapLayer: {
        schemaVersion: 1,
        source: {
          type: "geojson",
          data: {
            type: "FeatureCollection",
            features: []
          }
        },
        displays: [{
          id: "shipping lanes",
          type: "line",
          color: "#0055aa",
          width: 99,
          opacity: -1
        }]
      }
    }));
    expect(overlay).toMatchObject({
      resourceId: "layer-one",
      discovery: {
        createdBy: "operator",
        path: "/Maritime/Operations/Map layers/Shipping lanes"
      },
      source: { type: "geojson" },
      displays: [{
        id: "shipping-lanes",
        type: "line",
        width: 20,
        opacity: 0
      }]
    });
    expect(mapOverlayState(overlay!, { visible: false, opacity: 2 })).toMatchObject({
      visible: false,
      opacity: 1
    });
  });

  it("supports HTTPS raster tiles with explicit raster displays", () => {
    expect(mapOverlayFromResource(resource({
      mapLayer: {
        schemaVersion: 1,
        source: {
          type: "raster",
          tiles: ["https://tiles.example.test/{z}/{x}/{y}.png"],
          tileSize: 512,
          minZoom: 2,
          maxZoom: 18
        },
        displays: [{ id: "imagery", type: "raster", opacity: 0.7 }]
      }
    }))).toMatchObject({
      source: { type: "raster", tileSize: 512, minZoom: 2, maxZoom: 18 },
      displays: [{ type: "raster", opacity: 0.7 }]
    });
  });

  it("parses governed Ontology object layers and optional filters", () => {
    expect(mapOverlayFromResource(resource({
      mapLayer: {
        schemaVersion: 1,
        source: {
          type: "object",
          objectTypeId: "Vessel",
          geometryBindingId: "current-position",
          geometryType: "point",
          filterExpression: {
            kind: "property",
            propertyId: "status",
            operator: "equals",
            value: "active"
          }
        },
        displays: [{ id: "vessels", type: "circle", color: "#137cbd" }]
      }
    }))).toMatchObject({
      source: {
        type: "object",
        objectTypeId: "Vessel",
        geometryBindingId: "current-position",
        geometryType: "point"
      },
      displays: [{ type: "circle" }]
    });
  });

  it("parses API-backed object property coordinate layers without embedded data", () => {
    expect(mapOverlayFromResource(resource({
      mapLayer: {
        schemaVersion: 1,
        source: {
          type: "object-properties",
          objectTypeId: "Observation",
          longitudePropertyId: "longitude",
          latitudePropertyId: "latitude",
          labelPropertyId: "stationName",
          colorPropertyId: "temperature",
          heatmapPropertyId: "rainfall"
        },
        displays: []
      }
    }))).toMatchObject({
      source: {
        type: "object-properties",
        objectTypeId: "Observation",
        longitudePropertyId: "longitude",
        latitudePropertyId: "latitude",
        colorPropertyId: "temperature",
        heatmapPropertyId: "rainfall"
      },
      displays: []
    });
  });

  it("validates Mapbox JSON sources and layer references", () => {
    expect(mapOverlayFromResource(resource({
      mapLayer: {
        schemaVersion: 1,
        source: {
          type: "mapbox",
          document: {
            sources: {
              ports: {
                type: "geojson",
                data: "https://example.test/ports.geojson"
              }
            },
            layers: [{
              id: "ports",
              type: "symbol",
              source: "ports",
              layout: { "text-field": ["get", "name"] }
            }]
          }
        },
        displays: []
      }
    }))).toMatchObject({
      source: {
        type: "mapbox",
        document: {
          layers: [{ id: "ports", type: "symbol", source: "ports" }]
        }
      },
      displays: []
    });
    expect(mapOverlayFromResource(resource({
      mapLayer: {
        schemaVersion: 1,
        source: {
          type: "mapbox",
          document: {
            sources: {},
            layers: [{ id: "missing", type: "circle", source: "missing" }]
          }
        },
        displays: []
      }
    }))).toBeNull();
  });

  it("parses stable project file and Saved ObjectSet references", () => {
    expect(mapOverlayFromResource(resource({
      mapLayer: {
        schemaVersion: 1,
        source: {
          type: "project-file",
          projectId: "project-one",
          resourceId: "dataset-one",
          fileId: "ports-file",
          fileName: "ports.geojson"
        },
        displays: [{ id: "ports", type: "circle" }]
      }
    }))).toMatchObject({
      source: {
        type: "project-file",
        resourceId: "dataset-one",
        fileId: "ports-file"
      }
    });
    expect(mapOverlayFromResource(resource({
      mapLayer: {
        schemaVersion: 1,
        source: {
          type: "saved-object-set",
          objectSetId: "saved-vessels",
          objectTypeId: "Vessel",
          geometryBindingId: "current-position",
          geometryType: "point"
        },
        displays: [{ id: "vessels", type: "circle" }]
      }
    }))).toMatchObject({
      source: {
        type: "saved-object-set",
        objectSetId: "saved-vessels",
        objectTypeId: "Vessel"
      }
    });
  });

  it("fails closed for draft, malformed, mixed, and unsafe resources", () => {
    expect(mapOverlayFromResource({
      ...resource({}),
      status: "draft"
    })).toBeNull();
    expect(mapOverlayFromResource(resource({
      mapLayer: {
        schemaVersion: 1,
        source: { type: "geojson", data: "http://untrusted.example.test/data.geojson" },
        displays: [{ id: "points", type: "circle" }]
      }
    }))).toBeNull();
    expect(mapOverlayFromResource(resource({
      mapLayer: {
        schemaVersion: 1,
        source: {
          type: "raster",
          tiles: ["https://tiles.example.test/{z}/{x}/{y}.png"]
        },
        displays: [{ id: "wrong", type: "line" }]
      }
    }))).toBeNull();
  });
});
