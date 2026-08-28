import { describe, expect, it } from "vitest";
import {
  OBJECT_RESULTS_ROW_HEIGHT,
  objectResultsVirtualWindow
} from "./objectResultsVirtualization";

describe("object results virtualization", () => {
  it("renders only a bounded window for very large result sets", () => {
    const window = objectResultsVirtualWindow({
      recordCount: 1_000_000,
      scrollTop: 500_000,
      viewportHeight: 560
    });

    expect(window.endIndex - window.startIndex).toBeLessThanOrEqual(22);
    expect(window.topSpacerHeight + window.bottomSpacerHeight
      + (window.endIndex - window.startIndex) * OBJECT_RESULTS_ROW_HEIGHT)
      .toBe(1_000_000 * OBJECT_RESULTS_ROW_HEIGHT);
  });

  it("clamps windows at the beginning and end", () => {
    expect(objectResultsVirtualWindow({ recordCount: 5, scrollTop: -100, viewportHeight: 560 })).toEqual({
      startIndex: 0,
      endIndex: 5,
      topSpacerHeight: 0,
      bottomSpacerHeight: 0
    });
    const end = objectResultsVirtualWindow({ recordCount: 100, scrollTop: 100_000, viewportHeight: 560 });
    expect(end.endIndex).toBe(100);
    expect(end.startIndex).toBeGreaterThanOrEqual(0);
  });
});
