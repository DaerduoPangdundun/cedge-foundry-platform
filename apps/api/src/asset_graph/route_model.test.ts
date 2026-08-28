import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  assetGraphLineageRouteRequest,
  assetGraphParameterError,
  assetGraphQueryRouteRequest,
  assetGraphValidationRouteRequest,
  assetGraphVisibilityRequest,
  defaultAssetGraphQueryScope,
  validateAssetGraphParams
} from "./route_model.js";

describe("asset graph route model", () => {
  it("validates enum query parameters before the route executes graph queries", () => {
    const url = new URL("http://localhost/api/assets/graph/query?kind=unsupported&direction=sideways");

    const validation = validateAssetGraphParams(url.searchParams, {
      nodeKinds: true,
      direction: true
    });

    assert.equal(validation.ok, false);
    assert.equal(validation.errors.length, 2);
    assert.deepEqual(assetGraphParameterError(validation), {
      error: "invalid asset graph query parameters",
      errors: validation.errors
    });
  });

  it("validates numeric query parameters before route model projection", () => {
    const url = new URL("http://localhost/api/assets/graph/query?limit=abc&depth=1.5");

    const validation = validateAssetGraphParams(url.searchParams, {});

    assert.equal(validation.ok, false);
    assert.deepEqual(validation.errors, [
      "limit must be a positive integer",
      "depth must be a positive integer"
    ]);
  });

  it("rejects oversized graph result and traversal bounds", () => {
    const validation = validateAssetGraphParams(
      new URLSearchParams("limit=5001&depth=65"),
      {}
    );

    assert.deepEqual(validation.errors, [
      "limit must be at most 5000",
      "depth must be at most 64"
    ]);
  });

  it("projects query params into a typed graph query request", () => {
    const url = new URL(
      "http://localhost/api/assets/graph/query?kind=action_type&nodeId=action_type:update&includeNeighbors=false&limit=25"
    );

    const request = assetGraphQueryRouteRequest(url, "latest_persisted");

    assert.equal(request.scope, "latest_persisted");
    assert.deepEqual(request.nodeKinds, ["action_type"]);
    assert.deepEqual(request.nodeIds, ["action_type:update"]);
    assert.equal(request.includeNeighbors, false);
    assert.equal(request.limit, 25);
  });

  it("keeps validate scope optional so live validation remains the default", () => {
    const live = assetGraphValidationRouteRequest(new URL("http://localhost/api/assets/graph/validate"));
    const persisted = assetGraphValidationRouteRequest(
      new URL("http://localhost/api/assets/graph/validate?scope=latest_persisted")
    );

    assert.equal(live.scope, undefined);
    assert.equal(persisted.scope, "latest_persisted");
  });

  it("returns null lineage requests when nodeId aliases are missing", () => {
    const request = assetGraphLineageRouteRequest(
      new URL("http://localhost/api/assets/graph/lineage?depth=2"),
      "live"
    );

    assert.equal(request, null);
  });

  it("builds visibility from query mode plus a trusted principal", () => {
    const visibility = assetGraphVisibilityRequest(
      new URL("http://localhost/api/assets/graph?visibility=internal"),
      {
        id: "operator-1",
        roles: ["operator"],
        source: "verified_session"
      }
    );

    assert.equal(visibility?.mode, "internal");
    assert.equal(visibility?.principal?.id, "operator-1");
  });

  it("defaults query scope from the service persistence capability", () => {
    assert.equal(defaultAssetGraphQueryScope(false), "live");
    assert.equal(defaultAssetGraphQueryScope(true), "latest_persisted");
  });
});
