import { useEffect, useState } from "react";
import { resolveNotepadLineNumbering } from "#shared/notepad";
import type { Editor } from "#notepad-runtime/editor";
import type { NotepadPaginationPlan } from "./notepadPagination";

const PX_PER_MM = 96 / 25.4;
const NUMBER_WIDTH_PX = 28;

export interface NotepadLineNumberMarker {
  pageIndex: number;
  columnIndex: number;
  number: number;
  leftPx: number;
  topPx: number;
  heightPx: number;
}

export function useNotepadLineNumbers(
  editor: Editor | null,
  pagination: NotepadPaginationPlan,
  enabled: boolean,
  revision: unknown,
  zoom: number
): readonly NotepadLineNumberMarker[] {
  const [markers, setMarkers] = useState<readonly NotepadLineNumberMarker[]>([]);

  useEffect(() => {
    let frame = 0;
    if (!editor || !enabled || !pagination.pages.some((page) => resolveNotepadLineNumbering(page.pageSetup).mode !== "none")) {
      setMarkers((current) => current.length ? [] : current);
      return undefined;
    }
    frame = requestAnimationFrame(() => {
      const next = measureLineNumbers(editor, pagination);
      setMarkers((current) => markerSignature(current) === markerSignature(next) ? current : next);
    });
    return () => cancelAnimationFrame(frame);
  }, [editor, enabled, pagination, revision, zoom]);

  return markers;
}

function measureLineNumbers(editor: Editor, pagination: NotepadPaginationPlan): NotepadLineNumberMarker[] {
  const editorElement = editor.view.dom as HTMLElement;
  const stack = editorElement.closest<HTMLElement>(".notepad-page-stack");
  if (!stack) return [];
  const stackRect = stack.getBoundingClientRect();
  const scale = stackRect.width > 0 && pagination.surfaceWidthPx > 0
    ? stackRect.width / pagination.surfaceWidthPx
    : 1;
  const lines: Array<{ pageIndex: number; columnIndex: number; topPx: number; heightPx: number }> = [];
  const blocks = editorElement.querySelectorAll<HTMLElement>(
    ":scope > p, :scope > h1, :scope > h2, :scope > h3, :scope > h4, :scope > h5, :scope > h6, :scope > blockquote p, :scope > ul li > p, :scope > ol li > p"
  );
  for (const block of Array.from(blocks)) {
    const walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const text = walker.currentNode;
      if (!text.textContent?.trim() || text.parentElement?.closest("[data-notepad-pagination-split]")) continue;
      const range = document.createRange();
      range.selectNodeContents(text);
      for (const rect of Array.from(range.getClientRects())) {
        if (rect.width <= 0.5 || rect.height <= 0.5) continue;
        const centerY = (rect.top + rect.bottom) / 2;
        const absoluteY = (centerY - stackRect.top) / scale;
        const absoluteX = (rect.left - stackRect.left) / scale;
        const page = pagination.pages.find((candidate) => (
          absoluteY >= candidate.topPx && absoluteY <= candidate.topPx + candidate.heightPx
        ));
        if (!page) continue;
        const column = page.columns.find((candidate) => (
          absoluteX >= candidate.leftPx - 1 && absoluteX <= candidate.leftPx + candidate.widthPx + 1
        )) ?? page.columns[0];
        if (!column) continue;
        const topPx = (rect.top - stackRect.top) / scale - page.topPx;
        const duplicate = lines.some((line) => line.pageIndex === page.index
          && line.columnIndex === column.index && Math.abs(line.topPx - topPx) <= 2);
        if (!duplicate) lines.push({
          pageIndex: page.index,
          columnIndex: column.index,
          topPx,
          heightPx: rect.height / scale
        });
      }
    }
  }
  lines.sort((left, right) => left.pageIndex - right.pageIndex
    || left.columnIndex - right.columnIndex || left.topPx - right.topPx);

  let continuousOrdinal = 0;
  const pageOrdinals = new Map<number, number>();
  const sectionOrdinals = new Map<string, number>();
  const markers: NotepadLineNumberMarker[] = [];
  for (const line of lines) {
    const page = pagination.pages[line.pageIndex];
    const column = page?.columns[line.columnIndex];
    if (!page || !column) continue;
    const config = resolveNotepadLineNumbering(page.pageSetup);
    if (config.mode === "none") continue;
    continuousOrdinal += 1;
    const pageOrdinal = (pageOrdinals.get(page.index) ?? 0) + 1;
    const sectionOrdinal = (sectionOrdinals.get(page.sectionId) ?? 0) + 1;
    pageOrdinals.set(page.index, pageOrdinal);
    sectionOrdinals.set(page.sectionId, sectionOrdinal);
    const ordinal = config.mode === "restartPage" ? pageOrdinal
      : config.mode === "restartSection" ? sectionOrdinal : continuousOrdinal;
    const number = config.startAt + ordinal - 1;
    if ((number - config.startAt) % config.countBy !== 0) continue;
    markers.push({
      pageIndex: page.index,
      columnIndex: column.index,
      number,
      leftPx: column.leftPx - page.leftPx - config.distanceMm * PX_PER_MM - NUMBER_WIDTH_PX,
      topPx: line.topPx,
      heightPx: line.heightPx
    });
  }
  return markers;
}

function markerSignature(markers: readonly NotepadLineNumberMarker[]): string {
  return markers.map((marker) => [
    marker.pageIndex,
    marker.columnIndex,
    marker.number,
    Math.round(marker.leftPx * 10),
    Math.round(marker.topPx * 10),
    Math.round(marker.heightPx * 10)
  ].join(":" )).join("|");
}
