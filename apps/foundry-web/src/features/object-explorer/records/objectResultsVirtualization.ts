export const OBJECT_RESULTS_ROW_HEIGHT = 56;
export const OBJECT_RESULTS_OVERSCAN_ROWS = 6;

export interface ObjectResultsVirtualWindow {
  endIndex: number;
  bottomSpacerHeight: number;
  startIndex: number;
  topSpacerHeight: number;
}

export function objectResultsVirtualWindow({
  overscanRows = OBJECT_RESULTS_OVERSCAN_ROWS,
  recordCount,
  rowHeight = OBJECT_RESULTS_ROW_HEIGHT,
  scrollTop,
  viewportHeight
}: {
  overscanRows?: number;
  recordCount: number;
  rowHeight?: number;
  scrollTop: number;
  viewportHeight: number;
}): ObjectResultsVirtualWindow {
  const boundedCount = Math.max(0, Math.floor(recordCount));
  const boundedRowHeight = Math.max(1, rowHeight);
  const boundedOverscan = Math.max(0, Math.floor(overscanRows));
  const firstVisibleIndex = Math.min(
    Math.max(0, boundedCount - 1),
    Math.floor(Math.max(0, scrollTop) / boundedRowHeight)
  );
  const visibleRows = Math.max(1, Math.ceil(Math.max(0, viewportHeight) / boundedRowHeight));
  const startIndex = Math.max(0, firstVisibleIndex - boundedOverscan);
  const endIndex = Math.min(boundedCount, firstVisibleIndex + visibleRows + boundedOverscan);
  return {
    startIndex,
    endIndex,
    topSpacerHeight: startIndex * boundedRowHeight,
    bottomSpacerHeight: Math.max(0, (boundedCount - endIndex) * boundedRowHeight)
  };
}
