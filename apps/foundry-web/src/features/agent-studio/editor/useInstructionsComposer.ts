import { useCallback, useLayoutEffect, useRef, useState } from "react";

type UseInstructionsComposerOptions = {
  instructions: string;
  instructionReferenceLabels: string[];
  normalizeInstructions?: (instructions: string) => string;
  onInstructionsChange: (instructions: string) => void;
};

export function useInstructionsComposer({
  instructions,
  instructionReferenceLabels,
  normalizeInstructions,
  onInstructionsChange
}: UseInstructionsComposerOptions) {
  const [instructionsMenuOpen, setInstructionsMenuOpen] = useState(false);
  const [instructionsSlashIndex, setInstructionsSlashIndex] = useState<number | null>(null);
  const [instructionsMenuPosition, setInstructionsMenuPosition] = useState({ left: 18, top: 92 });
  const instructionsEditorNodeRef = useRef<HTMLDivElement | null>(null);
  const [instructionsEditorElement, setInstructionsEditorElement] = useState<HTMLDivElement | null>(null);
  const instructionsDraftRef = useRef(instructions);
  const instructionsEditorRef = useCallback((node: HTMLDivElement | null) => {
    instructionsEditorNodeRef.current = node;
    setInstructionsEditorElement(node);
  }, []);

  useLayoutEffect(() => {
    const normalizedInstructions = normalizeInstructions ? normalizeInstructions(instructions) : instructions;
    instructionsDraftRef.current = normalizedInstructions;
    const editor = instructionsEditorNodeRef.current;
    if (editor && instructionsTextFromEditor(editor) !== normalizedInstructions) {
      renderInstructionsEditor(editor, normalizedInstructions);
    }
    if (normalizedInstructions !== instructions) {
      onInstructionsChange(normalizedInstructions);
    }
  }, [instructionReferenceLabels, instructions, instructionsEditorElement, normalizeInstructions, onInstructionsChange]);

  function instructionsTextFromEditor(editor: HTMLElement): string {
    function readNode(node: Node): string {
      if (node.nodeType === Node.TEXT_NODE) {
        return (node.textContent ?? "").replace(/\u00a0/g, " ");
      }
      if (node.nodeType !== Node.ELEMENT_NODE) return "";
      const element = node as HTMLElement;
      if (element.classList.contains("agent-studio-editor__instructions-reference-token")) {
        return element.dataset.referenceLabel ?? element.textContent ?? "";
      }
      if (element.tagName === "BR") return "\n";
      const content = Array.from(element.childNodes).map(readNode).join("");
      if (element === editor) return content;
      if (element.tagName === "DIV" || element.tagName === "P") {
        return content.endsWith("\n") ? content : `${content}\n`;
      }
      return content;
    }

    return readNode(editor);
  }

  function updateInstructionsEditorEmptyState(editor: HTMLElement): void {
    editor.dataset.empty = instructionsTextFromEditor(editor).trim() ? "false" : "true";
  }

  function createInstructionReferenceToken(label: string): HTMLSpanElement {
    const token = document.createElement("span");
    token.className = "agent-studio-editor__instructions-reference-token";
    token.contentEditable = "false";
    token.dataset.referenceLabel = label;
    const icon = document.createElement("span");
    icon.className = "agent-studio-editor__instructions-reference-icon";
    const text = document.createElement("span");
    text.className = "agent-studio-editor__instructions-reference-label";
    text.textContent = label;
    token.append(icon, text);
    return token;
  }

  function renderInstructionsEditor(editor: HTMLDivElement, value: string): void {
    const fragment = document.createDocumentFragment();
    let cursor = 0;
    while (cursor < value.length) {
      let nextMatch: { index: number; label: string } | null = null;
      for (const label of instructionReferenceLabels) {
        const index = value.indexOf(label, cursor);
        if (index === -1) continue;
        if (!nextMatch || index < nextMatch.index || (index === nextMatch.index && label.length > nextMatch.label.length)) {
          nextMatch = { index, label };
        }
      }
      if (!nextMatch) {
        fragment.append(document.createTextNode(value.slice(cursor)));
        break;
      }
      if (nextMatch.index > cursor) {
        fragment.append(document.createTextNode(value.slice(cursor, nextMatch.index)));
      }
      fragment.append(createInstructionReferenceToken(nextMatch.label));
      cursor = nextMatch.index + nextMatch.label.length;
    }
    editor.replaceChildren(fragment);
    updateInstructionsEditorEmptyState(editor);
  }

  function selectionInInstructionsEditor(): Selection | null {
    const editor = instructionsEditorNodeRef.current;
    const selection = window.getSelection();
    if (!editor || !selection || !selection.rangeCount) return null;
    const range = selection.getRangeAt(0);
    return editor.contains(range.commonAncestorContainer) ? selection : null;
  }

  function characterBeforeInstructionsCaret(): string | null {
    const selection = selectionInInstructionsEditor();
    if (!selection) return null;
    const range = selection.getRangeAt(0);
    if (!range.collapsed || range.startContainer.nodeType !== Node.TEXT_NODE || range.startOffset <= 0) return null;
    return (range.startContainer.textContent ?? "")[range.startOffset - 1] ?? null;
  }

  function instructionsCaretTextOffset(): number | null {
    const editor = instructionsEditorNodeRef.current;
    const selection = selectionInInstructionsEditor();
    if (!editor || !selection) return null;
    const range = selection.getRangeAt(0);
    const preCaretRange = document.createRange();
    preCaretRange.selectNodeContents(editor);
    try {
      preCaretRange.setEnd(range.startContainer, range.startOffset);
      return preCaretRange.toString().length;
    } catch {
      return null;
    }
  }

  function positionInstructionsMenu(): void {
    const editor = instructionsEditorNodeRef.current;
    const selection = selectionInInstructionsEditor();
    if (!editor || !selection) return;
    const range = selection.getRangeAt(0).cloneRange();
    const rect = range.getClientRects()[0] ?? range.getBoundingClientRect();
    const editorRect = editor.getBoundingClientRect();
    const fallbackTop = 48;
    const rawLeft = rect.width || rect.height ? rect.left - editorRect.left : 32;
    const rawTop = rect.width || rect.height ? rect.bottom - editorRect.top + 4 : fallbackTop;
    const left = Math.min(Math.max(12, rawLeft), Math.max(12, editor.clientWidth - 250));
    const top = Math.min(Math.max(30, rawTop), Math.max(30, editor.clientHeight - 28));
    setInstructionsMenuPosition({ left, top });
  }

  function handleInstructionsInput(options: { protectEmptyRead?: boolean } = {}): string | null {
    const editor = instructionsEditorNodeRef.current;
    if (!editor) return null;
    updateInstructionsEditorEmptyState(editor);
    const editorInstructions = instructionsTextFromEditor(editor);
    const nextInstructions = options.protectEmptyRead && !editorInstructions.trim() && instructionsDraftRef.current.trim()
      ? instructionsDraftRef.current
      : editorInstructions;
    instructionsDraftRef.current = nextInstructions;
    const caretOffset = instructionsCaretTextOffset();
    const previousCharacter = characterBeforeInstructionsCaret();
    onInstructionsChange(nextInstructions);
    if (caretOffset !== null && previousCharacter === "/") {
      setInstructionsSlashIndex(caretOffset - 1);
      positionInstructionsMenu();
      setInstructionsMenuOpen(true);
      return nextInstructions;
    }
    if (instructionsMenuOpen) closeInstructionsMenu();
    return nextInstructions;
  }

  function insertInstructionReference(label: string): void {
    const editor = instructionsEditorNodeRef.current;
    if (!editor) return;
    const currentInstructions = instructionsTextFromEditor(editor);
    const replaceStart = instructionsSlashIndex ?? currentInstructions.length;
    const nextInstructions = `${currentInstructions.slice(0, replaceStart)}${label}${currentInstructions.slice(replaceStart + 1)}`;
    renderInstructionsEditor(editor, nextInstructions);
    instructionsDraftRef.current = nextInstructions;
    const range = document.createRange();
    range.selectNodeContents(editor);
    range.collapse(false);
    const selection = window.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);
    updateInstructionsEditorEmptyState(editor);
    onInstructionsChange(nextInstructions);
    closeInstructionsMenu();
    window.setTimeout(() => {
      editor.focus();
    }, 0);
  }

  function closeInstructionsMenu(): void {
    setInstructionsMenuOpen(false);
    setInstructionsSlashIndex(null);
  }

  return {
    instructionsEditorRef,
    instructionsMenuOpen,
    instructionsMenuPosition,
    handleInstructionsInput,
    insertInstructionReference,
    closeInstructionsMenu
  };
}
