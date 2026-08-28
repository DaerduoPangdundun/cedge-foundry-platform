export interface ContourSecondaryBoardDemandState {
  boardInsertPending: boolean;
  boardInsertTarget: "default" | "filter" | "findReplace" | "convertTypes";
  hasConvertTypesBoard: boolean;
  hasFilterBoard: boolean;
  hasFindReplaceBoard: boolean;
}

const SECONDARY_BOARD_INSERT_TARGETS = new Set<ContourSecondaryBoardDemandState["boardInsertTarget"]>([
  "convertTypes",
  "filter",
  "findReplace"
]);

export function contourSecondaryBoardViewRequested(state: ContourSecondaryBoardDemandState): boolean {
  return state.hasConvertTypesBoard
    || state.hasFilterBoard
    || state.hasFindReplaceBoard
    || (state.boardInsertPending && SECONDARY_BOARD_INSERT_TARGETS.has(state.boardInsertTarget));
}
