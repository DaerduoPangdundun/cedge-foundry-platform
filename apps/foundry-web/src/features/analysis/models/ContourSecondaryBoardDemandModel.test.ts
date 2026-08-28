import { describe, expect, it } from "vitest";
import { contourSecondaryBoardViewRequested } from "./ContourSecondaryBoardDemandModel";

const sourceOnlyState = {
  boardInsertPending: false,
  boardInsertTarget: "default" as const,
  hasConvertTypesBoard: false,
  hasFilterBoard: false,
  hasFindReplaceBoard: false
};

describe("contourSecondaryBoardViewRequested", () => {
  it("keeps a source-only workspace out of the secondary-board graph", () => {
    expect(contourSecondaryBoardViewRequested(sourceOnlyState)).toBe(false);
  });

  it.each([
    "hasConvertTypesBoard",
    "hasFilterBoard",
    "hasFindReplaceBoard"
  ] as const)("requests the view for %s", (flag) => {
    expect(contourSecondaryBoardViewRequested({ ...sourceOnlyState, [flag]: true })).toBe(true);
  });

  it.each(["convertTypes", "filter", "findReplace"] as const)("requests the view while %s insertion is pending", (boardInsertTarget) => {
    expect(contourSecondaryBoardViewRequested({
      ...sourceOnlyState,
      boardInsertPending: true,
      boardInsertTarget
    })).toBe(true);
  });

  it("does not request the view for a primary-board insertion", () => {
    expect(contourSecondaryBoardViewRequested({
      ...sourceOnlyState,
      boardInsertPending: true
    })).toBe(false);
  });
});
