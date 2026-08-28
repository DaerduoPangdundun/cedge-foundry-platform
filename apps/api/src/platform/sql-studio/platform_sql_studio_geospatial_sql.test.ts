import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { isValidCell } from "h3-js";
import { SQL_STUDIO_QUERY_ERROR_CODES } from "#shared/sql-studio";
import {
  createSqlStudioService,
  fakePersistence
} from "./platform_sql_studio_test_support.js";

describe("SQL Studio official Furnace geospatial functions", () => {
  it("creates, serializes, compares, and contains geometry", async () => {
    const response = await queryService().execute({
      sql: `
        SELECT
          ST_ASTEXT(ST_POINT(103.8, 1.3)) AS point_wkt,
          ST_EQUALS(
            ST_POINT(103.8, 1.3),
            ST_GEOMFROMGEOJSON('{"type":"Point","coordinates":[103.8,1.3]}')
          ) AS same_point,
          ST_CONTAINS(
            ST_GEOMFROMGEOJSON('{"type":"Polygon","coordinates":[[[103,1],[104,1],[104,2],[103,2],[103,1]]]}'),
            ST_POINT(103.8, 1.3)
          ) AS inside_boundary
        FROM service_visits
        WHERE business_id = 1
      `
    }, { projectId: "project-one" });

    assert.deepEqual(response.execution.result.columns.map((column) => [
      column.id,
      column.type
    ]), [
      ["point_wkt", "string"],
      ["same_point", "boolean"],
      ["inside_boundary", "boolean"]
    ]);
    assert.deepEqual(response.execution.result.rows, [{
      point_wkt: "POINT (103.8 1.3)",
      same_point: true,
      inside_boundary: true
    }]);
  });

  it("serializes all standard GeoJSON geometry families to WKT", async () => {
    const response = await queryService().execute({
      sql: `
        SELECT
          ST_ASTEXT(ST_GEOMFROMGEOJSON(
            '{"type":"MultiPoint","coordinates":[[103.8,1.3],[103.9,1.4]]}'
          )) AS multipoint_wkt,
          ST_ASTEXT(ST_GEOMFROMGEOJSON(
            '{"type":"LineString","coordinates":[[103.8,1.3],[103.9,1.4]]}'
          )) AS line_wkt,
          ST_ASTEXT(ST_GEOMFROMGEOJSON(
            '{"type":"GeometryCollection","geometries":[{"type":"Point","coordinates":[103.8,1.3]},{"type":"LineString","coordinates":[[103.8,1.3],[103.9,1.4]]}]}'
          )) AS collection_wkt
        FROM service_visits
        WHERE business_id = 1
      `
    }, { projectId: "project-one" });

    assert.deepEqual(response.execution.result.rows, [{
      multipoint_wkt: "MULTIPOINT ((103.8 1.3), (103.9 1.4))",
      line_wkt: "LINESTRING (103.8 1.3, 103.9 1.4)",
      collection_wkt: "GEOMETRYCOLLECTION (POINT (103.8 1.3), LINESTRING (103.8 1.3, 103.9 1.4))"
    }]);
  });

  it("indexes points and polygon coverage with real H3 cell identifiers", async () => {
    const response = await queryService().execute({
      sql: `
        SELECT
          ST_H3CELLIDS(ST_POINT(103.8, 1.3), 8, true) AS point_cells,
          ST_H3CELLIDS(
            ST_GEOMFROMGEOJSON('{"type":"Polygon","coordinates":[[[103.79,1.29],[103.81,1.29],[103.81,1.31],[103.79,1.31],[103.79,1.29]]]}'),
            8,
            false
          ) AS center_cells,
          ST_H3CELLIDS(
            ST_GEOMFROMGEOJSON('{"type":"Polygon","coordinates":[[[103.79,1.29],[103.81,1.29],[103.81,1.31],[103.79,1.31],[103.79,1.29]]]}'),
            8,
            true
          ) AS full_cover_cells
        FROM service_visits
        WHERE business_id = 1
      `
    }, { projectId: "project-one" });

    const row = response.execution.result.rows[0]!;
    const pointCells = row.point_cells as string[];
    const centerCells = row.center_cells as string[];
    const fullCoverCells = row.full_cover_cells as string[];
    assert.equal(pointCells.length, 1);
    assert.ok(pointCells.every(isValidCell));
    assert.ok(centerCells.every(isValidCell));
    assert.ok(fullCoverCells.every(isValidCell));
    assert.ok(fullCoverCells.length >= centerCells.length);
    assert.ok(centerCells.every((cell) => fullCoverCells.includes(cell)));
  });

  it("composes displayable geospatial outputs through CTAS lineage", async () => {
    const response = await queryService().execute({
      sql: `
        CREATE OR REPLACE TABLE visit_locations AS
        SELECT business_id,
               ST_ASTEXT(ST_POINT(103.8, 1.3)) AS location_wkt,
               ST_H3CELLIDS(ST_POINT(103.8, 1.3), 8, true) AS h3_cells
        FROM service_visits
        WHERE business_id >= 70
        ORDER BY business_id
      `
    }, { projectId: "project-one" });

    assert.equal(response.execution.savedTable?.rows.length, 3);
    assert.ok(response.execution.savedTable?.rows.every((row) =>
      row.location_wkt === "POINT (103.8 1.3)"
      && Array.isArray(row.h3_cells)
      && row.h3_cells.every((cell) => typeof cell === "string" && isValidCell(cell))
    ));
    assert.deepEqual(response.execution.savedTable?.inputs, ["service_visits"]);
  });

  it("does not return raw geometry columns and fails closed on invalid inputs", async () => {
    for (const sql of [
      "SELECT ST_POINT(103.8, 1.3) AS geometry FROM service_visits",
      "SELECT ST_POINT(200, 1.3) AS geometry FROM service_visits",
      "SELECT ST_GEOMFROMGEOJSON('not-json') AS geometry FROM service_visits",
      "SELECT ST_ASTEXT('POINT (0 0)') AS geometry FROM service_visits",
      "SELECT ST_CONTAINS(ST_POINT(0, 0)) AS value FROM service_visits",
      "SELECT ST_H3CELLIDS(ST_POINT(0, 0), 16, true) AS cells FROM service_visits",
      "SELECT ST_H3CELLIDS(ST_POINT(0, 0), 8, 'true') AS cells FROM service_visits"
    ]) {
      await assert.rejects(
        () => queryService().execute({ sql }, { projectId: "project-one" }),
        (error: unknown) => {
          const queryError = error as { status?: unknown; details?: Record<string, unknown> };
          assert.equal(queryError.status, 400);
          assert.equal(queryError.details?.code, SQL_STUDIO_QUERY_ERROR_CODES.unsupportedProjection);
          return true;
        }
      );
    }
  });
});

function queryService() {
  return createSqlStudioService({
    storage: { namespace: "sql-studio-geospatial-test" },
    persistence: fakePersistence()
  });
}
