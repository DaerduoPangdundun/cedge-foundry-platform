import { Extension, type Editor } from "@tiptap/core";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";

export interface NotepadPaginationDecoration {
  blockIndex: number;
  pageIndex: number;
  baseMarginTopPx: number;
  spacerBeforePx: number;
  leftPx: number;
  widthPx: number;
  splits?: readonly NotepadPaginationSplitDecoration[];
}

export interface NotepadPaginationSplitDecoration {
  offset: number;
  pageIndex: number;
  spacerBeforePx: number;
  continuationOverheadPx?: number;
  kind?: "list" | "paragraph" | "tableRow" | "tableRowContent";
  anchors?: readonly NotepadPaginationSplitAnchorDecoration[];
  tableColumnCount?: number;
  tableHeaderRows?: readonly NotepadPaginationTableHeaderRow[];
}

export interface NotepadPaginationSplitAnchorDecoration {
  offset: number;
  spacerBeforePx: number;
}

export interface NotepadPaginationTableHeaderRow {
  heightPx: number;
  cells: readonly NotepadPaginationTableHeaderCell[];
}

export interface NotepadPaginationTableHeaderCell {
  colspan: number;
  rowspan: number;
  text: string;
  widthPx: number;
}

interface NotepadPaginationPluginState {
  decorations: DecorationSet;
  signature: string;
}

const NOTEPAD_PAGINATION_PLUGIN_KEY = new PluginKey<NotepadPaginationPluginState>("notepadPagination");

export const NotepadPagination = Extension.create({
  name: "notepadPagination",

  addProseMirrorPlugins() {
    return [new Plugin<NotepadPaginationPluginState>({
      key: NOTEPAD_PAGINATION_PLUGIN_KEY,
      state: {
        init: () => ({ decorations: DecorationSet.empty, signature: "[]" }),
        apply: (transaction, current, _oldState, newState) => {
          const next = transaction.getMeta(NOTEPAD_PAGINATION_PLUGIN_KEY) as NotepadPaginationDecoration[] | undefined;
          if (!next) {
            return transaction.docChanged
              ? { ...current, decorations: current.decorations.map(transaction.mapping, transaction.doc) }
              : current;
          }
          return {
            decorations: createDecorations(newState.doc, next),
            signature: paginationDecorationSignature(next)
          };
        }
      },
      props: {
        decorations: (state) => NOTEPAD_PAGINATION_PLUGIN_KEY.getState(state)?.decorations ?? DecorationSet.empty
      }
    })];
  }
});

export function setNotepadPaginationDecorations(
  editor: Editor,
  decorations: readonly NotepadPaginationDecoration[]
): void {
  const next = [...decorations];
  const signature = paginationDecorationSignature(next);
  if (NOTEPAD_PAGINATION_PLUGIN_KEY.getState(editor.state)?.signature === signature) return;
  editor.view.dispatch(editor.state.tr
    .setMeta(NOTEPAD_PAGINATION_PLUGIN_KEY, next)
    .setMeta("addToHistory", false));
}

function createDecorations(
  document: Parameters<typeof DecorationSet.create>[0],
  layout: readonly NotepadPaginationDecoration[]
): DecorationSet {
  const byBlock = new Map(layout.map((item) => [item.blockIndex, item]));
  const decorations: Decoration[] = [];
  document.forEach((node, offset, index) => {
    const item = byBlock.get(index);
    if (!item) return;
    decorations.push(Decoration.node(offset, offset + node.nodeSize, {
      class: "notepad-paginated-block",
      "data-notepad-base-margin-top": String(Math.max(0, item.baseMarginTopPx)),
      "data-notepad-page-index": String(item.pageIndex),
      "data-notepad-page-spacer": String(Math.max(0, item.spacerBeforePx)),
      style: [
        "box-sizing:border-box",
        `margin-top:${finiteCssNumber(item.baseMarginTopPx + item.spacerBeforePx)}px`,
        `margin-left:${finiteCssNumber(item.leftPx)}px`,
        "margin-right:0px",
        `width:${finiteCssNumber(item.widthPx)}px`
      ].join(";")
    }));
    for (const split of item.splits ?? []) {
      const anchors = split.kind === "tableRowContent" && split.anchors?.length
        ? split.anchors
        : [{ offset: split.offset, spacerBeforePx: split.spacerBeforePx }];
      for (const anchor of anchors) {
        const splitOffset = Math.floor(anchor.offset);
        if (splitOffset <= 0 || splitOffset >= node.content.size) continue;
        decorations.push(Decoration.widget(
          offset + 1 + splitOffset,
          () => paginationSplitElement({
            ...split,
            offset: splitOffset,
            spacerBeforePx: anchor.spacerBeforePx
          }, split.offset),
          {
            key: `notepad-pagination-split:${index}:${split.offset}:${splitOffset}:${split.pageIndex}`,
            side: -1
          }
        ));
      }
    }
  });
  return DecorationSet.create(document, decorations);
}

function paginationDecorationSignature(decorations: readonly NotepadPaginationDecoration[]): string {
  return JSON.stringify(decorations.map((item) => [
    item.blockIndex,
    item.pageIndex,
    round(item.baseMarginTopPx),
    round(item.spacerBeforePx),
    round(item.leftPx),
    round(item.widthPx),
    (item.splits ?? []).map((split) => [
      split.offset,
      split.pageIndex,
      round(split.spacerBeforePx),
      round(split.continuationOverheadPx ?? 0),
      split.kind ?? "paragraph",
      (split.anchors ?? []).map((anchor) => [
        anchor.offset,
        round(anchor.spacerBeforePx)
      ]),
      split.tableColumnCount ?? 0,
      (split.tableHeaderRows ?? []).map((row) => [
        round(row.heightPx),
        row.cells.map((cell) => [
          cell.text,
          cell.colspan,
          cell.rowspan,
          round(cell.widthPx)
        ])
      ])
    ])
  ]));
}

function paginationSplitElement(
  split: NotepadPaginationSplitDecoration,
  groupOffset = split.offset
): HTMLElement {
  if (split.kind === "tableRow") return paginationTableSplitElement(split);
  const element = document.createElement("span");
  const splitClass = split.kind === "list"
    ? "list"
    : split.kind === "tableRowContent" ? "table-row-content" : "paragraph";
  element.className = `notepad-pagination-split is-${splitClass}`;
  element.contentEditable = "false";
  element.dataset.notepadPaginationSplit = "true";
  if (split.kind === "tableRowContent") {
    element.dataset.notepadPaginationTableRowContent = "true";
    element.dataset.notepadSplitGroup = `${split.pageIndex}:${Math.floor(groupOffset)}`;
  }
  element.dataset.notepadPageIndex = String(split.pageIndex);
  element.dataset.notepadPageSpacer = finiteCssNumber(Math.max(0, split.spacerBeforePx));
  element.dataset.notepadProjectionHeight = element.dataset.notepadPageSpacer;
  element.dataset.notepadSplitOffset = String(Math.floor(split.offset));
  element.setAttribute("aria-hidden", "true");
  element.style.height = `${finiteCssNumber(Math.max(0, split.spacerBeforePx))}px`;
  return element;
}

function paginationTableSplitElement(split: NotepadPaginationSplitDecoration): HTMLElement {
  const row = document.createElement("tr");
  row.className = "notepad-pagination-table-split";
  row.contentEditable = "false";
  row.dataset.notepadPaginationSplit = "true";
  row.dataset.notepadPaginationTableSplit = "true";
  row.dataset.notepadPageIndex = String(split.pageIndex);
  row.dataset.notepadPageSpacer = finiteCssNumber(Math.max(0, split.spacerBeforePx));
  row.dataset.notepadProjectionHeight = finiteCssNumber(
    Math.max(0, split.spacerBeforePx) + Math.max(0, split.continuationOverheadPx ?? 0)
  );
  row.dataset.notepadSplitOffset = String(Math.floor(split.offset));
  row.setAttribute("aria-hidden", "true");

  const cell = document.createElement("td");
  cell.colSpan = Math.max(1, Math.floor(split.tableColumnCount ?? 1));
  const gap = document.createElement("div");
  gap.className = "notepad-pagination-table-gap";
  gap.style.height = `${finiteCssNumber(Math.max(0, split.spacerBeforePx))}px`;
  cell.append(gap);

  if (split.tableHeaderRows?.length) {
    const table = document.createElement("table");
    table.className = "notepad-pagination-repeat-header";
    const body = document.createElement("tbody");
    for (const headerRow of split.tableHeaderRows) {
      const repeatedRow = document.createElement("tr");
      repeatedRow.style.height = `${finiteCssNumber(Math.max(1, headerRow.heightPx))}px`;
      for (const headerCell of headerRow.cells) {
        const repeatedCell = document.createElement("th");
        repeatedCell.colSpan = Math.max(1, Math.floor(headerCell.colspan));
        repeatedCell.rowSpan = Math.max(1, Math.floor(headerCell.rowspan));
        repeatedCell.style.width = `${finiteCssNumber(Math.max(1, headerCell.widthPx))}px`;
        repeatedCell.textContent = headerCell.text;
        repeatedRow.append(repeatedCell);
      }
      body.append(repeatedRow);
    }
    table.append(body);
    cell.append(table);
  }
  row.append(cell);
  return row;
}

function finiteCssNumber(value: number): string {
  return String(round(Number.isFinite(value) ? value : 0));
}

function round(value: number): number {
  return Math.round(value * 1000) / 1000;
}
