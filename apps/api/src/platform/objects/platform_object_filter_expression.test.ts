import assert from "node:assert/strict";
import test from "node:test";
import type { PlatformObjectFilterExpression, PlatformObjectRecord } from "#shared/objects";
import { platformObjectFilterMatcher } from "./platform_object_filter_expression.js";

const records: PlatformObjectRecord[] = [
  {
    objectTypeId: "Flight",
    objectId: "flight-one",
    properties: {
      status: "delayed",
      passengerCount: 140,
      departedAt: "2026-07-27T08:00:00.000Z"
    },
    links: { "flight-aircraft": ["aircraft-one"] }
  },
  {
    objectTypeId: "Flight",
    objectId: "flight-two",
    properties: { status: "on-time" }
  },
  {
    objectTypeId: "Aircraft",
    objectId: "aircraft-one",
    properties: { manufacturedYear: 2018 }
  }
];

test("matches link presence and linked properties in both directions", () => {
  const matches = platformObjectFilterMatcher(records);
  assert.equal(matches(records[0]!, {
    kind: "link",
    linkTypeId: "flight-aircraft",
    direction: "outgoing",
    operator: "has"
  }), true);
  assert.equal(matches(records[1]!, {
    kind: "link",
    linkTypeId: "flight-aircraft",
    direction: "outgoing",
    operator: "not_has"
  }), true);
  assert.equal(matches(records[0]!, {
    kind: "linked_property",
    linkTypeId: "flight-aircraft",
    direction: "outgoing",
    linkedObjectTypeId: "Aircraft",
    propertyId: "manufacturedYear",
    operator: "equals",
    value: 2018
  }), true);
  assert.equal(matches(records[2]!, {
    kind: "linked_object",
    linkTypeId: "flight-aircraft",
    direction: "incoming",
    linkedObjectTypeId: "Flight",
    objectIds: ["flight-one"]
  }), true);
});

test("matches nested boolean groups", () => {
  const matches = platformObjectFilterMatcher(records);
  const expression: PlatformObjectFilterExpression = {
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
        kind: "link",
        linkTypeId: "flight-aircraft",
        direction: "outgoing",
        operator: "has"
      }
    ]
  };
  assert.equal(matches(records[0]!, expression), true);
  assert.equal(matches(records[1]!, expression), false);
  assert.equal(matches(records[2]!, expression), false);
});

test("matches the latest time-series value at the governed selected instant", () => {
  const sensor: PlatformObjectRecord = {
    objectTypeId: "Sensor",
    objectId: "pond-a",
    properties: {},
    timeSeries: { properties: { oxygen: [
      { timestamp: "2026-08-01T00:00:00.000Z", value: 4 },
      { timestamp: "2026-08-01T01:00:00.000Z", value: 7 },
      { timestamp: "2026-08-01T02:00:00.000Z", value: 3 }
    ] } }
  };
  const matches = platformObjectFilterMatcher([sensor]);
  assert.equal(matches(sensor, {
    kind: "time_series",
    propertyId: "oxygen",
    operator: "gte",
    value: 6,
    selectedTime: "2026-08-01T01:30:00.000Z",
    rangeStart: "2026-08-01T00:30:00.000Z",
    rangeEnd: "2026-08-01T01:30:00.000Z"
  }), true);
  assert.equal(matches(sensor, {
    kind: "time_series",
    propertyId: "oxygen",
    operator: "has_property",
    selectedTime: "2026-08-01T00:15:00.000Z",
    rangeStart: "2026-08-01T00:05:00.000Z"
  }), false);
});

test("matches and excludes exact ObjectSet identities", () => {
  const matches = platformObjectFilterMatcher(records);
  const selected: PlatformObjectFilterExpression = {
    kind: "object_ids",
    objectIds: ["flight-one", "aircraft-one"]
  };
  assert.equal(matches(records[0]!, selected), true);
  assert.equal(matches(records[1]!, selected), false);
  assert.equal(matches(records[2]!, selected), true);
  assert.equal(matches(records[0]!, { kind: "not", clause: selected }), false);
  assert.equal(matches(records[1]!, { kind: "not", clause: selected }), true);
});

test("matches range and property-presence expressions against Ontology properties", () => {
  const matches = platformObjectFilterMatcher(records);
  assert.equal(matches(records[0]!, {
    kind: "group",
    operator: "and",
    clauses: [
      {
        kind: "property",
        propertyId: "passengerCount",
        operator: "gte",
        value: 100
      },
      {
        kind: "property",
        propertyId: "departedAt",
        operator: "lt",
        value: "2026-07-27T09:00:00.000Z"
      },
      {
        kind: "property",
        propertyId: "status",
        operator: "has_property"
      }
    ]
  }), true);
  assert.equal(matches(records[1]!, {
    kind: "property",
    propertyId: "departedAt",
    operator: "has_property"
  }), false);
});

test("negates nested filters without changing the underlying Ontology records", () => {
  const matches = platformObjectFilterMatcher(records);
  assert.equal(matches(records[0]!, {
    kind: "not",
    clause: {
      kind: "property",
      propertyId: "status",
      operator: "equals",
      value: "on-time"
    }
  }), true);
  assert.equal(matches(records[1]!, {
    kind: "not",
    clause: {
      kind: "property",
      propertyId: "status",
      operator: "equals",
      value: "on-time"
    }
  }), false);
});

test("matches system point, shape, and track geometry expressions", () => {
  const spatialRecords: PlatformObjectRecord[] = [{
    objectTypeId: "Vessel",
    objectId: "vessel-one",
    properties: { longitude: 103.9, latitude: 1.3 }
  }, {
    objectTypeId: "PortZone",
    objectId: "zone-one",
    properties: {
      boundary: {
        type: "Polygon",
        coordinates: [[
          [103.7, 1.1], [104.1, 1.1], [104.1, 1.5], [103.7, 1.5], [103.7, 1.1]
        ]]
      }
    }
  }, {
    objectTypeId: "Vehicle",
    objectId: "vehicle-one",
    properties: {},
    timeSeries: { properties: {
      latitude: [
        { timestamp: "2026-01-01T00:00:00Z", value: 1.2 },
        { timestamp: "2026-01-01T00:01:00Z", value: 1.4 }
      ],
      longitude: [
        { timestamp: "2026-01-01T00:00:00Z", value: 103.8 },
        { timestamp: "2026-01-01T00:01:00Z", value: 104 }
      ]
    } },
    spatial: { pointBindings: [], trackBindings: [{
      bindingId: "reported-track",
      latitudeTimeSeriesPropertyId: "latitude",
      longitudeTimeSeriesPropertyId: "longitude"
    }] }
  }];
  const matches = platformObjectFilterMatcher(spatialRecords);
  const line = {
    type: "LineString" as const,
    coordinates: [[103.8, 1.3] as const, [104, 1.3] as const]
  };
  assert.equal(matches(spatialRecords[0]!, {
    kind: "spatial_point",
    longitudePropertyId: "longitude",
    latitudePropertyId: "latitude",
    operator: "intersects_geometry",
    geometry: line
  }), true);
  assert.equal(matches(spatialRecords[1]!, {
    kind: "spatial_shape",
    propertyId: "boundary",
    operator: "intersects_geometry",
    geometry: line
  }), true);
  assert.equal(matches(spatialRecords[2]!, {
    kind: "spatial_track",
    latitudeTimeSeriesPropertyId: "latitude",
    longitudeTimeSeriesPropertyId: "longitude",
    operator: "intersects_geometry",
    geometry: line
  }), true);
});
