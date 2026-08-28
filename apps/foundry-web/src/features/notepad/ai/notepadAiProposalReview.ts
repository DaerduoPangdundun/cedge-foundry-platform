import type { NotepadAiOperation, NotepadAiProposal } from "#shared/notepad-ai";
import type { NotepadEditorContextSnapshot } from "../editor/notepadEditorContracts";

export interface NotepadAiProposalReviewItem {
  operationId: string;
  type: NotepadAiOperation["type"];
  mode: "replace" | "insert" | "unsupported";
  before: string | null;
  after: string | null;
  rationale?: string;
  truncated: boolean;
}

const REVIEW_TEXT_LIMIT = 2_000;

export function notepadAiProposalReviewItems(
  proposal: NotepadAiProposal,
  context: NotepadEditorContextSnapshot | null
): NotepadAiProposalReviewItem[] {
  const targetNodes = new Map((context?.targetNodes ?? []).map((node) => [node.nodeId, node]));
  return proposal.operations.map((operation) => {
    if (operation.type === "replaceText") {
      const target = targetNodes.get(operation.targetNodeId);
      const exactRange = target && !target.truncated
        && operation.fromOffset >= 0
        && operation.toOffset >= operation.fromOffset
        && operation.toOffset <= target.text.length;
      const before = exactRange
        ? target.text.slice(operation.fromOffset, operation.toOffset)
        : null;
      const mode = operation.fromOffset === operation.toOffset ? "insert" : "replace";
      return reviewItem(operation, mode, before, operation.text);
    }
    if (operation.type === "insertBlocks") {
      return reviewItem(operation, "insert", "", operation.blocks.map(documentNodeText).filter(Boolean).join("\n"));
    }
    return reviewItem(operation, "unsupported", null, null);
  });
}

function reviewItem(
  operation: NotepadAiOperation,
  mode: NotepadAiProposalReviewItem["mode"],
  before: string | null,
  after: string | null
): NotepadAiProposalReviewItem {
  const beforeText = boundedReviewText(before);
  const afterText = boundedReviewText(after);
  return {
    operationId: operation.operationId,
    type: operation.type,
    mode,
    before: beforeText.text,
    after: afterText.text,
    ...(operation.rationale ? { rationale: operation.rationale } : {}),
    truncated: beforeText.truncated || afterText.truncated
  };
}

function boundedReviewText(value: string | null): { text: string | null; truncated: boolean } {
  if (value === null) return { text: null, truncated: false };
  return {
    text: value.slice(0, REVIEW_TEXT_LIMIT),
    truncated: value.length > REVIEW_TEXT_LIMIT
  };
}

function documentNodeText(node: { type: string; text?: string; content?: readonly unknown[] }): string {
  if (node.type === "text") return node.text ?? "";
  const text = (node.content ?? [])
    .map((child) => documentNodeText(child as { type: string; text?: string; content?: readonly unknown[] }))
    .join("");
  return ["paragraph", "heading", "listItem", "tableRow"].includes(node.type) ? `${text}\n`.trimEnd() : text;
}
