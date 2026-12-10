import type { StyleSpecification } from "maplibre-gl";

const OSM_ATTRIBUTION = "© OpenStreetMap contributors";
export const WORKSHOP_MARTIN_STYLE_REVISION = "20260724-3";

export function martinMapStyle(
  tileBaseUrl: string,
  configuredAttribution?: string,
  theme: "light" | "dark" = "light"
): StyleSpecification {
  const attribution = configuredAttribution || OSM_ATTRIBUTION;
  const vectorSource = (table: string) => ({
    type: "vector" as const,
    tiles: [`${tileBaseUrl}/${table}/{z}/{x}/{y}?v=${WORKSHOP_MARTIN_STYLE_REVISION}`],
    minzoom: 0,
    maxzoom: 19,
    attribution
  });
  const style: StyleSpecification = {
    version: 8,
    glyphs: `${tileBaseUrl}/font/{fontstack}/{range}`,
    sources: {
      osm_land: vectorSource("gotham_osm_land"),
      osm_polygons: vectorSource("gotham_osm_polygon"),
      osm_lines: vectorSource("gotham_osm_lines"),
      osm_roads: vectorSource("gotham_osm_roads"),
      osm_points: vectorSource("gotham_osm_places")
    },
    layers: [
      {
        id: "regional-background",
        type: "background",
        paint: { "background-color": "#aad3df" }
      },
      {
        id: "regional-land",
        type: "fill",
        source: "osm_land",
        "source-layer": "gotham_osm_land",
        paint: { "fill-color": "#f2efe9", "fill-opacity": 1 }
      },
      {
        id: "regional-landuse",
        type: "fill",
        source: "osm_polygons",
        "source-layer": "gotham_osm_polygon",
        filter: [
          "all",
          ["any", ["has", "landuse"], ["has", "leisure"], ["has", "amenity"]],
          ["any", ["!", ["has", "boundary"]], ["!=", ["get", "boundary"], "protected_area"]],
          ["any", ["!", ["has", "maritime"]], ["!=", ["get", "maritime"], "yes"]]
        ],
        paint: {
          "fill-color": [
            "match", ["get", "landuse"],
            ["forest", "wood"], "#add19e",
            ["grass", "meadow", "recreation_ground"], "#cdebb0",
            ["industrial", "commercial", "retail"], "#ded7d2",
            ["residential"], "#ebe7e2",
            "#e8f5e9"
          ],
          "fill-opacity": 0.88
        }
      },
      {
        id: "regional-protected-area",
        type: "line",
        source: "osm_polygons",
        "source-layer": "gotham_osm_polygon",
        minzoom: 6,
        filter: [
          "==", ["get", "boundary"], "protected_area"
        ],
        layout: {
          "line-cap": "butt",
          "line-join": "round"
        },
        paint: {
          "line-color": "#4d9bb3",
          "line-opacity": 0.55,
          "line-width": ["interpolate", ["linear"], ["zoom"], 6, 0.65, 12, 1.25, 16, 1.8],
          "line-dasharray": [3, 3]
        }
      },
      {
        id: "regional-water",
        type: "fill",
        source: "osm_polygons",
        "source-layer": "gotham_osm_polygon",
        filter: ["any", ["==", ["get", "natural"], "water"], ["==", ["get", "waterway"], "riverbank"]],
        paint: { "fill-color": "#aad3df", "fill-opacity": 1 }
      },
      {
        id: "regional-buildings",
        type: "fill",
        source: "osm_polygons",
        "source-layer": "gotham_osm_polygon",
        minzoom: 12,
        filter: ["has", "building"],
        paint: {
          "fill-color": "#d9d0c9",
          "fill-outline-color": "#bfb3a8",
          "fill-opacity": 0.86
        }
      },
      {
        id: "regional-waterways",
        type: "line",
        source: "osm_lines",
        "source-layer": "gotham_osm_lines",
        filter: ["has", "waterway"],
        paint: {
          "line-color": "#aad3df",
          "line-width": ["interpolate", ["linear"], ["zoom"], 8, 1, 12, 2, 16, 4]
        }
      },
      {
        id: "regional-coastline",
        type: "line",
        source: "osm_lines",
        "source-layer": "gotham_osm_lines",
        filter: ["==", ["get", "natural"], "coastline"],
        paint: {
          "line-color": "#a37da1",
          "line-opacity": 0.76,
          "line-width": ["interpolate", ["linear"], ["zoom"], 6, 0.65, 15, 1.35]
        }
      },
      {
        id: "regional-administrative-border",
        type: "line",
        source: "osm_lines",
        "source-layer": "gotham_osm_lines",
        filter: [
          "all",
          ["==", ["get", "boundary"], "administrative"],
          ["any",
            ["==", ["get", "admin_level"], "2"],
            ["==", ["get", "admin_level"], "3"],
            ["==", ["get", "admin_level"], "4"]
          ]
        ],
        layout: {
          "line-cap": "butt",
          "line-join": "round"
        },
        paint: {
          "line-color": "#a37da1",
          "line-opacity": 0.84,
          "line-width": ["interpolate", ["linear"], ["zoom"], 5, 1.2, 10, 2.2, 15, 3],
          "line-dasharray": [8, 5]
        }
      },
      {
        id: "regional-local-border",
        type: "line",
        source: "osm_lines",
        "source-layer": "gotham_osm_lines",
        minzoom: 8,
        filter: [
          "all",
          ["==", ["get", "boundary"], "administrative"],
          ["any", ["==", ["get", "admin_level"], "5"], ["==", ["get", "admin_level"], "6"]]
        ],
        layout: {
          "line-cap": "butt",
          "line-join": "round"
        },
        paint: {
          "line-color": "#b79ab5",
          "line-opacity": 0.58,
          "line-width": ["interpolate", ["linear"], ["zoom"], 8, 0.4, 15, 0.95],
          "line-dasharray": [5, 4]
        }
      },
      {
        id: "regional-railways",
        type: "line",
        source: "osm_lines",
        "source-layer": "gotham_osm_lines",
        minzoom: 9,
        filter: ["has", "railway"],
        paint: {
          "line-color": "#858585",
          "line-width": ["interpolate", ["linear"], ["zoom"], 9, 0.5, 15, 1.5],
          "line-dasharray": [2, 2]
        }
      },
      {
        id: "regional-airport-surfaces",
        type: "line",
        source: "osm_lines",
        "source-layer": "gotham_osm_lines",
        minzoom: 10,
        filter: ["has", "aeroway"],
        paint: {
          "line-color": "#aaa6a2",
          "line-width": ["interpolate", ["linear"], ["zoom"], 10, 1.2, 15, 5]
        }
      },
      {
        id: "regional-roads-casing",
        type: "line",
        source: "osm_roads",
        "source-layer": "gotham_osm_roads",
        minzoom: 6,
        paint: {
          "line-color": "#c8bdb5",
          "line-opacity": 0.72,
          "line-width": ["interpolate", ["linear"], ["zoom"], 6, 0.7, 12, 3.8, 17, 9.5]
        }
      },
      {
        id: "regional-roads",
        type: "line",
        source: "osm_roads",
        "source-layer": "gotham_osm_roads",
        minzoom: 6,
        paint: {
          "line-color": [
            "match", ["get", "highway"],
            "motorway", "#e892a2",
            "trunk", "#f9b29c",
            "primary", "#fcd6a4",
            ["secondary", "tertiary"], "#fff2bf",
            "#ffffff"
          ],
          "line-width": [
            "interpolate", ["linear"], ["zoom"],
            6, ["match", ["get", "highway"], "motorway", 1, "trunk", 0.8, "primary", 0.6, 0.3],
            10, ["match", ["get", "highway"], "motorway", 3, "trunk", 2.5, "primary", 2, 1],
            15, ["match", ["get", "highway"], "motorway", 8, "trunk", 7, "primary", 6, 3]
          ]
        }
      },
      {
        id: "regional-worship-pois",
        type: "circle",
        source: "osm_points",
        "source-layer": "gotham_osm_places",
        minzoom: 15,
        filter: ["==", ["get", "amenity"], "place_of_worship"],
        paint: {
          "circle-color": "#734a08",
          "circle-radius": 5,
          "circle-stroke-color": "#ffffff",
          "circle-stroke-width": 1.5
        }
      },
      {
        id: "regional-restaurant-pois",
        type: "circle",
        source: "osm_points",
        "source-layer": "gotham_osm_places",
        minzoom: 15,
        filter: ["==", ["get", "amenity"], "restaurant"],
        paint: {
          "circle-color": "#ac39ac",
          "circle-radius": 4,
          "circle-stroke-color": "#ffffff",
          "circle-stroke-width": 1
        }
      },
      {
        id: "regional-school-pois",
        type: "circle",
        source: "osm_points",
        "source-layer": "gotham_osm_places",
        minzoom: 15,
        filter: ["==", ["get", "amenity"], "school"],
        paint: {
          "circle-color": "#39ac39",
          "circle-radius": 4.5,
          "circle-stroke-color": "#ffffff",
          "circle-stroke-width": 1
        }
      },
      {
        id: "regional-area-labels",
        type: "symbol",
        source: "osm_polygons",
        "source-layer": "gotham_osm_polygon",
        minzoom: 12,
        filter: [
          "all",
          ["has", "name"],
          ["any", ["has", "landuse"], ["has", "leisure"], ["has", "natural"]]
        ],
        layout: {
          "text-field": ["get", "name"],
          "text-font": ["Noto Sans SC Regular"],
          "text-size": ["interpolate", ["linear"], ["zoom"], 12, 10, 14, 11, 17, 12.5],
          "text-max-width": 8
        },
        paint: {
          "text-color": "#4b4b4b",
          "text-halo-color": "rgba(255, 255, 255, 0.94)",
          "text-halo-width": 1,
          "text-halo-blur": 0.15
        }
      },
      {
        id: "regional-road-labels",
        type: "symbol",
        source: "osm_roads",
        "source-layer": "gotham_osm_roads",
        minzoom: 11,
        filter: ["any", ["has", "name"], ["has", "ref"]],
        layout: {
          "symbol-placement": "line",
          "text-field": ["coalesce", ["get", "name"], ["get", "ref"]],
          "text-font": ["Noto Sans SC Regular"],
          "text-size": ["interpolate", ["linear"], ["zoom"], 11, 9, 13, 10, 15, 11, 17, 12],
          "symbol-spacing": 520,
          "text-rotation-alignment": "map"
        },
        paint: {
          "text-color": "#555555",
          "text-halo-color": "rgba(255, 255, 255, 0.96)",
          "text-halo-width": 1.15,
          "text-halo-blur": 0.15
        }
      },
      {
        id: "regional-place-labels",
        type: "symbol",
        source: "osm_points",
        "source-layer": "gotham_osm_places",
        minzoom: 8,
        filter: ["has", "place"],
        layout: {
          "text-field": ["get", "name"],
          "text-font": ["Noto Sans SC Regular"],
          "text-size": [
            "interpolate",
            ["linear"],
            ["zoom"],
            11,
            ["match", ["get", "place"], "country", 15, "state", 14, "city", 15, "town", 14, "suburb", 10.5, "village", 10, "quarter", 9, 9],
            12,
            ["match", ["get", "place"], "country", 15, "state", 15, "city", 15, "town", 14, "suburb", 11, "village", 10, "quarter", 9, 9],
            13,
            ["match", ["get", "place"], "country", 15, "state", 15, "city", 15, "town", 14, "suburb", 12, "village", 11, "quarter", 10, 10],
            14,
            ["match", ["get", "place"], "country", 15, "state", 15, "city", 15, "town", 15, "suburb", 14, "village", 13, "quarter", 11, 11],
            16,
            ["match", ["get", "place"], "country", 15, "state", 15, "city", 15, "town", 15, "suburb", 15, "village", 15, "quarter", 14, 12]
          ],
          "text-offset": [0, 0],
          "text-anchor": "center",
          "text-max-width": 9
        },
        paint: {
          "text-color": "#222222",
          "text-halo-color": "rgba(255, 255, 255, 0.98)",
          "text-halo-width": 1.25,
          "text-halo-blur": 0.15
        }
      },
      {
        id: "regional-feature-labels",
        type: "symbol",
        source: "osm_points",
        "source-layer": "gotham_osm_places",
        minzoom: 14,
        filter: ["!", ["has", "place"]],
        layout: {
          "text-field": ["get", "name"],
          "text-font": ["Noto Sans SC Regular"],
          "text-size": ["interpolate", ["linear"], ["zoom"], 14, 10, 17, 12.5],
          "text-offset": [0, 0.8],
          "text-anchor": "top",
          "text-max-width": 8
        },
        paint: {
          "text-color": "#4d4d4d",
          "text-halo-color": "rgba(255, 255, 255, 0.96)",
          "text-halo-width": 1,
          "text-halo-blur": 0.15
        }
      }
    ]
  };
  return theme === "dark" ? darkMartinMapStyle(style) : style;
}

const MARTIN_DARK_COLOR_MAP = new Map<string, string>([
  ["#aad3df", "#172633"],
  ["#f2efe9", "#202a32"],
  ["#add19e", "#294437"],
  ["#cdebb0", "#31483a"],
  ["#ded7d2", "#3a3d40"],
  ["#ebe7e2", "#30383e"],
  ["#e8f5e9", "#26353a"],
  ["#4d9bb3", "#58a9bd"],
  ["#d9d0c9", "#38434b"],
  ["#bfb3a8", "#4a555d"],
  ["#a37da1", "#a98baa"],
  ["#b79ab5", "#8f7b91"],
  ["#858585", "#77828a"],
  ["#aaa6a2", "#69757e"],
  ["#c8bdb5", "#293139"],
  ["#e892a2", "#a66572"],
  ["#f9b29c", "#b67868"],
  ["#fcd6a4", "#b28d60"],
  ["#fff2bf", "#9b8f69"],
  ["#ffffff", "#66727b"],
  ["#734a08", "#c58a32"],
  ["#ac39ac", "#bd68bd"],
  ["#39ac39", "#63b963"],
  ["#4b4b4b", "#d0d8df"],
  ["#555555", "#d7dfe6"],
  ["#222222", "#e6ebef"],
  ["#4d4d4d", "#d5dde4"],
  ["rgba(255, 255, 255, 0.94)", "rgba(14, 20, 26, 0.94)"],
  ["rgba(255, 255, 255, 0.96)", "rgba(14, 20, 26, 0.96)"],
  ["rgba(255, 255, 255, 0.98)", "rgba(14, 20, 26, 0.98)"]
]);

function darkMartinMapStyle(style: StyleSpecification): StyleSpecification {
  return replaceMartinStyleColors(style) as StyleSpecification;
}

function replaceMartinStyleColors(value: unknown): unknown {
  if (typeof value === "string") return MARTIN_DARK_COLOR_MAP.get(value) ?? value;
  if (Array.isArray(value)) return value.map(replaceMartinStyleColors);
  if (!value || typeof value !== "object") return value;
  return Object.fromEntries(
    Object.entries(value).map(([key, child]) => [key, replaceMartinStyleColors(child)])
  );
}

