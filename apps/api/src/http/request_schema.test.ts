import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  requestHttpUrlSchema,
  requestIdSchema,
  requestIsoTimestampSchema,
  requestOptionalTextSchema,
  requestStringListSchema,
  requestStrictObject
} from "./request_schema.js";

describe("request schema primitives", () => {
  it("bounds identifiers, lists, and timestamps", () => {
    assert.equal(requestIdSchema.safeParse(" tenant ").success, true);
    assert.equal(requestIdSchema.safeParse(42).success, false);
    assert.equal(requestStringListSchema.safeParse("tenant").success, false);
    assert.equal(requestIsoTimestampSchema.safeParse("not-a-date").success, false);
  });

  it("accepts only HTTP(S) URLs and strict object fields", () => {
    assert.equal(requestHttpUrlSchema.safeParse("https://example.test/callback").success, true);
    assert.equal(requestHttpUrlSchema.safeParse("file:///etc/passwd").success, false);
    const schema = requestStrictObject({ id: requestIdSchema });
    assert.equal(schema.safeParse({ id: "x" }).success, true);
    assert.equal(schema.safeParse({ id: "x", ignored: true }).success, false);
  });

  it("builds bounded optional text schemas without weakening the shared limit", () => {
    const optionalLabel = requestOptionalTextSchema(8);
    assert.equal(optionalLabel.safeParse(undefined).success, true);
    assert.equal(optionalLabel.safeParse(" label ").success, true);
    assert.equal(optionalLabel.safeParse("123456789").success, false);
  });
});
