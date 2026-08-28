import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  decodeBoundedBase64Url,
  decodeBoundedBase64UrlJson
} from "./platform_bounded_encoding.js";

describe("bounded base64url decoding", () => {
  it("decodes bounded binary and JSON values", () => {
    const encoded = Buffer.from(JSON.stringify({ cursor: 1 }), "utf8").toString("base64url");
    assert.equal(decodeBoundedBase64Url(encoded, 128, "test").toString("utf8"), "{\"cursor\":1}");
    assert.deepEqual(decodeBoundedBase64UrlJson(encoded, 128, "test"), { cursor: 1 });
  });

  it("rejects oversized, malformed, and impossible encodings before use", () => {
    assert.throws(() => decodeBoundedBase64Url("a".repeat(129), 128, "test"), /bounded base64url/);
    assert.throws(() => decodeBoundedBase64Url("a", 128, "test"), /bounded base64url/);
    assert.throws(() => decodeBoundedBase64Url("abc+", 128, "test"), /bounded base64url/);
    assert.throws(() => decodeBoundedBase64UrlJson("bm90LWpzb24", 128, "test"), /JSON/);
  });
});
