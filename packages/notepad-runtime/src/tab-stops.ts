import { Extension } from "@tiptap/core";
import type { Node as ProseMirrorNode } from "@tiptap/pm/model";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { Decoration, DecorationSet, type EditorView } from "@tiptap/pm/view";
import type { NotepadTabStop } from "#shared/notepad";

interface NotepadTabStopPluginState {
  decorations: DecorationSet;
  widthSignature: string;
  layouts: ReadonlyMap<number, NotepadMeasuredTabWidth>;
}

interface NotepadMeasuredTabWidth {
  alignment: NotepadTabStop["alignment"];
  leader: NotepadTabStop["leader"];
  position: number;
  widthMm: number;
}

const NOTEPAD_TAB_STOP_PLUGIN_KEY = new PluginKey<NotepadTabStopPluginState>("notepadTabStops");
const CSS_PIXELS_PER_MM = 96 / 25.4;
const DEFAULT_TAB_INTERVAL_MM = 12.5;

export const NotepadTabStops = Extension.create({
  name: "notepadTabStops",

  addProseMirrorPlugins() {
    return [new Plugin<NotepadTabStopPluginState>({
      key: NOTEPAD_TAB_STOP_PLUGIN_KEY,
      state: {
        init: (_, state) => tabStopPluginState(state.doc, new Map()),
        apply: (transaction, current, _oldState, newState) => {
          if (transaction.docChanged) return tabStopPluginState(newState.doc, new Map());
          const measured = transaction.getMeta(NOTEPAD_TAB_STOP_PLUGIN_KEY) as readonly NotepadMeasuredTabWidth[] | undefined;
          if (!measured) return current;
          const widthSignature = measuredTabWidthSignature(measured);
          if (widthSignature === current.widthSignature) return current;
          return tabStopPluginState(
            newState.doc,
            new Map(measured.map((item) => [item.position, item]))
          );
        }
      },
      props: {
        decorations: (state) => NOTEPAD_TAB_STOP_PLUGIN_KEY.getState(state)?.decorations ?? DecorationSet.empty
      },
      view: (view) => tabStopPluginView(view)
    })];
  }
});

export function resolveNotepadTabWidthMm(
  currentPositionMm: number,
  tabStops: readonly NotepadTabStop[],
  defaultIntervalMm = DEFAULT_TAB_INTERVAL_MM,
  followingTextWidthMm = 0,
  decimalPrefixWidthMm = 0
): number {
  const nextCustomStop = tabStops.find((stop) => stop.positionMm > currentPositionMm + 0.05);
  const targetPositionMm = nextCustomStop?.positionMm
    ?? Math.max(defaultIntervalMm, (Math.floor(currentPositionMm / defaultIntervalMm) + 1) * defaultIntervalMm);
  const alignmentOffsetMm = nextCustomStop?.alignment === "center" ? followingTextWidthMm / 2
    : nextCustomStop?.alignment === "right" ? followingTextWidthMm
      : nextCustomStop?.alignment === "decimal" ? decimalPrefixWidthMm : 0;
  return Math.max(0.5, Math.round((targetPositionMm - currentPositionMm - alignmentOffsetMm) * 1000) / 1000);
}

function tabStopPluginState(
  document: ProseMirrorNode,
  layouts: ReadonlyMap<number, NotepadMeasuredTabWidth>
): NotepadTabStopPluginState {
  const measured = [...layouts.values()];
  return {
    decorations: tabStopDecorations(document, layouts),
    widthSignature: measuredTabWidthSignature(measured),
    layouts
  };
}

function tabStopDecorations(
  document: ProseMirrorNode,
  layouts: ReadonlyMap<number, NotepadMeasuredTabWidth>
): DecorationSet {
  const decorations: Decoration[] = [];
  document.descendants((node, position) => {
    if (node.type.name !== "paragraph" && node.type.name !== "heading") return true;
    if (!parseTabStops(node.attrs.tabStops).length) return false;
    node.descendants((child, offset) => {
      if (!child.isText || !child.text) return true;
      for (let index = child.text.indexOf("\t"); index >= 0; index = child.text.indexOf("\t", index + 1)) {
        const from = position + 1 + offset + index;
        const layout = layouts.get(from);
        decorations.push(Decoration.inline(from, from + 1, {
          class: "notepad-tab-character",
          "data-notepad-tab-character": "true",
          "data-notepad-tab-position": String(from),
          ...(layout === undefined ? {} : {
            "data-notepad-tab-alignment": layout.alignment,
            "data-notepad-tab-leader": layout.leader,
            "data-notepad-tab-width-mm": String(layout.widthMm),
            style: `width:${String(layout.widthMm)}mm`
          })
        }));
      }
      return false;
    });
    return false;
  });
  return DecorationSet.create(document, decorations);
}

function tabStopPluginView(view: EditorView) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const schedule = () => {
    if (timer !== undefined) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = undefined;
      const measured = measureNotepadTabWidths(view.dom);
      const current = NOTEPAD_TAB_STOP_PLUGIN_KEY.getState(view.state);
      if (!measured.length || measuredTabWidthSignature(measured) === current?.widthSignature) return;
      view.dispatch(view.state.tr
        .setMeta(NOTEPAD_TAB_STOP_PLUGIN_KEY, measured)
        .setMeta("addToHistory", false));
    }, 0);
  };
  schedule();
  const handleResize = () => schedule();
  if (typeof window !== "undefined") window.addEventListener("resize", handleResize);
  return {
    update: schedule,
    destroy: () => {
      if (timer !== undefined) clearTimeout(timer);
      if (typeof window !== "undefined") window.removeEventListener("resize", handleResize);
    }
  };
}

function measureNotepadTabWidths(editorElement: HTMLElement): readonly NotepadMeasuredTabWidth[] {
  const measured: NotepadMeasuredTabWidth[] = [];
  for (const character of Array.from(editorElement.querySelectorAll<HTMLElement>("[data-notepad-tab-character]"))) {
    const position = Number(character.dataset.notepadTabPosition);
    const paragraph = character.closest<HTMLElement>("[data-notepad-tab-stops]");
    if (!Number.isInteger(position) || !paragraph) continue;
    const tabStops = parseTabStops(paragraph.dataset.notepadTabStops);
    if (!tabStops.length) continue;
    const paragraphRect = paragraph.getBoundingClientRect();
    const characterRect = character.getBoundingClientRect();
    const computed = getComputedStyle(paragraph);
    const scale = paragraph.offsetWidth > 0 ? paragraphRect.width / paragraph.offsetWidth : 1;
    const paddingLeftPx = numberValue(computed.paddingLeft) * scale;
    const currentPositionMm = Math.max(
      0,
      (characterRect.left - paragraphRect.left - paddingLeftPx) / (CSS_PIXELS_PER_MM * scale)
    );
    const intervalMm = numberValue(paragraph.dataset.notepadTabIntervalMm) || DEFAULT_TAB_INTERVAL_MM;
    const nextCustomStop = tabStops.find((stop) => stop.positionMm > currentPositionMm + 0.05);
    const followingTextWidthMm = measuredFollowingTextWidthMm(character, paragraph, scale);
    const decimalPrefixWidthMm = measuredDecimalPrefixWidthMm(character, paragraph, scale);
    measured.push({
      alignment: nextCustomStop?.alignment ?? "left",
      leader: nextCustomStop?.leader ?? "none",
      position,
      widthMm: resolveNotepadTabWidthMm(
        currentPositionMm,
        tabStops,
        intervalMm,
        followingTextWidthMm,
        decimalPrefixWidthMm
      )
    });
  }
  return measured;
}

function measuredFollowingTextWidthMm(
  character: HTMLElement,
  paragraph: HTMLElement,
  scale: number
): number {
  const range = followingTextRange(character, paragraph);
  return range ? rangeWidthMm(range, scale) : 0;
}

function measuredDecimalPrefixWidthMm(
  character: HTMLElement,
  paragraph: HTMLElement,
  scale: number
): number {
  const range = followingTextRange(character, paragraph);
  if (!range) return 0;
  const decimal = firstDecimalPosition(character, paragraph);
  if (!decimal) return rangeWidthMm(range, scale);
  range.setEnd(decimal.node, decimal.offset);
  return rangeWidthMm(range, scale);
}

function followingTextRange(character: HTMLElement, paragraph: HTMLElement): Range | null {
  const range = paragraph.ownerDocument.createRange();
  const nextTab = nextTabCharacter(character, paragraph);
  try {
    range.setStartAfter(character);
    if (nextTab) range.setEndBefore(nextTab);
    else range.setEnd(paragraph, paragraph.childNodes.length);
    return range;
  } catch {
    return null;
  }
}

function nextTabCharacter(character: HTMLElement, paragraph: HTMLElement): HTMLElement | null {
  const characters = Array.from(paragraph.querySelectorAll<HTMLElement>("[data-notepad-tab-character]"));
  const currentIndex = characters.indexOf(character);
  return currentIndex >= 0 ? characters[currentIndex + 1] ?? null : null;
}

function firstDecimalPosition(
  character: HTMLElement,
  paragraph: HTMLElement
): { node: Text; offset: number } | null {
  const nextTab = nextTabCharacter(character, paragraph);
  const nodeFilter = paragraph.ownerDocument.defaultView?.NodeFilter;
  if (!nodeFilter) return null;
  const walker = paragraph.ownerDocument.createTreeWalker(paragraph, nodeFilter.SHOW_TEXT);
  let afterCurrentTab = false;
  let dotCandidate: { node: Text; offset: number } | null = null;
  let commaCandidate: { node: Text; offset: number } | null = null;
  while (walker.nextNode()) {
    const node = walker.currentNode as Text;
    if (!afterCurrentTab) {
      if (character.contains(node)) afterCurrentTab = true;
      continue;
    }
    if (nextTab?.contains(node)) break;
    const dotOffset = Math.max(node.data.lastIndexOf("."), node.data.lastIndexOf("．"));
    const commaOffset = Math.max(node.data.lastIndexOf(","), node.data.lastIndexOf("，"));
    if (dotOffset >= 0) dotCandidate = { node, offset: dotOffset };
    if (commaOffset >= 0) commaCandidate = { node, offset: commaOffset };
  }
  return dotCandidate ?? commaCandidate;
}

function rangeWidthMm(range: Range, scale: number): number {
  const widthPx = Array.from(range.getClientRects())
    .filter((rect) => rect.width > 0.1)
    .reduce((total, rect) => total + rect.width, 0);
  return widthPx / (CSS_PIXELS_PER_MM * Math.max(scale, 0.01));
}

function measuredTabWidthSignature(measured: readonly NotepadMeasuredTabWidth[]): string {
  return JSON.stringify([...measured]
    .sort((left, right) => left.position - right.position)
    .map((item) => [item.position, Math.round(item.widthMm * 1000) / 1000, item.alignment, item.leader]));
}

function parseTabStops(value: unknown): readonly NotepadTabStop[] {
  if (Array.isArray(value)) return value as readonly NotepadTabStop[];
  if (typeof value !== "string" || !value) return [];
  try {
    const parsed = JSON.parse(value) as unknown;
    return Array.isArray(parsed) ? parsed as readonly NotepadTabStop[] : [];
  } catch {
    return [];
  }
}

function numberValue(value: string | undefined): number {
  const parsed = Number.parseFloat(value ?? "");
  return Number.isFinite(parsed) ? parsed : 0;
}
