import type { ContourAnalysisBoardState } from "../ContourAnalysisModel";

export const CONTOUR_TRANSFORM_BOARD_OPEN_KEYS = [
  "combineBoardOpen",
  "duplicateBoardOpen",
  "exportBoardOpen",
  "expressionBoardOpen",
  "inspectionExpressionBoardOpen",
  "macroBoardOpen",
  "obfuscateBoardOpen",
  "removeBoardOpen",
  "removeDuplicatesBoardOpen",
  "renameBoardOpen",
  "reorderBoardOpen",
  "sortBoardOpen",
  "splitBoardOpen",
  "textBoardOpen",
  "ungroupBoardOpen",
  "unionBoardOpen",
  "unpivotBoardOpen"
] as const satisfies readonly (keyof ContourAnalysisBoardState)[];

export type ContourTransformBoardDemandState = Pick<
  ContourAnalysisBoardState,
  (typeof CONTOUR_TRANSFORM_BOARD_OPEN_KEYS)[number]
>;

export function contourTransformBoardViewRequested(state: ContourTransformBoardDemandState): boolean {
  return CONTOUR_TRANSFORM_BOARD_OPEN_KEYS.some((key) => Boolean(state[key]));
}
