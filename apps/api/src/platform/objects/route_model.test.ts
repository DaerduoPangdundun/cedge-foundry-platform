import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  objectHistoryRouteOptions,
  objectSetHistoryFrameRouteOptions,
  objectQueryRouteRequest,
  objectSearchRouteRequest,
  ObjectRouteError,
  readMapChoroplethRequestBody,
  readObjectAggregationRequestBody,
  readObjectRecordPageRequestBody,
  readObjectSetQueryRequestBody,
  readQueryRequestBody,
  readSaveObjectSetRequestBody,
  readDeleteSavedObjectSetRequestBody,
  savedObjectSetReadRouteOptions
} from "./route_model.js";
import {
  encodePlatformObjectIndexHistoryCursor,
  encodePlatformObjectSetMemberCursor
} from "./platform_object_index_persistence.js";

describe("object route model", () => {
  it("requires an optimistic membership version for Saved ObjectSet deletion", () => {
    assert.deepEqual(readDeleteSavedObjectSetRequestBody(JSON.stringify({
      expectedMembershipVersion: "membership-v3:one",
      requireEmpty: true
    })), {
      expectedMembershipVersion: "membership-v3:one",
      requireEmpty: true
    });
    assert.throws(() => readDeleteSavedObjectSetRequestBody("{}"), /expectedMembershipVersion is required/);
  });

  it("parses bounded time-series aggregation selections and fails closed on invalid windows", () => {
    const request = readObjectAggregationRequestBody(JSON.stringify({
      objectTypeId: "Sensor",
      groupBy: {
        kind: "fixed_width",
        propertyId: "oxygen",
        width: 1,
        timeSeries: {
          selectedTime: "2026-08-01T01:00:00Z",
          rangeStart: "2026-08-01T00:00:00Z",
          rangeEnd: "2026-08-01T02:00:00Z"
        }
      },
      metric: { operation: "count" }
    }));
    assert.deepEqual(request.groupBy?.timeSeries, {
      selectedTime: "2026-08-01T01:00:00.000Z",
      rangeStart: "2026-08-01T00:00:00.000Z",
      rangeEnd: "2026-08-01T02:00:00.000Z"
    });
    assert.throws(() => readObjectAggregationRequestBody(JSON.stringify({
      objectTypeId: "Sensor",
      groupBy: {
        kind: "values",
        propertyId: "oxygen",
        selection: "exact",
        timeSeries: {
          selectedTime: "2026-08-01T03:00:00Z",
          rangeEnd: "2026-08-01T02:00:00Z"
        }
      },
      metric: { operation: "count" }
    })), /selectedTime must not exceed rangeEnd/);
  });

  it("rejects invalid query limits", () => {
    assert.throws(
      () => objectQueryRouteRequest(new URL("http://localhost/api/objects?limit=abc")),
      ObjectRouteError
    );
    assert.throws(
      () => objectQueryRouteRequest(new URL("http://localhost/api/objects?limit=1.5")),
      /limit must be a positive integer/
    );
  });

  it("bounds valid query limits", () => {
    assert.equal(
      objectQueryRouteRequest(new URL("http://localhost/api/objects?limit=500")).limit,
      100
    );
    const paged = objectQueryRouteRequest(new URL("http://localhost/api/object-sets/search?cursor=record-page&objectIdsLimit=500&objectIdsCursor=cursor-one"));
    assert.equal(paged.cursor, "record-page");
    assert.equal(paged.objectIdsLimit, 100);
    assert.equal(paged.objectIdsCursor, "cursor-one");
    assert.equal(readQueryRequestBody(JSON.stringify({ cursor: "record-page-two" })).cursor, "record-page-two");
  });

  it("allows larger governed member pages only for ObjectSet query bodies", () => {
    const objectSetQuery = readObjectSetQueryRequestBody(JSON.stringify({
      objectTypeId: "Vessel",
      limit: 500,
      objectIdsLimit: 500
    }));
    assert.equal(objectSetQuery.objectTypeId, "Vessel");
    assert.equal(objectSetQuery.limit, 100);
    assert.equal(objectSetQuery.objectIdsLimit, 500);
    assert.equal(
      readObjectSetQueryRequestBody(JSON.stringify({ objectIdsLimit: 5_000 })).objectIdsLimit,
      1_000
    );
    assert.equal(
      readQueryRequestBody(JSON.stringify({ objectIdsLimit: 500 })).objectIdsLimit,
      100
    );
  });

  it("allows larger record pages only through the governed page parser", () => {
    assert.equal(
      readObjectRecordPageRequestBody(JSON.stringify({ limit: 2_000 })).limit,
      2_000
    );
    assert.equal(
      readObjectRecordPageRequestBody(JSON.stringify({ limit: 5_000 })).limit,
      2_000
    );
    assert.equal(
      readQueryRequestBody(JSON.stringify({ limit: 2_000 })).limit,
      100
    );
  });

  it("parses positive time-series bucket requests without applying the object limit cap", () => {
    assert.equal(
      objectQueryRouteRequest(
        new URL("http://localhost/api/objects?timeSeriesBuckets=200")
      ).timeSeriesBuckets,
      200
    );
    assert.equal(
      readQueryRequestBody(JSON.stringify({ timeSeriesBuckets: 500 })).timeSeriesBuckets,
      500
    );
    assert.throws(
      () => objectQueryRouteRequest(
        new URL("http://localhost/api/objects?timeSeriesBuckets=0")
      ),
      /timeSeriesBuckets must be a positive safe integer/
    );
    assert.throws(
      () => readQueryRequestBody(JSON.stringify({ timeSeriesBuckets: 1.5 })),
      /timeSeriesBuckets must be a positive safe integer/
    );
  });

  it("parses supported search syntax and rejects invalid expressions", () => {
    assert.equal(
      objectSearchRouteRequest(new URL("http://localhost/api/objects/search?q=yellow%20AND%20cab")).query,
      "yellow AND cab"
    );
    assert.throws(
      () => objectSearchRouteRequest(new URL("http://localhost/api/objects/search?q=%2Asmith")),
      /Leading wildcards/
    );
    assert.throws(
      () => objectSearchRouteRequest(new URL("http://localhost/api/objects/search?q=%22yellow")),
      /unclosed quotation/
    );
    assert.throws(
      () => objectQueryRouteRequest(new URL("http://localhost/api/objects?q=yellow%20AND")),
      /missing an operand/
    );
  });

  it("passes Object Explorer aggregation SQL without treating COUNT(*) as a wildcard search", () => {
    const sql = 'SELECT "country" AS value, COUNT(*) AS count FROM "Sales" GROUP BY "country"';
    assert.equal(
      readQueryRequestBody(JSON.stringify({ objectTypeId: "Sales", query: sql })).query,
      sql
    );
    assert.equal(
      objectQueryRouteRequest(new URL(`http://localhost/api/objects?q=${encodeURIComponent(sql)}`)).query,
      sql
    );
  });

  it("parses bounded structured Object Index aggregation requests", () => {
    assert.deepEqual(readObjectAggregationRequestBody(JSON.stringify({
      objectTypeId: "PortCall",
      groupBy: {
        kind: "ranges",
        propertyId: "size",
        ranges: [
          { min: 0, max: 10, label: "small" },
          { min: 10, max: 100, label: "large" }
        ]
      },
      segmentBy: { kind: "values", propertyId: "status", selection: "exact" },
      metric: { operation: "average", propertyId: "duration" },
      projectId: "project-singapore",
      limit: 500,
      filterExpression: {
        kind: "property",
        propertyId: "status",
        operator: "equals",
        value: "arrived"
      }
    })), {
      objectTypeId: "PortCall",
      groupBy: {
        kind: "ranges",
        propertyId: "size",
        ranges: [
          { min: 0, max: 10, label: "small" },
          { min: 10, max: 100, label: "large" }
        ]
      },
      segmentBy: { kind: "values", propertyId: "status", selection: "exact" },
      metric: { operation: "average", propertyId: "duration" },
      projectId: "project-singapore",
      limit: 500,
      filterExpression: {
        kind: "property",
        propertyId: "status",
        operator: "equals",
        value: "arrived"
      }
    });
    assert.throws(
      () => readObjectAggregationRequestBody(JSON.stringify({
        objectTypeId: "PortCall",
        propertyId: "legacy"
      })),
      /metric is required/
    );
    assert.deepEqual(readObjectAggregationRequestBody(JSON.stringify({
      objectTypeId: "PortCall",
      metric: { operation: "count" }
    })), {
      objectTypeId: "PortCall",
      metric: { operation: "count" },
      limit: 20
    });
    assert.deepEqual(readObjectAggregationRequestBody(JSON.stringify({
      objectTypeId: "PortCall",
      metric: {
        operation: "median",
        propertyId: "transitionDurationMillis"
      }
    })), {
      objectTypeId: "PortCall",
      metric: {
        operation: "median",
        propertyId: "transitionDurationMillis"
      },
      limit: 20
    });
    assert.deepEqual(readObjectAggregationRequestBody(JSON.stringify({
      objectTypeId: "PortCall",
      metric: {
        operation: "average",
        propertyId: "estimatedArrival",
        valueType: "timestamp"
      }
    })), {
      objectTypeId: "PortCall",
      metric: {
        operation: "average",
        propertyId: "estimatedArrival",
        valueType: "timestamp"
      },
      limit: 20
    });
    assert.throws(
      () => readObjectAggregationRequestBody(JSON.stringify({
        objectTypeId: "PortCall",
        metric: { operation: "sum", propertyId: "estimatedArrival", valueType: "date" }
      })),
      /sum metric only supports number valueType/
    );
    assert.throws(
      () => readObjectAggregationRequestBody(JSON.stringify({
        objectTypeId: "PortCall",
        metric: { operation: "average", propertyId: "duration", valueType: "duration" }
      })),
      /metric.valueType is unsupported/
    );
    assert.throws(
      () => readObjectAggregationRequestBody(JSON.stringify({
        objectTypeId: "PortCall",
        segmentBy: { kind: "values", propertyId: "status", selection: "exact" },
        metric: { operation: "count" }
      })),
      /segmentBy requires groupBy/
    );
    assert.throws(
      () => readObjectAggregationRequestBody(JSON.stringify({
        objectTypeId: "PortCall",
        groupBy: { kind: "values", propertyId: "status" },
        metric: { operation: "count" }
      })),
      /selection is required/
    );
    assert.throws(() => readObjectAggregationRequestBody(JSON.stringify({
      objectTypeId: "PortCall",
      groupBy: {
        kind: "ranges",
        propertyId: "size",
        ranges: [{ min: 0, max: 10 }, { min: 9, max: 20 }]
      },
      metric: { operation: "count" }
    })), /must not overlap/);
  });

  it("parses strict governed Choropleth requests", () => {
    assert.deepEqual(readMapChoroplethRequestBody(JSON.stringify({
      factObjectTypeId: "PortCall",
      factFilterExpression: {
        kind: "property",
        propertyId: "status",
        operator: "equals",
        value: "arrived"
      },
      regionPropertyId: "countryCode",
      regionObjectTypeId: "CountryRegion",
      regionIdentityPropertyId: "isoCode",
      regionShapeBindingId: "boundary",
      value: {
        kind: "standard",
        metric: { operation: "sum", propertyId: "grossTonnage", valueType: "number" }
      },
      projectId: "project-maritime",
      limit: 50
    })), {
      factObjectTypeId: "PortCall",
      factFilterExpression: {
        kind: "property",
        propertyId: "status",
        operator: "equals",
        value: "arrived"
      },
      regionPropertyId: "countryCode",
      regionObjectTypeId: "CountryRegion",
      regionIdentityPropertyId: "isoCode",
      regionShapeBindingId: "boundary",
      value: {
        kind: "standard",
        metric: { operation: "sum", propertyId: "grossTonnage", valueType: "number" }
      },
      projectId: "project-maritime",
      limit: 50
    });
    assert.throws(
      () => readMapChoroplethRequestBody(JSON.stringify({
        factObjectTypeId: "PortCall",
        regionPropertyId: "countryCode",
        regionObjectTypeId: "CountryRegion",
        regionIdentityPropertyId: "isoCode",
        regionShapeBindingId: "boundary",
        value: { kind: "standard", metric: { operation: "count" } },
        browserComputedDomain: true
      })),
      /unsupported field browserComputedDomain/
    );
    assert.throws(
      () => readMapChoroplethRequestBody(JSON.stringify({
        factObjectTypeId: "PortCall",
        regionPropertyId: "countryCode",
        regionObjectTypeId: "CountryRegion",
        regionIdentityPropertyId: "isoCode",
        regionShapeBindingId: "boundary",
        value: {
          kind: "standard",
          metric: { operation: "min", propertyId: "arrivalDate", valueType: "date" }
        }
      })),
      /must use number valueType/
    );
    assert.deepEqual(readMapChoroplethRequestBody(JSON.stringify({
      factObjectTypeId: "PortCall",
      regionPropertyId: "countryCode",
      regionObjectTypeId: "CountryRegion",
      regionIdentityPropertyId: "isoCode",
      regionShapeBindingId: "boundary",
      value: {
        kind: "expression",
        aggregations: [{
          id: "tonnage",
          metric: { operation: "sum", propertyId: "grossTonnage" }
        }],
        regionProperties: [{ id: "area", propertyId: "areaSquareKm" }],
        expression: {
          kind: "operator",
          operator: "divide",
          args: [
            { kind: "input", path: "aggregations.tonnage" },
            { kind: "input", path: "region.area" }
          ]
        }
      }
    })).value, {
      kind: "expression",
      aggregations: [{
        id: "tonnage",
        metric: { operation: "sum", propertyId: "grossTonnage" }
      }],
      regionProperties: [{ id: "area", propertyId: "areaSquareKm" }],
      expression: {
        kind: "operator",
        operator: "divide",
        args: [
          { kind: "input", path: "aggregations.tonnage" },
          { kind: "input", path: "region.area" }
        ]
      }
    });
    assert.throws(
      () => readMapChoroplethRequestBody(JSON.stringify({
        factObjectTypeId: "PortCall",
        regionPropertyId: "countryCode",
        regionObjectTypeId: "CountryRegion",
        regionIdentityPropertyId: "isoCode",
        regionShapeBindingId: "boundary",
        value: {
          kind: "expression",
          aggregations: [{ id: "count", metric: { operation: "count" } }],
          regionProperties: [],
          expression: { kind: "input", path: "browser.count" }
        }
      })),
      /input is not declared/
    );
  });

  it("rejects invalid body limits", () => {
    assert.throws(
      () => readQueryRequestBody(JSON.stringify({ limit: 0 })),
      /limit must be a positive integer/
    );
    assert.throws(
      () => readQueryRequestBody(JSON.stringify({ objectIdsOffset: 1 })),
      /objectIdsOffset is no longer supported; use objectIdsCursor/
    );
    assert.throws(
      () => readQueryRequestBody(JSON.stringify({ objectIdsCursor: "x".repeat(2049) })),
      /objectIdsCursor must be a string up to 2048 characters/
    );
    assert.throws(
      () => readQueryRequestBody(JSON.stringify({ cursor: "x".repeat(2049) })),
      /cursor must be a string up to 2048 characters/
    );
  });

  it("parses fixed-width and typed temporal ObjectSet bucket definitions", () => {
    assert.deepEqual(readObjectAggregationRequestBody(JSON.stringify({
      objectTypeId: "Observation",
      groupBy: { kind: "fixed_width", propertyId: "temperature", width: 2.5 },
      segmentBy: {
        kind: "temporal",
        propertyId: "observedAt",
        valueType: "timestamp",
        unit: "minute",
        size: 15
      },
      metric: { operation: "count" }
    })).groupBy, {
      kind: "fixed_width",
      propertyId: "temperature",
      width: 2.5
    });
    assert.deepEqual(readObjectAggregationRequestBody(JSON.stringify({
      objectTypeId: "Observation",
      groupBy: {
        kind: "temporal",
        propertyId: "observedDate",
        valueType: "date",
        unit: "month"
      },
      metric: { operation: "count" }
    })).groupBy, {
      kind: "temporal",
      propertyId: "observedDate",
      valueType: "date",
      unit: "month"
    });
    assert.throws(
      () => readObjectAggregationRequestBody(JSON.stringify({
        objectTypeId: "Observation",
        groupBy: { kind: "fixed_width", propertyId: "temperature", width: 0 },
        metric: { operation: "count" }
      })),
      /positive finite width/
    );
    assert.throws(
      () => readObjectAggregationRequestBody(JSON.stringify({
        objectTypeId: "Observation",
        groupBy: {
          kind: "temporal",
          propertyId: "observedDate",
          valueType: "date",
          unit: "hour"
        },
        metric: { operation: "count" }
      })),
      /date temporal groupBy does not support unit hour/
    );
    assert.throws(
      () => readObjectAggregationRequestBody(JSON.stringify({
        objectTypeId: "Observation",
        groupBy: {
          kind: "temporal",
          propertyId: "observedAt",
          valueType: "timestamp",
          unit: "month",
          size: 2
        },
        metric: { operation: "count" }
      })),
      /unit month only supports size 1/
    );
  });

  it("parses structured property filters and rejects malformed filters", () => {
    const request = readQueryRequestBody(JSON.stringify({
      objectTypeId: "Vessel",
      filters: {
        name: { operator: "starts_with", value: "Jolly" },
        active: { operator: "not_equals", value: false }
      }
    }));
    assert.deepEqual(request.filters, {
      name: { operator: "starts_with", value: "Jolly" },
      active: { operator: "not_equals", value: false }
    });
    assert.throws(
      () => readQueryRequestBody(JSON.stringify({
        filters: { "unsafe.property": "value" }
      })),
      /property id is invalid/
    );
    assert.throws(
      () => readQueryRequestBody(JSON.stringify({
        filters: { name: { operator: "unknown", value: "value" } }
      })),
      /filter is invalid/
    );
  });

  it("parses nested property and link filter expressions", () => {
    const request = readQueryRequestBody(JSON.stringify({
      objectTypeId: "Flight",
      filterExpression: {
        kind: "group",
        operator: "and",
        clauses: [
          {
            kind: "property",
            propertyId: "status",
            operator: "not_equals",
            value: "cancelled"
          },
          {
            kind: "linked_property",
            linkTypeId: "flight-aircraft",
            direction: "outgoing",
            linkedObjectTypeId: "Aircraft",
            propertyId: "manufacturedYear",
            operator: "equals",
            value: 2018
          },
          {
            kind: "property",
            propertyId: "description",
            operator: "fuzzy_match_all_tokens",
            value: "ready deploiment",
            fuzziness: 1
          }
        ]
      }
    }));
    assert.equal(request.filterExpression?.kind, "group");
    assert.deepEqual(
      request.filterExpression?.kind === "group"
        ? request.filterExpression.clauses[2]
        : undefined,
      {
        kind: "property",
        propertyId: "description",
        operator: "fuzzy_match_all_tokens",
        value: "ready deploiment",
        fuzziness: 1
      }
    );
    assert.throws(
      () => readQueryRequestBody(JSON.stringify({
        filterExpression: {
          kind: "property",
          propertyId: "description",
          operator: "phrase",
          value: "ready for deployment",
          fuzziness: 1
        }
      })),
      /fuzziness is invalid/
    );
    assert.throws(
      () => readQueryRequestBody(JSON.stringify({
        filterExpression: {
          kind: "property",
          propertyId: "description",
          operator: "match_any_token",
          value: 42
        }
      })),
      /token filter value must be a string/
    );
    assert.throws(
      () => readQueryRequestBody(JSON.stringify({
        filterExpression: {
          kind: "link",
          linkTypeId: "unsafe link",
          direction: "outgoing",
          operator: "has"
        }
      })),
      /link type id is invalid/
    );
  });

  it("rejects ObjectSet offset pagination", () => {
    assert.throws(
      () => objectQueryRouteRequest(new URL("http://localhost/api/object-sets/search?objectIdsOffset=25")),
      /objectIdsOffset is no longer supported; use objectIdsCursor/
    );
  });

  it("parses saved ObjectSet detail member page options", () => {
    const page = savedObjectSetReadRouteOptions(new URL(
      "http://localhost/api/object-sets/saved/set-one?objectIdsLimit=250&objectIdsCursor=cursor-two"
    ));
    assert.equal(page.objectIdsLimit, 100);
    assert.equal(page.objectIdsCursor, "cursor-two");
    assert.throws(
      () => savedObjectSetReadRouteOptions(new URL("http://localhost/api/object-sets/saved/set-one?objectIdsOffset=100")),
      /objectIdsOffset is no longer supported; use objectIdsCursor/
    );
  });

  it("preserves project resource scope in query and ObjectSet save requests", () => {
    const query = objectQueryRouteRequest(new URL(
      "http://localhost/api/objects?objectTypeId=Part&projectId=project-one&resourceId=file-one&resourceType=project-file"
    ));
    assert.equal(query.projectId, "project-one");
    assert.equal(query.resourceId, "file-one");
    assert.equal(query.resourceType, "project-file");

    const allScopeQuery = objectQueryRouteRequest(new URL(
      "http://localhost/api/objects?objectTypeId=Part&scope=all"
    ));
    assert.equal(allScopeQuery.scope, "all");

    const body = readSaveObjectSetRequestBody(JSON.stringify({
      name: "Scoped set",
      projectId: "project-one",
      resourceId: "agent-one",
      resourceType: "runtime-agent",
      requireNonEmpty: true,
      query: {
        objectTypeId: "Part",
        projectId: "project-one",
        resourceId: "file-one",
        resourceType: "project-file"
      }
    }));
    assert.equal(body.projectId, "project-one");
    assert.equal(body.resourceId, "agent-one");
    assert.equal(body.resourceType, "runtime-agent");
    assert.equal(body.requireNonEmpty, true);
    assert.equal(body.query.projectId, "project-one");
    assert.equal(body.query.resourceId, "file-one");
  });

  it("parses governed link-target ObjectSet derivations", () => {
    const body = readSaveObjectSetRequestBody(JSON.stringify({
      objectSetId: "saved-vessels",
      query: { objectTypeId: "Vessel", projectId: "project-one" },
      derivation: {
        kind: "link_targets",
        sourceObjectSetId: "saved-port-calls",
        linkTypeIds: ["portcall-vessel", "portcall-vessel"],
        targetObjectTypeId: "Vessel"
      }
    }));
    assert.deepEqual(body.derivation, {
      kind: "link_targets",
      sourceObjectSetId: "saved-port-calls",
      linkTypeIds: ["portcall-vessel"],
      targetObjectTypeId: "Vessel",
      direction: "outgoing"
    });
    assert.throws(
      () => readSaveObjectSetRequestBody(JSON.stringify({
        query: { objectTypeId: "Vessel" },
        derivation: { kind: "link_targets", sourceObjectSetId: "source", linkTypeIds: [], targetObjectTypeId: "Vessel" }
      })),
      /between 1 and 20/
    );
  });

  it("rejects invalid object query scope values", () => {
    assert.throws(
      () => objectQueryRouteRequest(new URL("http://localhost/api/objects?scope=everything")),
      /invalid object query scope/
    );
    assert.throws(
      () => readQueryRequestBody(JSON.stringify({ scope: "everything" })),
      /invalid object query scope/
    );
  });

  it("parses and validates object history pagination", () => {
    const cursor = encodePlatformObjectIndexHistoryCursor({
      indexedAt: "2026-07-20T00:00:00.000Z",
      snapshotId: "snapshot-two"
    });
    const options = objectHistoryRouteOptions(new URL(
      `http://localhost/api/objects/Part/P-1/history?limit=250&from=2026-07-19&to=2026-07-20T12:00:00Z&cursor=${cursor}&objectSetId=set-one`
    ));
    assert.equal(options.limit, 100);
    assert.equal(options.from, "2026-07-19T00:00:00.000Z");
    assert.equal(options.to, "2026-07-20T12:00:00.000Z");
    assert.equal(options.cursor, cursor);
    assert.equal(options.objectSetId, "set-one");
    assert.throws(
      () => objectHistoryRouteOptions(new URL("http://localhost/api/objects/Part/P-1/history?from=nope")),
      /object history from must be an ISO timestamp/
    );
    assert.throws(
      () => objectHistoryRouteOptions(new URL("http://localhost/api/objects/Part/P-1/history?from=2026-07-21&to=2026-07-20")),
      /from must be earlier than or equal to to/
    );
    assert.throws(
      () => objectHistoryRouteOptions(new URL("http://localhost/api/objects/Part/P-1/history?cursor=not-a-cursor")),
      /object history cursor is invalid/
    );
  });

  it("parses and validates ObjectSet history frame pagination", () => {
    const cursor = encodePlatformObjectSetMemberCursor({ ordinal: 24 });
    const options = objectSetHistoryFrameRouteOptions(new URL(
      `http://localhost/api/object-sets/saved/set-one/history-frame?at=2026-07-20T12:00:00Z&objectTypeId=Part&limit=250&cursor=${cursor}`
    ));
    assert.equal(options.at, "2026-07-20T12:00:00.000Z");
    assert.equal(options.objectTypeId, "Part");
    assert.equal(options.limit, 100);
    assert.equal(options.cursor, cursor);
    assert.throws(
      () => objectSetHistoryFrameRouteOptions(new URL("http://localhost/api/object-sets/saved/set-one/history-frame")),
      /object set history frame at is required/
    );
    assert.throws(
      () => objectSetHistoryFrameRouteOptions(new URL("http://localhost/api/object-sets/saved/set-one/history-frame?at=nope")),
      /object history at must be an ISO timestamp/
    );
    assert.throws(
      () => objectSetHistoryFrameRouteOptions(new URL("http://localhost/api/object-sets/saved/set-one/history-frame?at=2026-07-20&cursor=invalid")),
      /object set history frame cursor is invalid/
    );
  });

  it("parses a complete spatial history window and rejects partial bounds", () => {
    const options = objectSetHistoryFrameRouteOptions(new URL(
      "http://localhost/api/object-sets/saved/set-one/history-frame?at=2026-07-20T12:00:00Z&objectTypeId=Part&west=103&south=1&east=104&north=2&longitudePropertyId=lon&latitudePropertyId=lat&targetFeatures=250"
    ));
    assert.deepEqual(options.spatialWindow, {
      bounds: { west: 103, south: 1, east: 104, north: 2 },
      longitudePropertyId: "lon",
      latitudePropertyId: "lat",
      targetFeatures: 250
    });
    assert.throws(
      () => objectSetHistoryFrameRouteOptions(new URL(
        "http://localhost/api/object-sets/saved/set-one/history-frame?at=2026-07-20T12:00:00Z&west=103"
      )),
      /requires bounds and coordinate property ids/
    );
    assert.throws(
      () => objectSetHistoryFrameRouteOptions(new URL(
        "http://localhost/api/object-sets/saved/set-one/history-frame?at=2026-07-20T12:00:00Z&west=103&south=1&east=104&north=2&longitudePropertyId=lon&latitudePropertyId=lat&targetFeatures=10001"
      )),
      /targetFeatures is invalid/
    );
  });
});
