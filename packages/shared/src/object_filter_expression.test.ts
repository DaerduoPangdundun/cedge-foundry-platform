import assert from "node:assert/strict";
import test from "node:test";
import { validatePlatformObjectFilterExpression } from "./object_filter_expression.js";

test("validates nested property and link filter expressions", () => {
  assert.equal(validatePlatformObjectFilterExpression({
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
  }), null);
});

test("validates specific linked object filters", () => {
  assert.equal(validatePlatformObjectFilterExpression({
    kind: "linked_object",
    linkTypeId: "flight-airline",
    direction: "outgoing",
    linkedObjectTypeId: "Airline",
    objectIds: ["airline-one", "airline-two"]
  }), null);
});

test("validates direct ObjectSet identity membership filters", () => {
  assert.equal(validatePlatformObjectFilterExpression({
    kind: "object_ids",
    objectIds: []
  }), null);
  assert.match(validatePlatformObjectFilterExpression({
    kind: "object_ids",
    objectIds: Array.from({ length: 10_001 }, (_, index) => `object-${index}`)
  }) ?? "", /at most 10000/);
  assert.match(validatePlatformObjectFilterExpression({
    kind: "object_ids",
    objectIds: [" "]
  }) ?? "", /invalid object id/);
});

test("validates range and property-presence filters", () => {
  assert.equal(validatePlatformObjectFilterExpression({
    kind: "group",
    operator: "and",
    clauses: [
      {
        kind: "property",
        propertyId: "observedAt",
        operator: "gte",
        value: "2026-07-27T00:00:00.000Z"
      },
      {
        kind: "property",
        propertyId: "windSpeed",
        operator: "lt",
        value: 30
      },
      {
        kind: "property",
        propertyId: "course",
        operator: "has_property"
      }
    ]
  }), null);
  assert.match(validatePlatformObjectFilterExpression({
    kind: "property",
    propertyId: "course",
    operator: "has_property",
    value: true
  }) ?? "", /must not declare a value/);
});

test("validates token filters and bounds fuzzy edit distance", () => {
  assert.equal(validatePlatformObjectFilterExpression({
    kind: "property",
    propertyId: "description",
    operator: "fuzzy_match_all_tokens",
    value: "Michael Smith",
    fuzziness: 2
  }), null);
  assert.equal(validatePlatformObjectFilterExpression({
    kind: "linked_property",
    linkTypeId: "claim-document",
    direction: "outgoing",
    linkedObjectTypeId: "Document",
    propertyId: "text",
    operator: "phrase_prefix",
    value: "red car coll"
  }), null);
  assert.match(validatePlatformObjectFilterExpression({
    kind: "property",
    propertyId: "description",
    operator: "phrase",
    value: "ready",
    fuzziness: 1
  }) ?? "", /fuzziness is invalid/);
  assert.match(validatePlatformObjectFilterExpression({
    kind: "property",
    propertyId: "description",
    operator: "fuzzy_match_any_token",
    value: "ready",
    fuzziness: 3
  }) ?? "", /fuzziness is invalid/);
  assert.match(validatePlatformObjectFilterExpression({
    kind: "property",
    propertyId: "description",
    operator: "match_any_token",
    value: true
  }) ?? "", /must be a string/);
});

test("validates nested NOT filters", () => {
  assert.equal(validatePlatformObjectFilterExpression({
    kind: "not",
    clause: {
      kind: "group",
      operator: "or",
      clauses: [
        {
          kind: "property",
          propertyId: "status",
          operator: "equals",
          value: "cancelled"
        },
        {
          kind: "property",
          propertyId: "status",
          operator: "not_has_property"
        }
      ]
    }
  }), null);
  assert.match(validatePlatformObjectFilterExpression({
    kind: "not"
  }) ?? "", /requires one clause/);
});

test("validates spatial point distance, bounds, and polygon filters", () => {
  assert.equal(validatePlatformObjectFilterExpression({
    kind: "spatial_point",
    longitudePropertyId: "longitude",
    latitudePropertyId: "latitude",
    operator: "within_distance",
    center: [103.8, 1.3],
    distanceMeters: 5_000
  }), null);
  assert.equal(validatePlatformObjectFilterExpression({
    kind: "spatial_point",
    longitudePropertyId: "longitude",
    latitudePropertyId: "latitude",
    operator: "within_bounds",
    bounds: { west: 103, south: 1, east: 104, north: 2 }
  }), null);
  assert.equal(validatePlatformObjectFilterExpression({
    kind: "spatial_point",
    longitudePropertyId: "longitude",
    latitudePropertyId: "latitude",
    operator: "within_polygon",
    polygon: [[103, 1], [104, 1], [104, 2], [103, 1]]
  }), null);
  assert.match(validatePlatformObjectFilterExpression({
    kind: "spatial_point",
    longitudePropertyId: "longitude",
    latitudePropertyId: "latitude",
    operator: "within_distance",
    center: [181, 1],
    distanceMeters: 5_000
  }) ?? "", /center is invalid/);
  assert.match(validatePlatformObjectFilterExpression({
    kind: "spatial_point",
    longitudePropertyId: "longitude",
    latitudePropertyId: "latitude",
    operator: "within_polygon",
    polygon: [[103, 1], [104, 1], [104, 2], [103, 2]]
  }) ?? "", /must be closed/);
});

test("validates reusable point, shape, and track geometry filters", () => {
  const geometry = {
    type: "LineString",
    coordinates: [[103.8, 1.3], [104, 1.3]]
  };
  assert.equal(validatePlatformObjectFilterExpression({
    kind: "spatial_point",
    longitudePropertyId: "longitude",
    latitudePropertyId: "latitude",
    operator: "intersects_geometry",
    geometry
  }), null);
  assert.equal(validatePlatformObjectFilterExpression({
    kind: "spatial_shape",
    propertyId: "boundary",
    operator: "within_geometry_distance",
    geometry,
    distanceMeters: 2_000
  }), null);
  assert.equal(validatePlatformObjectFilterExpression({
    kind: "spatial_track",
    latitudeTimeSeriesPropertyId: "latitude",
    longitudeTimeSeriesPropertyId: "longitude",
    operator: "intersects_geometry",
    geometry
  }), null);
  assert.match(validatePlatformObjectFilterExpression({
    kind: "spatial_track",
    latitudeTimeSeriesPropertyId: "invalid property",
    longitudeTimeSeriesPropertyId: "longitude",
    operator: "intersects_geometry",
    geometry
  }) ?? "", /time-series property id is invalid/);
  assert.match(validatePlatformObjectFilterExpression({
    kind: "spatial_shape",
    propertyId: "boundary",
    operator: "within_geometry_distance",
    geometry,
    distanceMeters: -1
  }) ?? "", /finite non-negative/);
  assert.match(validatePlatformObjectFilterExpression({
    kind: "spatial_shape",
    propertyId: "boundary",
    operator: "intersects_geometry",
    geometry: { type: "GeometryCollection", geometries: [] }
  }) ?? "", /valid positions/);
});

test("rejects malformed, empty, and excessively nested filters", () => {
  assert.match(validatePlatformObjectFilterExpression({
    kind: "group",
    operator: "and",
    clauses: []
  }) ?? "", /between 1 and 20/);
  assert.match(validatePlatformObjectFilterExpression({
    kind: "link",
    linkTypeId: "unsafe link",
    direction: "outgoing",
    operator: "has"
  }) ?? "", /link type id/);
  assert.match(validatePlatformObjectFilterExpression({
    kind: "linked_property",
    linkTypeId: "flight-aircraft",
    direction: "sideways",
    linkedObjectTypeId: "Aircraft",
    propertyId: "year",
    operator: "equals",
    value: 2018
  }) ?? "", /direction/);
});
