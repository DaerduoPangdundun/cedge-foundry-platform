import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { nextDataConnectionCadenceRunAt } from "./cadence.js";

describe("Data Connection schedule cadence", () => {
  it("advances from the original scheduled phase instead of the drain timestamp", () => {
    assert.equal(
      nextDataConnectionCadenceRunAt(
        "2026-08-01T07:45:27.116Z",
        "2026-08-01T07:48:03.158Z",
        10 * 60_000
      ),
      "2026-08-01T07:55:27.116Z"
    );
  });

  it("keeps staggered schedules staggered after a delayed drain", () => {
    const now = "2026-08-01T07:48:03.158Z";
    assert.deepEqual(
      ["2026-08-01T07:45:10.000Z", "2026-08-01T07:45:20.000Z", "2026-08-01T07:45:30.000Z"]
        .map((scheduledAt) => nextDataConnectionCadenceRunAt(scheduledAt, now, 10 * 60_000)),
      ["2026-08-01T07:55:10.000Z", "2026-08-01T07:55:20.000Z", "2026-08-01T07:55:30.000Z"]
    );
  });

  it("does not move an already-future cadence", () => {
    assert.equal(
      nextDataConnectionCadenceRunAt(
        "2026-08-01T08:00:00.000Z",
        "2026-08-01T07:48:03.158Z",
        10 * 60_000
      ),
      "2026-08-01T08:00:00.000Z"
    );
  });
});
