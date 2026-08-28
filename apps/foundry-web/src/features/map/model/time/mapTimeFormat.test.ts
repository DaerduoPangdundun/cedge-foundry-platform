import { describe, expect, it } from "vitest";
import {
  formatMapTimestamp,
  mapTimestampFromInputValue,
  mapTimestampInputValue,
  normalizeMapTimeDisplaySettings
} from "./mapTimeFormat";

describe("map time display settings", () => {
  it("forces the official 24-hour format when UTC is selected", () => {
    expect(normalizeMapTimeDisplaySettings({
      timeZone: "utc",
      timeFormat: "12-hour"
    })).toEqual({
      timeZone: "utc",
      timeFormat: "24-hour"
    });
  });

  it("round-trips UTC datetime-local values without viewer time-zone drift", () => {
    const timestamp = Date.parse("2026-07-25T13:45:30.000Z");
    const input = mapTimestampInputValue(timestamp, "utc");
    expect(input).toBe("2026-07-25T13:45:30");
    expect(mapTimestampFromInputValue(input, "utc")).toBe(timestamp);
  });

  it("renders UTC timestamps in 24-hour time", () => {
    const formatted = formatMapTimestamp(
      Date.parse("2026-07-25T13:45:00.000Z"),
      "en-US",
      { timeZone: "utc", timeFormat: "12-hour" }
    );
    expect(formatted).toContain("13:45");
    expect(formatted).not.toMatch(/AM|PM/u);
  });
});
