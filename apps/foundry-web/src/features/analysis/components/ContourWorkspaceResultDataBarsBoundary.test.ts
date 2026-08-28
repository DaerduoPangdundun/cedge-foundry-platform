import { describe, expect, it } from "vitest";
import { contourResultDataViewRequested } from "./ContourWorkspaceResultDataBars";

const sourceOnlyState = {
  hasCombineBoard: false,
  hasConvertTypesBoard: false,
  hasDuplicateBoard: false,
  hasExpressionBoard: false,
  hasFilterBoard: false,
  hasFindReplaceBoard: false,
  hasJoinBoard: false,
  hasMacroBoard: false,
  hasMultiColumnEditorBoard: false,
  hasObfuscateBoard: false,
  hasRemoveBoard: false,
  hasRemoveDuplicatesBoard: false,
  hasRenameBoard: false,
  hasReorderBoard: false,
  hasSortBoard: false,
  hasSplitBoard: false,
  hasTableBoard: false,
  hasUngroupBoard: false,
  hasUnionBoard: false,
  hasUnpivotBoard: false,
  tableDataOpen: false
};

describe("contourResultDataViewRequested", () => {
  it("keeps the source-only result footer on the lightweight shell", () => {
    expect(contourResultDataViewRequested(sourceOnlyState)).toBe(false);
  });

  it("loads board result controls for active transform and table boards", () => {
    expect(contourResultDataViewRequested({ ...sourceOnlyState, hasExpressionBoard: true })).toBe(true);
    expect(contourResultDataViewRequested({ ...sourceOnlyState, hasTableBoard: true })).toBe(true);
  });

  it("loads the data drawer whenever data is open", () => {
    expect(contourResultDataViewRequested({ ...sourceOnlyState, tableDataOpen: true })).toBe(true);
  });
});
