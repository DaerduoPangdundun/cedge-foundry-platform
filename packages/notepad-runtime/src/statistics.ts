import type { Node as ProseMirrorNode } from "@tiptap/pm/model";

export interface NotepadTextStatistics {
  charactersWithSpaces: number;
  charactersWithoutSpaces: number;
  cjkCharacters: number;
  latinWords: number;
  numericTokens: number;
  words: number;
  paragraphs: number;
  lines: number;
  readingTimeMinutes: number;
}

export interface NotepadTextStatisticsRange {
  from: number;
  to: number;
}

const EMPTY_STATISTICS: NotepadTextStatistics = Object.freeze({
  charactersWithSpaces: 0,
  charactersWithoutSpaces: 0,
  cjkCharacters: 0,
  latinWords: 0,
  numericTokens: 0,
  words: 0,
  paragraphs: 0,
  lines: 0,
  readingTimeMinutes: 0
});

const CJK_CHARACTER = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/gu;
const LATIN_WORD = /\p{Script=Latin}[\p{Script=Latin}\p{Mark}]*(?:['’-][\p{Script=Latin}\p{Mark}]+)*/gu;
const NUMERIC_TOKEN = /\p{Number}+(?:[.,:/-]\p{Number}+)*/gu;
const WHITESPACE = /\s/gu;

/**
 * Builds a deterministic read model from the authoritative ProseMirror tree.
 * It never stores text, selection or pagination state and deliberately excludes
 * tracked deletions from the visible statistics projection.
 */
export function notepadTextStatistics(
  document: ProseMirrorNode,
  range?: NotepadTextStatisticsRange
): NotepadTextStatistics {
  const bounded = boundedRange(document, range);
  if (range && bounded.from === bounded.to) return EMPTY_STATISTICS;

  const textBlocks: string[] = [];
  let paragraphs = 0;
  let lines = 0;

  document.descendants((node, position) => {
    if (!node.isTextblock) return true;
    const contentFrom = position + 1;
    const contentTo = contentFrom + node.content.size;
    const from = Math.max(contentFrom, bounded.from);
    const to = Math.min(contentTo, bounded.to);
    const selected = from < to || (!range && node.content.size === 0);
    if (!selected) return false;

    paragraphs += 1;
    const projection = visibleTextBetween(node, from - contentFrom, to - contentFrom);
    textBlocks.push(projection.text);
    lines += 1 + projection.hardBreaks;
    return false;
  });

  const text = textBlocks.join("\n");
  const charactersWithSpaces = Array.from(text.replace(/\n/gu, "")).length;
  const charactersWithoutSpaces = Array.from(text.replace(WHITESPACE, "")).length;
  const cjkCharacters = countMatches(text, CJK_CHARACTER);
  const latinWords = countMatches(text, LATIN_WORD);
  const numericTokens = countMatches(text, NUMERIC_TOKEN);
  const words = cjkCharacters + latinWords + numericTokens;
  const readingTimeMinutes = words === 0
    ? 0
    : Math.max(1, Math.ceil((cjkCharacters / 300) + ((latinWords + numericTokens) / 200)));

  return {
    charactersWithSpaces,
    charactersWithoutSpaces,
    cjkCharacters,
    latinWords,
    numericTokens,
    words,
    paragraphs,
    lines,
    readingTimeMinutes
  };
}

function boundedRange(
  document: ProseMirrorNode,
  range?: NotepadTextStatisticsRange
): NotepadTextStatisticsRange {
  if (!range) return { from: 0, to: document.content.size };
  const from = Math.max(0, Math.min(document.content.size, Math.trunc(range.from)));
  const to = Math.max(0, Math.min(document.content.size, Math.trunc(range.to)));
  return from <= to ? { from, to } : { from: to, to: from };
}

function visibleTextBetween(
  document: ProseMirrorNode,
  from: number,
  to: number
): { text: string; hardBreaks: number } {
  let text = "";
  let hardBreaks = 0;
  document.nodesBetween(from, to, (node, position) => {
    if (node.isText) {
      if (node.marks.some((mark) => mark.type.name === "trackedDeletion")) return false;
      const start = Math.max(0, from - position);
      const end = Math.min(node.nodeSize, to - position);
      if (start < end) text += (node.text ?? "").slice(start, end);
      return false;
    }
    if (node.type.name === "hardBreak") {
      hardBreaks += 1;
      text += "\n";
      return false;
    }
    return !node.isTextblock;
  });
  return { text, hardBreaks };
}

function countMatches(value: string, expression: RegExp): number {
  expression.lastIndex = 0;
  return Array.from(value.matchAll(expression)).length;
}
