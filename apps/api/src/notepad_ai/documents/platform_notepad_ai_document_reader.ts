import {
  parseNotepadDocumentContentEnvelope,
  type NotepadDocumentNode
} from "#shared/notepad";
import type { NotepadAiNodeContext, NotepadAiOutlineItem } from "#shared/notepad-ai";
import {
  cachedPlatformNotepadAiWritingContext,
  type PlatformNotepadAiWritingBlock,
  type PlatformNotepadAiWritingContext
} from "./platform_notepad_ai_writing_context_cache.js";

export interface PlatformNotepadAiDocumentReadResult {
  outline: NotepadAiOutlineItem[];
  nodes: NotepadAiNodeContext[];
  missingNodeIds: string[];
  nearbyText: string;
  writingContext?: PlatformNotepadAiWritingContext;
}

export interface PlatformNotepadAiDocumentReaderPort {
  read(input: { nodeIds: string[] }): Promise<PlatformNotepadAiDocumentReadResult>;
}

export function createPlatformNotepadAiDocumentReader(
  contentValue: unknown,
  options?: { cacheScope: string; resourceId: string; title: string; revision: string }
): PlatformNotepadAiDocumentReaderPort {
  const content = parseNotepadDocumentContentEnvelope(contentValue);
  if (!content) throw new Error("Notepad AI document reader requires the current Notepad document contract");
  const index = indexDocument(content.document);
  return {
    async read(input) {
      const requested = [...new Set(input.nodeIds.map((nodeId) => nodeId.trim()).filter(Boolean))].slice(0, 100);
      const nodes = requested.flatMap((nodeId) => {
        const node = index.nodes.get(nodeId);
        return node ? [{ nodeId, text: boundedText(node.text, 100_000), truncated: node.text.length > 100_000 }] : [];
      });
      const writingContext = options ? cachedPlatformNotepadAiWritingContext({
        cacheScope: options.cacheScope,
        resourceId: options.resourceId,
        title: options.title,
        revision: options.revision,
        blocks: index.blocks,
        targetNodeIds: requested
      }) : undefined;
      return {
        outline: index.outline.slice(0, 500),
        nodes,
        missingNodeIds: requested.filter((nodeId) => !index.nodes.has(nodeId)),
        nearbyText: nearbyContext(index.blocks, requested),
        ...(writingContext ? { writingContext } : {})
      };
    }
  };
}

function indexDocument(root: NotepadDocumentNode): {
  nodes: Map<string, { text: string }>;
  outline: NotepadAiOutlineItem[];
  blocks: PlatformNotepadAiWritingBlock[];
} {
  const nodes = new Map<string, { text: string }>();
  const outline: NotepadAiOutlineItem[] = [];
  const blocks: PlatformNotepadAiWritingBlock[] = [];
  const visit = (node: NotepadDocumentNode): string => {
    const text = node.type === "text" ? node.text ?? "" : (node.content ?? []).map(visit).join("");
    const nodeId = typeof node.attrs?.nodeId === "string" ? node.attrs.nodeId : undefined;
    if (nodeId && !nodes.has(nodeId)) nodes.set(nodeId, { text });
    if ((node.type === "paragraph" || node.type === "heading") && nodeId && text.trim()) {
      blocks.push({
        nodeId,
        type: node.type,
        ...(node.type === "heading" && [1, 2, 3].includes(Number(node.attrs?.level))
          ? { level: Number(node.attrs?.level) as 1 | 2 | 3 }
          : {}),
        text: text.trim()
      });
    }
    if (node.type === "heading" && nodeId && text.trim() && [1, 2, 3].includes(Number(node.attrs?.level))) {
      outline.push({ nodeId, level: Number(node.attrs?.level) as 1 | 2 | 3, title: boundedText(text.trim(), 2_000) });
    }
    return text;
  };
  visit(root);
  return { nodes, outline, blocks };
}

function nearbyContext(blocks: PlatformNotepadAiWritingBlock[], requestedNodeIds: string[]): string {
  const indexes = new Set<number>();
  if (requestedNodeIds.length) {
    for (const nodeId of requestedNodeIds) {
      const index = blocks.findIndex((block) => block.nodeId === nodeId);
      if (index < 0) continue;
      for (let candidate = Math.max(0, index - 1); candidate <= Math.min(blocks.length - 1, index + 1); candidate += 1) {
        indexes.add(candidate);
      }
    }
  } else {
    for (let index = 0; index < Math.min(12, blocks.length); index += 1) indexes.add(index);
  }
  const joined = [...indexes].sort((left, right) => left - right)
    .map((index) => `[${blocks[index]!.nodeId}] ${blocks[index]!.text}`)
    .join("\n");
  return joined.length <= 40_000 ? joined : `${joined.slice(0, 39_999)}…`;
}

function boundedText(value: string, limit: number): string {
  return value.length <= limit ? value : value.slice(0, limit);
}
