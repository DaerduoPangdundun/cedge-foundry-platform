import { useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  setNotepadPaginationDecorations,
  type Editor,
  type NotepadPaginationDecoration,
  type NotepadPaginationTableHeaderRow,
  type ProseMirrorNode
} from "#notepad-runtime/editor";
import type { NotepadDocumentContentEnvelope } from "#shared/notepad";
import {
  canSplitNotepadTableRowsInternally,
  canSplitNotepadTableRowContent,
  correctedNotepadPageStartSpacer,
  estimateNotepadFootnoteHeight,
  planNotepadPagination,
  planNotepadPaginationWithFootnotes,
  resolveNotepadTablePaginationPolicy,
  type NotepadPaginationBlock,
  type NotepadPaginationFootnote,
  type NotepadPaginationPlan,
  type NotepadPaginationSegmentAnchor,
  type NotepadPaginationSegment
} from "./notepadPagination";

interface MeasuredNotepadPaginationBlock extends NotepadPaginationBlock {
  tableColumnCount?: number;
  tableHeaderRows?: readonly NotepadPaginationTableHeaderRow[];
}

export function useNotepadPagination(
  editor: Editor | null,
  content: NotepadDocumentContentEnvelope,
  enabled: boolean
): NotepadPaginationPlan {
  const [plan, setPlan] = useState<NotepadPaginationPlan>(() => estimatedPlan(content));
  const contentRef = useRef(content);
  contentRef.current = content;
  const pageSetupSignature = useMemo(() => JSON.stringify({
    pageSetup: content.pageSetup,
    sectionPageSetups: content.sectionOverrides.map((override) => [override.sectionId, override.pageSetup])
  }), [content.pageSetup, content.sectionOverrides]);

  useLayoutEffect(() => {
    if (!editor || !enabled) {
      if (editor) resetEditorLayout(editor, editor.view.dom as HTMLElement);
      setPlan(estimatedPlan(contentRef.current));
      return;
    }
    const editorElement = editor.view.dom as HTMLElement;
    let frame = 0;
    let disposed = false;
    const layout = () => {
      if (disposed) return;
      const elements = topLevelElements(editorElement);
      const blocks = measuredBlocks(editor, elements);
      const next = planNotepadPaginationWithFootnotes(
        contentRef.current,
        blocks,
        measuredFootnotes(editor)
      );
      applyPlan(editor, editorElement, elements, blocks, next);
      setPlan((current) => paginationSignature(current) === paginationSignature(next) ? current : next);
    };
    const schedule = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(layout);
    };
    schedule();
    const observer = typeof ResizeObserver === "function" ? new ResizeObserver(schedule) : null;
    observer?.observe(editorElement);
    const mutationObserver = typeof MutationObserver === "function" ? new MutationObserver(schedule) : null;
    mutationObserver?.observe(editorElement, { characterData: true, childList: true, subtree: true });
    void document.fonts?.ready?.then(schedule);
    return () => {
      disposed = true;
      cancelAnimationFrame(frame);
      observer?.disconnect();
      mutationObserver?.disconnect();
      resetEditorLayout(editor, editorElement);
    };
  }, [editor, enabled, pageSetupSignature]);

  return plan;
}

function measuredFootnotes(editor: Editor): NotepadPaginationFootnote[] {
  const footnotes: NotepadPaginationFootnote[] = [];
  editor.state.doc.forEach((block, _offset, blockIndex) => {
    block.descendants((node, position) => {
      if (node.type.name !== "noteReference" || node.attrs.noteKind !== "footnote") return true;
      footnotes.push({
        blockIndex,
        offset: position,
        noteId: typeof node.attrs.noteId === "string" ? node.attrs.noteId : `footnote-${String(blockIndex)}-${String(position)}`,
        number: Number(node.attrs.number),
        noteText: typeof node.attrs.noteText === "string" ? node.attrs.noteText : "",
        estimatedHeightPx: estimateNotepadFootnoteHeight(String(node.attrs.noteText ?? ""))
      });
      return false;
    });
  });
  return footnotes;
}

function estimatedPlan(content: NotepadDocumentContentEnvelope): NotepadPaginationPlan {
  return planNotepadPagination(content, (content.document.content ?? []).map((node) => ({
    nodeType: node.type,
    pageBreakBefore: node.attrs?.pageBreakBefore === true,
    heightPx: node.type === "table" ? 160
      : node.type === "pageBreak" || node.type === "columnBreak" || node.type === "sectionBreak" ? 34 : 48,
    ...(node.type === "sectionBreak" ? {
      sectionId: typeof node.attrs?.sectionId === "string" ? node.attrs.sectionId : undefined,
      sectionBreakType: notepadSectionBreakType(node.attrs?.breakType)
    } : {})
  })));
}

function measuredBlocks(editor: Editor, elements: HTMLElement[]): MeasuredNotepadPaginationBlock[] {
  const blocks: MeasuredNotepadPaginationBlock[] = [];
  editor.state.doc.forEach((node, offset, index) => {
    const element = elements[index];
    const metrics = element ? baseMetrics(element) : { marginTop: 0, marginBottom: 0, height: 48 };
    const textSplitKind = node.type.name === "paragraph"
      ? "paragraph" as const
      : node.type.name === "bulletList" || node.type.name === "orderedList" ? "list" as const : undefined;
    const textSegments = element && textSplitKind
      ? measuredTextSegments(editor, element, offset + 1, node.content.size, metrics)
      : undefined;
    const table = element && node.type.name === "table"
      ? measuredTableSegments(editor, element, node, offset + 1)
      : undefined;
    blocks.push({
      nodeType: node.type.name,
      heightPx: Math.max(1, metrics.height + metrics.marginTop + metrics.marginBottom),
      ...(textSegments?.length ? {
        segments: textSegments,
        keepLinesTogether: node.attrs.keepLinesTogether === true,
        minimumSegmentsPerPage: node.attrs.widowOrphanControl === false ? 1 : 2,
        splitKind: textSplitKind
      } : {}),
      ...(["paragraph", "heading", "bulletList", "orderedList"].includes(node.type.name)
        ? {
            keepWithNext: node.attrs.keepWithNext === true,
            pageBreakBefore: node.attrs.pageBreakBefore === true
          }
        : {}),
      ...(table?.segments.length ? {
        segments: table.segments,
        minimumSegmentsPerPage: 1,
        continuationOverheadPx: table.headerHeightPx,
        splitKind: "tableRow" as const,
        tableColumnCount: table.columnCount,
        tableHeaderRows: table.headerRows
      } : {}),
      ...(node.type.name === "sectionBreak" ? {
        sectionId: typeof node.attrs.sectionId === "string" ? node.attrs.sectionId : undefined,
        sectionBreakType: notepadSectionBreakType(node.attrs.breakType)
      } : {})
    });
  });
  return blocks;
}

function applyPlan(
  editor: Editor,
  editorElement: HTMLElement,
  elements: HTMLElement[],
  blocks: readonly MeasuredNotepadPaginationBlock[],
  plan: NotepadPaginationPlan
): void {
  editorElement.style.width = `${plan.surfaceWidthPx}px`;
  editorElement.style.minHeight = `${plan.surfaceHeightPx}px`;
  editorElement.dataset.notepadPaginated = "true";
  editorElement.dataset.notepadMeasuredBlocks = String(elements.length);
  editorElement.dataset.notepadPlacedBlocks = String(plan.placements.length);
  editorElement.dataset.notepadParagraphSplits = String(plan.splits.length);
  editorElement.dataset.notepadTableRowContentSegments = String(blocks.reduce(
    (count, block) => count + (block.segments ?? [])
      .filter((segment) => segment.splitKind === "tableRowContent").length,
    0
  ));
  const decorations: NotepadPaginationDecoration[] = [];
  const splitsByBlock = new Map<number, typeof plan.splits>();
  for (const split of plan.splits) {
    const current = splitsByBlock.get(split.blockIndex) ?? [];
    current.push(split);
    splitsByBlock.set(split.blockIndex, current);
  }
  for (const [index, element] of elements.entries()) {
    const placement = plan.placements[index];
    if (!placement) continue;
    const metrics = baseMetrics(element);
    const previousPlacement = plan.placements[index - 1];
    const entersNewPhysicalPage = placement.pageIndex > (previousPlacement?.pageIndex ?? -1)
      && placement.spacerBeforePx > 0;
    const spacerBeforePx = entersNewPhysicalPage
      ? correctedWholeBlockPageStartSpacer(editor, elements, index, placement.pageIndex, plan)
      : placement.spacerBeforePx;
    decorations.push({
      blockIndex: index,
      pageIndex: placement.pageIndex,
      baseMarginTopPx: metrics.marginTop,
      spacerBeforePx,
      leftPx: placement.leftPx,
      widthPx: placement.widthPx,
      splits: correctedSplitDecorations(plan, blocks[index], splitsByBlock.get(index) ?? [])
    });
  }
  setNotepadPaginationDecorations(editor, decorations);
}

function correctedWholeBlockPageStartSpacer(
  editor: Editor,
  elements: readonly HTMLElement[],
  blockIndex: number,
  pageIndex: number,
  plan: NotepadPaginationPlan
): number {
  const element = elements[blockIndex];
  const page = plan.pages[pageIndex];
  if (!element || !page) return plan.placements[blockIndex]?.spacerBeforePx ?? 0;
  const surfaceTopPx = paginationSurfaceTop(editor);
  const blockTopWithoutOwnSpacerPx = element.getBoundingClientRect().top
    - surfaceTopPx
    - numberValue(element.dataset.notepadPageSpacer);
  return correctedNotepadPageStartSpacer(
    page.topPx + page.contentTopPx,
    blockTopWithoutOwnSpacerPx
  );
}

function resetEditorLayout(editor: Editor, editorElement: HTMLElement): void {
  setNotepadPaginationDecorations(editor, []);
  editorElement.style.removeProperty("width");
  editorElement.style.removeProperty("min-height");
  delete editorElement.dataset.notepadPaginated;
  delete editorElement.dataset.notepadMeasuredBlocks;
  delete editorElement.dataset.notepadPlacedBlocks;
  delete editorElement.dataset.notepadParagraphSplits;
  delete editorElement.dataset.notepadTableRowContentSegments;
}

function topLevelElements(editorElement: HTMLElement): HTMLElement[] {
  return Array.from(editorElement.children) as HTMLElement[];
}

function baseMetrics(element: HTMLElement): { marginTop: number; marginBottom: number; height: number } {
  const computed = getComputedStyle(element);
  const baseMarginTop = element.dataset.notepadBaseMarginTop === undefined
    ? numberValue(computed.marginTop)
    : numberValue(element.dataset.notepadBaseMarginTop);
  const paginationProjectionPx = projectedHeightInside(element);
  return {
    marginTop: baseMarginTop,
    marginBottom: numberValue(computed.marginBottom),
    height: Math.max(
      1,
      (element.offsetHeight || element.getBoundingClientRect().height) - paginationProjectionPx
    )
  };
}

function projectedHeightInside(element: HTMLElement): number {
  let total = 0;
  const synchronizedTableRowGroups = new Map<string, number>();
  for (const split of Array.from(
    element.querySelectorAll<HTMLElement>("[data-notepad-pagination-split]")
  )) {
    const height = numberValue(split.dataset.notepadProjectionHeight ?? split.dataset.notepadPageSpacer);
    const group = split.dataset.notepadSplitGroup;
    if (split.dataset.notepadPaginationTableRowContent && group) {
      synchronizedTableRowGroups.set(group, Math.max(synchronizedTableRowGroups.get(group) ?? 0, height));
    } else {
      total += height;
    }
  }
  for (const height of synchronizedTableRowGroups.values()) total += height;
  return total;
}

function measuredTextSegments(
  editor: Editor,
  element: HTMLElement,
  nodeStart: number,
  contentSize: number,
  metrics: { marginTop: number; marginBottom: number; height: number }
): NotepadPaginationSegment[] | undefined {
  if (contentSize <= 0) return undefined;
  const rects: Array<{ top: number; bottom: number; left: number; right: number }> = [];
  const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    const text = walker.currentNode;
    if (!text.textContent || text.parentElement?.closest("[data-notepad-pagination-split]")) continue;
    const range = document.createRange();
    range.selectNodeContents(text);
    for (const rect of Array.from(range.getClientRects())) {
      if (rect.width <= 0.5 || rect.height <= 0.5) continue;
      rects.push({ top: rect.top, bottom: rect.bottom, left: rect.left, right: rect.right });
    }
  }
  if (rects.length < 2) return undefined;
  rects.sort((left, right) => left.top - right.top || left.left - right.left);
  const visualLines: Array<{ top: number; bottom: number; left: number; right: number }> = [];
  for (const rect of rects) {
    const current = visualLines.at(-1);
    if (current && Math.abs(current.top - rect.top) <= 2) {
      current.top = Math.min(current.top, rect.top);
      current.bottom = Math.max(current.bottom, rect.bottom);
      current.left = Math.min(current.left, rect.left);
      current.right = Math.max(current.right, rect.right);
    } else {
      visualLines.push({ ...rect });
    }
  }
  if (visualLines.length < 2) return undefined;

  const editorTopPx = paginationSurfaceTop(editor);
  const existingSplits = Array.from(
    element.querySelectorAll<HTMLElement>("[data-notepad-pagination-split]")
  ).map((split) => ({
    offset: numberValue(split.dataset.notepadSplitOffset),
    projectionHeightPx: numberValue(
      split.dataset.notepadProjectionHeight ?? split.dataset.notepadPageSpacer
    )
  }));
  const lineContentHeightPx = metrics.height / visualLines.length;
  const lines: NotepadPaginationSegment[] = [];
  let previousOffset = 0;
  for (let index = 0; index < visualLines.length; index += 1) {
    const line = visualLines[index]!;
    const coordinates = editor.view.posAtCoords({
      left: Math.max(line.left + 0.5, line.right - 0.5),
      top: (line.top + line.bottom) / 2
    });
    const measuredOffset = index === visualLines.length - 1
      ? contentSize
      : Math.min(contentSize - 1, Math.max(1, (coordinates?.pos ?? nodeStart) - nodeStart));
    if (measuredOffset <= previousOffset) continue;
    lines.push({
      endOffset: measuredOffset,
      bottomPx: line.bottom - editorTopPx - existingSplits
        .filter((split) => split.offset < measuredOffset)
        .reduce((total, split) => total + split.projectionHeightPx, 0),
      heightPx: lineContentHeightPx
        + (index === 0 ? metrics.marginTop : 0)
        + (index === visualLines.length - 1 ? metrics.marginBottom : 0)
    });
    previousOffset = measuredOffset;
  }
  return lines.length >= 2 && lines.at(-1)?.endOffset === contentSize ? lines : undefined;
}

interface MeasuredTablePagination {
  columnCount: number;
  headerHeightPx: number;
  headerRows: readonly NotepadPaginationTableHeaderRow[];
  segments: readonly NotepadPaginationSegment[];
}

interface MeasuredTableCellFlow {
  fromOffset: number;
  toOffset: number;
  lines: readonly {
    bottomPx: number;
    endOffset: number;
    viewportBottomPx: number;
  }[];
}

interface MeasuredTableRow {
  bottomPx: number;
  endOffset: number;
  heightPx: number;
  node: ProseMirrorNode;
  element: HTMLTableRowElement;
  cellFlows: readonly MeasuredTableCellFlow[];
  hasVerticalText: boolean;
}

function measuredTableSegments(
  editor: Editor,
  element: HTMLElement,
  node: ProseMirrorNode,
  tableStart: number
): MeasuredTablePagination | undefined {
  const table = element.matches("table")
    ? element as HTMLTableElement
    : element.querySelector<HTMLTableElement>("table");
  const body = table?.tBodies.item(0);
  if (!table || !body) return undefined;
  const rowElements = Array.from(body.children)
    .filter((child): child is HTMLTableRowElement => child.tagName === "TR")
    .filter((row) => !row.dataset.notepadPaginationTableSplit);
  if (rowElements.length !== node.childCount || rowElements.length < 2) return undefined;

  const existingRowBoundarySplits = Array.from(
    element.querySelectorAll<HTMLElement>("[data-notepad-pagination-table-split]")
  ).map((split) => ({
    offset: numberValue(split.dataset.notepadSplitOffset),
    projectionHeightPx: numberValue(
      split.dataset.notepadProjectionHeight ?? split.dataset.notepadPageSpacer
    )
  }));
  const surfaceTopPx = paginationSurfaceTop(editor);
  const rows: MeasuredTableRow[] = [];
  node.forEach((row, offset, index) => {
    const rowElement = rowElements[index];
    if (!rowElement) return;
    const rect = rowElement.getBoundingClientRect();
    const endOffset = offset + row.nodeSize;
    const cellFlows: MeasuredTableCellFlow[] = [];
    row.forEach((cell, cellOffset, cellIndex) => {
      const cellElement = rowElement.cells.item(cellIndex);
      if (!cellElement) return;
      const fromOffset = offset + 1 + cellOffset + 1;
      const toOffset = fromOffset + cell.content.size;
      const flow = measuredTableCellFlow(
        editor,
        cellElement,
        tableStart,
        fromOffset,
        toOffset,
        surfaceTopPx
      );
      if (flow) cellFlows.push(flow);
    });
    rows.push({
      bottomPx: rect.bottom - surfaceTopPx - existingRowBoundarySplits
        .filter((split) => split.offset < endOffset)
        .reduce((total, split) => total + split.projectionHeightPx, 0)
        - projectedHeightBeforeOffset(element, endOffset, true),
      endOffset,
      heightPx: Math.max(1, rect.height - projectedHeightInside(rowElement)),
      node: row,
      element: rowElement,
      cellFlows,
      hasVerticalText: !canSplitNotepadTableRowContent(
        Array.from({ length: row.childCount }, (_, cellIndex) => row.child(cellIndex).attrs.textDirection)
      )
    });
  });
  if (rows.length !== node.childCount) return undefined;

  const hasMergedCells = !canSplitNotepadTableRowsInternally(rows.flatMap((row) => (
    Array.from(row.element.cells).map((cell) => ({ colspan: cell.colSpan, rowspan: cell.rowSpan }))
  )));
  const policy = resolveNotepadTablePaginationPolicy(node.attrs, hasMergedCells);
  let headerRowCount = 0;
  if (policy.repeatHeaderRows) {
    for (const row of rows) {
      let header = row.node.childCount > 0;
      row.node.forEach((cell) => {
        if (cell.type.name !== "tableHeader") header = false;
      });
      if (!header) break;
      headerRowCount += 1;
    }
  }
  if (headerRowCount >= rows.length) return undefined;

  const headerRows = rows.slice(0, headerRowCount).map((row) => ({
    heightPx: row.heightPx,
    cells: Array.from(row.element.cells).map((cell) => ({
      colspan: Math.max(1, cell.colSpan),
      rowspan: Math.max(1, cell.rowSpan),
      text: (cell.textContent ?? "").trim(),
      widthPx: Math.max(1, cell.getBoundingClientRect().width)
    }))
  }));
  const columnCount = Math.max(1, ...rows.map((row) => Array.from(row.element.cells)
    .reduce((count, cell) => count + Math.max(1, cell.colSpan), 0)));
  const headerHeightPx = headerRows.reduce((height, row) => height + row.heightPx, 0);

  const segments: NotepadPaginationSegment[] = [];
  for (let index = headerRowCount; index < rows.length; index += 1) {
    const row = rows[index]!;
    const rowSegments = policy.allowRowBreakAcrossPages && !row.hasVerticalText
      ? tableRowContentSegments(row, headerHeightPx)
      : [tableRowBoundarySegment(row, headerHeightPx)];
    if (index === headerRowCount && headerHeightPx > 0) {
      rowSegments[0] = {
        ...rowSegments[0]!,
        heightPx: rowSegments[0]!.heightPx + headerHeightPx
      };
    }
    segments.push(...rowSegments);
  }
  return {
    columnCount,
    headerHeightPx,
    headerRows,
    segments
  };
}

function tableRowBoundarySegment(
  row: MeasuredTableRow,
  headerHeightPx: number
): NotepadPaginationSegment {
  return {
    bottomPx: row.bottomPx,
    endOffset: row.endOffset,
    heightPx: row.heightPx,
    continuationOverheadPx: headerHeightPx,
    splitKind: "tableRow"
  };
}

function tableRowContentSegments(
  row: MeasuredTableRow,
  headerHeightPx: number
): NotepadPaginationSegment[] {
  const primaryFlow = [...row.cellFlows]
    .filter((flow) => flow.lines.length >= 2)
    .sort((left, right) => right.lines.length - left.lines.length)[0];
  if (!primaryFlow) return [tableRowBoundarySegment(row, headerHeightPx)];

  const segmentHeightPx = row.heightPx / primaryFlow.lines.length;
  const segments: NotepadPaginationSegment[] = [];
  for (let index = 0; index < primaryFlow.lines.length - 1; index += 1) {
    const boundary = primaryFlow.lines[index]!;
    const anchors = row.cellFlows.flatMap((flow): NotepadPaginationSegmentAnchor[] => {
      const anchor = [...flow.lines]
        .reverse()
        .find((line) => line.viewportBottomPx <= boundary.viewportBottomPx + 2);
      const hasContinuation = flow.lines.some(
        (line) => line.viewportBottomPx > boundary.viewportBottomPx + 2
      );
      if (!anchor || !hasContinuation || anchor.endOffset <= flow.fromOffset || anchor.endOffset >= flow.toOffset) {
        return [];
      }
      return [{
        offset: anchor.endOffset,
        fromOffset: flow.fromOffset,
        toOffset: flow.toOffset,
        bottomPx: anchor.bottomPx
      }];
    });
    if (!anchors.some((anchor) => anchor.fromOffset === primaryFlow.fromOffset)) {
      return [tableRowBoundarySegment(row, headerHeightPx)];
    }
    segments.push({
      anchors,
      bottomPx: boundary.bottomPx,
      continuationOverheadPx: 0,
      endOffset: boundary.endOffset,
      heightPx: segmentHeightPx,
      rowEndOffset: row.endOffset,
      splitKind: "tableRowContent"
    });
  }
  segments.push({
    ...tableRowBoundarySegment(row, headerHeightPx),
    heightPx: Math.max(1, row.heightPx - segmentHeightPx * segments.length)
  });
  return segments;
}

function measuredTableCellFlow(
  editor: Editor,
  cell: HTMLTableCellElement,
  tableStart: number,
  fromOffset: number,
  toOffset: number,
  surfaceTopPx: number
): MeasuredTableCellFlow | undefined {
  if (toOffset <= fromOffset) return undefined;
  const rects: Array<{ top: number; bottom: number; left: number; right: number }> = [];
  const walker = document.createTreeWalker(cell, NodeFilter.SHOW_TEXT);
  const measuredTextNodes: Text[] = [];
  const rectsByTextNode = new Map<Text, Array<{ top: number; bottom: number; left: number; right: number }>>();
  while (walker.nextNode()) {
    const text = walker.currentNode;
    if (!text.textContent || text.parentElement?.closest("[data-notepad-pagination-split]")) {
      continue;
    }
    measuredTextNodes.push(text as Text);
    const range = document.createRange();
    range.selectNodeContents(text);
    const textRects: Array<{ top: number; bottom: number; left: number; right: number }> = [];
    for (const rect of Array.from(range.getClientRects())) {
      if (rect.width <= 0.5 || rect.height <= 0.5) continue;
      const measuredRect = { top: rect.top, bottom: rect.bottom, left: rect.left, right: rect.right };
      rects.push(measuredRect);
      textRects.push(measuredRect);
    }
    rectsByTextNode.set(text as Text, textRects);
  }
  if (rects.length < 2) {
    return undefined;
  }
  rects.sort((left, right) => left.top - right.top || left.left - right.left);
  const visualLines: Array<{ top: number; bottom: number; left: number; right: number }> = [];
  for (const rect of rects) {
    const current = visualLines.at(-1);
    if (current && Math.abs(current.top - rect.top) <= 2) {
      current.top = Math.min(current.top, rect.top);
      current.bottom = Math.max(current.bottom, rect.bottom);
      current.left = Math.min(current.left, rect.left);
      current.right = Math.max(current.right, rect.right);
    } else {
      visualLines.push({ ...rect });
    }
  }
  if (visualLines.length < 2) {
    return undefined;
  }

  const table = cell.closest("table");
  const existingSplits = [
    ...Array.from(cell.querySelectorAll<HTMLElement>("[data-notepad-pagination-table-row-content]")),
    ...Array.from(table?.querySelectorAll<HTMLElement>("[data-notepad-pagination-table-split]") ?? [])
  ].map((split) => ({
    offset: numberValue(split.dataset.notepadSplitOffset),
    projectionHeightPx: numberValue(split.dataset.notepadProjectionHeight ?? split.dataset.notepadPageSpacer)
  }));
  const lines: MeasuredTableCellFlow["lines"][number][] = [];
  let previousOffset = fromOffset;
  for (let index = 0; index < visualLines.length; index += 1) {
    const line = visualLines[index]!;
    const lineEndPosition = positionAtVisualLineEnd(editor, measuredTextNodes, rectsByTextNode, line);
    const endOffset = index === visualLines.length - 1
      ? toOffset
      : Math.min(
        toOffset - 1,
        Math.max(fromOffset + 1, (lineEndPosition ?? tableStart + fromOffset) - tableStart)
      );
    if (endOffset <= previousOffset) continue;
    lines.push({
      bottomPx: line.bottom - surfaceTopPx - existingSplits
        .filter((split) => split.offset < endOffset)
        .reduce((total, split) => total + split.projectionHeightPx, 0),
      endOffset,
      viewportBottomPx: line.bottom
    });
    previousOffset = endOffset;
  }
  return {
    fromOffset,
    toOffset,
    lines
  };
}

function positionAtVisualLineEnd(
  editor: Editor,
  textNodes: readonly Text[],
  rectsByTextNode: ReadonlyMap<Text, readonly { top: number }[]>,
  line: { top: number; bottom: number }
): number | undefined {
  let position: number | undefined;
  for (const textNode of textNodes) {
    const intersectsLine = (rectsByTextNode.get(textNode) ?? [])
      .some((rect) => Math.abs(rect.top - line.top) <= 2);
    if (!intersectsLine) continue;

    let low = 0;
    let high = textNode.data.length;
    while (low < high) {
      const middle = Math.ceil((low + high) / 2);
      const range = document.createRange();
      range.setStart(textNode, 0);
      range.setEnd(textNode, middle);
      const lastRect = Array.from(range.getClientRects())
        .filter((rect) => rect.width > 0.5 && rect.height > 0.5)
        .at(-1);
      if (lastRect && lastRect.top <= line.top + 2) low = middle;
      else high = middle - 1;
    }
    if (low <= 0) continue;
    try {
      const candidate = editor.view.posAtDOM(textNode, low);
      position = position === undefined ? candidate : Math.max(position, candidate);
    } catch {
      // The DOM can change between the measurement and this lookup; the next layout pass retries.
    }
  }
  return position;
}

function projectedHeightBeforeOffset(
  element: HTMLElement,
  endOffset: number,
  tableRowContentOnly = false
): number {
  const groups = new Map<string, number>();
  for (const split of Array.from(
    element.querySelectorAll<HTMLElement>("[data-notepad-pagination-split]")
  )) {
    if (tableRowContentOnly && !split.dataset.notepadPaginationTableRowContent) continue;
    if (numberValue(split.dataset.notepadSplitOffset) >= endOffset) continue;
    const group = split.dataset.notepadSplitGroup ?? `single:${split.dataset.notepadSplitOffset ?? "0"}`;
    const height = numberValue(split.dataset.notepadProjectionHeight ?? split.dataset.notepadPageSpacer);
    groups.set(group, Math.max(groups.get(group) ?? 0, height));
  }
  return [...groups.values()].reduce((total, height) => total + height, 0);
}

function paginationSurfaceTop(editor: Editor): number {
  const editorElement = editor.view.dom as HTMLElement;
  return editorElement.closest<HTMLElement>(".notepad-page-stack")?.getBoundingClientRect().top
    ?? editorElement.parentElement?.getBoundingClientRect().top
    ?? editorElement.getBoundingClientRect().top;
}

function correctedSplitDecorations(
  plan: NotepadPaginationPlan,
  block: MeasuredNotepadPaginationBlock | undefined,
  splits: readonly NotepadPaginationPlan["splits"][number][]
): NonNullable<NotepadPaginationDecoration["splits"]> {
  const segmentsByOffset = new Map((block?.segments ?? []).map((segment) => [segment.endOffset, segment]));
  let cumulativeProjectionPx = 0;
  const cumulativeAnchorProjectionPx = new Map<string, number>();
  return splits.map((split) => {
    const segment = segmentsByOffset.get(split.offset);
    const segmentBottomPx = segment?.bottomPx;
    const nextPage = plan.pages[split.pageIndex];
    const desiredTopPx = nextPage ? nextPage.topPx + nextPage.contentTopPx : undefined;
    const anchors = split.anchors?.map((anchor) => {
      const key = `${anchor.fromOffset}:${anchor.toOffset}`;
      const cumulativePx = cumulativeAnchorProjectionPx.get(key) ?? 0;
      const spacerBeforePx = anchor.bottomPx !== undefined && desiredTopPx !== undefined
        ? Math.max(0, desiredTopPx - anchor.bottomPx - cumulativePx)
        : split.spacerBeforePx;
      cumulativeAnchorProjectionPx.set(
        key,
        cumulativePx + spacerBeforePx + split.continuationOverheadPx
      );
      return { offset: anchor.offset, spacerBeforePx };
    });
    const primaryAnchor = anchors?.find((anchor) => anchor.offset === split.offset);
    const spacerBeforePx = primaryAnchor?.spacerBeforePx ?? (segmentBottomPx !== undefined && desiredTopPx !== undefined
      ? Math.max(0, desiredTopPx - segmentBottomPx - cumulativeProjectionPx)
      : split.spacerBeforePx);
    cumulativeProjectionPx += spacerBeforePx + split.continuationOverheadPx;
    return {
      offset: split.offset,
      pageIndex: split.pageIndex,
      spacerBeforePx,
      continuationOverheadPx: split.continuationOverheadPx,
      kind: split.kind,
      ...(anchors?.length ? { anchors } : {}),
      tableColumnCount: block?.tableColumnCount,
      tableHeaderRows: block?.tableHeaderRows
    };
  });
}

function numberValue(value: string | undefined): number {
  const parsed = Number.parseFloat(value ?? "0");
  return Number.isFinite(parsed) ? parsed : 0;
}

function notepadSectionBreakType(value: unknown): "nextPage" | "continuous" | "oddPage" | "evenPage" {
  return value === "continuous" || value === "oddPage" || value === "evenPage" ? value : "nextPage";
}

function paginationSignature(plan: NotepadPaginationPlan): string {
  return JSON.stringify({
    pages: plan.pages.map((page) => [
      page.sectionId,
      page.topPx,
      page.widthPx,
      page.heightPx,
      page.contentHeightPx,
      page.startBlockIndex,
      page.endBlockIndex,
      page.pageSetup.pageDecoration,
      page.pageSetup.watermark,
      page.pageSetup.lineNumbering
    ]),
    placements: plan.placements.map((placement) => [
      placement.pageIndex,
      placement.spacerBeforePx,
      placement.leftPx,
      placement.widthPx
    ]),
    splits: plan.splits.map((split) => [
      split.blockIndex,
      split.offset,
      split.pageIndex,
      split.spacerBeforePx,
      split.continuationOverheadPx,
      split.kind
    ]),
    footnotes: plan.footnotes.map((group) => [
      group.pageIndex,
      group.reservedHeightPx,
      group.overflow,
      group.entries.map((entry) => [
        entry.noteId,
        entry.number,
        entry.fragmentIndex,
        entry.continuedFromPrevious,
        entry.continuesOnNext,
        entry.noteText
      ])
    ])
  });
}
