import { describe, expect, it } from "vitest";
import {
  workshopFPatternGridTracks,
  workshopSectionEffectiveWidth,
  workshopSectionGridTrack
} from "./workshopSectionLayout";

describe("Workshop section layout", () => {
  it("keeps the legacy grid tracks when no explicit width is configured", () => {
    expect(workshopSectionGridTrack({ id: "left" }, 0, "columns")).toBe("minmax(260px, 320px)");
    expect(workshopSectionGridTrack({ id: "right" }, 1, "columns")).toBe("minmax(360px, 1fr)");
    expect(workshopSectionGridTrack({ id: "row" }, 0, "rows")).toBe("minmax(260px, 1fr)");
  });

  it("turns explicit absolute and flex widths into bounded grid tracks", () => {
    expect(workshopSectionGridTrack({ id: "fixed", widthMode: "absolute", widthValue: 420 }, 0, "columns")).toBe("420px");
    expect(workshopSectionGridTrack({ id: "flex", widthMode: "flex", widthValue: 2 }, 1, "columns")).toBe("minmax(260px, 2fr)");
    expect(workshopSectionEffectiveWidth({ id: "small", widthMode: "absolute", widthValue: 20 }, 0, "columns")).toEqual({
      widthMode: "absolute",
      widthValue: 180
    });
    expect(workshopSectionEffectiveWidth({ id: "large", widthMode: "flex", widthValue: 99 }, 1, "columns")).toEqual({
      widthMode: "flex",
      widthValue: 12
    });
  });

  it("builds an F-pattern rail, primary workspace, and supporting evidence tracks", () => {
    expect(workshopFPatternGridTracks([
      { id: "rail", widthMode: "absolute", widthValue: 300 },
      { id: "primary" },
      { id: "evidence", widthMode: "flex", widthValue: 2 },
      { id: "actions", widthMode: "flex", widthValue: 1 }
    ])).toEqual({
      columns: "300px minmax(260px, 2fr) minmax(260px, 1fr)",
      rows: "minmax(520px, auto) minmax(520px, auto)"
    });
  });
});
