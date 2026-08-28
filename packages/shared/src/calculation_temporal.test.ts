import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  addCalculationDateDays,
  calculationDateFromTemporal,
  calculationTimestampFromTemporal,
  differenceCalculationTemporal,
  parseCalculationDate,
  parseCalculationTimestamp
} from "./calculation_temporal.js";

describe("calculation temporal values", () => {
  it("strictly parses and normalizes dates and timestamps", () => {
    assert.deepEqual(parseCalculationDate("2024-02-29"), {
      ok: true,
      value: "2024-02-29",
      epochMilliseconds: Date.parse("2024-02-29T00:00:00.000Z")
    });
    assert.equal(parseCalculationDate("2023-02-29").ok, false);
    assert.equal(parseCalculationTimestamp("2026-07-27T08:00:00").ok, false);
    const timestamp = parseCalculationTimestamp("2026-07-27T16:00:00+08:00");
    assert.equal(timestamp.ok && timestamp.value, "2026-07-27T08:00:00.000Z");
  });

  it("converts and computes temporal values in UTC deterministically", () => {
    const date = calculationDateFromTemporal("2026-07-27T23:30:00-04:00");
    assert.equal(date.ok && date.value, "2026-07-28");
    const timestamp = calculationTimestampFromTemporal("2026-07-27");
    assert.equal(timestamp.ok && timestamp.value, "2026-07-27T00:00:00.000Z");
    const leapDay = addCalculationDateDays("2024-02-28", 1);
    assert.equal(leapDay.ok && leapDay.value, "2024-02-29");
    const difference = differenceCalculationTemporal(
      "date",
      "2026-07-30",
      "2026-07-27",
      86_400_000
    );
    assert.equal(difference.ok && difference.value, 3);
  });

  it("rejects ambiguous timestamps, unsafe offsets, and mismatched kinds", () => {
    assert.equal(parseCalculationTimestamp("07/27/2026 08:00").ok, false);
    assert.equal(addCalculationDateDays("2026-07-27", 0.5).ok, false);
    assert.equal(differenceCalculationTemporal(
      "timestamp",
      "2026-07-27",
      "2026-07-26T00:00:00.000Z",
      1_000
    ).ok, false);
  });
});
