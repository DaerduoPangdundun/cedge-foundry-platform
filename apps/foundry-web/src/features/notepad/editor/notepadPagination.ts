import {
  NOTEPAD_ROOT_SECTION_ID,
  resolveNotepadSectionPageSetup,
  resolveNotepadColumnLayout,
  resolveNotepadColumnWidthsPercent,
  resolveNotepadEffectiveHorizontalMargins,
  notepadPageDimensionsMm,
  type NotepadDocumentContentEnvelope,
  type NotepadPageSetup
} from "#shared/notepad";

export const NOTEPAD_PX_PER_MM = 96 / 25.4;
export const NOTEPAD_PAGE_GAP_PX = 24;
export const NOTEPAD_MIN_PARAGRAPH_LINES_PER_PAGE = 2;

export function correctedNotepadPageStartSpacer(
  pageContentTopPx: number,
  naturalBlockTopPx: number
): number {
  return Math.max(0, finite(pageContentTopPx) - finite(naturalBlockTopPx));
}

export type NotepadPaginationSplitKind = "list" | "paragraph" | "tableRow" | "tableRowContent";

export interface NotepadPaginationSegmentAnchor {
  offset: number;
  fromOffset: number;
  toOffset: number;
  bottomPx?: number;
}

export interface NotepadPaginationSegment {
  endOffset: number;
  heightPx: number;
  bottomPx?: number;
  anchors?: readonly NotepadPaginationSegmentAnchor[];
  continuationOverheadPx?: number;
  rowEndOffset?: number;
  splitKind?: NotepadPaginationSplitKind;
}

export interface NotepadPaginationBlock {
  heightPx: number;
  nodeType: string;
  segments?: readonly NotepadPaginationSegment[];
  minimumSegmentsPerPage?: number;
  continuationOverheadPx?: number;
  keepLinesTogether?: boolean;
  keepWithNext?: boolean;
  pageBreakBefore?: boolean;
  splitKind?: NotepadPaginationSplitKind;
  sectionId?: string;
  sectionBreakType?: "nextPage" | "continuous" | "oddPage" | "evenPage";
}

export interface NotepadPaginationPage {
  index: number;
  sectionId: string;
  pageSetup: NotepadPageSetup;
  topPx: number;
  leftPx: number;
  widthPx: number;
  heightPx: number;
  contentTopPx: number;
  contentLeftPx: number;
  contentWidthPx: number;
  contentHeightPx: number;
  columns: NotepadPaginationColumn[];
  startBlockIndex: number;
  endBlockIndex: number;
}

export interface NotepadPaginationColumn {
  index: number;
  leftPx: number;
  widthPx: number;
  heightPx: number;
  separator: boolean;
}

export interface NotepadPaginationPlacement {
  blockIndex: number;
  pageIndex: number;
  columnIndex: number;
  leftPx: number;
  widthPx: number;
  spacerBeforePx: number;
}

export interface NotepadPaginationSplit {
  blockIndex: number;
  offset: number;
  fromPageIndex: number;
  pageIndex: number;
  spacerBeforePx: number;
  continuationOverheadPx: number;
  kind: NotepadPaginationSplitKind;
  anchors?: readonly NotepadPaginationSegmentAnchor[];
  rowEndOffset?: number;
}

export interface NotepadPaginationPlan {
  pages: NotepadPaginationPage[];
  placements: NotepadPaginationPlacement[];
  splits: NotepadPaginationSplit[];
  surfaceWidthPx: number;
  surfaceHeightPx: number;
  footnotes: NotepadPaginationPageFootnotes[];
}

export interface NotepadPaginationFootnote {
  blockIndex: number;
  offset: number;
  noteId: string;
  number: number;
  noteText: string;
  estimatedHeightPx: number;
}

export interface NotepadPaginationPageFootnotes {
  pageIndex: number;
  reservedHeightPx: number;
  overflow: boolean;
  entries: NotepadPaginationFootnoteFragment[];
}

export interface NotepadPaginationFootnoteFragment extends NotepadPaginationFootnote {
  fragmentIndex: number;
  continuedFromPrevious: boolean;
  continuesOnNext: boolean;
}

export function canSplitNotepadTableRowsInternally(
  cells: readonly { colspan: number; rowspan: number }[]
): boolean {
  return cells.length > 0 && cells.every((cell) => cell.colspan === 1 && cell.rowspan === 1);
}

export function canSplitNotepadTableRowContent(
  textDirections: readonly unknown[]
): boolean {
  return textDirections.every((direction) => direction !== "verticalRl" && direction !== "verticalLr");
}

export function resolveNotepadTablePaginationPolicy(
  attributes: { repeatHeaderRows?: unknown; allowRowBreakAcrossPages?: unknown },
  hasMergedCells: boolean
): { repeatHeaderRows: boolean; allowRowBreakAcrossPages: boolean } {
  return {
    repeatHeaderRows: attributes.repeatHeaderRows !== false,
    allowRowBreakAcrossPages: attributes.allowRowBreakAcrossPages !== false && !hasMergedCells
  };
}

export function estimateNotepadFootnoteHeight(noteText: string, contentWidthPx = 650): number {
  const weightedCharacters = Array.from(noteText).reduce(
    (total, character) => total + (/[^\u0000-\u00ff]/u.test(character) ? 2 : 1),
    0
  );
  const charactersPerLine = Math.max(24, Math.floor(contentWidthPx / 7));
  return 20 + Math.max(1, Math.ceil(weightedCharacters / charactersPerLine)) * 17;
}

export function planNotepadPaginationWithFootnotes(
  content: NotepadDocumentContentEnvelope,
  blocks: readonly NotepadPaginationBlock[],
  footnotes: readonly NotepadPaginationFootnote[]
): NotepadPaginationPlan {
  let reservedBottomByPage: number[] = [];
  let plan = planNotepadPagination(content, blocks, reservedBottomByPage);
  let pageFootnotes: NotepadPaginationPageFootnotes[] = [];
  for (let iteration = 0; iteration < 4; iteration += 1) {
    const grouped = new Map<number, NotepadPaginationFootnoteFragment[]>();
    for (const footnote of footnotes) {
      const pageIndex = pageIndexForPosition(plan, footnote.blockIndex, footnote.offset);
      grouped.set(pageIndex, [...(grouped.get(pageIndex) ?? []), {
        ...footnote,
        fragmentIndex: 0,
        continuedFromPrevious: false,
        continuesOnNext: false
      }]);
    }
    pageFootnotes = distributeFootnoteFragments(plan, grouped);
    const reservedPageCount = Math.max(plan.pages.length, ...pageFootnotes.map((group) => group.pageIndex + 1), 0);
    const nextReserved = Array.from({ length: reservedPageCount }, (_, pageIndex) => (
      pageFootnotes.find((group) => group.pageIndex === pageIndex)?.reservedHeightPx ?? 0
    ));
    if (JSON.stringify(nextReserved) === JSON.stringify(reservedBottomByPage)) break;
    reservedBottomByPage = nextReserved;
    plan = planNotepadPagination(content, blocks, reservedBottomByPage);
  }
  const extended = extendPlanForFootnotePages(plan, pageFootnotes, reservedBottomByPage);
  return { ...extended, footnotes: pageFootnotes };
}

function distributeFootnoteFragments(
  plan: NotepadPaginationPlan,
  pending: Map<number, NotepadPaginationFootnoteFragment[]>
): NotepadPaginationPageFootnotes[] {
  const groups: NotepadPaginationPageFootnotes[] = [];
  let pageIndex = Math.min(...pending.keys(), 0);
  let lastPendingPage = Math.max(...pending.keys(), -1);
  while (pageIndex <= lastPendingPage) {
    const queue = [...(pending.get(pageIndex) ?? [])];
    const page = plan.pages[Math.min(pageIndex, Math.max(0, plan.pages.length - 1))];
    const fullContentHeight = page
      ? page.heightPx - NOTEPAD_PX_PER_MM * (page.pageSetup.marginTopMm + page.pageSetup.marginBottomMm)
      : 600;
    const maximum = Math.max(72, fullContentHeight * 0.4);
    let available = maximum - 18;
    const entries: NotepadPaginationFootnoteFragment[] = [];
    const nextPage: NotepadPaginationFootnoteFragment[] = [];
    for (const fragment of queue) {
      if (fragment.estimatedHeightPx <= available) {
        entries.push(fragment);
        available -= fragment.estimatedHeightPx;
        continue;
      }
      if (available >= 37) {
        const [head, tail] = splitFootnoteFragment(fragment, available);
        entries.push(head);
        nextPage.push(tail);
        available = 0;
      } else {
        nextPage.push(fragment);
      }
    }
    if (entries.length) groups.push({
      pageIndex,
      reservedHeightPx: Math.min(maximum, 18 + entries.reduce((height, entry) => height + entry.estimatedHeightPx, 0)),
      overflow: entries.some((entry) => entry.continuesOnNext),
      entries
    });
    if (nextPage.length) {
      pending.set(pageIndex + 1, [...(pending.get(pageIndex + 1) ?? []), ...nextPage]);
      lastPendingPage = Math.max(lastPendingPage, pageIndex + 1);
    }
    pageIndex += 1;
  }
  return groups;
}

function splitFootnoteFragment(
  fragment: NotepadPaginationFootnoteFragment,
  availableHeightPx: number
): [NotepadPaginationFootnoteFragment, NotepadPaginationFootnoteFragment] {
  const characters = Array.from(fragment.noteText);
  const usableRatio = Math.max(0.05, Math.min(0.95, (availableHeightPx - 20) / Math.max(17, fragment.estimatedHeightPx - 20)));
  let splitAt = Math.max(1, Math.min(characters.length - 1, Math.floor(characters.length * usableRatio)));
  for (let index = splitAt; index > Math.max(1, splitAt - 24); index -= 1) {
    if (/\s|[，。；、,.!?;:]/u.test(characters[index] ?? "")) {
      splitAt = index + 1;
      break;
    }
  }
  const headText = characters.slice(0, splitAt).join("");
  const tailText = characters.slice(splitAt).join("");
  const head = {
    ...fragment,
    noteText: headText,
    estimatedHeightPx: estimateNotepadFootnoteHeight(headText),
    continuesOnNext: true
  };
  const tail = {
    ...fragment,
    noteText: tailText,
    estimatedHeightPx: estimateNotepadFootnoteHeight(tailText),
    fragmentIndex: fragment.fragmentIndex + 1,
    continuedFromPrevious: true,
    continuesOnNext: false
  };
  return [head, tail];
}

function extendPlanForFootnotePages(
  plan: NotepadPaginationPlan,
  footnotes: readonly NotepadPaginationPageFootnotes[],
  reservedBottomByPage: readonly number[]
): NotepadPaginationPlan {
  const maximumPageIndex = Math.max(...footnotes.map((group) => group.pageIndex), plan.pages.length - 1);
  if (maximumPageIndex < plan.pages.length) return plan;
  const pages = [...plan.pages];
  while (pages.length <= maximumPageIndex) {
    const previous = pages.at(-1)!;
    const index = pages.length;
    const contentHeightPx = Math.max(80, previous.heightPx
      - NOTEPAD_PX_PER_MM * (previous.pageSetup.marginTopMm + previous.pageSetup.marginBottomMm)
      - Math.max(0, reservedBottomByPage[index] ?? 0));
    pages.push({
      ...previous,
      index,
      topPx: previous.topPx + previous.heightPx + NOTEPAD_PAGE_GAP_PX,
      contentHeightPx,
      columns: previous.columns.map((column) => ({ ...column, heightPx: contentHeightPx })),
      startBlockIndex: previous.endBlockIndex + 1,
      endBlockIndex: previous.endBlockIndex
    });
  }
  const finalPage = pages.at(-1)!;
  return { ...plan, pages, surfaceHeightPx: finalPage.topPx + finalPage.heightPx };
}

export function planNotepadPagination(
  content: NotepadDocumentContentEnvelope,
  blocks: readonly NotepadPaginationBlock[],
  reservedBottomByPage: readonly number[] = []
): NotepadPaginationPlan {
  const pages: NotepadPaginationPage[] = [];
  const placements: NotepadPaginationPlacement[] = [];
  const splits: NotepadPaginationSplit[] = [];
  let sectionId = NOTEPAD_ROOT_SECTION_ID;
  let flowCursorPx = 0;
  let page = createPage(content, sectionId, 0, 0, 0, reservedBottomByPage);
  pages.push(page);
  let columnIndex = 0;
  let pageCursorPx = page.topPx + page.contentTopPx;

  for (let blockIndex = 0; blockIndex < blocks.length; blockIndex += 1) {
    const block = blocks[blockIndex]!;
    const heightPx = Math.max(1, finite(block.heightPx));
    const explicitBoundary = block.nodeType === "pageBreak"
      || block.nodeType === "columnBreak"
      || block.nodeType === "sectionBreak";
    if (!explicitBoundary && block.pageBreakBefore === true
      && page.endBlockIndex >= page.startBlockIndex) {
      page = appendPage(content, pages, sectionId, blockIndex, reservedBottomByPage);
      columnIndex = 0;
      pageCursorPx = page.topPx + page.contentTopPx;
    }
    const pageContentBottomPx = page.topPx + page.contentTopPx + page.contentHeightPx;
    const segments = normalizedSegments(block.segments, heightPx);
    const minimumSegmentsPerPage = Math.max(
      1,
      Math.floor(finite(block.minimumSegmentsPerPage ?? NOTEPAD_MIN_PARAGRAPH_LINES_PER_PAGE))
    );
    const continuationOverheadPx = Math.max(0, finite(block.continuationOverheadPx ?? 0));
    const splitKind = block.splitKind ?? "paragraph";
    const keepWithNextHeightPx = block.keepWithNext
      ? minimumBlockStartHeight(blocks[blockIndex + 1])
      : 0;
    const keepLinesTogether = block.keepLinesTogether === true && heightPx <= page.contentHeightPx;
    const canSplit = page.columns.length === 1
      && !explicitBoundary
      && !keepLinesTogether
      && segments.length >= minimumSegmentsPerPage * 2;
    const availableSegments = canSplit
      ? fittingSegmentCount(segments, 0, Math.max(0, pageContentBottomPx - pageCursorPx))
      : 0;
    const canSplitOnCurrentPage = canSplit
      && availableSegments >= minimumSegmentsPerPage
      && segments.length - availableSegments >= minimumSegmentsPerPage;
    if (!explicitBoundary
      && pageCursorPx + heightPx + keepWithNextHeightPx > pageContentBottomPx
      && !canSplitOnCurrentPage
      && page.endBlockIndex >= page.startBlockIndex) {
      if (columnIndex < page.columns.length - 1) {
        columnIndex += 1;
        pageCursorPx = page.topPx + page.contentTopPx;
      } else {
        page = appendPage(content, pages, sectionId, blockIndex, reservedBottomByPage);
        columnIndex = 0;
        pageCursorPx = page.topPx + page.contentTopPx;
      }
    }

    const pageHadContentBeforeBlock = page.endBlockIndex >= page.startBlockIndex;
    const desiredTopPx = pageCursorPx;
    placements.push({
      blockIndex,
      pageIndex: page.index,
      columnIndex,
      leftPx: 0,
      widthPx: page.columns[columnIndex]?.widthPx ?? page.contentWidthPx,
      spacerBeforePx: desiredTopPx - flowCursorPx
    });
    page.endBlockIndex = blockIndex;
    if (canSplit && desiredTopPx + heightPx > page.topPx + page.contentTopPx + page.contentHeightPx) {
      let lineIndex = 0;
      pageCursorPx = desiredTopPx;
      while (lineIndex < segments.length) {
        const pageBottomPx = page.topPx + page.contentTopPx + page.contentHeightPx;
        const remainingHeightPx = segmentHeightSum(segments, lineIndex, segments.length);
        if (pageCursorPx + remainingHeightPx <= pageBottomPx) {
          pageCursorPx += remainingHeightPx;
          page.endBlockIndex = blockIndex;
          lineIndex = segments.length;
          break;
        }

        const fitCount = fittingSegmentCount(segments, lineIndex, Math.max(0, pageBottomPx - pageCursorPx));
        const remainingLineCount = segments.length - lineIndex;
        let breakCount = fitCount;
        if (breakCount >= remainingLineCount) breakCount = remainingLineCount - 1;
        if (remainingLineCount - breakCount < minimumSegmentsPerPage) {
          breakCount = remainingLineCount - minimumSegmentsPerPage;
        }
        if (breakCount < minimumSegmentsPerPage) {
          breakCount = pageHadContentBeforeBlock && lineIndex === 0
            ? 0
            : Math.max(1, fitCount);
        }
        if (breakCount === 0) {
          page = appendPage(content, pages, sectionId, blockIndex, reservedBottomByPage);
          pageCursorPx = page.topPx + page.contentTopPx;
          continue;
        }

        pageCursorPx += segmentHeightSum(segments, lineIndex, lineIndex + breakCount);
        page.endBlockIndex = blockIndex;
        const boundarySegment = segments[lineIndex + breakCount - 1]!;
        const boundaryContinuationOverheadPx = Math.max(
          0,
          finite(boundarySegment.continuationOverheadPx ?? continuationOverheadPx)
        );
        const fromPageIndex = page.index;
        page = appendPage(content, pages, sectionId, blockIndex, reservedBottomByPage);
        const nextPageContentTopPx = page.topPx + page.contentTopPx;
        splits.push({
          blockIndex,
          offset: boundarySegment.endOffset,
          fromPageIndex,
          pageIndex: page.index,
          spacerBeforePx: Math.max(0, nextPageContentTopPx - pageCursorPx),
          continuationOverheadPx: boundaryContinuationOverheadPx,
          kind: boundarySegment.splitKind ?? splitKind,
          ...(boundarySegment.anchors?.length ? { anchors: boundarySegment.anchors } : {}),
          ...(boundarySegment.rowEndOffset !== undefined
            ? { rowEndOffset: boundarySegment.rowEndOffset }
            : {})
        });
        pageCursorPx = nextPageContentTopPx + boundaryContinuationOverheadPx;
        lineIndex += breakCount;
      }
      flowCursorPx = pageCursorPx;
    } else {
      pageCursorPx = desiredTopPx + heightPx;
      flowCursorPx = pageCursorPx;
    }

    if (block.nodeType === "columnBreak") {
      if (columnIndex < page.columns.length - 1) {
        columnIndex += 1;
        pageCursorPx = page.topPx + page.contentTopPx;
      } else {
        page = appendPage(content, pages, sectionId, blockIndex + 1, reservedBottomByPage);
        columnIndex = 0;
        pageCursorPx = page.topPx + page.contentTopPx;
      }
      continue;
    }
    if (block.nodeType === "pageBreak") {
      page = appendPage(content, pages, sectionId, blockIndex + 1, reservedBottomByPage);
      columnIndex = 0;
      pageCursorPx = page.topPx + page.contentTopPx;
      continue;
    }
    if (block.nodeType !== "sectionBreak" || !block.sectionId) continue;

    const previousSectionId = sectionId;
    const nextSectionId = block.sectionId;
    const nextSetup = resolveNotepadSectionPageSetup(content, nextSectionId);
    const geometryChanged = pageGeometryKey(nextSetup) !== pageGeometryKey(page.pageSetup);
    if (block.sectionBreakType === "oddPage" || block.sectionBreakType === "evenPage") {
      const nextPhysicalPageNumber = pages.length + 1;
      const wantsOddPage = block.sectionBreakType === "oddPage";
      if ((nextPhysicalPageNumber % 2 === 1) !== wantsOddPage) {
        page = appendPage(content, pages, previousSectionId, blockIndex + 1, reservedBottomByPage);
      }
      sectionId = nextSectionId;
      page = appendPage(content, pages, sectionId, blockIndex + 1, reservedBottomByPage);
      columnIndex = 0;
      pageCursorPx = page.topPx + page.contentTopPx;
      continue;
    }
    sectionId = nextSectionId;
    if (block.sectionBreakType === "nextPage" || geometryChanged) {
      page = appendPage(content, pages, sectionId, blockIndex + 1, reservedBottomByPage);
      columnIndex = 0;
      pageCursorPx = page.topPx + page.contentTopPx;
    }
  }

  const surfaceWidthPx = Math.max(...pages.map((candidate) => candidate.widthPx), 1);
  for (const candidate of pages) {
    candidate.leftPx = (surfaceWidthPx - candidate.widthPx) / 2;
    candidate.contentLeftPx = candidate.leftPx
      + mmToPx(resolveNotepadEffectiveHorizontalMargins(candidate.pageSetup, candidate.index).leftMm);
    for (const column of candidate.columns) column.leftPx += candidate.leftPx;
  }
  for (const placement of placements) {
    const placementPage = pages[placement.pageIndex]!;
    const column = placementPage.columns[placement.columnIndex] ?? placementPage.columns[0];
    placement.leftPx = column?.leftPx ?? placementPage.contentLeftPx;
    placement.widthPx = column?.widthPx ?? placementPage.contentWidthPx;
  }
  const finalPage = pages.at(-1)!;
  return {
    pages,
    placements,
    splits,
    surfaceWidthPx,
    surfaceHeightPx: finalPage.topPx + finalPage.heightPx,
    footnotes: []
  };
}

export function pageIndexForBlock(plan: NotepadPaginationPlan, blockIndex: number): number {
  return plan.placements.find((placement) => placement.blockIndex === blockIndex)?.pageIndex
    ?? Math.max(0, plan.pages.length - 1);
}

export function pageIndexForPosition(
  plan: NotepadPaginationPlan,
  blockIndex: number,
  offset: number
): number {
  let pageIndex = pageIndexForBlock(plan, blockIndex);
  for (const split of plan.splits) {
    if (split.blockIndex !== blockIndex) continue;
    if (split.kind !== "tableRowContent" || !split.anchors?.length) {
      if (offset >= split.offset) pageIndex = split.pageIndex;
      continue;
    }
    if (split.rowEndOffset !== undefined && offset >= split.rowEndOffset) {
      pageIndex = split.pageIndex;
      continue;
    }
    const anchor = split.anchors.find((candidate) => (
      offset >= candidate.fromOffset && offset <= candidate.toOffset
    ));
    if (anchor && offset >= anchor.offset) pageIndex = split.pageIndex;
  }
  return pageIndex;
}

function appendPage(
  content: NotepadDocumentContentEnvelope,
  pages: NotepadPaginationPage[],
  sectionId: string,
  startBlockIndex: number,
  reservedBottomByPage: readonly number[]
): NotepadPaginationPage {
  const previous = pages.at(-1)!;
  const next = createPage(
    content,
    sectionId,
    pages.length,
    previous.topPx + previous.heightPx + NOTEPAD_PAGE_GAP_PX,
    startBlockIndex,
    reservedBottomByPage
  );
  pages.push(next);
  return next;
}

function createPage(
  content: NotepadDocumentContentEnvelope,
  sectionId: string,
  index: number,
  topPx: number,
  startBlockIndex: number,
  reservedBottomByPage: readonly number[]
): NotepadPaginationPage {
  const pageSetup = resolveNotepadSectionPageSetup(content, sectionId);
  const size = pageSizePx(pageSetup);
  const horizontalMargins = resolveNotepadEffectiveHorizontalMargins(pageSetup, index);
  const horizontalMarginsPx = mmToPx(horizontalMargins.leftMm + horizontalMargins.rightMm);
  const verticalMarginsPx = mmToPx(pageSetup.marginTopMm + pageSetup.marginBottomMm);
  const contentWidthPx = Math.max(80, size.widthPx - horizontalMarginsPx);
  const contentHeightPx = Math.max(80, size.heightPx - verticalMarginsPx - Math.max(0, reservedBottomByPage[index] ?? 0));
  const columnLayout = resolveNotepadColumnLayout(pageSetup);
  const gapPx = mmToPx(columnLayout.gapMm);
  const distributableWidthPx = Math.max(40 * columnLayout.count, contentWidthPx - gapPx * (columnLayout.count - 1));
  const columnWidthsPx = resolveNotepadColumnWidthsPercent(columnLayout)
    .map((widthPct) => distributableWidthPx * widthPct / 100);
  return {
    index,
    sectionId,
    pageSetup,
    topPx,
    leftPx: 0,
    widthPx: size.widthPx,
    heightPx: size.heightPx,
    contentTopPx: mmToPx(pageSetup.marginTopMm),
    contentLeftPx: mmToPx(horizontalMargins.leftMm),
    contentWidthPx,
    contentHeightPx,
    columns: Array.from({ length: columnLayout.count }, (_, columnIndex) => ({
      index: columnIndex,
      leftPx: mmToPx(horizontalMargins.leftMm)
        + columnWidthsPx.slice(0, columnIndex).reduce((sum, width) => sum + width, 0)
        + columnIndex * gapPx,
      widthPx: columnWidthsPx[columnIndex]!,
      heightPx: contentHeightPx,
      separator: columnLayout.separator && columnIndex > 0
    })),
    startBlockIndex,
    endBlockIndex: startBlockIndex - 1
  };
}

function pageSizePx(pageSetup: NotepadPageSetup): { widthPx: number; heightPx: number } {
  const size = notepadPageDimensionsMm(pageSetup);
  return { widthPx: mmToPx(size.widthMm), heightPx: mmToPx(size.heightMm) };
}

function pageGeometryKey(pageSetup: NotepadPageSetup): string {
  return [
    pageSetup.pageSize,
    pageSetup.orientation,
    pageSetup.customWidthMm ?? "",
    pageSetup.customHeightMm ?? "",
    pageSetup.marginTopMm,
    pageSetup.marginRightMm,
    pageSetup.marginBottomMm,
    pageSetup.marginLeftMm,
    pageSetup.mirrorMargins ?? false,
    pageSetup.gutterMm ?? 0,
    resolveNotepadColumnLayout(pageSetup).count,
    resolveNotepadColumnLayout(pageSetup).gapMm,
    resolveNotepadColumnLayout(pageSetup).separator,
    resolveNotepadColumnWidthsPercent(resolveNotepadColumnLayout(pageSetup)).join(",")
  ].join(":");
}

function mmToPx(value: number): number {
  return value * NOTEPAD_PX_PER_MM;
}

function finite(value: number): number {
  return Number.isFinite(value) ? value : 1;
}

function normalizedSegments(
  value: readonly NotepadPaginationSegment[] | undefined,
  totalHeightPx: number
): NotepadPaginationSegment[] {
  if (!value?.length) return [];
  const segments: NotepadPaginationSegment[] = [];
  let previousOffset = 0;
  for (const line of value) {
    const endOffset = Math.floor(finite(line.endOffset));
    const heightPx = Math.max(1, finite(line.heightPx));
    if (endOffset <= previousOffset) return [];
    segments.push({ ...line, endOffset, heightPx });
    previousOffset = endOffset;
  }
  const measuredHeightPx = segmentHeightSum(segments, 0, segments.length);
  if (measuredHeightPx <= 0) return [];
  const scale = totalHeightPx / measuredHeightPx;
  return segments.map((segment) => ({ ...segment, heightPx: segment.heightPx * scale }));
}

function fittingSegmentCount(
  segments: readonly NotepadPaginationSegment[],
  start: number,
  availableHeightPx: number
): number {
  let heightPx = 0;
  let count = 0;
  for (let index = start; index < segments.length; index += 1) {
    const nextHeightPx = heightPx + segments[index]!.heightPx;
    if (nextHeightPx > availableHeightPx + 0.01) break;
    heightPx = nextHeightPx;
    count += 1;
  }
  return count;
}

function segmentHeightSum(
  segments: readonly NotepadPaginationSegment[],
  start: number,
  end: number
): number {
  let heightPx = 0;
  for (let index = start; index < end; index += 1) heightPx += segments[index]!.heightPx;
  return heightPx;
}

function minimumBlockStartHeight(block: NotepadPaginationBlock | undefined): number {
  if (!block || block.nodeType === "pageBreak" || block.nodeType === "columnBreak"
    || block.nodeType === "sectionBreak") return 0;
  const heightPx = Math.max(1, finite(block.heightPx));
  const segments = normalizedSegments(block.segments, heightPx);
  if (!segments.length) return heightPx;
  const minimumSegments = Math.min(
    segments.length,
    Math.max(1, Math.floor(finite(block.minimumSegmentsPerPage ?? NOTEPAD_MIN_PARAGRAPH_LINES_PER_PAGE)))
  );
  return segmentHeightSum(segments, 0, minimumSegments);
}
