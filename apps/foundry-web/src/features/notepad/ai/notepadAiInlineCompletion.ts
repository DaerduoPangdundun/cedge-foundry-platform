import type {
  NotepadAiProposal,
  NotepadAiProposalApplicationCheck,
  NotepadAiReplaceTextOperation
} from "#shared/notepad-ai";
import type { NotepadEditorContextSnapshot } from "../editor/notepadEditorContracts";

export interface NotepadAiInlineCompletionTarget {
  nodeId: string;
  textOffset: number;
}

export interface NotepadAiInlineCompletionCandidate {
  operationId: string;
  text: string;
}

export function notepadAiInlineCompletionTarget(
  context: NotepadEditorContextSnapshot | null
): NotepadAiInlineCompletionTarget | null {
  const textOffset = context?.cursor.textOffset;
  const nodeId = context?.cursor.nodeId;
  if (!context
    || context.selection.from !== context.selection.to
    || context.selection.selectedText.length
    || context.cursor.isComposing
    || !context.cursor.atTextblockEnd
    || !nodeId
    || context.cursor.nodeType !== "paragraph"
    || textOffset == null
    || textOffset < 0) return null;
  const target = context.targetNodes.find((node) => node.nodeId === nodeId
    && !node.truncated
    && node.text.length === textOffset);
  const continuesAuthoredText = Boolean(target
    && textOffset >= 2
    && target.text.trim().length >= 2);
  const startsNewParagraph = Boolean(target
    && textOffset === 0
    && target.text.length === 0
    && context.nearbyText.trim().length >= 2);
  if (!continuesAuthoredText && !startsNewParagraph) return null;
  return target ? { nodeId: target.nodeId, textOffset } : null;
}

export function notepadAiInlineCompletionSignature(
  documentId: string | undefined,
  context: NotepadEditorContextSnapshot | null
): string | null {
  const target = notepadAiInlineCompletionTarget(context);
  if (!documentId || !context || !target) return null;
  const targetText = context.targetNodes.find((node) => node.nodeId === target.nodeId)?.text ?? "";
  return JSON.stringify([
    documentId,
    context.revision.editorSchemaVersion,
    context.revision.collaborationProtocolVersion,
    context.revision.yjsStateVector,
    context.selection.yjsField,
    context.selection.from,
    target.nodeId,
    target.textOffset,
    targetText
  ]);
}

export function notepadAiInlineCompletionCandidate(
  proposal: NotepadAiProposal,
  context: NotepadEditorContextSnapshot,
  check: NotepadAiProposalApplicationCheck
): NotepadAiInlineCompletionCandidate | null {
  const target = notepadAiInlineCompletionTarget(context);
  if (!target
    || proposal.operations.length !== 1
    || check.status !== "applicable"
    || check.applicableOperationIds.length !== 1
    || check.rejectedOperationIds.length) return null;
  const applicableIds = new Set(check.applicableOperationIds);
  const [operation] = proposal.operations;
  if (!operation
    || operation.type !== "replaceText"
    || !applicableIds.has(operation.operationId)
    || operation.targetNodeId !== target.nodeId
    || operation.fromOffset !== target.textOffset
    || operation.toOffset !== target.textOffset
    || !operation.text.trim()
    || operation.text.length > 1_000
    || (target.textOffset === 0 && /^\s/u.test(operation.text))
    || /[\r\n\u2028\u2029]/u.test(operation.text)) return null;
  return { operationId: operation.operationId, text: operation.text };
}
