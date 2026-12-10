import {isNotepadAiRequest, type NotepadAiRequest} from "#shared/notepad-ai";
import {notepadDocumentError} from "../../notepad/documents/platform_notepad_document_authority.js";

/** UI selectors are business inputs; actual node text always comes from saved source. */
export type NotepadNativeRequestOptions = Pick<NotepadAiRequest,
  "requestId" | "revision" | "allowedOperations" | "maxProposalOperations" | "allowPlatformTools"
  | "cursorInsertion" | "selectionReplacements" | "previousSuggestionTexts"> & {
  selection: Pick<NotepadAiRequest["selection"], "yjsField" | "sectionId" | "from" | "to">;
};

export function rebuildNotepadNativeSelectors(request: NotepadAiRequest, options?: NotepadNativeRequestOptions): NotepadAiRequest {
  if (!options) return request;
  const nodes = new Map((request.targetNodes ?? []).map(node => [node.nodeId, node]));
  const nodeText = (nodeId: string, offset: number) => {
    const node = nodes.get(nodeId);
    // JavaScript offsets intentionally use the editor's UTF-16 code-unit contract.
    if (!request.selection.nodeIds.includes(nodeId) || !node || node.truncated
      || !Number.isSafeInteger(offset) || offset < 0 || offset > node.text.length) {
      throw notepadDocumentError("Selected saved-document range is unavailable.", 409);
    }
    return node.text;
  };
  let selectedText = request.selection.selectedText;
  if (options.selectionReplacements) {
    selectedText = options.selectionReplacements.map(target => {
      const text = nodeText(target.nodeId, target.fromOffset);
      nodeText(target.nodeId, target.toOffset);
      if (target.toOffset <= target.fromOffset) throw notepadDocumentError("Invalid selected saved-document range.", 422);
      return text.slice(target.fromOffset, target.toOffset);
    }).join("\n");
  }
  if (options.cursorInsertion) {
    nodeText(options.cursorInsertion.nodeId, options.cursorInsertion.textOffset);
    if (!options.selectionReplacements) selectedText = "";
  }
  const rebuilt: NotepadAiRequest = {...request,
    selection: {...request.selection, selectedText, truncated: options.selectionReplacements || options.cursorInsertion ? false : request.selection.truncated},
    ...(options.cursorInsertion ? {cursorInsertion: structuredClone(options.cursorInsertion)} : {}),
    ...(options.selectionReplacements ? {selectionReplacements: structuredClone(options.selectionReplacements)} : {}),
    ...(options.previousSuggestionTexts ? {previousSuggestionTexts: [...options.previousSuggestionTexts]} : {})};
  if (!isNotepadAiRequest(rebuilt)) throw notepadDocumentError("Rebuilt Notepad request does not satisfy its native business contract.", 422);
  return rebuilt;
}

export function notepadNativeSelectorIdentity(request: Pick<NotepadAiRequest, "cursorInsertion" | "selectionReplacements" | "previousSuggestionTexts">) {
  return {cursorInsertion: request.cursorInsertion ?? null, selectionReplacements: request.selectionReplacements ?? null,
    previousSuggestionTexts: request.previousSuggestionTexts ?? null};
}
