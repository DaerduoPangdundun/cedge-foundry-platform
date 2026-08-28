import assert from "node:assert/strict";
import test from "node:test";
import { postgresObjectFilterExpressionPredicate } from "./platform_object_filter_expression_sql.js";

test("compiles exact ObjectSet identity membership as a parameterized predicate", () => {
  const params: unknown[] = [];
  const predicate = postgresObjectFilterExpressionPredicate({
    kind: "object_ids",
    objectIds: ["flight-one", "flight-two"]
  }, params);
  assert.equal(predicate, "objects.object_id = any($1::text[])");
  assert.deepEqual(params, [["flight-one", "flight-two"]]);
});

test("compiles time-series selection and numeric comparison entirely with parameters", () => {
  const params: unknown[] = [];
  const predicate = postgresObjectFilterExpressionPredicate({
    kind: "time_series",
    propertyId: "oxygen",
    operator: "gte",
    value: 5,
    selectedTime: "2026-08-01T01:30:00.000Z",
    rangeStart: "2026-08-01T00:00:00.000Z",
    rangeEnd: "2026-08-01T01:30:00.000Z"
  }, params);
  assert.match(predicate ?? "", /payload -> 'timeSeries' -> 'properties'/);
  assert.match(predicate ?? "", /order by sample_time\.value desc/);
  assert.match(predicate ?? "", /::numeric >= \$5::numeric/);
  assert.deepEqual(params, [
    "oxygen",
    "2026-08-01T01:30:00.000Z",
    "2026-08-01T00:00:00.000Z",
    "2026-08-01T01:30:00.000Z",
    5
  ]);
});

test("compiles nested property and relationship predicates with parameters", () => {
  const params: unknown[] = ["org", "space", "namespace"];
  const predicate = postgresObjectFilterExpressionPredicate({
    kind: "group",
    operator: "or",
    clauses: [
      {
        kind: "property",
        propertyId: "status",
        operator: "equals",
        value: "delayed"
      },
      {
        kind: "group",
        operator: "and",
        clauses: [
          {
            kind: "link",
            linkTypeId: "flight-aircraft",
            direction: "outgoing",
            operator: "has"
          },
          {
            kind: "linked_property",
            linkTypeId: "flight-aircraft",
            direction: "outgoing",
            linkedObjectTypeId: "Aircraft",
            propertyId: "manufacturedYear",
            operator: "equals",
            value: 2018
          }
        ]
      }
    ]
  }, params);

  assert.match(predicate ?? "", /objects\.property_text/);
  assert.match(predicate ?? "", /from platform_active_object_links_view object_link_filter_1/);
  assert.match(predicate ?? "", /join platform_active_indexed_objects_view linked_object_filter_3/);
  assert.match(predicate ?? "", / or /);
  assert.match(predicate ?? "", / and /);
  assert.deepEqual(params, [
    "org",
    "space",
    "namespace",
    "status",
    "delayed",
    "flight-aircraft",
    "flight-aircraft",
    "Aircraft",
    "manufacturedYear",
    "2018"
  ]);
});

test("compiles negative and specific linked-object predicates", () => {
  const params: unknown[] = [];
  const predicate = postgresObjectFilterExpressionPredicate({
    kind: "group",
    operator: "and",
    clauses: [
      {
        kind: "link",
        linkTypeId: "flight-delay",
        direction: "outgoing",
        operator: "not_has"
      },
      {
        kind: "linked_object",
        linkTypeId: "flight-airline",
        direction: "outgoing",
        linkedObjectTypeId: "Airline",
        objectIds: ["airline-one"]
      }
    ]
  }, params);

  assert.match(predicate ?? "", /not exists/);
  assert.match(predicate ?? "", /= any\(\$4::text\[\]\)/);
  assert.deepEqual(params, [
    "flight-delay",
    "flight-airline",
    "Airline",
    ["airline-one"]
  ]);
});

test("compiles nested NOT expressions using the same parameterized predicate path", () => {
  const params: unknown[] = [];
  const predicate = postgresObjectFilterExpressionPredicate({
    kind: "not",
    clause: {
      kind: "property",
      propertyId: "status",
      operator: "equals",
      value: "cancelled"
    }
  }, params);

  assert.equal(predicate, "not (objects.property_text ->> $1 = $2)");
  assert.deepEqual(params, ["status", "cancelled"]);
});

test("compiles direct and linked token filters through raw Object Index values", () => {
  const params: unknown[] = [];
  const predicate = postgresObjectFilterExpressionPredicate({
    kind: "group",
    operator: "and",
    clauses: [
      {
        kind: "property",
        propertyId: "description",
        operator: "match_all_tokens",
        value: "red deer"
      },
      {
        kind: "linked_property",
        linkTypeId: "claim-document",
        direction: "outgoing",
        linkedObjectTypeId: "Document",
        propertyId: "text",
        operator: "fuzzy_match_any_token",
        value: "collison",
        fuzziness: 1
      }
    ]
  }, params);

  assert.match(predicate ?? "", /objects\.payload -> 'properties' -> \$1/);
  assert.match(predicate ?? "", /linked_object_filter_2\.payload -> 'properties' -> \$7/);
  assert.deepEqual(params, [
    "description",
    "match_all_tokens",
    "red deer",
    -1,
    "claim-document",
    "Document",
    "text",
    "fuzzy_match_any_token",
    "collison",
    1
  ]);
});

test("compiles spatial point predicates through parameterized PostGIS expressions", () => {
  const distanceParams: unknown[] = [];
  const distance = postgresObjectFilterExpressionPredicate({
    kind: "spatial_point",
    longitudePropertyId: "longitude",
    latitudePropertyId: "latitude",
    operator: "within_distance",
    center: [103.8, 1.3],
    distanceMeters: 5_000
  }, distanceParams);
  assert.match(distance ?? "", /platform_active_indexed_object_spatial_points spatial_point_filter_1/);
  assert.match(distance ?? "", /st_dwithin/);
  assert.match(distance ?? "", /object_key = objects\.object_key/);
  assert.deepEqual(distanceParams, ["longitude", "latitude", 103.8, 1.3, 5_000]);

  const boundsParams: unknown[] = [];
  const bounds = postgresObjectFilterExpressionPredicate({
    kind: "spatial_point",
    longitudePropertyId: "lon",
    latitudePropertyId: "lat",
    operator: "within_bounds",
    bounds: { west: 170, south: -10, east: -170, north: 10 }
  }, boundsParams);
  assert.match(bounds ?? "", /st_makeenvelope\(\$5, \$3, 180, \$4, 4326\)/);
  assert.match(bounds ?? "", /st_makeenvelope\(-180, \$3, \$6, \$4, 4326\)/);
  assert.deepEqual(boundsParams, ["lon", "lat", -10, 10, 170, -170]);

  const polygonParams: unknown[] = [];
  const polygon = postgresObjectFilterExpressionPredicate({
    kind: "spatial_point",
    longitudePropertyId: "lon",
    latitudePropertyId: "lat",
    operator: "within_polygon",
    polygon: [[103, 1], [104, 1], [104, 2], [103, 1]]
  }, polygonParams);
  assert.match(polygon ?? "", /st_covers/);
  assert.deepEqual(polygonParams.slice(0, 2), ["lon", "lat"]);
  assert.deepEqual(JSON.parse(String(polygonParams[2])), {
    type: "Polygon",
    coordinates: [[[103, 1], [104, 1], [104, 2], [103, 1]]]
  });
});

test("compiles generic point, shape, and track geometry predicates through PostGIS", () => {
  const geometry = {
    type: "LineString" as const,
    coordinates: [[103.8, 1.3] as const, [104, 1.3] as const]
  };
  const pointParams: unknown[] = [];
  const point = postgresObjectFilterExpressionPredicate({
    kind: "spatial_point",
    longitudePropertyId: "longitude",
    latitudePropertyId: "latitude",
    operator: "intersects_geometry",
    geometry
  }, pointParams);
  assert.match(point ?? "", /st_intersects/);
  assert.match(point ?? "", /platform_active_indexed_object_spatial_points/);
  assert.deepEqual(pointParams.slice(0, 2), ["longitude", "latitude"]);
  assert.deepEqual(JSON.parse(String(pointParams[2])), geometry);

  const shapeParams: unknown[] = [];
  const shape = postgresObjectFilterExpressionPredicate({
    kind: "spatial_shape",
    propertyId: "boundary",
    operator: "within_geometry_distance",
    geometry,
    distanceMeters: 2_000
  }, shapeParams);
  assert.match(shape ?? "", /objects\.payload -> 'properties' -> \$1/);
  assert.match(shape ?? "", /st_geomfromgeojson/);
  assert.match(shape ?? "", /st_dwithin/);
  assert.deepEqual(shapeParams, ["boundary", JSON.stringify(geometry), 2_000]);

  const trackParams: unknown[] = [];
  const track = postgresObjectFilterExpressionPredicate({
    kind: "spatial_track",
    latitudeTimeSeriesPropertyId: "latitude",
    longitudeTimeSeriesPropertyId: "longitude",
    operator: "within_geometry_distance",
    geometry,
    distanceMeters: 750
  }, trackParams);
  assert.match(track ?? "", /platform_active_indexed_object_spatial_tracks spatial_track_filter_1/);
  assert.match(track ?? "", /latitude_time_series_property_id = \$1/);
  assert.match(track ?? "", /longitude_time_series_property_id = \$2/);
  assert.match(track ?? "", /st_dwithin/);
  assert.deepEqual(trackParams, ["latitude", "longitude", JSON.stringify(geometry), 750]);
});
