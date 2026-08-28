import { useEffect, useState } from "react";

/**
 * Ephemeral command inputs that are meaningful only for the active document.
 *
 * These drafts intentionally do not own editor state. Resetting them at the
 * document boundary prevents a pending link, replacement, comment, or ruby
 * annotation from being applied to a different document after navigation.
 */
export function useNotepadEditorEditingDraftState(documentId: string) {
  const [linkDialogOpen, setLinkDialogOpen] = useState(false);
  const [linkText, setLinkText] = useState("");
  const [linkUrl, setLinkUrl] = useState("");
  const [linkTitle, setLinkTitle] = useState("");
  const [linkTargetBlank, setLinkTargetBlank] = useState(false);
  const [linkError, setLinkError] = useState<string | null>(null);
  const [commentBody, setCommentBody] = useState("");
  const [commentReplyByThread, setCommentReplyByThread] =
    useState<Record<string, string>>({});
  const [trackedReplacement, setTrackedReplacement] = useState("");
  const [findQuery, setFindQuery] = useState("");
  const [replaceValue, setReplaceValue] = useState("");
  const [findCaseSensitive, setFindCaseSensitive] = useState(false);
  const [findWholeWord, setFindWholeWord] = useState(false);
  const [activeMatchIndex, setActiveMatchIndex] = useState(-1);
  const [rubyAnnotation, setRubyAnnotation] = useState("");
  const [pasteSpecialOpen, setPasteSpecialOpen] = useState(false);
  const [pasteSpecialMode, setPasteSpecialMode] =
    useState<"formatted" | "plain">("formatted");

  useEffect(() => {
    setLinkDialogOpen(false);
    setLinkText("");
    setLinkUrl("");
    setLinkTitle("");
    setLinkTargetBlank(false);
    setLinkError(null);
    setCommentBody("");
    setCommentReplyByThread({});
    setTrackedReplacement("");
    setFindQuery("");
    setReplaceValue("");
    setFindCaseSensitive(false);
    setFindWholeWord(false);
    setActiveMatchIndex(-1);
    setRubyAnnotation("");
    setPasteSpecialOpen(false);
    setPasteSpecialMode("formatted");
  }, [documentId]);

  return {
    linkDialogOpen,
    setLinkDialogOpen,
    linkText,
    setLinkText,
    linkUrl,
    setLinkUrl,
    linkTitle,
    setLinkTitle,
    linkTargetBlank,
    setLinkTargetBlank,
    linkError,
    setLinkError,
    commentBody,
    setCommentBody,
    commentReplyByThread,
    setCommentReplyByThread,
    trackedReplacement,
    setTrackedReplacement,
    findQuery,
    setFindQuery,
    replaceValue,
    setReplaceValue,
    findCaseSensitive,
    setFindCaseSensitive,
    findWholeWord,
    setFindWholeWord,
    activeMatchIndex,
    setActiveMatchIndex,
    rubyAnnotation,
    setRubyAnnotation,
    pasteSpecialOpen,
    setPasteSpecialOpen,
    pasteSpecialMode,
    setPasteSpecialMode
  };
}

export type NotepadEditorEditingDraftState = ReturnType<typeof useNotepadEditorEditingDraftState>;
