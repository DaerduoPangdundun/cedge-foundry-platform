import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { pageEnvelope } from "./pagination.js";

describe("canonical page envelope", () => {
  it("emits one explicit terminal cursor shape", () => {
    assert.deepEqual(pageEnvelope([{ id: "one" }], 100, undefined), {
      items: [{ id: "one" }],
      page: { limit: 100, nextCursor: null }
    });
  });

  it("preserves opaque structured cursors", () => {
    const cursor = { createdAt: "2026-08-22T00:00:00.000Z", id: "one" };
    assert.deepEqual(pageEnvelope([], 25, cursor), {
      items: [],
      page: { limit: 25, nextCursor: cursor }
    });
  });

  it("rejects invalid page limits", () => {
    assert.throws(() => pageEnvelope([], 0, null), /positive safe integer/);
    assert.throws(() => pageEnvelope([], 1.5, null), /positive safe integer/);
  });
});
