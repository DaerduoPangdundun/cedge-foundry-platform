export function checkNotepadBackendBoundary(file, source, errors) {
  if (/^apps\/api\/src\/notepad\/[^/]+\.(?:ts|tsx|js|mjs)$/u.test(file)) {
    errors.push(`${file}: Notepad API source must live in an explicit collaboration or documents domain`);
  }
  const documentCore = file.startsWith("packages/notepad-runtime/")
    || file.startsWith("apps/api/src/notepad/");
  if (documentCore && /(?:#shared\/notepad-ai|\/notepad_ai\/|features\/agent-lite|platform\/agents)/u.test(source)) {
    errors.push(`${file}: Notepad document and layout code must not depend on the Notepad AI or Agent Lite subsystems`);
  }
  if (file === "packages/shared/src/notepad.ts" && /(?:\.\/notepad_ai|#shared\/notepad-ai)/u.test(source)) {
    errors.push(`${file}: the Notepad document contract must remain independent; only notepad_ai may depend on it`);
  }
  if (file === "packages/shared/src/notepad.ts" && /websocketUrl\s*:\s*string/u.test(source)) {
    errors.push(`${file}: the Notepad collaboration contract must expose a same-origin path instead of a deployment address`);
  }
  if (file.startsWith("apps/api/src/notepad_ai/")) {
    if (/(?:agent-lite|agent_lite|platform_agent_session_|platform_agent_lite_|platform\/agents)/u.test(source)) {
      errors.push(`${file}: Notepad AI may reuse platform AI infrastructure but must not reuse Agent Lite implementation or session policy`);
    }
    if (/(?:HocuspocusProvider|from\s+["']yjs["']|@tiptap\/|#notepad-runtime)/u.test(source)) {
      errors.push(`${file}: Notepad AI orchestration must not own editor, collaboration, or document mutation technology`);
    }
  }
  if (file.startsWith("apps/foundry-web/src/features/notepad/ai/")) {
    if (/(?:features\/agent-lite|agentLite|agent-lite)/u.test(source)) {
      errors.push(`${file}: Notepad AI frontend must not reuse Agent Lite UI, client, state, or session implementation`);
    }
    if (/(?:@tiptap\/|from\s+["']yjs["']|#notepad-runtime)/u.test(source)) {
      errors.push(`${file}: Notepad AI frontend must communicate through proposal ports instead of importing editor internals`);
    }
  }
  if (/^apps\/foundry-web\/src\/features\/notepad\/(?:editor|runtime)\//u.test(file)
    && /(?:#shared\/notepad-ai|features\/notepad\/ai|\.\.\/ai\/)/u.test(source)) {
    errors.push(`${file}: Notepad editor and runtime must remain independent from AI orchestration and proposal UI`);
  }
  if (file === "apps/foundry-web/src/features/notepad/editor/NotepadEditor.tsx") {
    if (/(?:#notepad-runtime|#shared\/notepad|@tiptap\/|from\s+["']yjs["']|NotepadRuler|notepadEditorSnapshot)/u.test(source)) {
      errors.push(`${file}: the editor entry must remain a pure composition shell without document runtime, collaboration, ruler, or snapshot ownership`);
    }
    for (const boundary of [
      "./NotepadEditorRibbon",
      "./NotepadEditorCanvas",
      "./NotepadEditorDialogs",
      "./notepadEditorContracts",
      "./useNotepadEditorComposition"
    ]) {
      if (!source.includes(`from "${boundary}"`)) {
        errors.push(`${file}: the editor shell must keep the explicit ${boundary} boundary`);
      }
    }
  }
  if (/^apps\/foundry-web\/src\/features\/notepad\/editor\/(?:NotepadEditorRibbon|NotepadEditorCanvas|NotepadEditorDialogs|NotepadEditorSupport)\.tsx$/u.test(file)
    && /\b(?:interface|type)\s+(?:NotepadEditorContextSnapshot|NotepadAiInlineSuggestionPort|NotepadEditorProps|NotepadRibbonTab|NotepadViewMode)\b/u.test(source)) {
    errors.push(`${file}: public editor contracts must have one owner in notepadEditorContracts.ts`);
  }
  if (file.startsWith("apps/foundry-web/src/features/notepad/ai/")
    && /from\s+["'][^"']*editor\/NotepadEditor["']/u.test(source)) {
    errors.push(`${file}: Notepad AI must import editor ports from notepadEditorContracts instead of the React shell`);
  }
  if (file === "apps/foundry-web/src/features/notepad/ai/NotepadAiCompanion.tsx"
    && (source.match(/const requestEpoch = aiRequestEpochRef\.current;/gu) ?? []).length < 5) {
    errors.push(`${file}: every document-bound AI async branch must discard results after the active document changes`);
  }
  if (file === "apps/foundry-web/src/features/notepad/editor/notepadEditorContracts.ts") {
    if (/(?:@tiptap\/|#notepad-runtime|from\s+["']yjs["'])/u.test(source)) {
      errors.push(`${file}: public editor contracts must remain runtime-agnostic`);
    }
  }
  if (file === "apps/foundry-web/src/features/notepad/editor/notepadEditorSnapshot.ts"
    && /from\s+["'](?:react|react-dom|yjs|@blueprintjs\/[^"']+)["']/u.test(source)) {
    errors.push(`${file}: the editor snapshot boundary must remain a React-free projection over shared Notepad contracts and the runtime adapter`);
  }
  if (file === "apps/foundry-web/src/features/notepad/editor/useNotepadEditorComposition.tsx") {
    const editorLifecycle = source.match(
      /instance\s*=\s*new Editor\s*\([\s\S]*?instance\.destroy\(\);[\s\S]*?\},\s*\[([^\]]+)\]\);/u
    );
    const lifecycleDependencies = editorLifecycle?.[1] ?? "";
    for (const presentationDependency of [
      "viewMode",
      "editorAriaLabel",
      "collaboration.descriptor?.access"
    ]) {
      if (lifecycleDependencies.includes(presentationDependency)) {
        errors.push(`${file}: editor lifecycle must not rebuild ProseMirror/Yjs for presentation-only dependency ${presentationDependency}`);
      }
    }
    if (!source.includes('editor?.view.dom.setAttribute("aria-label", editorAriaLabel)')) {
      errors.push(`${file}: editor accessibility labels must update in place without rebuilding ProseMirror/Yjs`);
    }
    for (const workspaceState of [
      "ribbonTab",
      "showFormattingMarks",
      "showRuler",
      "viewMode",
      "zoom",
      "navigationOpen",
      "activeReferencePanel",
      "activePageRegionTarget",
      "reviewOpen"
    ]) {
      if (source.includes(`const [${workspaceState},`)) {
        errors.push(`${file}: presentation state ${workspaceState} must remain owned by useNotepadEditorWorkspaceState`);
      }
    }
    for (const referenceState of [
      "bookmarkName",
      "referenceTargetId",
      "noteText",
      "captionText",
      "citationTitle",
      "citationSourceId"
    ]) {
      if (source.includes(`const [${referenceState},`)) {
        errors.push(`${file}: document reference draft ${referenceState} must remain owned by useNotepadEditorReferenceState`);
      }
    }
    for (const editingDraft of [
      "linkUrl",
      "commentBody",
      "commentReplyByThread",
      "trackedReplacement",
      "findQuery",
      "replaceValue",
      "rubyAnnotation",
      "pasteSpecialOpen"
    ]) {
      if (source.includes(`const [${editingDraft},`)) {
        errors.push(`${file}: document editing draft ${editingDraft} must remain owned by useNotepadEditorEditingDraftState`);
      }
    }
    for (const dialogState of [
      "advancedFontOpen",
      "paragraphDecorationDialogOpen",
      "paragraphDialogOpen",
      "pageSetupDialogOpen",
      "lineNumberDialogOpen",
      "columnDialogOpen",
      "interchangePreview",
      "docxPreview",
      "imageUploading"
    ]) {
      if (source.includes(`const [${dialogState},`)) {
        errors.push(`${file}: document dialog state ${dialogState} must remain owned by useNotepadEditorDialogState`);
      }
    }
    if (/(?:notepadAddCommentTransaction|notepadReplyCommentTransaction|notepadTrackReplacementTransaction|function\s+(?:addComment|replyToComment|trackChange)\s*\()/u.test(source)) {
      errors.push(`${file}: review commands must remain isolated in notepadEditorReviewCommands`);
    }
    if (/(?:notepadReplaceTextTransaction|function\s+(?:selectFindMatch|replaceMatches|replaceCurrentMatchAndSelectNext)\s*\()/u.test(source)) {
      errors.push(`${file}: find and replace commands must remain isolated in notepadEditorFindCommands`);
    }
    if (/(?:notepadTableOfContentsTransaction|notepadSetCitationSourcesTransaction|function\s+(?:insertTableOfContents|insertBookmark|insertCrossReference|insertNote|insertCaption|insertCitation)\s*\()/u.test(source)) {
      errors.push(`${file}: reference authoring commands must remain isolated in notepadEditorReferenceCommands`);
    }
    if (/(?:notepadBlankPageInsertionTransaction|function\s+(?:updatePageSetup|updatePageLayout|togglePageRegionLink|insertSectionBreak|applyPageSetupDraft|applyColumnLayoutDraft)\s*\()/u.test(source)) {
      errors.push(`${file}: page and section commands must remain isolated in notepadEditorPageCommands`);
    }
    if (/(?:notepadParagraphLayoutTransaction|function\s+(?:openAdvancedFontDialog|applyFontDialog|applyParagraphDecorationDialog|updateTextStyle|applyParagraphDialog|applyTabStopDialog|updateUnderline|applyLink)\s*\()/u.test(source)) {
      errors.push(`${file}: text and paragraph formatting commands must remain isolated in notepadEditorFormattingCommands`);
    }
    if (/(?:applyNotepadClipboardSnapshotTransaction|applyNotepadFormatPainterTransaction|function\s+(?:copyOrCutSelection|pasteClipboardContent|startFormatPainter|applyPendingFormatPainter)\s*\()/u.test(source)) {
      errors.push(`${file}: clipboard and format-painter sessions must remain isolated in useNotepadEditorClipboardCommands`);
    }
    if (/(?:requestNotepadDocxImportPreview|serializeNotepadInterchange|uploadNotepadImage|function\s+(?:previewExport|previewDocxImport|insertPicture|applyDocxPreview)\s*\()/u.test(source)) {
      errors.push(`${file}: document interchange commands must remain isolated in notepadEditorDocumentIoCommands`);
    }
  }
  if (file === "apps/foundry-web/src/features/notepad/editor/useNotepadEditorWorkspaceState.ts") {
    if (/(?:@tiptap\/|#notepad-runtime|from\s+["']yjs["']|useNotepadYjsSession)/u.test(source)) {
      errors.push(`${file}: workspace presentation state must remain independent from ProseMirror and Yjs`);
    }
    if (!source.includes("useEffect(() => {")
      || !source.includes("setActiveReferencePanel(null)")
      || !source.includes("setActivePageRegionTarget(null)")
      || !source.includes("}, [documentId]);")) {
      errors.push(`${file}: document-local workspace targets must reset when the active document changes`);
    }
  }
  if (file === "apps/foundry-web/src/features/notepad/editor/useNotepadEditorReferenceState.ts") {
    if (/(?:@tiptap\/|#notepad-runtime|from\s+["']yjs["']|useNotepadYjsSession)/u.test(source)) {
      errors.push(`${file}: reference drafts must remain independent from ProseMirror and Yjs`);
    }
    if (!source.includes("setReferenceTargetId(\"\")")
      || !source.includes("setCitationSourceId(\"\")")
      || !source.includes("}, [documentId]);")) {
      errors.push(`${file}: reference drafts must reset before they can target another document`);
    }
  }
  if (file === "apps/foundry-web/src/features/notepad/editor/useNotepadEditorEditingDraftState.ts") {
    if (/(?:@tiptap\/|#notepad-runtime|from\s+["']yjs["']|useNotepadYjsSession)/u.test(source)) {
      errors.push(`${file}: editing command drafts must remain independent from ProseMirror and Yjs`);
    }
    if (!source.includes("setLinkUrl(\"\")")
      || !source.includes("setCommentReplyByThread({})")
      || !source.includes("setActiveMatchIndex(-1)")
      || !source.includes("}, [documentId]);")) {
      errors.push(`${file}: pending editing commands must reset before another document becomes active`);
    }
  }
  if (file === "apps/foundry-web/src/features/notepad/editor/useNotepadEditorDialogState.ts") {
    if (/(?:@tiptap\/|from\s+["']yjs["']|useNotepadYjsSession)/u.test(source)) {
      errors.push(`${file}: dialog state must not own ProseMirror or Yjs lifecycle`);
    }
    if (!source.includes("setPageSetupDialogOpen(false)")
      || !source.includes("setInterchangePreview(null)")
      || !source.includes("setDocxPreview(null)")
      || !source.includes("setImageUploading(false)")
      || !source.includes("}, [documentId]);")) {
      errors.push(`${file}: document-bound dialogs and operation results must reset on document change`);
    }
  }
  if (file === "apps/foundry-web/src/features/notepad/editor/notepadEditorReviewCommands.ts") {
    for (const token of [
      "notepadAddCommentTransaction",
      "notepadReplyCommentTransaction",
      "notepadResolveCommentTransaction",
      "notepadTrackReplacementTransaction",
      "notepadDecideTrackedChangeTransaction"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: the review command boundary must keep the governed ${token} transaction`);
      }
    }
    if (/(?:\buseState\s*\(|\buseEffect\s*\(|\buseNotepadYjsSession\s*\()/u.test(source)) {
      errors.push(`${file}: review commands must remain stateless and receive governed editor context explicitly`);
    }
  }
  if (file === "apps/foundry-web/src/features/notepad/editor/notepadEditorFindCommands.ts") {
    for (const token of [
      "findNotepadTextMatches",
      "notepadReplaceTextTransaction",
      "setActiveMatchIndex(-1)"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: the find command boundary must preserve governed replacement behavior (${token})`);
      }
    }
    if (/(?:\buseState\s*\(|\buseEffect\s*\(|\buseNotepadYjsSession\s*\()/u.test(source)) {
      errors.push(`${file}: find commands must remain stateless and receive editor and query context explicitly`);
    }
  }
  if (file === "apps/foundry-web/src/features/notepad/editor/notepadEditorReferenceCommands.ts") {
    for (const token of [
      "notepadTableOfContentsTransaction",
      "notepadCrossReferenceTransaction",
      "notepadCaptionIndexTransaction",
      "notepadSetCitationSourcesTransaction",
      "notepadCitationTransaction"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: the reference command boundary must preserve governed reference behavior (${token})`);
      }
    }
    if (/(?:\buseState\s*\(|\buseEffect\s*\(|\buseNotepadYjsSession\s*\()/u.test(source)) {
      errors.push(`${file}: reference commands must remain stateless and receive document context explicitly`);
    }
  }
  if (file === "apps/foundry-web/src/features/notepad/editor/notepadEditorPageCommands.ts") {
    for (const token of [
      "notepadBlankPageInsertionTransaction",
      "updateSectionOverride",
      "setPageLayout",
      "setSectionRegion",
      "isNotepadPageSetup",
      "isNotepadColumnLayout"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: the page command boundary must preserve governed page behavior (${token})`);
      }
    }
    if (/(?:\buseState\s*\(|\buseEffect\s*\(|\buseNotepadYjsSession\s*\()/u.test(source)) {
      errors.push(`${file}: page commands must remain stateless and receive document context explicitly`);
    }
  }
  if (file === "apps/foundry-web/src/features/notepad/editor/notepadEditorFormattingCommands.ts") {
    for (const token of [
      "notepadParagraphLayoutTransaction",
      "notepadSelectionUniformParagraphAttribute",
      "setNotepadTextStyle",
      "setNotepadParagraphFormat",
      "setNotepadUnderline",
      "setNotepadParagraphDecoration"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: the formatting command boundary must preserve governed formatting behavior (${token})`);
      }
    }
    if (/(?:\buseState\s*\(|\buseEffect\s*\(|\buseNotepadYjsSession\s*\()/u.test(source)) {
      errors.push(`${file}: formatting commands must remain stateless and receive editor and dialog context explicitly`);
    }
  }
  if (file === "apps/foundry-web/src/features/notepad/editor/useNotepadEditorClipboardCommands.ts") {
    for (const token of [
      "captureNotepadClipboardSnapshot",
      "applyNotepadClipboardSnapshotTransaction",
      "captureNotepadFormatPainterSnapshot",
      "applyNotepadFormatPainterTransaction",
      "captureNotepadExternalHtmlClipboardSnapshot",
      "resetClipboardSession",
      "}, [documentId]);"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: the clipboard command boundary must preserve the complete document-local session (${token})`);
      }
    }
    if (/(?:from\s+["']yjs["']|\buseNotepadYjsSession\s*\()/u.test(source)) {
      errors.push(`${file}: clipboard commands must not own collaborative document lifecycle`);
    }
  }
  if (file === "apps/foundry-web/src/features/notepad/editor/notepadEditorDocumentIoCommands.ts") {
    for (const token of [
      "NOTEPAD_INTERCHANGE_MAX_FILE_BYTES",
      "NOTEPAD_DOCX_MAX_FILE_BYTES",
      "parseNotepadInterchange",
      "requestNotepadDocxImportPreview",
      "uploadNotepadImage",
      "collaboration.setDocumentRoot",
      "collaboration.clearSectionOverrides"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: the document IO boundary must preserve governed import and replacement behavior (${token})`);
      }
    }
    if (/(?:\buseState\s*\(|\buseEffect\s*\(|\buseNotepadYjsSession\s*\()/u.test(source)) {
      errors.push(`${file}: document IO commands must remain stateless and receive collaboration ports explicitly`);
    }
    if ((source.match(/if\s*\(!isDocumentCurrent\(\)\)/gu) ?? []).length < 5) {
      errors.push(`${file}: every asynchronous document IO result must be discarded after its originating document is no longer current`);
    }
  }
  if (file === "apps/foundry-web/src/features/notepad/editor/NotepadRuler.tsx"
    && /(?:#notepad-runtime|@tiptap\/|from\s+["']yjs["'])/u.test(source)) {
    errors.push(`${file}: the ruler may emit governed paragraph patches but must not own ProseMirror or Yjs state`);
  }
  if (file === "apps/foundry-web/src/features/notepad/editor/NotepadEditorRibbon.tsx") {
    if (/(?:notepad-ribbon-group--clipboard|notepad-ribbon-group--layout-margins)/u.test(source)) {
      errors.push(`${file}: the Home and Layout ribbon domains must remain isolated in their complete ribbon components`);
    }
    for (const token of ["NotepadEditorHomeRibbon", "NotepadEditorLayoutRibbon"]) {
      if (!source.includes(token)) {
        errors.push(`${file}: the ribbon shell must compose ${token}`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/notepad/editor/NotepadEditorHomeRibbon.tsx") {
    for (const token of [
      "notepad-ribbon-group--clipboard",
      "notepad-ribbon-group--font",
      "notepad-ribbon-group--paragraph",
      "notepad-ribbon-group--styles"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: the Home ribbon boundary must remain complete (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/notepad/editor/NotepadEditorLayoutRibbon.tsx") {
    for (const token of [
      "notepad-ribbon-group--layout-margins",
      "notepad-ribbon-group--layout-columns",
      "notepad-ribbon-group--layout-breaks",
      "notepad-ribbon-group--layout-paragraph",
      "notepad-ribbon-group--arrange"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: the Layout ribbon boundary must remain complete (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/notepad/editor/NotepadEditorDialogs.tsx") {
    if (/(?:notepad-paste-special-dialog|notepad-paragraph-decoration-dialog)/u.test(source)) {
      errors.push(`${file}: document-operation and formatting dialog domains must remain isolated from the dialog shell`);
    }
    for (const token of ["NotepadEditorDocumentDialogs", "NotepadEditorFormattingDialogs"]) {
      if (!source.includes(token)) {
        errors.push(`${file}: the dialog shell must compose ${token}`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/notepad/editor/NotepadEditorDocumentDialogs.tsx") {
    for (const token of [
      "notepad-paste-special-dialog",
      "notepad-interchange-dialog",
      "notepad-sort-dialog",
      "notepad-column-dialog",
      "notepad-line-number-dialog",
      "notepad-page-setup-dialog"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: the document-operation dialog boundary must remain complete (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/notepad/editor/NotepadEditorFormattingDialogs.tsx") {
    for (const token of [
      "notepad-paragraph-decoration-dialog",
      "notepad-font-dialog",
      "notepad.paragraphDialog.title",
      "notepad-tab-stop-dialog",
      "notepad-link-dialog"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: the formatting dialog boundary must remain complete (${token})`);
      }
    }
  }
  if (file.startsWith("packages/notepad-runtime/") && source.includes("@tiptap/extension-unique-id")) {
    errors.push(`${file}: Notepad stable node identity must remain platform-owned instead of delegating the persisted invariant to the generic UniqueID extension`);
  }
  if (file === "packages/notepad-runtime/src/interchange.ts"
    && /(?:from\s+["'](?:marked|mammoth|docx|@?[^"']*browser)|\b(?:File|FileReader|Blob|window|URL)\s*[.(]|\bdocument\.createElement\s*\()/u.test(source)) {
    errors.push(`${file}: text interchange semantics must remain platform-owned and browser-independent`);
  }
  if (file === "packages/notepad-runtime/src/docx.ts") {
    if (/(?:from\s+["'](?:mammoth|docx)["']|\b(?:File|FileReader|Blob|window)\s*[.(]|\bdocument\.createElement\s*\()/u.test(source)) {
      errors.push(`${file}: DOCX semantics must stay platform-owned and server-compatible instead of delegating the document model to a vendor or browser API`);
    }
    for (const token of ['from "jszip"', 'from "fast-xml-parser"', 'from "#shared/notepad"']) {
      if (!source.includes(token)) {
        errors.push(`${file}: the governed DOCX adapter must keep the explicit OOXML container, XML, and Notepad contract boundaries (${token})`);
      }
    }
    const archivePreflight = source.indexOf("assertBoundedDocxArchive(bytes);");
    const zipLoad = source.indexOf("JSZip.loadAsync(bytes");
    if (archivePreflight < 0 || zipLoad < 0 || archivePreflight > zipLoad) {
      errors.push(`${file}: DOCX archive limits must be enforced before JSZip decompression`);
    }
  }
  if (file === "apps/foundry-web/src/features/notepad/editor/notepadInterchangeFiles.ts"
    && /(?:parseNotepadInterchange|serializeNotepadInterchange|@tiptap\/|from\s+["']yjs["'])/u.test(source)) {
    errors.push(`${file}: browser file I/O must not parse, serialize, or own Notepad document state`);
  }
  if (file === "apps/foundry-web/src/features/notepad/editor/notepadDocxClient.ts"
    && /(?:from\s+["'](?:jszip|fast-xml-parser|mammoth|docx)["']|@tiptap\/|from\s+["']yjs["']|\b(?:XMLParser|JSZip|importNotepadDocx|exportNotepadDocx)\b)/u.test(source)) {
    errors.push(`${file}: the DOCX browser client must remain transport-only and leave OOXML parsing and document semantics to the platform adapter`);
  }
  if (file === "apps/foundry-web/vite.config.ts") {
    const prosemirrorModules = [
      "commands", "dropcursor", "gapcursor", "history", "inputrules", "keymap",
      "model", "schema-list", "state", "tables", "transform", "view"
    ];
    const collaborationModules = [
      "node_modules/@tiptap/extension-collaboration",
      "node_modules/@tiptap/extension-collaboration-caret",
      "node_modules/y-prosemirror",
      "node_modules/yjs/dist/yjs.mjs"
    ];
    const testRuntimeIdentityTokens = [
      "server:",
      "deps:",
      "inline: true",
      "enabled: false"
    ];
    if (prosemirrorModules.some((moduleName) => !source.includes(`node_modules/prosemirror-${moduleName}/dist/index.js`))
      || collaborationModules.some((modulePath) => !source.includes(modulePath))
      || testRuntimeIdentityTokens.some((token) => !source.includes(token))) {
      errors.push(`${file}: the Notepad browser and test runtime must resolve the ProseMirror and Yjs collaboration stack to one workspace module identity`);
    }
  }
  if (file === "vitest.config.ts") {
    const canonicalTestRuntimePaths = [
      "node_modules/prosemirror-commands/dist/index.js",
      "node_modules/prosemirror-dropcursor/dist/index.js",
      "node_modules/prosemirror-gapcursor/dist/index.js",
      "node_modules/prosemirror-history/dist/index.js",
      "node_modules/prosemirror-inputrules/dist/index.js",
      "node_modules/prosemirror-keymap/dist/index.js",
      "node_modules/prosemirror-model/dist/index.js",
      "node_modules/prosemirror-schema-list/dist/index.js",
      "node_modules/prosemirror-state/dist/index.js",
      "node_modules/prosemirror-tables/dist/index.js",
      "node_modules/prosemirror-transform/dist/index.js",
      "node_modules/prosemirror-view/dist/index.js",
      "node_modules/y-prosemirror",
      "node_modules/yjs/dist/yjs.mjs"
    ];
    if (canonicalTestRuntimePaths.some((modulePath) => !source.includes(modulePath))
      || !source.includes("inline: true")
      || !source.includes("enabled: false")) {
      errors.push(`${file}: Notepad unit tests must resolve the ProseMirror and Yjs collaboration stack to one workspace module identity`);
    }
  }
  if (file === "packages/notepad-runtime/src/stable-node-id.ts") {
    for (const token of [
      "NOTEPAD_DOCUMENT_SCHEMA_MANIFEST",
      'new PluginKey("notepadStableNodeId")',
      "node.attrs.nodeId",
      "seen.has(current)"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Notepad stable node identity must repair missing and duplicate ids from the platform schema manifest (${token})`);
      }
    }
  }
  if (!file.startsWith("apps/api/src/notepad/")) return;
  if (/from\s+["'](?:redis|ioredis)["']/u.test(source) || /\.(?:publishJson|subscribeJson)\s*\(/u.test(source)) {
    errors.push(`${file}: Notepad must use the official Hocuspocus Redis extension instead of owning a custom Redis fan-out protocol`);
  }
  if (file === "apps/api/src/notepad/collaboration/redis/platform_notepad_collaboration_redis.ts") {
    for (const token of [
      'from "@hocuspocus/extension-redis"',
      "foundry:notepad:collaboration",
      "identifier"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Notepad cross-instance fan-out must stay on the official Redis extension boundary (${token})`);
      }
    }
  }
  if (file === "apps/api/src/notepad/collaboration/persistence/platform_notepad_collaboration_store.ts") {
    for (const token of [
      "PlatformNotepadPostgresCollaborationStore",
      "Y.mergeUpdates",
      "withPostgresTenantClient"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Notepad persistence must preserve the single current PostgreSQL/Yjs authority (${token})`);
      }
    }
    if (/(?:PlatformNotepadMigratingCollaborationStore|legacyFile)/u.test(source)) {
      errors.push(`${file}: Notepad persistence must not restore a legacy snapshot migration or fallback boundary`);
    }
  }
  if (file === "apps/api/src/notepad/collaboration/platform_notepad_collaboration_runtime.ts") {
    for (const token of ["createPlatformNotepadCollaborationRedis", "fanoutBackend", "platformRedisUrl"]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Notepad runtime must wire observable Redis fan-out through the platform Redis configuration (${token})`);
      }
    }
    if (/(?:PUBLIC_URL|publicWebsocketUrl|websocketUrl)/u.test(source)
      || !source.includes("websocketPath")
      || !source.includes("server.attach(httpServer, websocketPath)")) {
      errors.push(`${file}: Notepad collaboration must attach to the primary HTTP server through a same-origin path without a public address contract`);
    }
    if (source.split(/\r?\n/u).length > 260) {
      errors.push(`${file}: Notepad collaboration runtime must remain a bounded composition root; move policy and adapters into focused modules`);
    }
  }
  if (file === "apps/api/src/notepad/collaboration/platform_notepad_collaboration_server.ts"
    && (/(?:new\s+Server\s*[<(]|\.listen\s*\()/u.test(source)
      || !source.includes("attach(server: HttpServer, path: string)"))) {
    errors.push(`${file}: Notepad collaboration must remain an upgrade handler on the primary HTTP server instead of opening a second listener`);
  }
  if (file === "apps/api/src/notepad/collaboration/platform_notepad_collaboration_project_bridge.ts") {
    for (const token of [
      "actorGroups: [...context.actorGroups]",
      "context.projectManage ? projectManageAccessElevation(context.principalId)",
      "RUNTIME_NOTEPAD_RESOURCE_TYPE",
      "parseNotepadDocumentContentEnvelope"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Notepad collaboration projection must preserve tenant-scoped signed user authority and document validation (${token})`);
      }
    }
  }
}
