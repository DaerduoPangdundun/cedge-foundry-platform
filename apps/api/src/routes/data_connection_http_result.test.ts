import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { dataConnectionRouteControllerHttpStatus } from "./data_connection_http_result.js";

describe("data connection HTTP result adapter", () => {
  it("owns HTTP status projection for data connection controller outcomes", () => {
    assert.equal(dataConnectionRouteControllerHttpStatus("ok"), 200);
    assert.equal(dataConnectionRouteControllerHttpStatus("not_found"), 404);
    assert.equal(dataConnectionRouteControllerHttpStatus("unavailable"), 501);
  });
});
