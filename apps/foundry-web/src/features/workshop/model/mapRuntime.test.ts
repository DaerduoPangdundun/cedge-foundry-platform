import { describe, expect, it } from "vitest";
import type { WorkshopPlacedWidget } from "#shared/workshop";
import type { WorkshopRuntimeObject } from "../workshopTypes";
import {
  DEFAULT_MAP_VIEWPORT,
  WORKSHOP_MAP_TILE_CACHE_ZOOM_LEVELS,
  WORKSHOP_MAP_TRACKPAD_ZOOM_RATE,
  WORKSHOP_MAP_WHEEL_ZOOM_DURATION_MS,
  WORKSHOP_MAP_WHEEL_ZOOM_RATE,
  workshopMapLayerColor,
  workshopMapAutoZoomTargetSignature,
  workshopMapInitialViewport,
  workshopMapAbsoluteBaseUrl,
  workshopMapGeoJsonGeometry,
  workshopMapPoint,
  workshopMapLines,
  workshopMapPixelRatio,
  workshopMapStoredViewport,
  workshopMapShouldAutoZoom,
  workshopMapViewportBoundsFromOutput,
  workshopMapViewportBoundsOutput,
  workshopMapViewportFollowTarget,
  workshopMapPoints,
  workshopPlatformManagedMapStyle,
  workshopMapStyle,
  workshopMapSpatialBounds,
  workshopMapViewport,
  workshopMapWheelZoomDelta,
  workshopVisibleMapScene
} from "./mapRuntime";

it("resolves a configured relative vector tile base against the live runtime origin", () => {
  expect(workshopMapAbsoluteBaseUrl("/api/map/", "http://127.0.0.1:8790/foundry/"))
    .toBe("http://127.0.0.1:8790/api/map");
  expect(workshopMapAbsoluteBaseUrl("https://tiles.example.test/base/", "http://127.0.0.1:8790"))
    .toBe("https://tiles.example.test/base");
  expect(workshopMapAbsoluteBaseUrl(undefined, "http://127.0.0.1:8790")).toBe("");
});

const mapWidget: WorkshopPlacedWidget = {
  id: "asset-map",
  kind: "map",
  sectionId: "map"
};

describe("Workshop map runtime", () => {
  it("uses responsive zoom rates while retaining enough raster zoom levels", () => {
    expect(WORKSHOP_MAP_WHEEL_ZOOM_RATE).toBe(1 / 120);
    expect(WORKSHOP_MAP_TRACKPAD_ZOOM_RATE).toBe(1 / 50);
    expect(WORKSHOP_MAP_WHEEL_ZOOM_DURATION_MS).toBe(70);
    expect(WORKSHOP_MAP_TILE_CACHE_ZOOM_LEVELS).toBe(8);
    expect(workshopMapWheelZoomDelta(-120, 0)).toBe(1);
    expect(workshopMapWheelZoomDelta(120, 0)).toBe(-1);
    expect(workshopMapWheelZoomDelta(-2, 0)).toBe(0.04);
    expect(workshopMapWheelZoomDelta(-3, 1, true)).toBe(0.25);
  });

  it("uses a neutral global viewport unless project configuration supplies one", () => {
    expect(workshopMapViewport(mapWidget)).toEqual(DEFAULT_MAP_VIEWPORT);
    expect(workshopMapViewport({
      ...mapWidget,
      mapInitialLongitude: 12.5,
      mapInitialLatitude: 48.2,
      mapInitialZoom: 8
    })).toEqual({ center: [12.5, 48.2], zoom: 8 });
  });

  it("keeps auto zoom disabled for old drafts and preserves a restored viewport", () => {
    const restored = { center: [103.8, 1.3] as [number, number], zoom: 9.5 };
    expect(workshopMapInitialViewport(mapWidget, restored)).toBe(restored);
    expect(workshopMapShouldAutoZoom(mapWidget, [[104.1, 1.4]], {
      west: 103.7,
      south: 1.2,
      east: 103.9,
      north: 1.4
    })).toBe(false);
  });

  it("round-trips a bidirectional GeoJSON viewport including antimeridian bounds", () => {
    const bounds = { west: 170, south: -12.5, east: -175, north: 8.25 };
    const output = workshopMapViewportBoundsOutput(bounds);

    expect(JSON.parse(output)).toEqual({
      type: "Polygon",
      coordinates: [[
        [170, -12.5], [-175, -12.5], [-175, 8.25],
        [170, 8.25], [170, -12.5]
      ]]
    });
    expect(workshopMapViewportBoundsFromOutput(output)).toEqual(bounds);
  });

  it("accepts Feature bbox viewport inputs and rejects malformed bounds", () => {
    expect(workshopMapViewportBoundsFromOutput(JSON.stringify({
      type: "Feature",
      bbox: [103.5, 1.1, 104.2, 1.6],
      geometry: null,
      properties: {}
    }))).toEqual({ west: 103.5, south: 1.1, east: 104.2, north: 1.6 });
    expect(workshopMapViewportBoundsFromOutput('{"type":"Point","coordinates":[0,0]}'))
      .toBeUndefined();
    expect(workshopMapViewportBoundsFromOutput(JSON.stringify({
      type: "Polygon",
      coordinates: [[[181, 0], [182, 0], [182, 1], [181, 1], [181, 0]]]
    }))).toBeUndefined();
  });

  it("auto zooms all objects only when explicitly enabled", () => {
    expect(workshopMapShouldAutoZoom({ mapViewportAutoZoom: "allObjects" }, [[104.1, 1.4]])).toBe(true);
    expect(workshopMapShouldAutoZoom({ mapViewportAutoZoom: "objectSet" }, [[104.1, 1.4]])).toBe(true);
    expect(workshopMapShouldAutoZoom({ mapViewportAutoZoom: "disabled" }, [[104.1, 1.4]])).toBe(false);
    expect(workshopMapShouldAutoZoom({ mapViewportAutoZoom: "allObjects" }, [])).toBe(false);
  });

  it("only auto zooms when every target is outside the current viewport", () => {
    const policy = {
      mapViewportAutoZoom: "allObjects" as const,
      mapViewportAutoZoomOnlyWhenOutside: true
    };
    const bounds = { west: 103.7, south: 1.2, east: 103.9, north: 1.4 };
    expect(workshopMapShouldAutoZoom(policy, [[103.8, 1.3], [104.1, 1.5]], bounds)).toBe(false);
    expect(workshopMapShouldAutoZoom(policy, [[104.1, 1.5], [104.2, 1.6]], bounds)).toBe(true);
    expect(workshopMapShouldAutoZoom(policy, [[104.1, 1.5]], undefined)).toBe(false);
    const antimeridianBounds = { west: 170, south: -10, east: -170, north: 10 };
    expect(workshopMapShouldAutoZoom(policy, [[175, 0], [-175, 0]], antimeridianBounds)).toBe(false);
    expect(workshopMapShouldAutoZoom(policy, [[0, 0]], antimeridianBounds)).toBe(true);
  });

  it("uses an order-independent auto zoom target signature", () => {
    expect(workshopMapAutoZoomTargetSignature(["point:b", "shape:a"]))
      .toBe(workshopMapAutoZoomTargetSignature(["shape:a", "point:b"]));
  });

  it("computes viewport-follow targets across the antimeridian", () => {
    expect(workshopMapViewportFollowTarget([[103.8, 1.3]])).toEqual({
      kind: "center",
      center: [103.8, 1.3]
    });
    expect(workshopMapViewportFollowTarget([[175, -2], [-175, 4]])).toEqual({
      kind: "bounds",
      bounds: [[175, -2], [185, 4]]
    });
    expect(workshopMapViewportFollowTarget([])).toBeNull();
  });

  it("normalizes map bounds while preserving full-world and antimeridian windows", () => {
    expect(workshopMapSpatialBounds(-200, -100, 200, 100)).toEqual({
      west: -180, south: -90, east: 180, north: 90
    });
    expect(workshopMapSpatialBounds(170, -10, 190, 10)).toEqual({
      west: 170, south: -10, east: -170, north: 10
    });
  });

  it("builds a custom raster style entirely from project configuration", () => {
    expect(workshopMapStyle({
      ...mapWidget,
      mapBasemap: "custom_raster",
      mapTileUrlTemplate: "https://maps.example.test/{z}/{x}/{y}.png",
      mapAttribution: "Example mapping authority"
    })).toMatchObject({
      sources: {
        basemap: {
          type: "raster",
          tiles: ["https://maps.example.test/{z}/{x}/{y}.png"],
          attribution: "Example mapping authority"
        }
      },
      layers: [{
        id: "basemap",
        type: "raster",
        source: "basemap",
        paint: { "raster-fade-duration": 0 }
      }]
    });
  });

  it("builds an internal Martin vector style for Gotham", () => {
    expect(workshopMapStyle(mapWidget, {
      basemap: "custom_vector",
      center: [103.8, 1.3],
      zoom: 9,
      tileBaseUrl: "http://127.0.0.1:3001/"
    })).toMatchObject({
      glyphs: "http://127.0.0.1:3001/font/{fontstack}/{range}",
      sources: {
        osm_land: {
          type: "vector",
          tiles: ["http://127.0.0.1:3001/gotham_osm_land/{z}/{x}/{y}?v=20260724-3"]
        },
        osm_polygons: {
          type: "vector",
          tiles: ["http://127.0.0.1:3001/gotham_osm_polygon/{z}/{x}/{y}?v=20260724-3"]
        },
        osm_roads: {
          type: "vector",
          tiles: ["http://127.0.0.1:3001/gotham_osm_roads/{z}/{x}/{y}?v=20260724-3"]
        },
        osm_lines: {
          type: "vector",
          tiles: ["http://127.0.0.1:3001/gotham_osm_lines/{z}/{x}/{y}?v=20260724-3"]
        }
      },
      layers: expect.arrayContaining([
        expect.objectContaining({
          id: "regional-land",
          source: "osm_land",
          "source-layer": "gotham_osm_land",
          paint: expect.objectContaining({ "fill-color": "#f2efe9" })
        }),
        expect.objectContaining({
          id: "regional-landuse",
          filter: [
            "all",
            ["any", ["has", "landuse"], ["has", "leisure"], ["has", "amenity"]],
            ["any", ["!", ["has", "boundary"]], ["!=", ["get", "boundary"], "protected_area"]],
            ["any", ["!", ["has", "maritime"]], ["!=", ["get", "maritime"], "yes"]]
          ]
        }),
        expect.objectContaining({
          id: "regional-protected-area",
          type: "line",
          minzoom: 6,
          filter: ["==", ["get", "boundary"], "protected_area"],
          paint: expect.objectContaining({
            "line-color": "#4d9bb3",
            "line-dasharray": [3, 3]
          })
        }),
        expect.objectContaining({
          id: "regional-administrative-border",
          paint: expect.objectContaining({
            "line-color": "#a37da1",
            "line-opacity": 0.84,
            "line-dasharray": [8, 5]
          })
        }),
        expect.objectContaining({ id: "regional-coastline" }),
        expect.objectContaining({
          id: "regional-place-labels",
          layout: expect.objectContaining({ "text-font": ["Noto Sans SC Regular"] }),
          paint: expect.objectContaining({ "text-color": "#222222", "text-halo-width": 1.25 })
        }),
        expect.objectContaining({ id: "regional-road-labels", minzoom: 11 }),
        expect.objectContaining({ id: "regional-feature-labels", minzoom: 14 })
      ])
    });
  });

  it("builds a configured Workshop vector style from a same-origin base path", () => {
    expect(workshopMapStyle({
      ...mapWidget,
      mapBasemap: "custom_vector",
      mapTileUrlTemplate: "/api/map",
      mapAttribution: "Governed map attribution"
    }, undefined, "http://127.0.0.1:8790/foundry/")).toMatchObject({
      glyphs: "http://127.0.0.1:8790/api/map/font/{fontstack}/{range}",
      sources: {
        osm_land: {
          type: "vector",
          attribution: "Governed map attribution",
          tiles: ["http://127.0.0.1:8790/api/map/gotham_osm_land/{z}/{x}/{y}?v=20260724-3"]
        }
      }
    });
  });

  it("resolves the default OSM basemap through the same-origin governed map runtime", () => {
    expect(workshopMapStyle(mapWidget, undefined, "https://foundry.example/foundry/")).toMatchObject({
      glyphs: "https://foundry.example/api/v1/map/font/{fontstack}/{range}",
      sources: {
        osm_land: {
          tiles: ["https://foundry.example/api/v1/map/gotham_osm_land/{z}/{x}/{y}?v=20260724-3"]
        }
      }
    });
    expect(JSON.stringify(workshopMapStyle(mapWidget, undefined, "https://foundry.example")))
      .not.toContain("tile.openstreetmap.org");
  });

  it("renders the dark platform basemap from the same governed Martin sources", () => {
    const style = workshopPlatformManagedMapStyle("http://127.0.0.1:8790/foundry/", "dark");
    expect(style.sources).toMatchObject({
      osm_land: {
        tiles: ["http://127.0.0.1:8790/api/v1/map/gotham_osm_land/{z}/{x}/{y}?v=20260724-3"]
      }
    });
    expect(style.layers?.find((layer) => layer.id === "regional-background"))
      .toMatchObject({ paint: { "background-color": "#172633" } });
    expect(style.layers?.find((layer) => layer.id === "regional-place-labels"))
      .toMatchObject({
        paint: {
          "text-color": "#e6ebef",
          "text-halo-color": "rgba(14, 20, 26, 0.98)"
        }
      });
  });

  it("builds the same-origin platform fallback without embedding an external map host", () => {
    expect(workshopPlatformManagedMapStyle("http://127.0.0.1:8790/foundry/")).toMatchObject({
      glyphs: "http://127.0.0.1:8790/api/v1/map/font/{fontstack}/{range}",
      sources: {
        osm_land: {
          tiles: ["http://127.0.0.1:8790/api/v1/map/gotham_osm_land/{z}/{x}/{y}?v=20260724-3"]
        }
      }
    });
  });

  it("caps high-DPI map rendering without reducing standard-density output", () => {
    expect(workshopMapPixelRatio(1)).toBe(1);
    expect(workshopMapPixelRatio(1.25)).toBe(1.25);
    expect(workshopMapPixelRatio(2)).toBe(1.5);
    expect(workshopMapPixelRatio(Number.NaN)).toBe(1);
  });

  it("restores only valid persisted map viewports", () => {
    expect(workshopMapStoredViewport('{"center":[103.8,1.3],"zoom":9.5}')).toEqual({
      center: [103.8, 1.3],
      zoom: 9.5
    });
    expect(workshopMapStoredViewport('{"center":[103.8,95],"zoom":9.5}')).toBeUndefined();
    expect(workshopMapStoredViewport("not-json")).toBeUndefined();
    expect(workshopMapStoredViewport(
      '{"center":[103.8,1.3],"zoom":9.5,"revision":"scene-v2"}',
      "scene-v2"
    )).toEqual({ center: [103.8, 1.3], zoom: 9.5 });
    expect(workshopMapStoredViewport('{"center":[103.8,1.3],"zoom":9.5}', "scene-v2")).toBeUndefined();
    expect(workshopMapStoredViewport(
      '{"center":[103.8,1.3],"zoom":9.5,"revision":"scene-v1"}',
      "scene-v2"
    )).toBeUndefined();
  });

  it("reads explicit coordinate and label property bindings", () => {
    const point = workshopMapPoint(runtimeObject({
      asset_name: "Asset Alpha",
      asset_lat: "48.2",
      asset_lon: "12.5"
    }), {
      ...mapWidget,
      mapLatitudePropertyId: "asset_lat",
      mapLongitudePropertyId: "asset_lon",
      mapLabelPropertyId: "asset_name"
    });

    expect(point).toEqual({
      objectId: "asset-1",
      objectTypeId: "Asset",
      title: "Asset Alpha",
      position: [12.5, 48.2]
    });
  });

  it("preserves server grid counts as generic map-point metadata", () => {
    const record = {
      ...runtimeObject({ lat: "1.3", lng: "103.8" }),
      spatialCluster: { count: 12, cell: { column: 2, row: 1, columns: 4, rows: 4 } }
    };
    expect(workshopMapPoint(record, mapWidget)).toMatchObject({
      objectId: "asset-1",
      position: [103.8, 1.3],
      clusterCount: 12
    });
  });

  it("accepts common longitude and latitude aliases and rejects invalid coordinates", () => {
    const valid = runtimeObject({ lat: "48.2", lng: "12.5" });
    const invalid = runtimeObject({ lat: "95", lng: "12.5" }, "asset-2");

    expect(workshopMapPoints([valid, invalid], mapWidget)).toEqual([{
      objectId: "asset-1",
      objectTypeId: "Asset",
      title: "Asset asset-1",
      position: [12.5, 48.2]
    }]);
  });

  it("builds only proven, spatial, in-frame runtime relationships", () => {
    const first = { ...runtimeObject({ lat: "1", lng: "103" }, "a"), links: { proven: ["b"], current_only: ["b"], missing: ["c"] } };
    const second = runtimeObject({ lat: "2", lng: "104" }, "b");
    expect(workshopMapLines([first, second], mapWidget, ["proven"])).toEqual([{
      id: "proven\nAsset:a\nAsset:b",
      linkTypeId: "proven",
      fromObjectId: "a",
      fromObjectTypeId: "Asset",
      toObjectId: "b",
      toObjectTypeId: "Asset",
      positions: [[103, 1], [104, 2]]
    }]);
    expect(workshopMapLines([first, second], mapWidget, [])).toEqual([]);
  });

  it("uses historical Link endpoint types to resolve cross-ObjectSet relations with colliding IDs", () => {
    const vessel = {
      ...runtimeObject({ lat: "1", lng: "103" }, "shared"),
      objectTypeId: "Vessel",
      links: { vessel_port_call: ["shared"] }
    };
    const portCall = {
      ...runtimeObject({ lat: "2", lng: "104" }, "shared"),
      objectTypeId: "PortCall"
    };
    expect(workshopMapLines(
      [vessel, portCall],
      mapWidget,
      ["vessel_port_call"],
      [{ id: "vessel_port_call", fromObjectTypeId: "Vessel", toObjectTypeId: "PortCall" }]
    )).toEqual([{
      id: "vessel_port_call\nPortCall:shared\nVessel:shared",
      linkTypeId: "vessel_port_call",
      fromObjectId: "shared",
      fromObjectTypeId: "Vessel",
      toObjectId: "shared",
      toObjectTypeId: "PortCall",
      positions: [[103, 1], [104, 2]]
    }]);
  });

  it("uses each object type's configured spatial properties in a merged scene", () => {
    const vessel = { ...runtimeObject({ vessel_lon: "103.1", vessel_lat: "1.1", berth_lon: "0", berth_lat: "0" }), objectTypeId: "Vessel" };
    const portCall = { ...runtimeObject({ berth_lon: "104.2", berth_lat: "2.2", vessel_lon: "0", vessel_lat: "0" }, "call-one"), objectTypeId: "PortCall" };
    expect(workshopMapPoints([vessel, portCall], mapWidget, {
      Vessel: { longitudePropertyId: "vessel_lon", latitudePropertyId: "vessel_lat" },
      PortCall: { longitudePropertyId: "berth_lon", latitudePropertyId: "berth_lat" }
    }).map((point) => point.position)).toEqual([[103.1, 1.1], [104.2, 2.2]]);
  });

  it("assigns stable generic layer colors without business-specific configuration", () => {
    expect(workshopMapLayerColor("Vessel")).toBe(workshopMapLayerColor("Vessel"));
    expect(workshopMapLayerColor("Vessel")).toMatch(/^#[0-9a-f]{6}$/i);
  });

  it("parses governed GeoJSON Geoshape values and rejects malformed geometry", () => {
    expect(workshopMapGeoJsonGeometry(JSON.stringify({
      type: "FeatureCollection",
      features: [{
        type: "Feature",
        geometry: {
          type: "MultiPolygon",
          coordinates: [[[
            [103.8, 1.2], [103.9, 1.2], [103.9, 1.3], [103.8, 1.2]
          ]]]
        }
      }]
    }))).toMatchObject({ type: "GeometryCollection" });
    expect(workshopMapGeoJsonGeometry({
      type: "Polygon",
      coordinates: [[["not-a-number", 1], [103.9, 1], [103.9, 1.3], [103.8, 1]]]
    })).toBeNull();
  });

  it("hides relationships whenever their type or either endpoint type is hidden", () => {
    const vessel = { ...runtimeObject({ lat: "1", lng: "103" }, "vessel"), objectTypeId: "Vessel", links: { vessel_port_call: ["call"] } };
    const portCall = { ...runtimeObject({ lat: "2", lng: "104" }, "call"), objectTypeId: "PortCall" };
    const points = workshopMapPoints([vessel, portCall], mapWidget);
    const lines = workshopMapLines(
      [vessel, portCall],
      mapWidget,
      ["vessel_port_call"],
      [{ id: "vessel_port_call", fromObjectTypeId: "Vessel", toObjectTypeId: "PortCall" }]
    );
    expect(workshopVisibleMapScene(points, lines, new Set(["PortCall"]), new Set())).toMatchObject({
      points: [{ objectTypeId: "Vessel" }],
      lines: []
    });
    expect(workshopVisibleMapScene(points, lines, new Set(), new Set(["vessel_port_call"]))).toMatchObject({
      points: [{ objectTypeId: "Vessel" }, { objectTypeId: "PortCall" }],
      lines: []
    });
  });
});

function runtimeObject(properties: Record<string, string>, id = "asset-1"): WorkshopRuntimeObject {
  return {
    id,
    objectTypeId: "Asset",
    title: `Asset ${id}`,
    properties,
    createdAt: "2026-07-14T00:00:00.000Z"
  };
}
