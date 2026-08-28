export const NOTEPAD_AI_CONTINUATION_CONTEXT_CHARACTER_LIMIT = 1_200;

export interface PlatformNotepadAiWritingBlock {
  nodeId: string;
  type: "heading" | "paragraph";
  level?: 1 | 2 | 3;
  text: string;
}

export interface PlatformNotepadAiWritingContext {
  title: string;
  documentSummary: string;
  sectionSummary: string;
  nearbyText: string;
  revision: string;
  cacheStatus: "hit" | "updated" | "refreshed";
}

interface WritingContextCacheEntry {
  title: string;
  revision: string;
  documentSource: string;
  documentSummary: string;
  sectionSummaries: Map<string, { source: string; summary: string }>;
}

const MAX_CACHED_DOCUMENTS = 128;
export const MAX_CACHED_NOTEPAD_AI_SECTIONS_PER_DOCUMENT = 64;
const writingContextCache = new Map<string, WritingContextCacheEntry>();
const sentenceSegmenter = new Intl.Segmenter(undefined, { granularity: "sentence" });

export function cachedPlatformNotepadAiWritingContext(input: {
  cacheScope: string;
  resourceId: string;
  title: string;
  revision: string;
  blocks: PlatformNotepadAiWritingBlock[];
  targetNodeIds: string[];
}): PlatformNotepadAiWritingContext {
  const title = compactText(input.title) || "Untitled document";
  const documentSource = documentSummarySource(input.blocks);
  const cacheKey = `${input.cacheScope}\u0000${input.resourceId}`;
  const previous = writingContextCache.get(cacheKey);
  const documentSummary = previous?.documentSource === documentSource && previous.title === title
    ? previous.documentSummary
    : summarizeDocument(title, input.blocks);
  const section = currentSection(input.blocks, input.targetNodeIds);
  const previousSection = previous?.sectionSummaries.get(section.key);
  const sectionSummary = previousSection?.source === section.source
    ? previousSection.summary
    : summarizeSection(section.heading, section.blocks, section.targetIndex);
  const cacheStatus = !previous
    ? "refreshed"
    : previous.documentSource === documentSource
      && previousSection?.source === section.source
      && previous.title === title
      ? "hit"
      : "updated";
  const sectionSummaries = previous?.sectionSummaries ?? new Map<string, { source: string; summary: string }>();
  sectionSummaries.delete(section.key);
  sectionSummaries.set(section.key, { source: section.source, summary: sectionSummary });
  while (sectionSummaries.size > MAX_CACHED_NOTEPAD_AI_SECTIONS_PER_DOCUMENT) {
    const oldestSectionKey = sectionSummaries.keys().next().value;
    if (oldestSectionKey === undefined) break;
    sectionSummaries.delete(oldestSectionKey);
  }
  writingContextCache.delete(cacheKey);
  writingContextCache.set(cacheKey, {
    title,
    revision: input.revision,
    documentSource,
    documentSummary,
    sectionSummaries
  });
  evictOldWritingContexts();
  const boundedTitle = boundedText(title, 120);
  const boundedDocumentSummary = boundedText(documentSummary, 280);
  const boundedSectionSummary = boundedText(sectionSummary, 220);
  const nearbyLimit = NOTEPAD_AI_CONTINUATION_CONTEXT_CHARACTER_LIMIT
    - boundedTitle.length
    - boundedDocumentSummary.length
    - boundedSectionSummary.length;
  return {
    title: boundedTitle,
    documentSummary: boundedDocumentSummary,
    sectionSummary: boundedSectionSummary,
    nearbyText: boundedText(nearbyWritingText(input.blocks, input.targetNodeIds), nearbyLimit),
    revision: input.revision,
    cacheStatus
  };
}

export function clearPlatformNotepadAiWritingContextCache(): void {
  writingContextCache.clear();
}

function documentSummarySource(blocks: PlatformNotepadAiWritingBlock[]): string {
  const headings = blocks.filter((block) => block.type === "heading").map((block) => block.text);
  const paragraphs = blocks.filter((block) => block.type === "paragraph");
  return [...headings, ...representativeBlocks(paragraphs, 6).map((block) => firstSentence(block.text, 120))].join("\n");
}

function summarizeDocument(title: string, blocks: PlatformNotepadAiWritingBlock[]): string {
  const headings = blocks.filter((block) => block.type === "heading").slice(0, 12).map((block) => compactText(block.text));
  const paragraphs = representativeBlocks(blocks.filter((block) => block.type === "paragraph"), 6)
    .map((block) => firstSentence(block.text, 120))
    .filter(Boolean);
  return compactText([
    `文档主题：${title}`,
    headings.length ? `章节：${headings.join("；")}` : "",
    paragraphs.length ? `全文要点：${paragraphs.join("；")}` : ""
  ].filter(Boolean).join("。"));
}

function currentSection(
  blocks: PlatformNotepadAiWritingBlock[],
  targetNodeIds: string[]
): {
  key: string;
  heading: string;
  blocks: PlatformNotepadAiWritingBlock[];
  targetIndex: number;
  source: string;
} {
  const targetIndex = Math.max(0, targetNodeIds.flatMap((nodeId) => {
    const index = blocks.findIndex((block) => block.nodeId === nodeId);
    return index >= 0 ? [index] : [];
  })[0] ?? 0);
  let headingIndex = -1;
  for (let index = targetIndex; index >= 0; index -= 1) {
    if (blocks[index]?.type === "heading") {
      headingIndex = index;
      break;
    }
  }
  const heading = headingIndex >= 0 ? blocks[headingIndex]! : undefined;
  const headingLevel = heading?.level ?? 1;
  let end = blocks.length;
  for (let index = Math.max(headingIndex + 1, 0); index < blocks.length; index += 1) {
    const candidate = blocks[index]!;
    if (candidate.type === "heading" && (candidate.level ?? 1) <= headingLevel) {
      end = index;
      break;
    }
  }
  const start = Math.max(headingIndex, 0);
  const sectionBlocks = blocks.slice(start, end);
  const relativeTargetIndex = Math.max(0, targetIndex - start);
  const sourceBlocks = representativeSectionBlocks(sectionBlocks, relativeTargetIndex);
  return {
    key: heading?.nodeId ?? "document-start",
    heading: compactText(heading?.text ?? ""),
    blocks: sectionBlocks,
    targetIndex: relativeTargetIndex,
    source: sourceBlocks.map((block) => `${block.nodeId}:${firstSentence(block.text, 160)}`).join("\n")
  };
}

function summarizeSection(
  heading: string,
  blocks: PlatformNotepadAiWritingBlock[],
  targetIndex: number
): string {
  const points = representativeSectionBlocks(blocks, targetIndex)
    .filter((block) => block.type === "paragraph")
    .map((block) => firstSentence(block.text, 120))
    .filter(Boolean);
  return compactText([
    heading ? `当前章节：${heading}` : "当前章节：文档开篇",
    points.length ? `本节要点：${points.join("；")}` : ""
  ].filter(Boolean).join("。"));
}

function representativeSectionBlocks(
  blocks: PlatformNotepadAiWritingBlock[],
  targetIndex: number
): PlatformNotepadAiWritingBlock[] {
  const indexes = new Set<number>();
  for (let index = 0; index < Math.min(3, blocks.length); index += 1) indexes.add(index);
  for (let index = Math.max(0, targetIndex - 1); index <= Math.min(blocks.length - 1, targetIndex + 1); index += 1) {
    indexes.add(index);
  }
  if (blocks.length) indexes.add(blocks.length - 1);
  return [...indexes].sort((left, right) => left - right).map((index) => blocks[index]!);
}

function representativeBlocks(
  blocks: PlatformNotepadAiWritingBlock[],
  limit: number
): PlatformNotepadAiWritingBlock[] {
  if (blocks.length <= limit) return blocks;
  const indexes = new Set<number>([0, blocks.length - 1]);
  for (let slot = 1; slot < limit - 1; slot += 1) {
    indexes.add(Math.round((slot * (blocks.length - 1)) / (limit - 1)));
  }
  return [...indexes].sort((left, right) => left - right).map((index) => blocks[index]!);
}

function nearbyWritingText(blocks: PlatformNotepadAiWritingBlock[], targetNodeIds: string[]): string {
  const targetIndex = targetNodeIds.flatMap((nodeId) => {
    const index = blocks.findIndex((block) => block.nodeId === nodeId);
    return index >= 0 ? [index] : [];
  })[0] ?? 0;
  return blocks.slice(Math.max(0, targetIndex - 2), Math.min(blocks.length, targetIndex + 2))
    .map((block) => compactText(block.text))
    .filter(Boolean)
    .join("\n");
}

function firstSentence(value: string, limit: number): string {
  const compact = compactText(value);
  const sentence = sentenceSegmenter.segment(compact)[Symbol.iterator]().next().value?.segment ?? compact;
  return boundedText(sentence, limit);
}

function compactText(value: string): string {
  return value.replace(/\s+/gu, " ").trim();
}

function boundedText(value: string, limit: number): string {
  if (value.length <= limit) return value;
  if (limit <= 1) return value.slice(0, limit);
  const candidate = value.slice(0, limit - 1);
  const boundary = Math.max(candidate.lastIndexOf("。"), candidate.lastIndexOf("！"), candidate.lastIndexOf("？"), candidate.lastIndexOf(";"), candidate.lastIndexOf(" "));
  return `${candidate.slice(0, boundary >= Math.floor(limit * 0.6) ? boundary + 1 : candidate.length).trimEnd()}…`;
}

function evictOldWritingContexts(): void {
  while (writingContextCache.size > MAX_CACHED_DOCUMENTS) {
    const oldest = writingContextCache.keys().next().value as string | undefined;
    if (!oldest) return;
    writingContextCache.delete(oldest);
  }
}
