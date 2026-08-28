import assert from "node:assert/strict";
import test from "node:test";
import { checkNotepadBackendBoundary } from "./platform_feature_notepad_checks.mjs";

test("rejects a custom Notepad Redis pub-sub protocol", () => {
  const errors = [];
  checkNotepadBackendBoundary(
    "apps/api/src/notepad/collaboration/custom_notepad_bus.ts",
    'import { createClient } from "redis"; redis.publishJson("room", update);',
    errors
  );
  assert.deepEqual(errors, [
    "apps/api/src/notepad/collaboration/custom_notepad_bus.ts: Notepad must use the official Hocuspocus Redis extension instead of owning a custom Redis fan-out protocol"
  ]);
});

test("accepts the official Notepad Redis extension boundary", () => {
  const errors = [];
  checkNotepadBackendBoundary(
    "apps/api/src/notepad/collaboration/redis/platform_notepad_collaboration_redis.ts",
    [
      'import { Redis } from "@hocuspocus/extension-redis";',
      'const identifier = "instance";',
      'const prefix = "foundry:notepad:collaboration";'
    ].join("\n"),
    errors
  );
  assert.deepEqual(errors, []);
});

test("rejects a public WebSocket address from the Notepad collaboration runtime", () => {
  const errors = [];
  checkNotepadBackendBoundary(
    "apps/api/src/notepad/collaboration/platform_notepad_collaboration_runtime.ts",
    [
      "createPlatformNotepadCollaborationRedis",
      "fanoutBackend",
      "platformRedisUrl",
      "const publicWebsocketUrl = process.env.PLATFORM_NOTEPAD_COLLABORATION_PUBLIC_URL;"
    ].join("\n"),
    errors
  );
  assert.deepEqual(errors, [
    "apps/api/src/notepad/collaboration/platform_notepad_collaboration_runtime.ts: Notepad collaboration must attach to the primary HTTP server through a same-origin path without a public address contract"
  ]);
});

test("rejects collaboration policy returning to the runtime composition root", () => {
  const errors = [];
  checkNotepadBackendBoundary(
    "apps/api/src/notepad/collaboration/platform_notepad_collaboration_runtime.ts",
    [
      "createPlatformNotepadCollaborationRedis",
      "fanoutBackend",
      "platformRedisUrl",
      "websocketPath",
      "server.attach(httpServer, websocketPath)",
      ...Array.from({ length: 256 }, (_, index) => `const filler${index} = ${index};`)
    ].join("\n"),
    errors
  );
  assert.deepEqual(errors, [
    "apps/api/src/notepad/collaboration/platform_notepad_collaboration_runtime.ts: Notepad collaboration runtime must remain a bounded composition root; move policy and adapters into focused modules"
  ]);
});

test("rejects a legacy Notepad collaboration migration wrapper", () => {
  const errors = [];
  checkNotepadBackendBoundary(
    "apps/api/src/notepad/collaboration/persistence/platform_notepad_collaboration_store.ts",
    [
      "PlatformNotepadPostgresCollaborationStore",
      "Y.mergeUpdates",
      "withPostgresTenantClient",
      "PlatformNotepadMigratingCollaborationStore"
    ].join("\n"),
    errors
  );
  assert.deepEqual(errors, [
    "apps/api/src/notepad/collaboration/persistence/platform_notepad_collaboration_store.ts: Notepad persistence must not restore a legacy snapshot migration or fallback boundary"
  ]);
});

test("rejects API implementation files from the Notepad feature root", () => {
  const errors = [];
  checkNotepadBackendBoundary(
    "apps/api/src/notepad/platform_notepad_misc.ts",
    "export const misplaced = true;",
    errors
  );
  assert.deepEqual(errors, [
    "apps/api/src/notepad/platform_notepad_misc.ts: Notepad API source must live in an explicit collaboration or documents domain"
  ]);
});

test("requires the collaboration project bridge to preserve signed user authority", () => {
  const errors = [];
  checkNotepadBackendBoundary(
    "apps/api/src/notepad/collaboration/platform_notepad_collaboration_project_bridge.ts",
    [
      "actorGroups: [...context.actorGroups]",
      "context.projectManage ? projectManageAccessElevation(context.principalId)",
      "RUNTIME_NOTEPAD_RESOURCE_TYPE",
      "parseNotepadDocumentContentEnvelope"
    ].join("\n"),
    errors
  );
  assert.deepEqual(errors, []);
});

test("rejects delegating the persisted Notepad node-id invariant to the generic extension", () => {
  const errors = [];
  checkNotepadBackendBoundary(
    "packages/notepad-runtime/src/schema.ts",
    'import UniqueID from "@tiptap/extension-unique-id";',
    errors
  );
  assert.deepEqual(errors, [
    "packages/notepad-runtime/src/schema.ts: Notepad stable node identity must remain platform-owned instead of delegating the persisted invariant to the generic UniqueID extension"
  ]);
});

test("accepts the platform-owned stable Notepad node-id invariant", () => {
  const errors = [];
  checkNotepadBackendBoundary(
    "packages/notepad-runtime/src/stable-node-id.ts",
    [
      "NOTEPAD_DOCUMENT_SCHEMA_MANIFEST",
      'new PluginKey("notepadStableNodeId")',
      "node.attrs.nodeId",
      "seen.has(current)"
    ].join("\n"),
    errors
  );
  assert.deepEqual(errors, []);
});

test("rejects split ProseMirror module identities in the Foundry browser runtime", () => {
  const errors = [];
  checkNotepadBackendBoundary(
    "apps/foundry-web/vite.config.ts",
    'resolve: { dedupe: ["prosemirror-state", "prosemirror-view"] }',
    errors
  );
  assert.deepEqual(errors, [
    "apps/foundry-web/vite.config.ts: the Notepad browser and test runtime must resolve the ProseMirror and Yjs collaboration stack to one workspace module identity"
  ]);
});

test("rejects split ProseMirror module identities in the root Vitest runtime", () => {
  const errors = [];
  checkNotepadBackendBoundary(
    "vitest.config.ts",
    'resolve: { dedupe: ["prosemirror-state", "prosemirror-view", "yjs"] }',
    errors
  );
  assert.deepEqual(errors, [
    "vitest.config.ts: Notepad unit tests must resolve the ProseMirror and Yjs collaboration stack to one workspace module identity"
  ]);
});

test("rejects Agent Lite reuse from Notepad AI orchestration", () => {
  const errors = [];
  checkNotepadBackendBoundary(
    "apps/api/src/notepad_ai/platform_notepad_ai_service.ts",
    'import { runLiteSession } from "../platform/agents/platform_agent_session_runtime.js";',
    errors
  );
  assert.deepEqual(errors, [
    "apps/api/src/notepad_ai/platform_notepad_ai_service.ts: Notepad AI may reuse platform AI infrastructure but must not reuse Agent Lite implementation or session policy"
  ]);
});

test("rejects editor technology from Notepad AI orchestration", () => {
  const errors = [];
  checkNotepadBackendBoundary(
    "apps/api/src/notepad_ai/direct_document_writer.ts",
    'import * as Y from "yjs";',
    errors
  );
  assert.deepEqual(errors, [
    "apps/api/src/notepad_ai/direct_document_writer.ts: Notepad AI orchestration must not own editor, collaboration, or document mutation technology"
  ]);
});

test("rejects Notepad AI dependencies from the document runtime", () => {
  const errors = [];
  checkNotepadBackendBoundary(
    "packages/notepad-runtime/src/schema.ts",
    'import type { NotepadAiProposal } from "#shared/notepad-ai";',
    errors
  );
  assert.deepEqual(errors, [
    "packages/notepad-runtime/src/schema.ts: Notepad document and layout code must not depend on the Notepad AI or Agent Lite subsystems"
  ]);
});

test("rejects Agent Lite UI reuse from the Notepad AI frontend", () => {
  const errors = [];
  checkNotepadBackendBoundary(
    "apps/foundry-web/src/features/notepad/ai/NotepadAiPanel.tsx",
    'import { AgentLiteSession } from "../../agent-lite/AgentLiteSession";',
    errors
  );
  assert.deepEqual(errors, [
    "apps/foundry-web/src/features/notepad/ai/NotepadAiPanel.tsx: Notepad AI frontend must not reuse Agent Lite UI, client, state, or session implementation"
  ]);
});

test("rejects AI dependencies from the Notepad editor", () => {
  const errors = [];
  checkNotepadBackendBoundary(
    "apps/foundry-web/src/features/notepad/editor/NotepadEditor.tsx",
    [
      'import { NotepadEditorRibbon } from "./NotepadEditorRibbon";',
      'import { NotepadEditorCanvas } from "./NotepadEditorCanvas";',
      'import { NotepadEditorDialogs } from "./NotepadEditorDialogs";',
      'import type { NotepadEditorProps } from "./notepadEditorContracts";',
      'import { useNotepadEditorComposition } from "./useNotepadEditorComposition";',
      'import { generateNotepadAiProposal } from "../ai/notepadAiClient";'
    ].join("\n"),
    errors
  );
  assert.deepEqual(errors, [
    "apps/foundry-web/src/features/notepad/editor/NotepadEditor.tsx: Notepad editor and runtime must remain independent from AI orchestration and proposal UI"
  ]);
});

test("rejects runtime ownership from the editor composition shell", () => {
  const errors = [];
  checkNotepadBackendBoundary(
    "apps/foundry-web/src/features/notepad/editor/NotepadEditor.tsx",
    [
      'import { NotepadEditorRibbon } from "./NotepadEditorRibbon";',
      'import { NotepadEditorCanvas } from "./NotepadEditorCanvas";',
      'import { NotepadEditorDialogs } from "./NotepadEditorDialogs";',
      'import type { NotepadEditorProps } from "./notepadEditorContracts";',
      'import { useNotepadEditorComposition } from "./useNotepadEditorComposition";',
      'import { Editor } from "#notepad-runtime/editor";'
    ].join("\n"),
    errors
  );
  assert.deepEqual(errors, [
    "apps/foundry-web/src/features/notepad/editor/NotepadEditor.tsx: the editor entry must remain a pure composition shell without document runtime, collaboration, ruler, or snapshot ownership"
  ]);
});

test("requires every explicit editor shell boundary", () => {
  const errors = [];
  checkNotepadBackendBoundary(
    "apps/foundry-web/src/features/notepad/editor/NotepadEditor.tsx",
    'import { NotepadEditorRibbon } from "./NotepadEditorRibbon";',
    errors
  );
  assert.deepEqual(errors, [
    "apps/foundry-web/src/features/notepad/editor/NotepadEditor.tsx: the editor shell must keep the explicit ./NotepadEditorCanvas boundary",
    "apps/foundry-web/src/features/notepad/editor/NotepadEditor.tsx: the editor shell must keep the explicit ./NotepadEditorDialogs boundary",
    "apps/foundry-web/src/features/notepad/editor/NotepadEditor.tsx: the editor shell must keep the explicit ./notepadEditorContracts boundary",
    "apps/foundry-web/src/features/notepad/editor/NotepadEditor.tsx: the editor shell must keep the explicit ./useNotepadEditorComposition boundary"
  ]);
});

test("rejects duplicated public editor contracts from view components", () => {
  const errors = [];
  checkNotepadBackendBoundary(
    "apps/foundry-web/src/features/notepad/editor/NotepadEditorCanvas.tsx",
    "interface NotepadEditorContextSnapshot {}",
    errors
  );
  assert.deepEqual(errors, [
    "apps/foundry-web/src/features/notepad/editor/NotepadEditorCanvas.tsx: public editor contracts must have one owner in notepadEditorContracts.ts"
  ]);
});

test("rejects AI coupling through the React editor shell", () => {
  const errors = [];
  checkNotepadBackendBoundary(
    "apps/foundry-web/src/features/notepad/ai/NotepadAiCompanion.tsx",
    [
      'import type { NotepadEditorContextSnapshot } from "../editor/NotepadEditor";',
      ...Array.from({ length: 5 }, () => "const requestEpoch = aiRequestEpochRef.current;")
    ].join("\n"),
    errors
  );
  assert.deepEqual(errors, [
    "apps/foundry-web/src/features/notepad/ai/NotepadAiCompanion.tsx: Notepad AI must import editor ports from notepadEditorContracts instead of the React shell"
  ]);
});

test("rejects incomplete stale-result guards from document-bound AI branches", () => {
  const errors = [];
  checkNotepadBackendBoundary(
    "apps/foundry-web/src/features/notepad/ai/NotepadAiCompanion.tsx",
    Array.from({ length: 4 }, () => "const requestEpoch = aiRequestEpochRef.current;").join("\n"),
    errors
  );
  assert.deepEqual(errors, [
    "apps/foundry-web/src/features/notepad/ai/NotepadAiCompanion.tsx: every document-bound AI async branch must discard results after the active document changes"
  ]);
});

test("keeps the editor snapshot projection independent from React and browser collaboration state", () => {
  const errors = [];
  checkNotepadBackendBoundary(
    "apps/foundry-web/src/features/notepad/editor/notepadEditorSnapshot.ts",
    'import { useMemo } from "react";',
    errors
  );
  assert.deepEqual(errors, [
    "apps/foundry-web/src/features/notepad/editor/notepadEditorSnapshot.ts: the editor snapshot boundary must remain a React-free projection over shared Notepad contracts and the runtime adapter"
  ]);
});

test("rejects presentation state from the ProseMirror and Yjs lifecycle", () => {
  const errors = [];
  checkNotepadBackendBoundary(
    "apps/foundry-web/src/features/notepad/editor/useNotepadEditorComposition.tsx",
    [
      "instance = new Editor({});",
      "return () => { instance.destroy(); };",
      "}, [activeDocument.id, collaboration.binding, collaboration.mode, viewMode]);",
      'editor?.view.dom.setAttribute("aria-label", editorAriaLabel);'
    ].join("\n"),
    errors
  );
  assert.deepEqual(errors, [
    "apps/foundry-web/src/features/notepad/editor/useNotepadEditorComposition.tsx: editor lifecycle must not rebuild ProseMirror/Yjs for presentation-only dependency viewMode"
  ]);
});

test("accepts in-place editor accessibility updates outside the stable lifecycle", () => {
  const errors = [];
  checkNotepadBackendBoundary(
    "apps/foundry-web/src/features/notepad/editor/useNotepadEditorComposition.tsx",
    [
      "instance = new Editor({});",
      "return () => { instance.destroy(); };",
      "}, [activeDocument.id, collaboration.binding, collaboration.mode]);",
      'editor?.view.dom.setAttribute("aria-label", editorAriaLabel);'
    ].join("\n"),
    errors
  );
  assert.deepEqual(errors, []);
});

test("rejects workspace presentation state returning to the editor composition god hook", () => {
  const errors = [];
  checkNotepadBackendBoundary(
    "apps/foundry-web/src/features/notepad/editor/useNotepadEditorComposition.tsx",
    [
      "instance = new Editor({});",
      "return () => { instance.destroy(); };",
      "}, [activeDocument.id, collaboration.binding, collaboration.mode]);",
      'editor?.view.dom.setAttribute("aria-label", editorAriaLabel);',
      'const [viewMode, setViewMode] = useState("page");'
    ].join("\n"),
    errors
  );
  assert.deepEqual(errors, [
    "apps/foundry-web/src/features/notepad/editor/useNotepadEditorComposition.tsx: presentation state viewMode must remain owned by useNotepadEditorWorkspaceState"
  ]);
});

test("rejects document runtime ownership from workspace presentation state", () => {
  const errors = [];
  checkNotepadBackendBoundary(
    "apps/foundry-web/src/features/notepad/editor/useNotepadEditorWorkspaceState.ts",
    [
      'import { Editor } from "#notepad-runtime/editor";',
      "useEffect(() => {",
      "setActiveReferencePanel(null);",
      "setActivePageRegionTarget(null);",
      "}, [documentId]);"
    ].join("\n"),
    errors
  );
  assert.deepEqual(errors, [
    "apps/foundry-web/src/features/notepad/editor/useNotepadEditorWorkspaceState.ts: workspace presentation state must remain independent from ProseMirror and Yjs"
  ]);
});

test("rejects document reference drafts returning to the editor composition god hook", () => {
  const errors = [];
  checkNotepadBackendBoundary(
    "apps/foundry-web/src/features/notepad/editor/useNotepadEditorComposition.tsx",
    [
      "instance = new Editor({});",
      "return () => { instance.destroy(); };",
      "}, [activeDocument.id, collaboration.binding, collaboration.mode]);",
      'editor?.view.dom.setAttribute("aria-label", editorAriaLabel);',
      'const [citationSourceId, setCitationSourceId] = useState("");'
    ].join("\n"),
    errors
  );
  assert.deepEqual(errors, [
    "apps/foundry-web/src/features/notepad/editor/useNotepadEditorComposition.tsx: document reference draft citationSourceId must remain owned by useNotepadEditorReferenceState"
  ]);
});

test("requires reference drafts to reset at the document boundary", () => {
  const errors = [];
  checkNotepadBackendBoundary(
    "apps/foundry-web/src/features/notepad/editor/useNotepadEditorReferenceState.ts",
    "export function useNotepadEditorReferenceState() {}",
    errors
  );
  assert.deepEqual(errors, [
    "apps/foundry-web/src/features/notepad/editor/useNotepadEditorReferenceState.ts: reference drafts must reset before they can target another document"
  ]);
});

test("rejects document editing drafts returning to the editor composition god hook", () => {
  const errors = [];
  checkNotepadBackendBoundary(
    "apps/foundry-web/src/features/notepad/editor/useNotepadEditorComposition.tsx",
    [
      "instance = new Editor({});",
      "return () => { instance.destroy(); };",
      "}, [activeDocument.id, collaboration.binding, collaboration.mode]);",
      'editor?.view.dom.setAttribute("aria-label", editorAriaLabel);',
      'const [commentBody, setCommentBody] = useState("");'
    ].join("\n"),
    errors
  );
  assert.deepEqual(errors, [
    "apps/foundry-web/src/features/notepad/editor/useNotepadEditorComposition.tsx: document editing draft commentBody must remain owned by useNotepadEditorEditingDraftState"
  ]);
});

test("requires pending editing commands to reset at the document boundary", () => {
  const errors = [];
  checkNotepadBackendBoundary(
    "apps/foundry-web/src/features/notepad/editor/useNotepadEditorEditingDraftState.ts",
    "export function useNotepadEditorEditingDraftState() {}",
    errors
  );
  assert.deepEqual(errors, [
    "apps/foundry-web/src/features/notepad/editor/useNotepadEditorEditingDraftState.ts: pending editing commands must reset before another document becomes active"
  ]);
});

test("rejects document dialog state returning to the editor composition god hook", () => {
  const errors = [];
  checkNotepadBackendBoundary(
    "apps/foundry-web/src/features/notepad/editor/useNotepadEditorComposition.tsx",
    [
      "instance = new Editor({});",
      "return () => { instance.destroy(); };",
      "}, [activeDocument.id, collaboration.binding, collaboration.mode]);",
      'editor?.view.dom.setAttribute("aria-label", editorAriaLabel);',
      "const [docxPreview, setDocxPreview] = useState(null);"
    ].join("\n"),
    errors
  );
  assert.deepEqual(errors, [
    "apps/foundry-web/src/features/notepad/editor/useNotepadEditorComposition.tsx: document dialog state docxPreview must remain owned by useNotepadEditorDialogState"
  ]);
});

test("requires document-bound dialogs and async results to reset together", () => {
  const errors = [];
  checkNotepadBackendBoundary(
    "apps/foundry-web/src/features/notepad/editor/useNotepadEditorDialogState.ts",
    "export function useNotepadEditorDialogState() {}",
    errors
  );
  assert.deepEqual(errors, [
    "apps/foundry-web/src/features/notepad/editor/useNotepadEditorDialogState.ts: document-bound dialogs and operation results must reset on document change"
  ]);
});

test("rejects review transaction ownership returning to the composition god hook", () => {
  const errors = [];
  checkNotepadBackendBoundary(
    "apps/foundry-web/src/features/notepad/editor/useNotepadEditorComposition.tsx",
    [
      "instance = new Editor({});",
      "return () => { instance.destroy(); };",
      "}, [activeDocument.id, collaboration.binding, collaboration.mode]);",
      'editor?.view.dom.setAttribute("aria-label", editorAriaLabel);',
      "const transaction = notepadAddCommentTransaction(editor.state, thread);"
    ].join("\n"),
    errors
  );
  assert.deepEqual(errors, [
    "apps/foundry-web/src/features/notepad/editor/useNotepadEditorComposition.tsx: review commands must remain isolated in notepadEditorReviewCommands"
  ]);
});

test("requires the review command boundary to remain complete and stateless", () => {
  const errors = [];
  checkNotepadBackendBoundary(
    "apps/foundry-web/src/features/notepad/editor/notepadEditorReviewCommands.ts",
    [
      "notepadAddCommentTransaction",
      "notepadReplyCommentTransaction",
      "notepadResolveCommentTransaction",
      "notepadTrackReplacementTransaction",
      "notepadDecideTrackedChangeTransaction"
    ].join("\n"),
    errors
  );
  assert.deepEqual(errors, []);
});

test("rejects find and replace transaction ownership returning to the composition god hook", () => {
  const errors = [];
  checkNotepadBackendBoundary(
    "apps/foundry-web/src/features/notepad/editor/useNotepadEditorComposition.tsx",
    [
      "instance = new Editor({});",
      "return () => { instance.destroy(); };",
      "}, [activeDocument.id, collaboration.binding, collaboration.mode]);",
      'editor?.view.dom.setAttribute("aria-label", editorAriaLabel);',
      "const transaction = notepadReplaceTextTransaction(editor.state, matches, replaceValue);"
    ].join("\n"),
    errors
  );
  assert.deepEqual(errors, [
    "apps/foundry-web/src/features/notepad/editor/useNotepadEditorComposition.tsx: find and replace commands must remain isolated in notepadEditorFindCommands"
  ]);
});

test("requires the find command boundary to preserve governed replacement behavior", () => {
  const errors = [];
  checkNotepadBackendBoundary(
    "apps/foundry-web/src/features/notepad/editor/notepadEditorFindCommands.ts",
    [
      "findNotepadTextMatches",
      "notepadReplaceTextTransaction",
      "setActiveMatchIndex(-1)"
    ].join("\n"),
    errors
  );
  assert.deepEqual(errors, []);
});

test("rejects reference authoring ownership returning to the composition god hook", () => {
  const errors = [];
  checkNotepadBackendBoundary(
    "apps/foundry-web/src/features/notepad/editor/useNotepadEditorComposition.tsx",
    [
      "instance = new Editor({});",
      "return () => { instance.destroy(); };",
      "}, [activeDocument.id, collaboration.binding, collaboration.mode]);",
      'editor?.view.dom.setAttribute("aria-label", editorAriaLabel);',
      "const transaction = notepadTableOfContentsTransaction(editor.state, entries);"
    ].join("\n"),
    errors
  );
  assert.deepEqual(errors, [
    "apps/foundry-web/src/features/notepad/editor/useNotepadEditorComposition.tsx: reference authoring commands must remain isolated in notepadEditorReferenceCommands"
  ]);
});

test("requires the reference command boundary to remain complete and stateless", () => {
  const errors = [];
  checkNotepadBackendBoundary(
    "apps/foundry-web/src/features/notepad/editor/notepadEditorReferenceCommands.ts",
    [
      "notepadTableOfContentsTransaction",
      "notepadCrossReferenceTransaction",
      "notepadCaptionIndexTransaction",
      "notepadSetCitationSourcesTransaction",
      "notepadCitationTransaction"
    ].join("\n"),
    errors
  );
  assert.deepEqual(errors, []);
});

test("rejects page and section ownership returning to the composition god hook", () => {
  const errors = [];
  checkNotepadBackendBoundary(
    "apps/foundry-web/src/features/notepad/editor/useNotepadEditorComposition.tsx",
    [
      "instance = new Editor({});",
      "return () => { instance.destroy(); };",
      "}, [activeDocument.id, collaboration.binding, collaboration.mode]);",
      'editor?.view.dom.setAttribute("aria-label", editorAriaLabel);',
      "function updatePageSetup(patch) {}"
    ].join("\n"),
    errors
  );
  assert.deepEqual(errors, [
    "apps/foundry-web/src/features/notepad/editor/useNotepadEditorComposition.tsx: page and section commands must remain isolated in notepadEditorPageCommands"
  ]);
});

test("requires the page command boundary to remain complete and stateless", () => {
  const errors = [];
  checkNotepadBackendBoundary(
    "apps/foundry-web/src/features/notepad/editor/notepadEditorPageCommands.ts",
    [
      "notepadBlankPageInsertionTransaction",
      "updateSectionOverride",
      "setPageLayout",
      "setSectionRegion",
      "isNotepadPageSetup",
      "isNotepadColumnLayout"
    ].join("\n"),
    errors
  );
  assert.deepEqual(errors, []);
});

test("rejects formatting ownership returning to the composition god hook", () => {
  const errors = [];
  checkNotepadBackendBoundary(
    "apps/foundry-web/src/features/notepad/editor/useNotepadEditorComposition.tsx",
    [
      "instance = new Editor({});",
      "return () => { instance.destroy(); };",
      "}, [activeDocument.id, collaboration.binding, collaboration.mode]);",
      'editor?.view.dom.setAttribute("aria-label", editorAriaLabel);',
      "function applyFontDialog() {}"
    ].join("\n"),
    errors
  );
  assert.deepEqual(errors, [
    "apps/foundry-web/src/features/notepad/editor/useNotepadEditorComposition.tsx: text and paragraph formatting commands must remain isolated in notepadEditorFormattingCommands"
  ]);
});

test("requires the formatting command boundary to remain complete and stateless", () => {
  const errors = [];
  checkNotepadBackendBoundary(
    "apps/foundry-web/src/features/notepad/editor/notepadEditorFormattingCommands.ts",
    [
      "notepadParagraphLayoutTransaction",
      "notepadSelectionUniformParagraphAttribute",
      "setNotepadTextStyle",
      "setNotepadParagraphFormat",
      "setNotepadUnderline",
      "setNotepadParagraphDecoration"
    ].join("\n"),
    errors
  );
  assert.deepEqual(errors, []);
});

test("rejects clipboard ownership returning to the composition god hook", () => {
  const errors = [];
  checkNotepadBackendBoundary(
    "apps/foundry-web/src/features/notepad/editor/useNotepadEditorComposition.tsx",
    [
      "instance = new Editor({});",
      "return () => { instance.destroy(); };",
      "}, [activeDocument.id, collaboration.binding, collaboration.mode]);",
      'editor?.view.dom.setAttribute("aria-label", editorAriaLabel);',
      "function pasteClipboardContent() {}"
    ].join("\n"),
    errors
  );
  assert.deepEqual(errors, [
    "apps/foundry-web/src/features/notepad/editor/useNotepadEditorComposition.tsx: clipboard and format-painter sessions must remain isolated in useNotepadEditorClipboardCommands"
  ]);
});

test("requires clipboard and format-painter state to reset at the document boundary", () => {
  const errors = [];
  checkNotepadBackendBoundary(
    "apps/foundry-web/src/features/notepad/editor/useNotepadEditorClipboardCommands.ts",
    [
      "captureNotepadClipboardSnapshot",
      "applyNotepadClipboardSnapshotTransaction",
      "captureNotepadFormatPainterSnapshot",
      "applyNotepadFormatPainterTransaction",
      "captureNotepadExternalHtmlClipboardSnapshot",
      "resetClipboardSession",
      "}, [documentId]);"
    ].join("\n"),
    errors
  );
  assert.deepEqual(errors, []);
});

test("rejects document IO ownership returning to the composition god hook", () => {
  const errors = [];
  checkNotepadBackendBoundary(
    "apps/foundry-web/src/features/notepad/editor/useNotepadEditorComposition.tsx",
    [
      "instance = new Editor({});",
      "return () => { instance.destroy(); };",
      "}, [activeDocument.id, collaboration.binding, collaboration.mode]);",
      'editor?.view.dom.setAttribute("aria-label", editorAriaLabel);',
      "async function previewDocxImport() {}"
    ].join("\n"),
    errors
  );
  assert.deepEqual(errors, [
    "apps/foundry-web/src/features/notepad/editor/useNotepadEditorComposition.tsx: document interchange commands must remain isolated in notepadEditorDocumentIoCommands"
  ]);
});

test("requires the document IO boundary to preserve governed import behavior", () => {
  const errors = [];
  checkNotepadBackendBoundary(
    "apps/foundry-web/src/features/notepad/editor/notepadEditorDocumentIoCommands.ts",
    [
      "NOTEPAD_INTERCHANGE_MAX_FILE_BYTES",
      "NOTEPAD_DOCX_MAX_FILE_BYTES",
      "parseNotepadInterchange",
      "requestNotepadDocxImportPreview",
      "uploadNotepadImage",
      "collaboration.setDocumentRoot",
      "collaboration.clearSectionOverrides",
      "if (!isDocumentCurrent())",
      "if (!isDocumentCurrent())",
      "if (!isDocumentCurrent())",
      "if (!isDocumentCurrent())",
      "if (!isDocumentCurrent())"
    ].join("\n"),
    errors
  );
  assert.deepEqual(errors, []);
});

test("rejects document IO without complete stale-result guards", () => {
  const errors = [];
  checkNotepadBackendBoundary(
    "apps/foundry-web/src/features/notepad/editor/notepadEditorDocumentIoCommands.ts",
    [
      "NOTEPAD_INTERCHANGE_MAX_FILE_BYTES",
      "NOTEPAD_DOCX_MAX_FILE_BYTES",
      "parseNotepadInterchange",
      "requestNotepadDocxImportPreview",
      "uploadNotepadImage",
      "collaboration.setDocumentRoot",
      "collaboration.clearSectionOverrides",
      "if (!isDocumentCurrent())"
    ].join("\n"),
    errors
  );
  assert.deepEqual(errors, [
    "apps/foundry-web/src/features/notepad/editor/notepadEditorDocumentIoCommands.ts: every asynchronous document IO result must be discarded after its originating document is no longer current"
  ]);
});

test("rejects editor or collaboration state ownership from the ruler", () => {
  const errors = [];
  checkNotepadBackendBoundary(
    "apps/foundry-web/src/features/notepad/editor/NotepadRuler.tsx",
    'import * as Y from "yjs";',
    errors
  );
  assert.deepEqual(errors, [
    "apps/foundry-web/src/features/notepad/editor/NotepadRuler.tsx: the ruler may emit governed paragraph patches but must not own ProseMirror or Yjs state"
  ]);
});

test("rejects Home or Layout implementation returning to the ribbon shell", () => {
  const errors = [];
  checkNotepadBackendBoundary(
    "apps/foundry-web/src/features/notepad/editor/NotepadEditorRibbon.tsx",
    [
      "NotepadEditorHomeRibbon",
      "NotepadEditorLayoutRibbon",
      "notepad-ribbon-group--clipboard"
    ].join("\n"),
    errors
  );
  assert.deepEqual(errors, [
    "apps/foundry-web/src/features/notepad/editor/NotepadEditorRibbon.tsx: the Home and Layout ribbon domains must remain isolated in their complete ribbon components"
  ]);
});

test("requires complete Home and Layout ribbon boundaries", () => {
  const homeErrors = [];
  checkNotepadBackendBoundary(
    "apps/foundry-web/src/features/notepad/editor/NotepadEditorHomeRibbon.tsx",
    [
      "notepad-ribbon-group--clipboard",
      "notepad-ribbon-group--font",
      "notepad-ribbon-group--paragraph",
      "notepad-ribbon-group--styles"
    ].join("\n"),
    homeErrors
  );
  assert.deepEqual(homeErrors, []);

  const layoutErrors = [];
  checkNotepadBackendBoundary(
    "apps/foundry-web/src/features/notepad/editor/NotepadEditorLayoutRibbon.tsx",
    [
      "notepad-ribbon-group--layout-margins",
      "notepad-ribbon-group--layout-columns",
      "notepad-ribbon-group--layout-breaks",
      "notepad-ribbon-group--layout-paragraph",
      "notepad-ribbon-group--arrange"
    ].join("\n"),
    layoutErrors
  );
  assert.deepEqual(layoutErrors, []);
});

test("rejects document or formatting implementation returning to the dialog shell", () => {
  const errors = [];
  checkNotepadBackendBoundary(
    "apps/foundry-web/src/features/notepad/editor/NotepadEditorDialogs.tsx",
    [
      "NotepadEditorDocumentDialogs",
      "NotepadEditorFormattingDialogs",
      "notepad-paste-special-dialog"
    ].join("\n"),
    errors
  );
  assert.deepEqual(errors, [
    "apps/foundry-web/src/features/notepad/editor/NotepadEditorDialogs.tsx: document-operation and formatting dialog domains must remain isolated from the dialog shell"
  ]);
});

test("requires complete document-operation and formatting dialog boundaries", () => {
  const documentErrors = [];
  checkNotepadBackendBoundary(
    "apps/foundry-web/src/features/notepad/editor/NotepadEditorDocumentDialogs.tsx",
    [
      "notepad-paste-special-dialog",
      "notepad-interchange-dialog",
      "notepad-sort-dialog",
      "notepad-column-dialog",
      "notepad-line-number-dialog",
      "notepad-page-setup-dialog"
    ].join("\n"),
    documentErrors
  );
  assert.deepEqual(documentErrors, []);

  const formattingErrors = [];
  checkNotepadBackendBoundary(
    "apps/foundry-web/src/features/notepad/editor/NotepadEditorFormattingDialogs.tsx",
    [
      "notepad-paragraph-decoration-dialog",
      "notepad-font-dialog",
      "notepad.paragraphDialog.title",
      "notepad-tab-stop-dialog",
      "notepad-link-dialog"
    ].join("\n"),
    formattingErrors
  );
  assert.deepEqual(formattingErrors, []);
});

test("rejects browser or vendor parser ownership from the Notepad interchange runtime", () => {
  const errors = [];
  checkNotepadBackendBoundary(
    "packages/notepad-runtime/src/interchange.ts",
    'import { marked } from "marked"; const file = File.open();',
    errors
  );
  assert.deepEqual(errors, [
    "packages/notepad-runtime/src/interchange.ts: text interchange semantics must remain platform-owned and browser-independent"
  ]);
});

test("rejects document parsing from the Notepad browser file helper", () => {
  const errors = [];
  checkNotepadBackendBoundary(
    "apps/foundry-web/src/features/notepad/editor/notepadInterchangeFiles.ts",
    "const result = parseNotepadInterchange(source, format);",
    errors
  );
  assert.deepEqual(errors, [
    "apps/foundry-web/src/features/notepad/editor/notepadInterchangeFiles.ts: browser file I/O must not parse, serialize, or own Notepad document state"
  ]);
});

test("accepts the explicit platform-owned DOCX adapter boundary", () => {
  const errors = [];
  checkNotepadBackendBoundary(
    "packages/notepad-runtime/src/docx.ts",
    [
      'import JSZip from "jszip";',
      'import { XMLParser } from "fast-xml-parser";',
      'import type { NotepadDocumentNode } from "#shared/notepad";',
      'assertBoundedDocxArchive(bytes);',
      'await JSZip.loadAsync(bytes);'
    ].join("\n"),
    errors
  );
  assert.deepEqual(errors, []);
});

test("rejects DOCX archive limits applied after decompression", () => {
  const errors = [];
  checkNotepadBackendBoundary(
    "packages/notepad-runtime/src/docx.ts",
    [
      'import JSZip from "jszip";',
      'import { XMLParser } from "fast-xml-parser";',
      'import type { NotepadDocumentNode } from "#shared/notepad";',
      'await JSZip.loadAsync(bytes);',
      'assertBoundedDocxArchive(bytes);'
    ].join("\n"),
    errors
  );
  assert.deepEqual(errors, [
    "packages/notepad-runtime/src/docx.ts: DOCX archive limits must be enforced before JSZip decompression"
  ]);
});

test("rejects a vendor-owned DOCX model from the governed adapter", () => {
  const errors = [];
  checkNotepadBackendBoundary(
    "packages/notepad-runtime/src/docx.ts",
    [
      'import JSZip from "jszip";',
      'import { XMLParser } from "fast-xml-parser";',
      'import type { NotepadDocumentNode } from "#shared/notepad";',
      'import { Document } from "docx";',
      'assertBoundedDocxArchive(bytes);',
      'await JSZip.loadAsync(bytes);'
    ].join("\n"),
    errors
  );
  assert.deepEqual(errors, [
    "packages/notepad-runtime/src/docx.ts: DOCX semantics must stay platform-owned and server-compatible instead of delegating the document model to a vendor or browser API"
  ]);
});

test("rejects OOXML parsing from the Notepad DOCX browser client", () => {
  const errors = [];
  checkNotepadBackendBoundary(
    "apps/foundry-web/src/features/notepad/editor/notepadDocxClient.ts",
    'import JSZip from "jszip";',
    errors
  );
  assert.deepEqual(errors, [
    "apps/foundry-web/src/features/notepad/editor/notepadDocxClient.ts: the DOCX browser client must remain transport-only and leave OOXML parsing and document semantics to the platform adapter"
  ]);
});
