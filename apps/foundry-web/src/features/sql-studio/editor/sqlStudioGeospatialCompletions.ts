export const SQL_STUDIO_FURNACE_GEOSPATIAL_FUNCTIONS = [
  "ST_POINT",
  "ST_CONTAINS",
  "ST_EQUALS",
  "ST_GEOMFROMGEOJSON",
  "ST_ASTEXT",
  "ST_H3CELLIDS"
] as const;

export const SQL_STUDIO_GEOSPATIAL_SNIPPET = "SELECT\n  ${1:id},\n  ST_ASTEXT(ST_POINT(${2:longitude}, ${3:latitude})) AS ${4:location_wkt},\n  ST_H3CELLIDS(ST_POINT(${2:longitude}, ${3:latitude}), ${5:8}, ${6:true}) AS ${7:h3_cells}\nFROM `${8:ri.foundry.main.dataset}`\nLIMIT 1000;";

export function sqlStudioGeospatialInsertText(
  name: (typeof SQL_STUDIO_FURNACE_GEOSPATIAL_FUNCTIONS)[number]
): string {
  if (name === "ST_POINT") return "ST_POINT(${1:x}, ${2:y})";
  if (name === "ST_GEOMFROMGEOJSON") return "ST_GEOMFROMGEOJSON(${1:geojson})";
  if (name === "ST_ASTEXT") return "ST_ASTEXT(${1:geometry})";
  if (name === "ST_H3CELLIDS") {
    return "ST_H3CELLIDS(${1:geometry}, ${2:8}, ${3:true})";
  }
  return `${name}(\${1:left_geometry}, \${2:right_geometry})`;
}
