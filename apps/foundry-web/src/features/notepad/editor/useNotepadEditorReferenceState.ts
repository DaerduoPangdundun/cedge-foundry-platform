import { useEffect, useState } from "react";
import type {
  NotepadCaptionKind,
  NotepadCitationStyle,
  NotepadCrossReferenceDisplayMode,
  NotepadNoteKind
} from "#shared/notepad";

/**
 * Drafts for reference operations belong to one document only.
 *
 * Keeping them outside the editor lifecycle avoids rebuilding ProseMirror,
 * while the document key prevents a citation, caption, or bookmark draft from
 * being accidentally applied after navigating to another document.
 */
export function useNotepadEditorReferenceState(documentId: string) {
  const [bookmarkName, setBookmarkName] = useState("");
  const [referenceTargetId, setReferenceTargetId] = useState("");
  const [referenceDisplayMode, setReferenceDisplayMode] =
    useState<NotepadCrossReferenceDisplayMode>("titleAndPage");
  const [noteKind, setNoteKind] = useState<NotepadNoteKind>("footnote");
  const [noteText, setNoteText] = useState("");
  const [captionKind, setCaptionKind] = useState<NotepadCaptionKind>("figure");
  const [captionText, setCaptionText] = useState("");
  const [citationTitle, setCitationTitle] = useState("");
  const [citationAuthors, setCitationAuthors] = useState("");
  const [citationYear, setCitationYear] = useState("");
  const [citationStyle, setCitationStyle] = useState<NotepadCitationStyle>("authorYear");
  const [citationSourceId, setCitationSourceId] = useState("");
  const [citationLocator, setCitationLocator] = useState("");

  useEffect(() => {
    setBookmarkName("");
    setReferenceTargetId("");
    setReferenceDisplayMode("titleAndPage");
    setNoteKind("footnote");
    setNoteText("");
    setCaptionKind("figure");
    setCaptionText("");
    setCitationTitle("");
    setCitationAuthors("");
    setCitationYear("");
    setCitationStyle("authorYear");
    setCitationSourceId("");
    setCitationLocator("");
  }, [documentId]);

  return {
    bookmarkName,
    setBookmarkName,
    referenceTargetId,
    setReferenceTargetId,
    referenceDisplayMode,
    setReferenceDisplayMode,
    noteKind,
    setNoteKind,
    noteText,
    setNoteText,
    captionKind,
    setCaptionKind,
    captionText,
    setCaptionText,
    citationTitle,
    setCitationTitle,
    citationAuthors,
    setCitationAuthors,
    citationYear,
    setCitationYear,
    citationStyle,
    setCitationStyle,
    citationSourceId,
    setCitationSourceId,
    citationLocator,
    setCitationLocator
  };
}

export type NotepadEditorReferenceState = ReturnType<typeof useNotepadEditorReferenceState>;
