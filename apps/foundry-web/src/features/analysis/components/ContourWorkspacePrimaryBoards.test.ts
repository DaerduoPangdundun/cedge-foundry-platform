import { describe, expect, it } from "vitest";
import { contourPrimaryBoardViewRequested } from "./ContourWorkspacePrimaryBoards";

const sourceOnlyState = {
  boardInsertPending: false,
  boardInsertTarget: "",
  hasCalculationBoard: false,
  hasChartBoard: false,
  hasDistributionBoard: false,
  hasGridBoard: false,
  hasGroupByBoard: false,
  hasHeatmapBoard: false,
  hasHistogramBoard: false,
  hasMapBoard: false,
  hasMultiColumnEditorBoard: false,
  hasPieBoard: false,
  hasPivotTableBoard: false,
  hasSummaryBoard: false,
  hasTableBoard: false,
  hasTimeSeriesBoard: false
};

describe("contourPrimaryBoardViewRequested", () => {
  it("keeps the source-only workspace on the lightweight shell", () => {
    expect(contourPrimaryBoardViewRequested(sourceOnlyState)).toBe(false);
  });

  it("loads the deferred view catalog for an active primary board", () => {
    expect(contourPrimaryBoardViewRequested({ ...sourceOnlyState, hasChartBoard: true })).toBe(true);
  });

  it("loads insertion UI except when find and replace owns the pending state", () => {
    expect(contourPrimaryBoardViewRequested({
      ...sourceOnlyState,
      boardInsertPending: true,
      boardInsertTarget: "summary"
    })).toBe(true);
    expect(contourPrimaryBoardViewRequested({
      ...sourceOnlyState,
      boardInsertPending: true,
      boardInsertTarget: "findReplace"
    })).toBe(false);
  });
});
