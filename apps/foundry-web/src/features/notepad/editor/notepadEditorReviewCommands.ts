import type { Dispatch, SetStateAction } from "react";
import type {
  NotepadCommentThread,
  NotepadTrackedChangeKind,
  NotepadTrackedChangeRecord
} from "#shared/notepad";
import {
  type Editor,
  notepadAddCommentTransaction,
  notepadCommentDiagnostics,
  notepadDecideTrackedChangeTransaction,
  notepadReplyCommentTransaction,
  notepadResolveCommentTransaction,
  notepadTrackReplacementTransaction,
  notepadTrackedChangeDiagnostics
} from "#notepad-runtime/editor";
import type { NotepadCollaborationUser } from "../runtime/useNotepadYjsSession";
import { createCommentId } from "./NotepadEditorSupport";

export interface NotepadEditorReviewCommandContext {
  editor: Editor | null;
  collaborationUser: NotepadCollaborationUser;
  commentBody: string;
  setCommentBody: Dispatch<SetStateAction<string>>;
  commentReplyByThread: Record<string, string>;
  setCommentReplyByThread: Dispatch<SetStateAction<Record<string, string>>>;
  commentThreads: NotepadCommentThread[];
  commentDiagnostics: ReturnType<typeof notepadCommentDiagnostics>;
  trackedReplacement: string;
  setTrackedReplacement: Dispatch<SetStateAction<string>>;
  trackedChanges: NotepadTrackedChangeRecord[];
  trackedChangeDiagnostics: ReturnType<typeof notepadTrackedChangeDiagnostics>;
  pendingTrackedChanges: NotepadTrackedChangeRecord[];
  setReviewOpen: Dispatch<SetStateAction<boolean>>;
}

export function createNotepadEditorReviewCommands(context: NotepadEditorReviewCommandContext) {
  const {
    editor,
    collaborationUser,
    commentBody,
    setCommentBody,
    commentReplyByThread,
    setCommentReplyByThread,
    commentThreads,
    commentDiagnostics,
    trackedReplacement,
    setTrackedReplacement,
    trackedChanges,
    trackedChangeDiagnostics,
    pendingTrackedChanges,
    setReviewOpen
  } = context;

  function addComment(): void {
    if (!editor?.isEditable || editor.state.selection.empty) return;
    const body = commentBody.trim();
    if (!body) return;
    const thread: NotepadCommentThread = {
      threadId: createCommentId("comment", commentThreads.map((item) => item.threadId)),
      authorId: collaborationUser.id,
      authorName: collaborationUser.name,
      body,
      createdAt: new Date().toISOString(),
      status: "open",
      resolvedAt: null,
      replies: []
    };
    const transaction = notepadAddCommentTransaction(editor.state, thread);
    if (!transaction) return;
    editor.view.dispatch(transaction);
    setCommentBody("");
    setReviewOpen(true);
  }

  function replyToComment(threadId: string): void {
    if (!editor?.isEditable) return;
    const body = commentReplyByThread[threadId]?.trim();
    if (!body) return;
    const replyIds = commentThreads.flatMap((thread) => thread.replies.map((reply) => reply.replyId));
    const transaction = notepadReplyCommentTransaction(editor.state, threadId, {
      replyId: createCommentId("reply", replyIds),
      authorId: collaborationUser.id,
      authorName: collaborationUser.name,
      body,
      createdAt: new Date().toISOString()
    });
    if (!transaction) return;
    editor.view.dispatch(transaction);
    setCommentReplyByThread((current) => ({ ...current, [threadId]: "" }));
  }

  function toggleCommentResolved(thread: NotepadCommentThread): void {
    if (!editor?.isEditable) return;
    const transaction = notepadResolveCommentTransaction(
      editor.state,
      thread.threadId,
      thread.status !== "resolved",
      new Date().toISOString()
    );
    if (transaction) editor.view.dispatch(transaction);
  }

  function selectCommentAnchor(threadId: string): void {
    if (!editor) return;
    const diagnostic = commentDiagnostics.find(
      (item) => item.threadId === threadId && item.status === "anchored"
    );
    if (diagnostic && diagnostic.from !== null && diagnostic.to !== null) {
      editor.chain().focus().setTextSelection({
        from: diagnostic.from,
        to: diagnostic.to
      }).scrollIntoView().run();
    }
  }

  function trackChange(deleteSelection = false): void {
    if (!editor?.isEditable) return;
    const { from, to } = editor.state.selection;
    const originalText = editor.state.doc.textBetween(from, to, "\n");
    const replacementText = deleteSelection ? "" : trackedReplacement;
    if (!originalText && !replacementText) return;
    const kind: NotepadTrackedChangeKind = originalText
      ? replacementText ? "replacement" : "deletion"
      : "insertion";
    const record: NotepadTrackedChangeRecord = {
      changeId: createCommentId("change", trackedChanges.map((change) => change.changeId)),
      kind,
      authorId: collaborationUser.id,
      authorName: collaborationUser.name,
      createdAt: new Date().toISOString(),
      status: "pending",
      decidedAt: null,
      originalText,
      replacementText
    };
    const transaction = notepadTrackReplacementTransaction(editor.state, replacementText, record);
    if (!transaction) return;
    editor.view.dispatch(transaction);
    setTrackedReplacement("");
    setReviewOpen(true);
  }

  function decideTrackedChange(changeId: string, decision: "accepted" | "rejected"): void {
    if (!editor?.isEditable) return;
    const transaction = notepadDecideTrackedChangeTransaction(
      editor.state,
      changeId,
      decision,
      new Date().toISOString()
    );
    if (transaction) editor.view.dispatch(transaction);
  }

  function selectTrackedChange(changeId: string): void {
    if (!editor) return;
    const diagnostic = trackedChangeDiagnostics.find(
      (item) => item.changeId === changeId && item.status === "tracked"
    );
    if (diagnostic && diagnostic.from !== null && diagnostic.to !== null) {
      editor.chain().focus().setTextSelection({
        from: diagnostic.from,
        to: diagnostic.to
      }).scrollIntoView().run();
    }
  }

  function selectNextTrackedChange(): void {
    if (!editor) return;
    const selectable = pendingTrackedChanges
      .map((change) => ({
        change,
        diagnostic: trackedChangeDiagnostics.find((item) => item.changeId === change.changeId)
      }))
      .filter((item): item is typeof item & { diagnostic: NonNullable<typeof item.diagnostic> } => (
        item.diagnostic?.status === "tracked"
        && item.diagnostic.from !== null
        && item.diagnostic.to !== null
      ))
      .sort((left, right) => left.diagnostic.from! - right.diagnostic.from!);
    const next = selectable.find(
      (item) => item.diagnostic.from! > editor.state.selection.from
    ) ?? selectable[0];
    if (next) selectTrackedChange(next.change.changeId);
  }

  return {
    addComment,
    replyToComment,
    toggleCommentResolved,
    selectCommentAnchor,
    trackChange,
    decideTrackedChange,
    selectTrackedChange,
    selectNextTrackedChange
  };
}

export type NotepadEditorReviewCommands = ReturnType<typeof createNotepadEditorReviewCommands>;
