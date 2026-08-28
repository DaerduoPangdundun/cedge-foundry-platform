import assert from "node:assert/strict";
import test from "node:test";
import { getSchema } from "@tiptap/core";
import { Slice } from "@tiptap/pm/model";
import { AllSelection, EditorState, NodeSelection, TextSelection } from "@tiptap/pm/state";
import { CellSelection, mergeCells, splitCell } from "@tiptap/pm/tables";
import { ySyncPlugin, ySyncPluginKey, yUndoPlugin, yUndoPluginKey } from "y-prosemirror";
import * as Y from "yjs";
import { NOTEPAD_DOCUMENT_SCHEMA_MANIFEST, isNotepadDocumentTree } from "#shared/notepad";
import {
  applyNotepadClipboardSnapshotTransaction,
  captureNotepadClipboardSnapshot,
  captureNotepadExternalClipboardSnapshot,
  createNotepadEditorExtensions,
  notepadAdjustFirstLineIndentTransaction,
  notepadAdjustHangingIndentTransaction,
  notepadAdjustParagraphIndentTransaction,
  notepadAllSelectionListToggleTransaction,
  notepadMultilevelListTransaction,
  notepadClearAllFormattingTransaction,
  notepadClearDirectParagraphFormattingTransaction,
  notepadNudgeFontSizeTransaction,
  notepadSelectionHasDirectParagraphFormatting,
  notepadSelectionUniformMarkAttribute,
  notepadSelectionUniformMarkPresence,
  notepadSelectionUniformListAttribute,
  notepadSelectionUniformListKind,
  notepadSelectionUniformParagraphAttribute,
  notepadUniformMarkToggleTransaction,
  notepadStepFontSizeTransaction,
  notepadToggleParagraphSpaceBeforeTransaction,
  resolveNotepadTabWidthMm,
  setNotepadInlineAiSuggestion,
  subscribeNotepadHistoryState,
  type NotepadCollaborationBinding
} from "./editor.js";
import {
  createNotepadSchemaExtensions,
  createNotepadLastEditPlugin,
  createNotepadRepeatFormattingPlugin,
  applyNotepadFormatPainterTransaction,
  captureNotepadFormatPainterSnapshot,
  notepadClearDirectTextFormattingTransaction,
  notepadDropCapTransaction,
  notepadListStyleTransaction,
    notepadParagraphFormatTransaction,
    notepadParagraphDecorationTransaction,
    notepadTextFlowTransaction,
    notepadRubyTransaction,
    notepadRemoveRubyTransaction,
  notepadParagraphStyleTransaction,
  notepadAdjacentPageBreakDeletionTransaction,
  notepadBlankPageInsertionAvailable,
  notepadBlankPageInsertionTransaction,
  notepadProtectedCharacterTransaction,
  notepadWordDeletionTransaction,
  notepadWordNavigationTransaction,
  notepadDocumentNavigationTransaction,
  notepadParagraphNavigationTransaction,
  notepadLastEditNavigationTransaction,
  notepadRepeatFormattingTransaction,
  notepadParagraphLayoutTransaction,
  notepadPaginationRuleTransaction,
  notepadTableCellFormatTransaction,
  notepadTableRowFormatTransaction,
  notepadCaptionIndexTransaction,
  notepadChangeCaseTransaction,
  notepadNextWordCaseMode,
  notepadTableFormatTransaction,
  notepadTableOfContentsTransaction,
  notepadTextStyleTransaction,
  notepadUnderlineTransaction,
  notepadStrikeTransaction,
  notepadSelectionHasDirectTextFormatting
} from "./schema.js";
import { createNotepadStableNodeIdPlugin } from "./stable-node-id.js";
import {
  notepadSelectionIsSortable,
  notepadSortSelectionTransaction
} from "./sorting.js";

test("Notepad editor owns a stable Tiptap extension surface", () => {
  const names = createNotepadEditorExtensions().map((extension) => extension.name);
  assert.deepEqual(names, [
    "starterKit",
    "tableKit",
    "textAlign",
    "textStyle",
    "notepadUniformCharacterToggles",
    "notepadUnderlineFormatting",
    "notepadStrikeFormatting",
    "highlight",
    "notepadHeadingNumbering",
    "notepadParagraphStyle",
    "notepadListStyle",
    "notepadTableFormat",
    "tableOfContents",
    "bookmark",
    "crossReference",
    "noteReference",
    "pageField",
    "ruby",
    "notepadNoteNumbering",
    "caption",
    "captionIndex",
    "notepadCaptionNumbering",
    "notepadCitationSources",
    "notepadCommentThreads",
    "commentAnchor",
    "notepadTrackedChanges",
    "trackedInsertion",
    "trackedDeletion",
    "citation",
    "bibliography",
    "notepadPaginationRules",
    "notepadParagraphDecoration",
    "notepadDropCap",
    "notepadTextFlow",
    "notepadLastEditNavigation",
    "notepadRepeatFormatting",
    "notepadParagraphFormat",
    "pageBreak",
    "columnBreak",
    "sectionBreak",
    "notepadStableNodeId",
    "image",
    "foundryWidget",
    "notepadFormattingMarks",
    "notepadTabStops",
    "notepadPagination",
    "notepadInlineAi"
  ]);
  assert.equal(names.includes("collaboration"), false);
});

test("Notepad inline AI remains local until Tab accepts or Escape dismisses it", () => {
  const schema = getSchema(createNotepadSchemaExtensions());
  const document = schema.nodeFromJSON({
    type: "doc",
    content: [{
      type: "paragraph",
      attrs: { nodeId: "inline-ai-paragraph" },
      content: [{ type: "text", text: "A governed sentence" }]
    }]
  });
  const extension = createNotepadEditorExtensions().find((candidate) => candidate.name === "notepadInlineAi");
  assert.ok(extension?.config.addProseMirrorPlugins);
  const [plugin] = (extension.config.addProseMirrorPlugins as Function).call({}) as Array<{
    getState: (state: EditorState) => { suggestion: { id: string } | null; decorations: { find: () => unknown[] } };
    props: { handleKeyDown?: (view: unknown, event: unknown) => boolean };
  }>;
  let state = EditorState.create({
    schema,
    doc: document,
    selection: TextSelection.create(document, 20),
    plugins: [plugin as never]
  });
  const view = {
    get state() { return state; },
    dispatch: (transaction: EditorState["tr"]) => { state = state.apply(transaction); }
  };
  const editor = { state, view };
  let accepted = 0;
  let dismissed = 0;
  setNotepadInlineAiSuggestion(editor as never, {
    id: "suggestion-1",
    keyboardHint: "Tab to accept · Esc to dismiss",
    position: 20,
    text: ", followed by an audited continuation.",
    onAccept: () => { accepted += 1; },
    onDismiss: () => { dismissed += 1; }
  });
  state = editor.state = view.state;
  assert.equal(plugin.getState(state)?.suggestion?.id, "suggestion-1");
  assert.equal(plugin.getState(state)?.decorations.find().length, 1);

  let prevented = false;
  assert.equal(plugin.props.handleKeyDown?.(view, {
    key: "Tab",
    altKey: false,
    ctrlKey: false,
    metaKey: false,
    shiftKey: false,
    preventDefault: () => { prevented = true; }
  }), true);
  assert.equal(prevented, true);
  assert.equal(accepted, 1);
  assert.equal(dismissed, 0);
  assert.equal(plugin.getState(state)?.suggestion, null);

  editor.state = state;
  setNotepadInlineAiSuggestion(editor as never, {
    id: "suggestion-2",
    keyboardHint: "Tab to accept · Esc to dismiss",
    position: 20,
    text: " Another continuation.",
    onAccept: () => { accepted += 1; },
    onDismiss: () => { dismissed += 1; }
  });
  state = editor.state = view.state;
  assert.equal(plugin.props.handleKeyDown?.(view, {
    key: "Escape",
    altKey: false,
    ctrlKey: false,
    metaKey: false,
    shiftKey: false,
    preventDefault: () => undefined
  }), true);
  assert.equal(accepted, 1);
  assert.equal(dismissed, 1);
  assert.equal(plugin.getState(state)?.suggestion, null);
  assert.equal(state.doc.textContent, "A governed sentence");
});

test("Notepad text styles remain structured marks in the platform schema", () => {
  const schema = getSchema(createNotepadSchemaExtensions());
  const document = schema.nodeFromJSON({
    type: "doc",
    content: [{
      type: "paragraph",
      attrs: { nodeId: "paragraph-styled" },
      content: [{
        type: "text",
        text: "中文 Typography 2026",
        marks: [{
          type: "textStyle",
          attrs: {
            fontFamily: "simsun",
            fontSizePt: 16,
            color: "#c23030",
            letterSpacingPt: 1,
            horizontalScalePercent: 90,
            baselinePosition: "subscript",
            characterCase: "uppercase",
            language: "en-US",
            emphasisStyle: "sesame",
            emphasisPosition: "under",
            fontKerning: "normal",
            fontLigatures: "common",
            numericSpacing: "tabular",
            numericFigure: "lining",
            numericFraction: "diagonal",
            slashedZero: true
          }
        }]
      }]
    }]
  });

  const projected = document.toJSON();
  const mark = projected.content?.[0]?.content?.[0]?.marks?.[0];
  assert.equal(mark?.type, "textStyle");
  assert.equal(mark?.attrs?.fontFamily, "simsun");
  assert.equal(mark?.attrs?.fontSizePt, 16);
  assert.equal(mark?.attrs?.color, "#c23030");
  assert.equal(mark?.attrs?.letterSpacingPt, 1);
  assert.equal(mark?.attrs?.horizontalScalePercent, 90);
  assert.equal(mark?.attrs?.baselinePosition, "subscript");
  assert.equal(mark?.attrs?.characterCase, "uppercase");
  assert.equal(mark?.attrs?.language, "en-US");
  assert.equal(mark?.attrs?.emphasisStyle, "sesame");
  assert.equal(mark?.attrs?.emphasisPosition, "under");
  assert.equal(mark?.attrs?.fontKerning, "normal");
  assert.equal(mark?.attrs?.fontLigatures, "common");
  assert.equal(mark?.attrs?.numericSpacing, "tabular");
  assert.equal(mark?.attrs?.numericFigure, "lining");
  assert.equal(mark?.attrs?.numericFraction, "diagonal");
  assert.equal(mark?.attrs?.slashedZero, true);
  assert.equal(isNotepadDocumentTree(projected), true);
  const rendered = schema.marks.textStyle.spec.toDOM?.(document.child(0).child(0).marks[0]!, true) as
    | [string, Record<string, string>, number]
    | undefined;
  assert.equal(rendered?.[0], "span");
  assert.equal(rendered?.[1]["data-notepad-baseline-position"], "subscript");
  assert.equal(rendered?.[1]["data-notepad-character-case"], "uppercase");
  assert.equal(rendered?.[1]["data-notepad-language"], "en-US");
  assert.equal(rendered?.[1]["data-notepad-emphasis-style"], "sesame");
  assert.equal(rendered?.[1]["data-notepad-emphasis-position"], "under");
  assert.equal(rendered?.[1]["data-notepad-font-kerning"], "normal");
  assert.equal(rendered?.[1]["data-notepad-font-ligatures"], "common");
  assert.equal(rendered?.[1]["data-notepad-numeric-spacing"], "tabular");
  assert.equal(rendered?.[1]["data-notepad-numeric-figure"], "lining");
  assert.equal(rendered?.[1]["data-notepad-numeric-fraction"], "diagonal");
  assert.equal(rendered?.[1]["data-notepad-slashed-zero"], "true");
  assert.equal(rendered?.[1].lang, "en-US");
  assert.match(rendered?.[1].style ?? "", /vertical-align: sub/u);
  assert.match(rendered?.[1].style ?? "", /text-transform: uppercase/u);
  assert.match(rendered?.[1].style ?? "", /text-emphasis-style: filled sesame/u);
  assert.match(rendered?.[1].style ?? "", /text-emphasis-position: under right/u);
  assert.match(rendered?.[1].style ?? "", /font-kerning: normal/u);
  assert.match(rendered?.[1].style ?? "", /font-variant-ligatures: common-ligatures/u);
  assert.match(rendered?.[1].style ?? "", /font-variant-numeric: tabular-nums lining-nums diagonal-fractions slashed-zero/u);
});

test("Notepad Change Case mirrors Word while preserving mixed-language runs and marks", () => {
  const schema = getSchema(createNotepadSchemaExtensions());
  const document = schema.nodeFromJSON({
    type: "doc",
    content: [
      {
        type: "paragraph",
        attrs: { nodeId: "change-case-first" },
        content: [
          { type: "text", text: "客户 " },
          { type: "text", text: "sUPPORT", marks: [{ type: "bold" }] },
          { type: "text", text: " tEAM. " },
          { type: "text", text: "nEXT STEP!", marks: [{ type: "link", attrs: { href: "https://example.com/case" } }] }
        ]
      },
      {
        type: "paragraph",
        attrs: { nodeId: "change-case-second" },
        content: [{ type: "text", text: "SECOND paragraph 与中文。" }]
      }
    ]
  });
  let state = EditorState.create({
    schema,
    doc: document,
    selection: TextSelection.create(document, 1, document.content.size - 1)
  });
  const transaction = notepadChangeCaseTransaction(state, "sentenceCase");
  assert.ok(transaction);
  assert.equal(transaction.getMeta("notepadChangeCase"), "sentenceCase");
  state = state.apply(transaction);
  assert.equal(state.doc.child(0).textContent, "客户 Support team. Next step!");
  assert.equal(state.doc.child(1).textContent, "Second paragraph 与中文。");
  assert.equal(state.doc.child(0).child(1).marks.some((mark) => mark.type.name === "bold"), true);
  const linkedRun = state.doc.child(0).child(state.doc.child(0).childCount - 1);
  assert.equal(linkedRun.marks.find((mark) => mark.type.name === "link")?.attrs.href, "https://example.com/case");
  assert.equal(state.selection.from, 1);
  assert.equal(state.selection.to, state.doc.content.size - 1);

  const change = (source: string, mode: Parameters<typeof notepadChangeCaseTransaction>[1]) => {
    const doc = schema.node("doc", null, [schema.node("paragraph", { nodeId: `case-${mode}` }, [schema.text(source)])]);
    const sourceState = EditorState.create({
      schema,
      doc,
      selection: TextSelection.create(doc, 1, doc.content.size - 1)
    });
    const next = notepadChangeCaseTransaction(sourceState, mode);
    assert.ok(next);
    return sourceState.apply(next).doc.textContent;
  };
  assert.equal(change("Word 中文 CASE", "lowercase"), "word 中文 case");
  assert.equal(change("Word 中文 case", "uppercase"), "WORD 中文 CASE");
  assert.equal(change("wORD 中文 cASE", "capitalizeEachWord"), "Word 中文 Case");
  assert.equal(change("Word 中文 CASE", "toggleCase"), "wORD 中文 case");
  assert.equal(notepadChangeCaseTransaction(state, "unsupported" as never), null);
});

test("Notepad Shift+F3 case cycle targets the current Word-style word", () => {
  const schema = getSchema(createNotepadSchemaExtensions());
  const document = schema.node("doc", null, [
    schema.node("paragraph", { nodeId: "change-case-current-word" }, [schema.text("前缀 mixedCase 后缀")])
  ]);
  let state = EditorState.create({
    schema,
    doc: document,
    selection: TextSelection.create(document, 9)
  });
  assert.equal(notepadNextWordCaseMode(state), "lowercase");
  const lower = notepadChangeCaseTransaction(state, notepadNextWordCaseMode(state));
  assert.ok(lower);
  state = state.apply(lower);
  assert.equal(state.doc.textContent, "前缀 mixedcase 后缀");
  assert.equal(state.selection.empty, true);
  assert.equal(notepadNextWordCaseMode(state), "uppercase");
  const upper = notepadChangeCaseTransaction(state, notepadNextWordCaseMode(state));
  assert.ok(upper);
  state = state.apply(upper);
  assert.equal(state.doc.textContent, "前缀 MIXEDCASE 后缀");
  assert.equal(notepadNextWordCaseMode(state), "capitalizeEachWord");
});

test("Notepad page fields remain semantic inline atoms for bilingual page regions", () => {
  const schema = getSchema(createNotepadSchemaExtensions());
  const document = schema.nodeFromJSON({
    type: "doc",
    content: [{
      type: "paragraph",
      attrs: { nodeId: "footer-line" },
      content: [
        { type: "text", text: "第 " },
        { type: "pageField", attrs: { nodeId: "current-page", fieldKind: "pageNumber" } },
        { type: "text", text: " / " },
        { type: "pageField", attrs: { nodeId: "total-pages", fieldKind: "pageCount" } },
        { type: "text", text: " 页 Page" }
      ]
    }]
  });
  assert.equal(isNotepadDocumentTree(document.toJSON()), true);
  assert.equal(document.textContent, "第  /  页 Page");
  const rendered = schema.nodes.pageField.spec.toDOM?.(document.child(0).child(1)) as [string, Record<string, unknown>];
  assert.equal(rendered[1]["data-notepad-page-field"], "pageNumber");
  assert.equal(rendered[1].class, "notepad-page-field");
});

test("Notepad images remain governed inline atoms with Word-style layout attributes", () => {
  const schema = getSchema(createNotepadSchemaExtensions());
  const document = schema.nodeFromJSON({
    type: "doc",
    content: [{
      type: "paragraph",
      attrs: { nodeId: "picture-line" },
      content: [{
        type: "image",
        attrs: {
          nodeId: "picture-1",
          src: "/api/projects/project-1/resources/document-1/files/file-1",
          assetResourceId: "document-1",
          assetFileId: "file-1",
          fileName: "harbor.png",
          mimeType: "image/png",
          alt: "Harbor plan",
          title: null,
          widthMm: 80,
          wrapStyle: "square",
          alignment: "right"
        }
      }]
    }]
  });

  assert.equal(isNotepadDocumentTree(document.toJSON()), true);
  const image = document.child(0).child(0);
  assert.equal(image.type.name, "image");
  const rendered = schema.nodes.image.spec.toDOM?.(image) as readonly unknown[];
  assert.equal(rendered[0], "span");
  assert.equal((rendered[1] as Record<string, unknown>)["data-notepad-image-wrap"], "square");
  assert.match(String((rendered[1] as Record<string, unknown>).style), /float:\s*right/u);
  const nested = rendered[2] as readonly unknown[];
  assert.equal(nested[0], "img");
  assert.equal((nested[1] as Record<string, unknown>).alt, "Harbor plan");
});

test("Notepad wraps and unwraps selected Chinese text with an editable phonetic guide", () => {
  const schema = getSchema(createNotepadSchemaExtensions());
  const remainder = " Governance requires accountable owners, traceable evidence, and explicit review status.".repeat(5);
  const document = schema.nodeFromJSON({
    type: "doc",
    content: [{
      type: "paragraph",
      attrs: { nodeId: "ruby-runtime" },
      content: [{ type: "text", text: `治理${remainder}` }]
    }]
  });
  let state = EditorState.create({
    schema,
    doc: document,
    selection: TextSelection.create(document, 1, 3),
    plugins: [createNotepadStableNodeIdPlugin()]
  });
  const apply = notepadRubyTransaction(state, "zhì lǐ");
  assert.ok(apply);
  state = state.applyTransaction(apply).state;
  const ruby = state.doc.child(0).child(0);
  assert.equal(ruby.type.name, "ruby");
  assert.equal(ruby.attrs.annotation, "zhì lǐ");
  assert.equal(ruby.textContent, "治理");
  assert.equal(state.doc.textContent, `治理${remainder}`);
  assert.equal(isNotepadDocumentTree(state.doc.toJSON()), true);
  const rendered = schema.nodes.ruby.spec.toDOM?.(ruby) as readonly unknown[];
  assert.equal(rendered[0], "ruby");
  assert.equal((rendered[1] as Record<string, unknown>)["data-notepad-ruby"], "zhì lǐ");

  state = state.apply(state.tr.setSelection(NodeSelection.create(state.doc, 1)));
  const remove = notepadRemoveRubyTransaction(state);
  assert.ok(remove);
  state = state.apply(remove);
  assert.equal(state.doc.child(0).child(0).isText, true);
  assert.equal(state.doc.textContent, `治理${remainder}`);
});

test("Notepad text formatting uses one explicit ProseMirror transaction", () => {
  const schema = getSchema(createNotepadSchemaExtensions());
  const document = schema.nodeFromJSON({
    type: "doc",
    content: [{
      type: "paragraph",
      attrs: { nodeId: "paragraph-format-command" },
      content: [{ type: "text", text: "中文 Typography" }]
    }]
  });
  let state = EditorState.create({
    schema,
    doc: document,
    selection: TextSelection.create(document, 1, document.content.size - 1)
  });
  const apply = notepadTextStyleTransaction(state, {
    fontFamily: "microsoftYaHei",
    fontSizePt: 14,
    color: "#1f5f99",
    letterSpacingPt: 0.5,
    horizontalScalePercent: 110,
    baselinePosition: "superscript",
    characterCase: "smallCaps",
    emphasisStyle: "dot",
    emphasisPosition: "under",
    fontKerning: "normal",
    fontLigatures: "none",
    numericSpacing: "tabular",
    numericFigure: "oldstyle",
    numericFraction: "stacked",
    slashedZero: true
  });
  assert.ok(apply);
  state = state.apply(apply);
  assert.equal(state.doc.child(0).child(0).marks[0]?.type.name, "textStyle");
  assert.equal(state.doc.child(0).child(0).marks[0]?.attrs.fontSizePt, 14);
  assert.equal(state.doc.child(0).child(0).marks[0]?.attrs.letterSpacingPt, 0.5);
  assert.equal(state.doc.child(0).child(0).marks[0]?.attrs.horizontalScalePercent, 110);
  assert.equal(state.doc.child(0).child(0).marks[0]?.attrs.baselinePosition, "superscript");
  assert.equal(state.doc.child(0).child(0).marks[0]?.attrs.characterCase, "smallCaps");
  assert.equal(state.doc.child(0).child(0).marks[0]?.attrs.emphasisStyle, "dot");
  assert.equal(state.doc.child(0).child(0).marks[0]?.attrs.emphasisPosition, "under");
  assert.equal(state.doc.child(0).child(0).marks[0]?.attrs.fontKerning, "normal");
  assert.equal(state.doc.child(0).child(0).marks[0]?.attrs.fontLigatures, "none");
  assert.equal(state.doc.child(0).child(0).marks[0]?.attrs.numericSpacing, "tabular");
  assert.equal(state.doc.child(0).child(0).marks[0]?.attrs.numericFigure, "oldstyle");
  assert.equal(state.doc.child(0).child(0).marks[0]?.attrs.numericFraction, "stacked");
  assert.equal(state.doc.child(0).child(0).marks[0]?.attrs.slashedZero, true);
  assert.equal(notepadTextStyleTransaction(state, { letterSpacingPt: 0.25 }), null);
  assert.equal(notepadTextStyleTransaction(state, { horizontalScalePercent: 107 }), null);
  assert.equal(notepadTextStyleTransaction(state, { baselinePosition: "floating" as never }), null);
  assert.equal(notepadTextStyleTransaction(state, { characterCase: "capitalize" as never }), null);
  assert.equal(notepadTextStyleTransaction(state, { emphasisStyle: "triangle" as never }), null);
  assert.equal(notepadTextStyleTransaction(state, { fontKerning: "force" as never }), null);
  assert.equal(notepadTextStyleTransaction(state, { numericSpacing: "monospace" as never }), null);
  assert.equal(notepadTextStyleTransaction(state, { numericFraction: "horizontal" as never }), null);

  const clear = notepadTextStyleTransaction(state, {
    fontFamily: null,
    fontSizePt: null,
    color: null,
    letterSpacingPt: null,
    horizontalScalePercent: null,
    baselinePosition: null,
    characterCase: null,
    emphasisStyle: null,
    emphasisPosition: null,
    fontKerning: null,
    fontLigatures: null,
    numericSpacing: null,
    numericFigure: null,
    numericFraction: null,
    slashedZero: null
  });
  assert.ok(clear);
  state = state.apply(clear);
  assert.equal(state.doc.child(0).child(0).marks.length, 0);

  const underline = notepadUnderlineTransaction(state, {
    underlineStyle: "wavy",
    underlineColor: "#c23030"
  });
  assert.ok(underline);
  state = state.apply(underline);
  const underlineMark = state.doc.child(0).child(0).marks.find((mark) => mark.type.name === "underline");
  assert.equal(underlineMark?.attrs.underlineStyle, "wavy");
  assert.equal(underlineMark?.attrs.underlineColor, "#c23030");
  assert.equal(notepadUnderlineTransaction(state, { underlineStyle: "zigzag" as never }), null);
  const removeUnderline = notepadUnderlineTransaction(state, { underlineStyle: null });
  assert.ok(removeUnderline);
  state = state.apply(removeUnderline);
  assert.equal(state.doc.child(0).child(0).marks.some((mark) => mark.type.name === "underline"), false);

  const strike = notepadStrikeTransaction(state, { strikeStyle: "double", strikeColor: "#1f5f99" });
  assert.ok(strike);
  state = state.apply(strike);
  const strikeMark = state.doc.child(0).child(0).marks.find((mark) => mark.type.name === "strike");
  assert.equal(strikeMark?.attrs.strikeStyle, "double");
  assert.equal(strikeMark?.attrs.strikeColor, "#1f5f99");
  assert.equal(notepadStrikeTransaction(state, { strikeStyle: "triple" as never }), null);
  const removeStrike = notepadStrikeTransaction(state, { strikeStyle: null });
  assert.ok(removeStrike);
  state = state.apply(removeStrike);
  assert.equal(state.doc.child(0).child(0).marks.some((mark) => mark.type.name === "strike"), false);
});

test("Notepad resolves only uniform mark attributes across a mixed Word selection", () => {
  const schema = getSchema(createNotepadSchemaExtensions());
  const first = "中文十点五磅与蓝色字体。".repeat(6);
  const second = "English fourteen-point text with the same family and color. ".repeat(4);
  const document = schema.nodeFromJSON({
    type: "doc",
    content: [{
      type: "paragraph",
      attrs: { nodeId: "uniform-mark-attributes" },
      content: [
        {
          type: "text",
          text: first,
          marks: [
            { type: "textStyle", attrs: { fontFamily: "microsoftYaHei", fontSizePt: 10.5, color: "#1f5f99" } },
            { type: "highlight", attrs: { color: "#fff2a8" } },
            { type: "underline", attrs: { underlineStyle: "single", underlineColor: "#1f5f99" } }
          ]
        },
        {
          type: "text",
          text: second,
          marks: [
            { type: "textStyle", attrs: { fontFamily: "microsoftYaHei", fontSizePt: 14, color: "#1f5f99" } },
            { type: "highlight", attrs: { color: "#ffd9e2" } },
            { type: "underline", attrs: { underlineStyle: "double", underlineColor: "#c23030" } }
          ]
        }
      ]
    }]
  });
  let state = EditorState.create({
    schema,
    doc: document,
    selection: TextSelection.create(document, 1, document.content.size - 1)
  });
  assert.equal(notepadSelectionUniformMarkAttribute(state, "textStyle", "fontFamily"), "microsoftYaHei");
  assert.equal(notepadSelectionUniformMarkAttribute(state, "textStyle", "color"), "#1f5f99");
  assert.equal(notepadSelectionUniformMarkAttribute(state, "textStyle", "fontSizePt"), undefined);
  assert.equal(notepadSelectionUniformMarkAttribute(state, "highlight", "color"), undefined);
  assert.equal(notepadSelectionUniformMarkAttribute(state, "underline", "underlineStyle"), undefined);
  assert.equal(notepadSelectionUniformMarkAttribute(state, "underline", "underlineColor"), undefined);

  state = state.apply(state.tr.setSelection(TextSelection.create(state.doc, 2)));
  assert.equal(notepadSelectionUniformMarkAttribute(state, "textStyle", "fontSizePt"), 10.5);
  assert.equal(notepadSelectionUniformMarkAttribute(state, "highlight", "color"), "#fff2a8");
  assert.equal(notepadSelectionUniformMarkAttribute(state, "underline", "underlineStyle"), "single");

  const plainDocument = schema.nodeFromJSON({
    type: "doc",
    content: [{
      type: "paragraph",
      attrs: { nodeId: "uniform-mark-attributes-plain" },
      content: [{ type: "text", text: "Plain inherited formatting remains distinct from a mixed selection." }]
    }]
  });
  state = EditorState.create({
    schema,
    doc: plainDocument,
    selection: TextSelection.create(plainDocument, 1, plainDocument.content.size - 1)
  });
  assert.equal(notepadSelectionUniformMarkAttribute(state, "textStyle", "fontFamily"), null);
  assert.equal(notepadSelectionUniformMarkAttribute(state, "textStyle", "fontSizePt"), null);
  assert.equal(notepadSelectionUniformMarkAttribute(state, "textStyle", "color"), null);
  assert.equal(notepadSelectionUniformMarkAttribute(state, "highlight", "color"), null);
});

test("Notepad resolves mark presence only when the complete selection agrees", () => {
  const schema = getSchema(createNotepadSchemaExtensions());
  const document = schema.nodeFromJSON({
    type: "doc",
    content: [{
      type: "paragraph",
      attrs: { nodeId: "uniform-mark-presence" },
      content: [
        { type: "text", text: "Bold underline", marks: [{ type: "bold" }, { type: "underline", attrs: { underlineStyle: "single" } }] },
        { type: "text", text: " underline", marks: [{ type: "underline", attrs: { underlineStyle: "double" } }] },
        { type: "text", text: " plain" }
      ]
    }]
  });
  let state = EditorState.create({
    schema,
    doc: document,
    selection: TextSelection.create(document, 1, document.content.size - 1)
  });

  assert.equal(notepadSelectionUniformMarkPresence(state, "bold"), null);
  assert.equal(notepadSelectionUniformMarkPresence(state, "underline"), null);
  assert.equal(notepadSelectionUniformMarkPresence(state, "italic"), false);

  state = state.apply(state.tr.setSelection(TextSelection.create(state.doc, 2)));
  assert.equal(notepadSelectionUniformMarkPresence(state, "bold"), true);
  assert.equal(notepadSelectionUniformMarkPresence(state, "underline"), true);
  assert.equal(notepadSelectionUniformMarkPresence(state, "italic"), false);
});

test("Notepad Word mark toggles apply across a mixed selection and then remove uniformly", () => {
  const schema = getSchema(createNotepadSchemaExtensions());
  const first = "中文局部加粗与链接之外的标记必须保留。";
  const second = " English italic linked text remains governed.";
  const document = schema.nodeFromJSON({
    type: "doc",
    content: [{
      type: "paragraph",
      attrs: { nodeId: "uniform-mark-toggle" },
      content: [
        { type: "text", text: first, marks: [{ type: "bold" }, { type: "underline", attrs: { underlineStyle: "double" } }] },
        { type: "text", text: second, marks: [{ type: "italic" }, { type: "link", attrs: { href: "https://example.com/word-toggle" } }] }
      ]
    }]
  });
  let state = EditorState.create({
    schema,
    doc: document,
    selection: TextSelection.create(document, 1, document.content.size - 1)
  });

  const applyBold = notepadUniformMarkToggleTransaction(state, "bold");
  assert.ok(applyBold);
  state = state.apply(applyBold);
  assert.equal(notepadSelectionUniformMarkPresence(state, "bold"), true);
  assert.equal(state.doc.textContent, first + second);
  assert.equal(state.doc.child(0).child(0).marks.some((mark) => mark.type.name === "underline"), true);
  assert.equal(state.doc.child(0).child(1).marks.some((mark) => mark.type.name === "italic"), true);
  assert.equal(state.doc.child(0).child(1).marks.some((mark) => mark.type.name === "link"), true);

  const removeBold = notepadUniformMarkToggleTransaction(state, "bold");
  assert.ok(removeBold);
  state = state.apply(removeBold);
  assert.equal(notepadSelectionUniformMarkPresence(state, "bold"), false);
  assert.equal(state.doc.child(0).child(0).marks.some((mark) => mark.type.name === "underline"), true);
  assert.equal(state.doc.child(0).child(1).marks.some((mark) => mark.type.name === "italic"), true);
  assert.equal(state.doc.child(0).child(1).marks.some((mark) => mark.type.name === "link"), true);

  const applyItalic = notepadUniformMarkToggleTransaction(state, "italic");
  assert.ok(applyItalic);
  state = state.apply(applyItalic);
  assert.equal(notepadSelectionUniformMarkPresence(state, "italic"), true);
  assert.equal(state.doc.child(0).child(0).marks.some((mark) => mark.type.name === "underline"), true);
  assert.equal(state.doc.child(0).child(1).marks.some((mark) => mark.type.name === "link"), true);

  const removeItalic = notepadUniformMarkToggleTransaction(state, "italic");
  assert.ok(removeItalic);
  state = state.apply(removeItalic);
  assert.equal(notepadSelectionUniformMarkPresence(state, "italic"), false);
  assert.equal(state.doc.textContent, first + second);
  assert.equal(state.doc.child(0).child(0).marks.some((mark) => mark.type.name === "underline"), true);
  assert.equal(state.doc.child(0).child(1).marks.some((mark) => mark.type.name === "link"), true);
});

test("Notepad resolves only uniform paragraph attributes across a multi-paragraph selection", () => {
  const schema = getSchema(createNotepadSchemaExtensions());
  const document = schema.nodeFromJSON({
    type: "doc",
    content: [
      {
        type: "paragraph",
        attrs: {
          nodeId: "mixed-paragraph-one",
          paragraphStyle: "bodyFirstLine",
          textAlign: "center",
          compactSpacing: true,
          leftIndentMm: 12.5,
          lineSpacing: 1.5,
          spaceBeforePt: null,
          spaceAfterPt: 8,
          tabStops: [{ positionMm: 25, alignment: "left", leader: "none" }]
        },
        content: [{ type: "text", text: "First paragraph" }]
      },
      {
        type: "paragraph",
        attrs: {
          nodeId: "mixed-paragraph-two",
          paragraphStyle: "normal",
          textAlign: "right",
          compactSpacing: false,
          leftIndentMm: 25,
          lineSpacing: 2,
          spaceBeforePt: 12,
          spaceAfterPt: 8,
          tabStops: [{ positionMm: 25, alignment: "left", leader: "none" }]
        },
        content: [{ type: "text", text: "Second paragraph" }]
      }
    ]
  });
  let state = EditorState.create({ schema, doc: document, selection: new AllSelection(document) });

  assert.equal(notepadSelectionUniformParagraphAttribute(state, "paragraphStyle"), undefined);
  assert.equal(notepadSelectionUniformParagraphAttribute(state, "textAlign"), undefined);
  assert.equal(notepadSelectionUniformParagraphAttribute(state, "compactSpacing"), undefined);
  assert.equal(notepadSelectionUniformParagraphAttribute(state, "leftIndentMm"), undefined);
  assert.equal(notepadSelectionUniformParagraphAttribute(state, "lineSpacing"), undefined);
  assert.equal(notepadSelectionUniformParagraphAttribute(state, "spaceBeforePt"), undefined);
  assert.equal(notepadSelectionUniformParagraphAttribute(state, "spaceAfterPt"), 8);
  assert.deepEqual(notepadSelectionUniformParagraphAttribute(state, "tabStops"), [
    { positionMm: 25, alignment: "left", leader: "none" }
  ]);

  state = state.apply(state.tr.setSelection(TextSelection.create(state.doc, 2)));
  assert.equal(notepadSelectionUniformParagraphAttribute(state, "paragraphStyle"), "bodyFirstLine");
  assert.equal(notepadSelectionUniformParagraphAttribute(state, "textAlign"), "center");
  assert.equal(notepadSelectionUniformParagraphAttribute(state, "compactSpacing"), true);
  assert.equal(notepadSelectionUniformParagraphAttribute(state, "leftIndentMm"), 12.5);
  assert.equal(notepadSelectionUniformParagraphAttribute(state, "lineSpacing"), 1.5);
  assert.equal(notepadSelectionUniformParagraphAttribute(state, "spaceBeforePt"), null);
});

test("Notepad projects list kind and style across the complete top-level selection", () => {
  const schema = getSchema(createNotepadSchemaExtensions());
  const list = (nodeId: string, bulletStyle: "disc" | "square", text: string) => ({
    type: "bulletList",
    attrs: { nodeId, bulletStyle },
    content: [{
      type: "listItem",
      attrs: { nodeId: `${nodeId}-item` },
      content: [{
        type: "paragraph",
        attrs: { nodeId: `${nodeId}-paragraph` },
        content: [{ type: "text", text }]
      }]
    }]
  });
  const document = schema.nodeFromJSON({
    type: "doc",
    content: [
      list("uniform-list-first", "disc", "第一组项目符号"),
      list("uniform-list-second", "square", "Second governed bullet list"),
      { type: "paragraph", attrs: { nodeId: "uniform-list-boundary" } }
    ]
  });
  const state = EditorState.create({
    schema,
    doc: document,
    selection: new AllSelection(document)
  });

  assert.equal(notepadSelectionUniformListKind(state), "bulletList");
  assert.equal(notepadSelectionUniformListAttribute(state, "bulletList", "bulletStyle"), undefined);
  assert.equal(notepadSelectionUniformListAttribute(state, "orderedList", "numberingStyle"), undefined);

  const uniformStyle = notepadListStyleTransaction(state, "circle");
  assert.ok(uniformStyle);
  const next = state.apply(uniformStyle);
  assert.equal(notepadSelectionUniformListKind(next), "bulletList");
  assert.equal(notepadSelectionUniformListAttribute(next, "bulletList", "bulletStyle"), "circle");
  assert.equal(next.doc.textContent, document.textContent);

  const unwrapped = notepadAllSelectionListToggleTransaction(next, "bulletList");
  assert.ok(unwrapped);
  const unwrappedState = next.apply(unwrapped);
  assert.deepEqual(
    Array.from({ length: unwrappedState.doc.childCount }, (_, index) => unwrappedState.doc.child(index).type.name),
    ["paragraph", "paragraph", "paragraph"]
  );
  assert.equal(unwrappedState.doc.textContent, document.textContent);
  assert.equal(unwrappedState.selection instanceof AllSelection, true);
});

test("Notepad projects and applies multilevel numbering across independent ordered lists", () => {
  const schema = getSchema(createNotepadSchemaExtensions());
  const orderedList = (
    nodeId: string,
    numberingStyle: "upperRoman" | "lowerAlpha",
    multilevel: boolean,
    text: string,
    marks: Array<Record<string, unknown>>
  ) => ({
    type: "orderedList",
    attrs: {
      nodeId,
      start: 1,
      type: numberingStyle === "upperRoman" ? "I" : "a",
      numberingStyle,
      multilevel
    },
    content: [{
      type: "listItem",
      attrs: { nodeId: `${nodeId}-item` },
      content: [{
        type: "paragraph",
        attrs: { nodeId: `${nodeId}-paragraph` },
        content: [{ type: "text", text, marks }]
      }]
    }]
  });
  const firstText = "第一组受控编号保留加粗语义、原始标点和完整长文本。".repeat(8);
  const secondText = "The second ordered list preserves its governed link and long authored text. ".repeat(6);
  const document = schema.nodeFromJSON({
    type: "doc",
    content: [
      orderedList("mixed-ordered-first", "upperRoman", true, firstText, [{ type: "bold" }]),
      orderedList("mixed-ordered-second", "lowerAlpha", false, secondText, [{
        type: "link",
        attrs: { href: "https://example.com/mixed-multilevel" }
      }]),
      { type: "paragraph", attrs: { nodeId: "mixed-ordered-boundary" } }
    ]
  });
  const state = EditorState.create({ schema, doc: document, selection: new AllSelection(document) });

  assert.equal(notepadSelectionUniformListKind(state), "orderedList");
  assert.equal(notepadSelectionUniformListAttribute(state, "orderedList", "numberingStyle"), undefined);
  assert.equal(notepadSelectionUniformListAttribute(state, "orderedList", "type"), undefined);
  assert.equal(notepadSelectionUniformListAttribute(state, "orderedList", "multilevel"), undefined);

  const transaction = notepadMultilevelListTransaction(state);
  assert.ok(transaction);
  const next = state.apply(transaction);
  const lists: Array<Record<string, unknown>> = [];
  next.doc.forEach((node) => {
    if (node.type.name === "orderedList") lists.push(node.attrs);
  });
  assert.deepEqual(lists.map((attrs) => ({
    nodeId: attrs.nodeId,
    type: attrs.type,
    numberingStyle: attrs.numberingStyle,
    multilevel: attrs.multilevel
  })), [
    { nodeId: "mixed-ordered-first", type: "1", numberingStyle: "decimal", multilevel: true },
    { nodeId: "mixed-ordered-second", type: "1", numberingStyle: "decimal", multilevel: true }
  ]);
  assert.equal(notepadSelectionUniformListAttribute(next, "orderedList", "numberingStyle"), "decimal");
  assert.equal(notepadSelectionUniformListAttribute(next, "orderedList", "type"), "1");
  assert.equal(notepadSelectionUniformListAttribute(next, "orderedList", "multilevel"), true);
  assert.equal(next.doc.textContent, document.textContent);
  assert.equal(next.doc.nodeAt(0)?.firstChild?.firstChild?.firstChild?.marks.some((mark) => mark.type.name === "bold"), true);
  const secondListPosition = next.doc.child(0).nodeSize;
  assert.equal(next.doc.nodeAt(secondListPosition)?.firstChild?.firstChild?.firstChild?.marks
    .some((mark) => mark.type.name === "link" && mark.attrs.href === "https://example.com/mixed-multilevel"), true);
});

test("Notepad Word grow and shrink font preserve mixed bilingual run formatting", () => {
  const schema = getSchema(createNotepadSchemaExtensions());
  const first = "中文 10.5pt 与 English ";
  const second = "十四磅 14pt mixed text ";
  const third = "默认字号正文 2026";
  const originalText = first + second + third;
  const document = schema.nodeFromJSON({
    type: "doc",
    content: [{
      type: "paragraph",
      attrs: { nodeId: "mixed-font-size" },
      content: [
        {
          type: "text",
          text: first,
          marks: [
            { type: "bold" },
            { type: "textStyle", attrs: { fontSizePt: 10.5, color: "#1f5f99" } }
          ]
        },
        {
          type: "text",
          text: second,
          marks: [
            { type: "italic" },
            { type: "textStyle", attrs: { fontSizePt: 14, fontFamily: "microsoftYaHei" } }
          ]
        },
        {
          type: "text",
          text: third,
          marks: [{ type: "commentAnchor", attrs: { threadId: "font-comment" } }]
        }
      ]
    }]
  });
  let state = EditorState.create({
    schema,
    doc: document,
    selection: TextSelection.create(document, 1, document.content.size - 1)
  });

  const grow = notepadStepFontSizeTransaction(state, 1);
  assert.ok(grow);
  assert.equal(grow.getMeta("notepadFontSizeStep"), 1);
  state = state.apply(grow);
  assert.equal(state.doc.textContent, originalText);
  const runs = state.doc.child(0).content.content;
  assert.deepEqual(runs.map((node) => node.marks.find((mark) => mark.type.name === "textStyle")?.attrs.fontSizePt), [11, 16, 12]);
  assert.equal(runs[0].marks.some((mark) => mark.type.name === "bold"), true);
  assert.equal(runs[0].marks.find((mark) => mark.type.name === "textStyle")?.attrs.color, "#1f5f99");
  assert.equal(runs[1].marks.some((mark) => mark.type.name === "italic"), true);
  assert.equal(runs[1].marks.find((mark) => mark.type.name === "textStyle")?.attrs.fontFamily, "microsoftYaHei");
  assert.equal(runs[2].marks.find((mark) => mark.type.name === "commentAnchor")?.attrs.threadId, "font-comment");

  const shrink = notepadStepFontSizeTransaction(state, -1);
  assert.ok(shrink);
  state = state.apply(shrink);
  assert.deepEqual(state.doc.child(0).content.content.map((node) => (
    node.marks.find((mark) => mark.type.name === "textStyle")?.attrs.fontSizePt
  )), [10.5, 14, 11]);
  assert.equal(state.doc.textContent, originalText);
  assert.equal(notepadStepFontSizeTransaction(state, 0 as never), null);

  const maximumDocument = schema.nodeFromJSON({
    type: "doc",
    content: [{
      type: "paragraph",
      attrs: { nodeId: "maximum-font-size" },
      content: [{ type: "text", text: "最大字号", marks: [{ type: "textStyle", attrs: { fontSizePt: 96 } }] }]
    }]
  });
  const maximumState = EditorState.create({
    schema,
    doc: maximumDocument,
    selection: TextSelection.create(maximumDocument, 1, maximumDocument.content.size - 1)
  });
  assert.equal(notepadStepFontSizeTransaction(maximumState, 1), null);
});

test("Notepad Word one-point font nudges preserve mixed bilingual run formatting", () => {
  const schema = getSchema(createNotepadSchemaExtensions());
  const first = "中文 10.5pt 与 English ";
  const second = "十四磅 14pt mixed text ";
  const third = "默认字号正文 2026";
  const originalText = first + second + third;
  const document = schema.nodeFromJSON({
    type: "doc",
    content: [{
      type: "paragraph",
      attrs: { nodeId: "mixed-font-size-nudge" },
      content: [
        {
          type: "text",
          text: first,
          marks: [
            { type: "bold" },
            { type: "textStyle", attrs: { fontSizePt: 10.5, color: "#1f5f99" } }
          ]
        },
        {
          type: "text",
          text: second,
          marks: [
            { type: "italic" },
            { type: "textStyle", attrs: { fontSizePt: 14, fontFamily: "microsoftYaHei" } }
          ]
        },
        {
          type: "text",
          text: third,
          marks: [{ type: "commentAnchor", attrs: { threadId: "font-nudge-comment" } }]
        }
      ]
    }]
  });
  let state = EditorState.create({
    schema,
    doc: document,
    selection: TextSelection.create(document, 1, document.content.size - 1)
  });

  const grow = notepadNudgeFontSizeTransaction(state, 1);
  assert.ok(grow);
  assert.equal(grow.getMeta("notepadFontSizeNudge"), 1);
  state = state.apply(grow);
  const runs = state.doc.child(0).content.content;
  assert.deepEqual(runs.map((node) => node.marks.find((mark) => mark.type.name === "textStyle")?.attrs.fontSizePt), [11.5, 15, 12]);
  assert.equal(state.doc.textContent, originalText);
  assert.equal(runs[0].marks.some((mark) => mark.type.name === "bold"), true);
  assert.equal(runs[0].marks.find((mark) => mark.type.name === "textStyle")?.attrs.color, "#1f5f99");
  assert.equal(runs[1].marks.some((mark) => mark.type.name === "italic"), true);
  assert.equal(runs[1].marks.find((mark) => mark.type.name === "textStyle")?.attrs.fontFamily, "microsoftYaHei");
  assert.equal(runs[2].marks.find((mark) => mark.type.name === "commentAnchor")?.attrs.threadId, "font-nudge-comment");

  const shrink = notepadNudgeFontSizeTransaction(state, -1);
  assert.ok(shrink);
  state = state.apply(shrink);
  assert.deepEqual(state.doc.child(0).content.content.map((node) => (
    node.marks.find((mark) => mark.type.name === "textStyle")?.attrs.fontSizePt
  )), [10.5, 14, 11]);
  assert.equal(state.doc.textContent, originalText);
  assert.equal(notepadNudgeFontSizeTransaction(state, 0 as never), null);

  const minimumDocument = schema.nodeFromJSON({
    type: "doc",
    content: [{
      type: "paragraph",
      attrs: { nodeId: "minimum-font-size" },
      content: [{ type: "text", text: "最小字号", marks: [{ type: "textStyle", attrs: { fontSizePt: 6 } }] }]
    }]
  });
  const minimumState = EditorState.create({
    schema,
    doc: minimumDocument,
    selection: TextSelection.create(minimumDocument, 1, minimumDocument.content.size - 1)
  });
  assert.equal(notepadNudgeFontSizeTransaction(minimumState, -1), null);
});

test("Notepad character formatting patches preserve every mixed text run", () => {
  const schema = getSchema(createNotepadSchemaExtensions());
  const first = "中文十点五磅 10.5pt blue text ";
  const second = "十四磅 Microsoft YaHei red text ";
  const third = "默认字体链接 Link semantics 2026";
  const originalText = first + second + third;
  const document = schema.nodeFromJSON({
    type: "doc",
    content: [{
      type: "paragraph",
      attrs: { nodeId: "mixed-character-format" },
      content: [
        {
          type: "text",
          text: first,
          marks: [
            { type: "bold" },
            { type: "textStyle", attrs: { fontSizePt: 10.5, color: "#1f5f99", letterSpacingPt: 0.5 } }
          ]
        },
        {
          type: "text",
          text: second,
          marks: [
            { type: "italic" },
            { type: "textStyle", attrs: { fontFamily: "microsoftYaHei", fontSizePt: 14, color: "#c23030" } }
          ]
        },
        {
          type: "text",
          text: third,
          marks: [{ type: "link", attrs: { href: "https://example.com/mixed-format" } }]
        }
      ]
    }]
  });
  let state = EditorState.create({
    schema,
    doc: document,
    selection: TextSelection.create(document, 1, document.content.size - 1)
  });

  const color = notepadTextStyleTransaction(state, { color: "#287a45" });
  assert.ok(color);
  assert.equal(color.getMeta("notepadTextStyle"), true);
  state = state.apply(color);
  let runs = state.doc.child(0).content.content;
  assert.deepEqual(runs.map((node) => node.marks.find((mark) => mark.type.name === "textStyle")?.attrs.color), [
    "#287a45", "#287a45", "#287a45"
  ]);
  assert.deepEqual(runs.map((node) => node.marks.find((mark) => mark.type.name === "textStyle")?.attrs.fontSizePt), [
    10.5, 14, null
  ]);
  assert.equal(runs[0].marks.find((mark) => mark.type.name === "textStyle")?.attrs.letterSpacingPt, 0.5);
  assert.equal(runs[1].marks.find((mark) => mark.type.name === "textStyle")?.attrs.fontFamily, "microsoftYaHei");
  assert.equal(runs[0].marks.some((mark) => mark.type.name === "bold"), true);
  assert.equal(runs[1].marks.some((mark) => mark.type.name === "italic"), true);
  assert.equal(runs[2].marks.find((mark) => mark.type.name === "link")?.attrs.href, "https://example.com/mixed-format");

  const family = notepadTextStyleTransaction(state, { fontFamily: "arial" });
  assert.ok(family);
  state = state.apply(family);
  runs = state.doc.child(0).content.content;
  assert.deepEqual(runs.map((node) => node.marks.find((mark) => mark.type.name === "textStyle")?.attrs.fontFamily), [
    "arial", "arial", "arial"
  ]);
  assert.deepEqual(runs.map((node) => node.marks.find((mark) => mark.type.name === "textStyle")?.attrs.fontSizePt), [
    10.5, 14, null
  ]);

  const clearColor = notepadTextStyleTransaction(state, { color: null });
  assert.ok(clearColor);
  state = state.apply(clearColor);
  runs = state.doc.child(0).content.content;
  assert.deepEqual(runs.map((node) => node.marks.find((mark) => mark.type.name === "textStyle")?.attrs.color), [
    null, null, null
  ]);
  assert.deepEqual(runs.map((node) => node.marks.find((mark) => mark.type.name === "textStyle")?.attrs.fontSizePt), [
    10.5, 14, null
  ]);
  assert.equal(state.doc.textContent, originalText);
  assert.equal(notepadTextStyleTransaction(state, { color: null }), null);
  assert.equal(isNotepadDocumentTree(state.doc.toJSON()), true);
});

test("Notepad underline and strike patches preserve mixed line colors and styles", () => {
  const schema = getSchema(createNotepadSchemaExtensions());
  const first = "中文单下划线与单删除线 ";
  const second = "English double underline and strike ";
  const third = "未加线的链接文本 2026";
  const originalText = first + second + third;
  const document = schema.nodeFromJSON({
    type: "doc",
    content: [{
      type: "paragraph",
      attrs: { nodeId: "mixed-line-format" },
      content: [
        {
          type: "text",
          text: first,
          marks: [
            { type: "bold" },
            { type: "underline", attrs: { underlineStyle: "single", underlineColor: "#1f5f99" } },
            { type: "strike", attrs: { strikeStyle: "single", strikeColor: "#c23030" } }
          ]
        },
        {
          type: "text",
          text: second,
          marks: [
            { type: "italic" },
            { type: "underline", attrs: { underlineStyle: "double", underlineColor: "#c23030" } },
            { type: "strike", attrs: { strikeStyle: "double", strikeColor: "#1f5f99" } }
          ]
        },
        {
          type: "text",
          text: third,
          marks: [{ type: "link", attrs: { href: "https://example.com/line-format" } }]
        }
      ]
    }]
  });
  let state = EditorState.create({
    schema,
    doc: document,
    selection: TextSelection.create(document, 1, document.content.size - 1)
  });
  const lineAttributes = (type: "underline" | "strike") => state.doc.child(0).content.content.map((node) => {
    const mark = node.marks.find((candidate) => candidate.type.name === type);
    return mark ? { ...mark.attrs } : null;
  });

  const underlineColor = notepadUnderlineTransaction(state, { underlineColor: "#287a45" });
  assert.ok(underlineColor);
  state = state.apply(underlineColor);
  assert.deepEqual(lineAttributes("underline"), [
    { underlineStyle: "single", underlineColor: "#287a45" },
    { underlineStyle: "double", underlineColor: "#287a45" },
    null
  ]);

  const underlineStyle = notepadUnderlineTransaction(state, { underlineStyle: "double" });
  assert.ok(underlineStyle);
  state = state.apply(underlineStyle);
  assert.deepEqual(lineAttributes("underline"), [
    { underlineStyle: "double", underlineColor: "#287a45" },
    { underlineStyle: "double", underlineColor: "#287a45" },
    { underlineStyle: "double", underlineColor: null }
  ]);

  const strikeColor = notepadStrikeTransaction(state, { strikeColor: "#287a45" });
  assert.ok(strikeColor);
  state = state.apply(strikeColor);
  assert.deepEqual(lineAttributes("strike"), [
    { strikeStyle: "single", strikeColor: "#287a45" },
    { strikeStyle: "double", strikeColor: "#287a45" },
    null
  ]);

  const strikeStyle = notepadStrikeTransaction(state, { strikeStyle: "double" });
  assert.ok(strikeStyle);
  state = state.apply(strikeStyle);
  assert.deepEqual(lineAttributes("strike"), [
    { strikeStyle: "double", strikeColor: "#287a45" },
    { strikeStyle: "double", strikeColor: "#287a45" },
    { strikeStyle: "double", strikeColor: null }
  ]);
  assert.equal(state.doc.textContent, originalText);
  assert.equal(state.doc.child(0).content.content[0].marks.some((mark) => mark.type.name === "bold"), true);
  assert.equal(state.doc.child(0).content.content[1].marks.some((mark) => mark.type.name === "italic"), true);
  assert.equal(state.doc.child(0).content.content[2].marks.find((mark) => mark.type.name === "link")?.attrs.href, "https://example.com/line-format");
  assert.equal(isNotepadDocumentTree(state.doc.toJSON()), true);
});

test("Notepad format painter copies direct bilingual formatting without semantic anchors or text drift", () => {
  const schema = getSchema(createNotepadSchemaExtensions());
  const targetText = "平台治理正文需要保留中文字符、English operating terms、数字 2026 与审阅锚点；format painter 只能复制受治理的直接格式，不能复制评论、修订或命名样式。".repeat(4);
  assert.ok(targetText.length >= 300);
  const document = schema.nodeFromJSON({
    type: "doc",
    content: [
      {
        type: "paragraph",
        attrs: {
          nodeId: "format-source",
          paragraphStyle: "title",
          textAlign: "center",
          lineSpacing: 1.5,
          spaceAfterPt: 12,
          lineBreakMode: "keepWords",
          paragraphBackgroundColor: "#fff3cd",
          keepWithNext: true
        },
        content: [{
          type: "text",
          text: "源格式 Source formatting",
          marks: [
            { type: "bold" },
            { type: "textStyle", attrs: { fontFamily: "microsoftYaHei", fontSizePt: 14, color: "#1f5f99" } },
            { type: "commentAnchor", attrs: { threadId: "source-comment" } }
          ]
        }]
      },
      {
        type: "paragraph",
        attrs: {
          nodeId: "format-target",
          paragraphStyle: "normal",
          textAlign: "left",
          lineSpacing: 2,
          spaceAfterPt: 0,
          lineBreakMode: "standard",
          paragraphBackgroundColor: null,
          keepWithNext: false
        },
        content: [{
          type: "text",
          text: targetText,
          marks: [
            { type: "italic" },
            { type: "commentAnchor", attrs: { threadId: "target-comment" } }
          ]
        }]
      }
    ]
  });
  let state = EditorState.create({
    schema,
    doc: document,
    selection: TextSelection.create(document, 2)
  });
  const snapshot = captureNotepadFormatPainterSnapshot(state);
  assert.ok(snapshot);
  assert.deepEqual(snapshot.marks.map((mark) => mark.type), ["bold", "textStyle"]);
  assert.equal(snapshot.blockAttributes.lineSpacing, 1.5);
  assert.equal("paragraphStyle" in snapshot.blockAttributes, false);

  const targetStart = state.doc.child(0).nodeSize + 1;
  state = state.apply(state.tr.setSelection(TextSelection.create(
    state.doc,
    targetStart,
    targetStart + targetText.length
  )));
  const paint = applyNotepadFormatPainterTransaction(state, snapshot);
  assert.ok(paint);
  assert.equal(paint.getMeta("notepadFormatPainter"), true);
  state = state.apply(paint);

  const target = state.doc.child(1);
  assert.equal(target.textContent, targetText);
  assert.equal(target.attrs.nodeId, "format-target");
  assert.equal(target.attrs.paragraphStyle, "normal");
  assert.equal(target.attrs.textAlign, "center");
  assert.equal(target.attrs.lineSpacing, 1.5);
  assert.equal(target.attrs.spaceAfterPt, 12);
  assert.equal(target.attrs.lineBreakMode, "keepWords");
  assert.equal(target.attrs.paragraphBackgroundColor, "#fff3cd");
  assert.equal(target.attrs.keepWithNext, true);
  const markNames = target.child(0).marks.map((mark) => mark.type.name);
  assert.ok(markNames.includes("bold"));
  assert.ok(markNames.includes("textStyle"));
  assert.ok(markNames.includes("commentAnchor"));
  assert.equal(markNames.includes("italic"), false);
  assert.equal(target.child(0).marks.find((mark) => mark.type.name === "commentAnchor")?.attrs.threadId, "target-comment");
  const invalidBlock = applyNotepadFormatPainterTransaction(state, {
    ...snapshot,
    blockAttributes: { ...snapshot.blockAttributes, lineSpacing: 99 }
  });
  assert.equal(invalidBlock === null, true);
  const semanticMark = applyNotepadFormatPainterTransaction(state, {
    ...snapshot,
    marks: [{ type: "commentAnchor", attrs: { threadId: "must-not-copy" } }]
  });
  assert.equal(semanticMark === null, true);
  state = state.apply(state.tr.setSelection(TextSelection.create(state.doc, targetStart)));
  assert.equal(applyNotepadFormatPainterTransaction(state, snapshot), null);
});

test("Notepad clears all direct text formatting without removing governed semantic marks", () => {
  const schema = getSchema(createNotepadSchemaExtensions());
  const segments = [
    "中文加粗 Bold governance text 2026；",
    "斜体链接 Italic linked guidance；",
    "下划线修订 Underlined tracked insertion；",
    "删除线 Strike presentation；",
    "高亮文本 Highlighted bilingual content；",
    "代码与字体 Code and governed typography。"
  ].map((segment) => segment.repeat(3));
  const originalText = segments.join("");
  assert.ok(originalText.length >= 300);
  const document = schema.nodeFromJSON({
    type: "doc",
    content: [{
      type: "paragraph",
      attrs: { nodeId: "clear-direct-formatting" },
      content: [
        { type: "text", text: segments[0], marks: [{ type: "bold" }, { type: "commentAnchor", attrs: { threadId: "comment-1" } }] },
        { type: "text", text: segments[1], marks: [{ type: "italic" }, { type: "link", attrs: { href: "https://example.com/policy" } }] },
        { type: "text", text: segments[2], marks: [{ type: "underline", attrs: { underlineStyle: "double", underlineColor: "#1f5f99" } }, { type: "trackedInsertion", attrs: { changeId: "change-1" } }] },
        { type: "text", text: segments[3], marks: [{ type: "strike", attrs: { strikeStyle: "double", strikeColor: "#c23030" } }] },
        { type: "text", text: segments[4], marks: [{ type: "highlight", attrs: { color: "#fff2a8" } }] },
        { type: "text", text: segments[5], marks: [{ type: "code" }, { type: "textStyle", attrs: { fontFamily: "microsoftYaHei", fontSizePt: 14, color: "#287a45" } }] }
      ]
    }]
  });
  let state = EditorState.create({
    schema,
    doc: document,
    selection: TextSelection.create(document, 1, document.content.size - 1)
  });
  assert.equal(notepadSelectionHasDirectTextFormatting(state), true);
  const clear = notepadClearDirectTextFormattingTransaction(state);
  assert.ok(clear);
  assert.equal(clear.getMeta("notepadClearDirectTextFormatting"), true);
  state = state.apply(clear);
  assert.equal(state.doc.textContent, originalText);
  assert.equal(notepadSelectionHasDirectTextFormatting(state), false);
  const markNames = new Set<string>();
  state.doc.descendants((node) => node.marks.forEach((mark) => markNames.add(mark.type.name)));
  assert.deepEqual([...markNames].sort(), ["commentAnchor", "link", "trackedInsertion"]);
  assert.equal(isNotepadDocumentTree(state.doc.toJSON()), true);
});

test("Notepad clipboard preserves governed rich text while isolating review semantics", () => {
  const schema = getSchema(createNotepadSchemaExtensions());
  const sourceText = "治理要求 Governance requirement";
  const targetText = "平台业务文本需要同时容纳中文条款、English operating guidance、数字 2026 与审阅上下文，并在复制粘贴后保持字符、段落和排版稳定。The governed clipboard keeps rich presentation inside Notepad while preventing comment and tracked-change authority from spreading with copied text. ".repeat(3);
  assert.ok(targetText.length >= 300);
  const document = schema.nodeFromJSON({
    type: "doc",
    content: [
      {
        type: "paragraph",
        attrs: { nodeId: "clipboard-source" },
        content: [{
          type: "text",
          text: sourceText,
          marks: [
            { type: "bold" },
            { type: "textStyle", attrs: { fontFamily: "microsoftYaHei", color: "#1f5f99" } },
            { type: "commentAnchor", attrs: { threadId: "source-comment" } }
          ]
        }]
      },
      {
        type: "paragraph",
        attrs: { nodeId: "clipboard-target" },
        content: [{ type: "text", text: targetText, marks: [{ type: "italic" }] }]
      }
    ]
  });
  let state = EditorState.create({
    schema,
    doc: document,
    selection: TextSelection.create(document, 1, 1 + sourceText.length),
    plugins: [createNotepadStableNodeIdPlugin()]
  });
  const snapshot = captureNotepadClipboardSnapshot(state);
  assert.ok(snapshot);
  assert.equal(snapshot.plainText, sourceText);
  assert.equal(snapshot.richPasteAllowed, true);

  const targetStart = state.doc.child(0).nodeSize + 1;
  state = state.apply(state.tr.setSelection(TextSelection.create(
    state.doc,
    targetStart,
    targetStart + "平台业务文本".length
  )));
  const paste = applyNotepadClipboardSnapshotTransaction(state, snapshot);
  assert.ok(paste);
  assert.equal(paste.getMeta("notepadClipboardPaste"), true);
  state = state.applyTransaction(paste).state;

  const target = state.doc.child(1);
  assert.equal(target.textContent, `${sourceText}${targetText.slice("平台业务文本".length)}`);
  assert.equal(target.attrs.nodeId, "clipboard-target");
  const pastedMarks = target.child(0).marks.map((mark) => mark.type.name);
  assert.ok(pastedMarks.includes("bold"));
  assert.ok(pastedMarks.includes("textStyle"));
  assert.equal(pastedMarks.includes("commentAnchor"), false);
  assert.equal(pastedMarks.includes("italic"), false);
  assert.equal(isNotepadDocumentTree(state.doc.toJSON()), true);

  const forged = applyNotepadClipboardSnapshotTransaction(state, {
    slice: snapshot.slice,
    plainText: sourceText,
    richPasteAllowed: true
  });
  assert.equal(forged === null, true);
});

test("Notepad clipboard plain-text projection omits tracked deletions and refuses rich semantic paste", () => {
  const schema = getSchema(createNotepadSchemaExtensions());
  const document = schema.nodeFromJSON({
    type: "doc",
    content: [{
      type: "paragraph",
      attrs: { nodeId: "clipboard-tracked-change" },
      content: [
        { type: "text", text: "原方案 old plan", marks: [{ type: "trackedDeletion", attrs: { changeId: "change-1" } }] },
        { type: "text", text: "新方案 new plan", marks: [{ type: "trackedInsertion", attrs: { changeId: "change-1" } }] }
      ]
    }]
  });
  const state = EditorState.create({
    schema,
    doc: document,
    selection: TextSelection.create(document, 1, document.content.size - 1)
  });
  const snapshot = captureNotepadClipboardSnapshot(state);
  assert.ok(snapshot);
  assert.equal(snapshot.plainText, "新方案 new plan");
  assert.equal(snapshot.richPasteAllowed, false);
  assert.equal(applyNotepadClipboardSnapshotTransaction(state, snapshot), null);
});

test("Notepad external clipboard admits governed presentation and rejects semantic or mismatched rich text", () => {
  const schema = getSchema(createNotepadSchemaExtensions());
  const targetText = "替换此处 Replace this governed target";
  const document = schema.nodeFromJSON({
    type: "doc",
    content: [{
      type: "paragraph",
      attrs: { nodeId: "external-rich-target" },
      content: [{ type: "text", text: targetText, marks: [{ type: "italic" }] }]
    }]
  });
  let state = EditorState.create({
    schema,
    doc: document,
    selection: TextSelection.create(document, 1, 1 + targetText.length),
    plugins: [createNotepadStableNodeIdPlugin()]
  });
  const richText = "外部加粗 External rich text 2026";
  const richSlice = Slice.fromJSON(schema, {
    content: [{
      type: "text",
      text: richText,
      marks: [
        { type: "bold" },
        { type: "textStyle", attrs: { fontFamily: "arial", fontSizePt: 14, color: "#c23030" } },
        { type: "link", attrs: { href: "https://example.com/policy", target: "_blank", rel: "noopener noreferrer" } }
      ]
    }],
    openStart: 0,
    openEnd: 0
  });
  const external = captureNotepadExternalClipboardSnapshot(state, richSlice, richText);
  assert.ok(external);
  const paste = applyNotepadClipboardSnapshotTransaction(state, external);
  assert.ok(paste);
  assert.equal(paste.getMeta("notepadClipboardPaste"), true);
  state = state.applyTransaction(paste).state;
  const target = state.doc.child(0);
  assert.equal(target.attrs.nodeId, "external-rich-target");
  assert.equal(target.textContent, richText);
  const markNames = target.child(0).marks.map((mark) => mark.type.name);
  assert.ok(markNames.includes("bold"));
  assert.ok(markNames.includes("textStyle"));
  assert.ok(markNames.includes("link"));
  assert.equal(markNames.includes("italic"), false);
  assert.equal(isNotepadDocumentTree(state.doc.toJSON()), true);

  assert.equal(captureNotepadExternalClipboardSnapshot(state, richSlice, "different plain text"), null);
  const semanticSlice = Slice.fromJSON(schema, {
    content: [{
      type: "text",
      text: richText,
      marks: [{ type: "commentAnchor", attrs: { threadId: "forged-comment" } }]
    }],
    openStart: 0,
    openEnd: 0
  });
  assert.equal(captureNotepadExternalClipboardSnapshot(state, semanticSlice, richText), null);
  const privilegedSlice = Slice.fromJSON(schema, {
    content: [{ type: "bookmark", attrs: { nodeId: null, bookmarkId: "forged", name: "forged" } }],
    openStart: 0,
    openEnd: 0
  });
  assert.equal(captureNotepadExternalClipboardSnapshot(state, privilegedSlice, ""), null);
  const forgedParagraphPresentation = Slice.fromJSON(schema, {
    content: [{
      type: "paragraph",
      attrs: { nodeId: "forged-node-id", paragraphStyle: "title", textAlign: "center" },
      content: [{ type: "text", text: "External centered paragraph" }]
    }],
    openStart: 0,
    openEnd: 0
  });
  const projectedParagraph = captureNotepadExternalClipboardSnapshot(
    state,
    forgedParagraphPresentation,
    "External centered paragraph"
  );
  assert.ok(projectedParagraph);
  assert.equal(JSON.stringify(projectedParagraph.slice).includes("forged-node-id"), false);
  assert.equal(JSON.stringify(projectedParagraph.slice).includes("paragraphStyle"), false);
  assert.equal(JSON.stringify(projectedParagraph.slice).includes('"textAlign":"center"'), true);
});

test("Notepad table formatting preserves bilingual cell content and stable ids", () => {
  const schema = getSchema(createNotepadSchemaExtensions());
  const document = schema.nodeFromJSON({
    type: "doc",
    content: [{
      type: "table",
      attrs: { nodeId: "service-table" },
      content: [{
        type: "tableRow",
        attrs: { nodeId: "service-header-row" },
        content: [
          {
            type: "tableHeader",
            attrs: { nodeId: "service-name-header" },
            content: [{
              type: "paragraph",
              attrs: { nodeId: "service-name-label" },
              content: [{ type: "text", text: "服务项目 Service item" }]
            }]
          },
          {
            type: "tableHeader",
            attrs: { nodeId: "service-level-header" },
            content: [{
              type: "paragraph",
              attrs: { nodeId: "service-level-label" },
              content: [{ type: "text", text: "响应目标 Response target: 99.9%" }]
            }]
          }
        ]
      }]
    }]
  });
  let state = EditorState.create({
    schema,
    doc: document,
    selection: TextSelection.create(document, 4)
  });

  const format = notepadTableFormatTransaction(state, {
    tableStyle: "headerAccent",
    layoutMode: "auto",
    widthPct: 90,
    alignment: "right",
    leftIndentMm: 12.5,
    cellSpacingPt: 4,
    repeatHeaderRows: false,
    allowRowBreakAcrossPages: false
  });
  assert.ok(format);
  state = state.apply(format);
  const table = state.doc.child(0);
  assert.equal(table.attrs.tableStyle, "headerAccent");
  assert.equal(table.attrs.layoutMode, "auto");
  assert.equal(table.attrs.widthPct, 90);
  assert.equal(table.attrs.alignment, "right");
  assert.equal(table.attrs.leftIndentMm, 12.5);
  assert.equal(table.attrs.cellSpacingPt, 4);
  assert.equal(table.attrs.repeatHeaderRows, false);
  assert.equal(table.attrs.allowRowBreakAcrossPages, false);
  assert.equal(table.attrs.nodeId, "service-table");
  assert.equal(table.textContent, "服务项目 Service item响应目标 Response target: 99.9%");
  assert.equal(isNotepadDocumentTree(state.doc.toJSON()), true);

  const reset = notepadTableFormatTransaction(state, {
    tableStyle: null,
    layoutMode: null,
    widthPct: null,
    alignment: null,
    leftIndentMm: null,
    cellSpacingPt: null,
    repeatHeaderRows: null,
    allowRowBreakAcrossPages: null
  });
  assert.ok(reset);
  state = state.apply(reset);
  assert.equal(state.doc.child(0).attrs.tableStyle, "plainGrid");
  assert.equal(state.doc.child(0).attrs.layoutMode, "fixed");
  assert.equal(state.doc.child(0).attrs.widthPct, 100);
  assert.equal(state.doc.child(0).attrs.alignment, "left");
  assert.equal(state.doc.child(0).attrs.leftIndentMm, 0);
  assert.equal(state.doc.child(0).attrs.cellSpacingPt, 0);
  assert.equal(state.doc.child(0).attrs.repeatHeaderRows, true);
  assert.equal(state.doc.child(0).attrs.allowRowBreakAcrossPages, true);
});

test("Notepad cell formatting applies to a bilingual multi-cell selection without changing text", () => {
  const schema = getSchema(createNotepadSchemaExtensions());
  const document = schema.nodeFromJSON({
    type: "doc",
    content: [{
      type: "table",
      attrs: { nodeId: "bilingual-table" },
      content: [{
        type: "tableRow",
        attrs: { nodeId: "bilingual-row" },
        content: [
          {
            type: "tableCell",
            attrs: { nodeId: "cn-cell" },
            content: [{
              type: "paragraph",
              attrs: { nodeId: "cn-text" },
              content: [{ type: "text", text: "已完成 Completed" }]
            }]
          },
          {
            type: "tableCell",
            attrs: { nodeId: "en-cell" },
            content: [{
              type: "paragraph",
              attrs: { nodeId: "en-text" },
              content: [{ type: "text", text: "待复核 Pending review" }]
            }]
          }
        ]
      }]
    }]
  });
  const firstCell = document.child(0).child(0).child(0);
  let state = EditorState.create({
    schema,
    doc: document,
    selection: TextSelection.create(document, 4, 4 + firstCell.nodeSize)
  });

  const format = notepadTableCellFormatTransaction(state, {
    align: "center",
    wrapText: false,
    verticalAlign: "middle",
    textDirection: "verticalRl",
    backgroundColor: "#d9ecff",
    borderStyle: "double",
    borderColor: "#1f4b7a",
    borderWidthPt: 1.5,
    borderSides: ["top", "bottom"],
    paddingTopPt: 4,
    paddingRightPt: 8,
    paddingBottomPt: 12,
    paddingLeftPt: 16
  });
  assert.ok(format);
  state = state.apply(format);
  const cells = state.doc.child(0).child(0);
  assert.equal(cells.child(0).attrs.verticalAlign, "middle");
  assert.equal(cells.child(0).attrs.align, "center");
  assert.equal(cells.child(1).attrs.align, "center");
  assert.equal(cells.child(0).attrs.wrapText, false);
  assert.equal(cells.child(1).attrs.wrapText, false);
  assert.equal(cells.child(1).attrs.verticalAlign, "middle");
  assert.equal(cells.child(0).attrs.textDirection, "verticalRl");
  assert.equal(cells.child(1).attrs.textDirection, "verticalRl");
  assert.equal(cells.child(0).attrs.backgroundColor, "#d9ecff");
  assert.equal(cells.child(1).attrs.backgroundColor, "#d9ecff");
  for (const cell of [cells.child(0), cells.child(1)]) {
    assert.equal(cell.attrs.paddingTopPt, 4);
    assert.equal(cell.attrs.paddingRightPt, 8);
    assert.equal(cell.attrs.paddingBottomPt, 12);
    assert.equal(cell.attrs.paddingLeftPt, 16);
    assert.equal(cell.attrs.borderStyle, "double");
    assert.equal(cell.attrs.borderColor, "#1f4b7a");
    assert.equal(cell.attrs.borderWidthPt, 1.5);
    assert.deepEqual(cell.attrs.borderSides, ["top", "bottom"]);
  }
  assert.equal(cells.child(0).attrs.nodeId, "cn-cell");
  assert.equal(cells.child(1).attrs.nodeId, "en-cell");
  assert.equal(state.doc.textContent, "已完成 Completed待复核 Pending review");

  const rowFormat = notepadTableRowFormatTransaction(state, { minimumHeightPt: 36 });
  assert.ok(rowFormat);
  state = state.apply(rowFormat);
  assert.equal(state.doc.child(0).child(0).attrs.minimumHeightPt, 36);
  assert.equal(notepadTableRowFormatTransaction(state, { minimumHeightPt: 9.5 }), null);

  const clearFill = notepadTableCellFormatTransaction(state, { backgroundColor: null });
  assert.ok(clearFill);
  state = state.apply(clearFill);
  assert.equal(state.doc.child(0).child(0).child(0).attrs.backgroundColor, null);
  assert.equal(state.doc.child(0).child(0).child(1).attrs.backgroundColor, null);
  assert.equal(isNotepadDocumentTree(state.doc.toJSON()), true);
});

test("Notepad merges and splits bilingual cells while repairing persisted cell identities", () => {
  const schema = getSchema(createNotepadSchemaExtensions());
  const document = schema.nodeFromJSON({
    type: "doc",
    content: [{
      type: "table",
      attrs: { nodeId: "decision-table" },
      content: [{
        type: "tableRow",
        attrs: { nodeId: "decision-row" },
        content: [
          {
            type: "tableCell",
            attrs: { nodeId: "decision-cn" },
            content: [{
              type: "paragraph",
              attrs: { nodeId: "decision-cn-text" },
              content: [{ type: "text", text: "批准 Approved" }]
            }]
          },
          {
            type: "tableCell",
            attrs: { nodeId: "decision-en" },
            content: [{
              type: "paragraph",
              attrs: { nodeId: "decision-en-text" },
              content: [{ type: "text", text: "复核 Review required" }]
            }]
          }
        ]
      }]
    }]
  });
  const firstCellPosition = 2;
  const secondCellPosition = firstCellPosition + document.child(0).child(0).child(0).nodeSize;
  let state = EditorState.create({
    schema,
    doc: document,
    selection: CellSelection.create(document, firstCellPosition, secondCellPosition),
    plugins: [createNotepadStableNodeIdPlugin()]
  });

  let mergeTransaction: Parameters<NonNullable<Parameters<typeof mergeCells>[1]>>[0] | null = null;
  assert.equal(mergeCells(state, (transaction) => { mergeTransaction = transaction; }), true);
  assert.ok(mergeTransaction);
  state = state.applyTransaction(mergeTransaction).state;
  const merged = state.doc.child(0).child(0).child(0);
  assert.equal(state.doc.child(0).child(0).childCount, 1);
  assert.equal(merged.attrs.colspan, 2);
  assert.equal(merged.textContent, "批准 Approved复核 Review required");
  assert.equal(merged.attrs.nodeId, "decision-cn");

  state = state.apply(state.tr.setSelection(TextSelection.create(state.doc, 4)));
  let splitTransaction: Parameters<NonNullable<Parameters<typeof splitCell>[1]>>[0] | null = null;
  assert.equal(splitCell(state, (transaction) => { splitTransaction = transaction; }), true);
  assert.ok(splitTransaction);
  state = state.applyTransaction(splitTransaction).state;
  const splitRow = state.doc.child(0).child(0);
  assert.equal(splitRow.childCount, 2);
  assert.equal(splitRow.child(0).attrs.colspan, 1);
  assert.equal(splitRow.child(1).attrs.colspan, 1);
  assert.notEqual(splitRow.child(0).attrs.nodeId, splitRow.child(1).attrs.nodeId);
  assert.equal(state.doc.textContent, "批准 Approved复核 Review required");
  assert.equal(isNotepadDocumentTree(state.doc.toJSON()), true);
});

test("Notepad refreshes a semantic bilingual table of contents without rewriting headings", () => {
  const schema = getSchema(createNotepadSchemaExtensions());
  const document = schema.nodeFromJSON({
    type: "doc",
    content: [
      {
        type: "tableOfContents",
        attrs: {
          nodeId: "toc-1",
          title: "目录 Contents",
          maxLevel: 2,
          includePageNumbers: true,
          entries: []
        }
      },
      {
        type: "heading",
        attrs: { nodeId: "overview-heading", level: 1 },
        content: [{ type: "text", text: "项目概览 Project overview" }]
      },
      {
        type: "heading",
        attrs: { nodeId: "policy-heading", level: 2 },
        content: [{ type: "text", text: "治理策略 Governance policy" }]
      }
    ]
  });
  const state = EditorState.create({ schema, doc: document });
  const transaction = notepadTableOfContentsTransaction(state, [
    { targetNodeId: "overview-heading", title: "项目概览 Project overview", level: 1, pageNumber: 1 },
    { targetNodeId: "policy-heading", title: "治理策略 Governance policy", level: 2, pageNumber: 2 },
    { targetNodeId: "detail-heading", title: "实施细节 Implementation detail", level: 3, pageNumber: 3 }
  ]);
  assert.ok(transaction);
  const next = state.apply(transaction).doc;
  assert.equal(next.child(0).attrs.entries.length, 2);
  assert.equal(next.child(0).attrs.entries[1].title, "治理策略 Governance policy");
  assert.equal(next.child(1).textContent, "项目概览 Project overview");
  assert.equal(next.child(1).attrs.nodeId, "overview-heading");
  assert.equal(isNotepadDocumentTree(next.toJSON()), true);
});

test("Notepad refreshes figure and table indexes without rewriting caption nodes", () => {
  const schema = getSchema(createNotepadSchemaExtensions());
  const document = schema.nodeFromJSON({
    type: "doc",
    content: [
      {
        type: "captionIndex",
        attrs: { nodeId: "figure-index", captionKind: "figure", title: "插图目录 List of Figures", entries: [] }
      },
      {
        type: "captionIndex",
        attrs: { nodeId: "table-index", captionKind: "table", title: "表格目录 List of Tables", entries: [] }
      },
      {
        type: "caption",
        attrs: { nodeId: "figure-architecture", captionKind: "figure", number: 1 },
        content: [{ type: "text", text: "系统总体架构 System architecture" }]
      },
      {
        type: "caption",
        attrs: { nodeId: "table-sla", captionKind: "table", number: 1 },
        content: [{ type: "text", text: "服务等级指标 Service-level metrics" }]
      }
    ]
  });
  const state = EditorState.create({ schema, doc: document });
  const transaction = notepadCaptionIndexTransaction(state, {
    figure: [{ targetNodeId: "figure-architecture", number: 1, title: "系统总体架构 System architecture", pageNumber: 2 }],
    table: [{ targetNodeId: "table-sla", number: 1, title: "服务等级指标 Service-level metrics", pageNumber: 3 }],
    equation: []
  });
  assert.ok(transaction);
  const next = state.apply(transaction).doc;
  assert.equal(next.child(0).attrs.entries[0].pageNumber, 2);
  assert.equal(next.child(1).attrs.entries[0].title, "服务等级指标 Service-level metrics");
  assert.equal(next.child(2).textContent, "系统总体架构 System architecture");
  assert.equal(next.child(2).attrs.nodeId, "figure-architecture");
  assert.equal(isNotepadDocumentTree(next.toJSON()), true);
});

test("Notepad pagination rules update the selected top-level node through a transaction", () => {
  const schema = getSchema(createNotepadSchemaExtensions());
  const document = schema.nodeFromJSON({
    type: "doc",
    content: [
      {
        type: "heading",
        attrs: { nodeId: "heading-1", level: 1 },
        content: [{ type: "text", text: "Heading" }]
      },
      {
        type: "paragraph",
        attrs: { nodeId: "paragraph-1" },
        content: [{ type: "text", text: "Body" }]
      }
    ]
  });
  let state = EditorState.create({
    schema,
    doc: document,
    selection: TextSelection.create(document, 1)
  });

  assert.equal(state.doc.child(0).attrs.keepLinesTogether, true);
  assert.equal(state.doc.child(0).attrs.keepWithNext, true);
  assert.equal(state.doc.child(0).attrs.pageBreakBefore, false);
  const headingTransaction = notepadPaginationRuleTransaction(state, "keepWithNext", false);
  assert.ok(headingTransaction);
  state = state.apply(headingTransaction);
  assert.equal(state.doc.child(0).attrs.keepWithNext, false);

  const paragraphPosition = state.doc.child(0).nodeSize;
  state = state.apply(state.tr.setSelection(TextSelection.create(state.doc, paragraphPosition + 1)));
  assert.equal(state.doc.child(1).attrs.keepLinesTogether, false);
  assert.equal(state.doc.child(1).attrs.widowOrphanControl, true);
  assert.equal(state.doc.child(1).attrs.pageBreakBefore, false);
  const paragraphTransaction = notepadPaginationRuleTransaction(state, "keepLinesTogether", true);
  assert.ok(paragraphTransaction);
  state = state.apply(paragraphTransaction);
  assert.equal(state.doc.child(1).attrs.keepLinesTogether, true);
  const pageBreakBeforeTransaction = notepadPaginationRuleTransaction(state, "pageBreakBefore", true);
  assert.ok(pageBreakBeforeTransaction);
  state = state.apply(pageBreakBeforeTransaction);
  assert.equal(state.doc.child(1).attrs.pageBreakBefore, true);
  assert.equal(isNotepadDocumentTree(state.doc.toJSON()), true);
});

test("Notepad paragraph layout applies pagination rules atomically across selected blocks", () => {
  const schema = getSchema(createNotepadSchemaExtensions());
  const document = schema.nodeFromJSON({
    type: "doc",
    content: [
      {
        type: "heading",
        attrs: { nodeId: "paragraph-layout-heading", level: 1 },
        content: [{ type: "text", text: "项目建议 Project proposal" }]
      },
      {
        type: "paragraph",
        attrs: { nodeId: "paragraph-layout-body" },
        content: [{ type: "text", text: "正文段落 Body paragraph" }]
      },
      {
        type: "paragraph",
        attrs: { nodeId: "paragraph-layout-outside" },
        content: [{ type: "text", text: "范围之外 Outside selection" }]
      }
    ]
  });
  const thirdStart = document.child(0).nodeSize + document.child(1).nodeSize;
  const state = EditorState.create({
    schema,
    doc: document,
    selection: TextSelection.create(document, 1, thirdStart - 1)
  });
  const transaction = notepadParagraphLayoutTransaction(
    state,
    "justify",
    { spaceAfterPt: 8 },
    {
      keepLinesTogether: true,
      keepWithNext: true,
      widowOrphanControl: false,
      pageBreakBefore: true
    }
  );
  assert.ok(transaction);
  const next = state.apply(transaction).doc;
  for (const node of [next.child(0), next.child(1)]) {
    assert.equal(node.attrs.textAlign, "justify");
    assert.equal(node.attrs.spaceAfterPt, 8);
    assert.equal(node.attrs.keepLinesTogether, true);
    assert.equal(node.attrs.keepWithNext, true);
    assert.equal(node.attrs.widowOrphanControl, false);
    assert.equal(node.attrs.pageBreakBefore, true);
  }
  assert.equal(next.child(2).attrs.textAlign, null);
  assert.equal(next.child(2).attrs.spaceAfterPt, null);
  assert.equal(next.child(2).attrs.keepLinesTogether, false);
  assert.equal(next.child(2).attrs.keepWithNext, false);
  assert.equal(next.child(2).attrs.widowOrphanControl, true);
  assert.equal(next.child(2).attrs.pageBreakBefore, false);
  assert.equal(isNotepadDocumentTree(next.toJSON()), true);
});

test("Notepad paragraph layout can patch one property without flattening mixed alignment", () => {
  const schema = getSchema(createNotepadSchemaExtensions());
  const document = schema.nodeFromJSON({
    type: "doc",
    content: [
      {
        type: "paragraph",
        attrs: { nodeId: "paragraph-layout-center", textAlign: "center", spaceAfterPt: 8 },
        content: [{ type: "text", text: "Centered paragraph" }]
      },
      {
        type: "paragraph",
        attrs: { nodeId: "paragraph-layout-right", textAlign: "right", spaceAfterPt: 18 },
        content: [{ type: "text", text: "Right-aligned paragraph" }]
      }
    ]
  });
  const state = EditorState.create({ schema, doc: document, selection: new AllSelection(document) });
  const transaction = notepadParagraphLayoutTransaction(state, null, { spaceAfterPt: 24 });
  assert.ok(transaction);
  const next = state.apply(transaction).doc;
  assert.equal(next.child(0).attrs.textAlign, "center");
  assert.equal(next.child(1).attrs.textAlign, "right");
  assert.equal(next.child(0).attrs.spaceAfterPt, 24);
  assert.equal(next.child(1).attrs.spaceAfterPt, 24);
});

test("Notepad paragraph formatting applies one bounded transaction to mixed-language blocks", () => {
  const schema = getSchema(createNotepadSchemaExtensions());
  const document = schema.nodeFromJSON({
    type: "doc",
    content: [
      {
        type: "heading",
        attrs: { nodeId: "heading-layout", level: 1 },
        content: [{ type: "text", text: "项目建议 Project Proposal" }]
      },
      {
        type: "paragraph",
        attrs: { nodeId: "paragraph-layout" },
        content: [{ type: "text", text: "数据治理 Data Governance，金额 ¥1,234.56。" }]
      },
      {
        type: "paragraph",
        attrs: { nodeId: "paragraph-outside" },
        content: [{ type: "text", text: "保持默认 Keep default" }]
      }
    ]
  });
  const secondStart = document.child(0).nodeSize;
  const thirdStart = secondStart + document.child(1).nodeSize;
  let state = EditorState.create({
    schema,
    doc: document,
    selection: TextSelection.create(document, 1, thirdStart - 1)
  });

  const format = notepadParagraphFormatTransaction(state, {
    lineSpacing: 1.5,
    spaceAfterPt: 8,
    leftIndentMm: 7.4,
    firstLineIndentMm: 7.4
  });
  assert.ok(format);
  state = state.apply(format);
  assert.equal(state.doc.child(0).attrs.lineSpacing, 1.5);
  assert.equal(state.doc.child(1).attrs.spaceAfterPt, 8);
  assert.equal(state.doc.child(1).attrs.firstLineIndentMm, 7.4);
  assert.equal(state.doc.child(2).attrs.lineSpacing, null);
  assert.equal(isNotepadDocumentTree(state.doc.toJSON()), true);

  assert.equal(notepadParagraphFormatTransaction(state, { lineSpacing: 0.95 }), null);
  assert.equal(notepadParagraphFormatTransaction(state, { leftIndentMm: 7.45 }), null);

  const cursorState = state.apply(state.tr.setSelection(TextSelection.create(state.doc, secondStart + 1)));
  const exact = notepadParagraphFormatTransaction(cursorState, {
    lineSpacingMode: "exact",
    exactLineSpacingPt: 20,
    paragraphDirection: "rtl",
    justificationMode: "interCharacter",
    lastLineAlignment: "center",
    compactSpacing: true
  });
  assert.ok(exact);
  const exactState = cursorState.apply(exact);
  assert.equal(exactState.doc.child(1).attrs.lineSpacing, null);
  assert.equal(exactState.doc.child(1).attrs.lineSpacingMode, "exact");
  assert.equal(exactState.doc.child(1).attrs.exactLineSpacingPt, 20);
  assert.equal(exactState.doc.child(1).attrs.paragraphDirection, "rtl");
  assert.equal(exactState.doc.child(1).attrs.justificationMode, "interCharacter");
  assert.equal(exactState.doc.child(1).attrs.lastLineAlignment, "center");
  assert.equal(exactState.doc.child(1).attrs.compactSpacing, true);
  assert.equal(notepadParagraphFormatTransaction(exactState, {
    lineSpacingMode: "exact", exactLineSpacingPt: 7.5
  }), null);
  const clear = notepadParagraphFormatTransaction(exactState, {
    lineSpacing: null,
    lineSpacingMode: null,
    exactLineSpacingPt: null,
    paragraphDirection: null,
    justificationMode: null,
    lastLineAlignment: null,
    compactSpacing: null,
    spaceAfterPt: null,
    leftIndentMm: null,
    firstLineIndentMm: null
  });
  assert.ok(clear);
  state = exactState.apply(clear);
  assert.equal(state.doc.child(1).attrs.lineSpacing, null);
  assert.equal(state.doc.child(0).attrs.lineSpacing, 1.5);
});

test("Notepad Ctrl+Q clears direct paragraph formatting while preserving styles and semantics", () => {
  const schema = getSchema(createNotepadSchemaExtensions());
  const bodyText = "中文正文与 English policy text、数字 2026、批注和命名样式必须完整保留。".repeat(5);
  const headingText = "治理标题 Governance heading";
  const listText = "列表正文 List paragraph";
  const originalText = bodyText + headingText + listText;
  const document = schema.nodeFromJSON({
    type: "doc",
    content: [
      {
        type: "paragraph",
        attrs: {
          nodeId: "clear-paragraph-body",
          paragraphStyle: "bodyFirstLine",
          textAlign: "center",
          lineSpacing: 2,
          lineSpacingMode: "exact",
          exactLineSpacingPt: 24,
          paragraphDirection: "ltr",
          justificationMode: "interCharacter",
          lastLineAlignment: "center",
          compactSpacing: true,
          spaceBeforePt: 12,
          spaceAfterPt: 18,
          leftIndentMm: 25,
          rightIndentMm: 8,
          firstLineIndentMm: -10,
          tabIntervalMm: 20,
          dropCapMode: "dropped",
          dropCapLines: 3,
          lineBreakMode: "keepWords",
          hyphenation: "auto",
          textWrapStyle: "pretty",
          cjkPunctuationSpacing: "trimStart",
          cjkTextAutospace: "none",
          cjkLineBreakRule: "strict",
          paragraphBackgroundColor: "#fff3cd",
          paragraphBorderStyle: "solid",
          paragraphBorderColor: "#1f5f99",
          paragraphBorderWidthPt: 1.5,
          paragraphPaddingPt: 8,
          keepLinesTogether: true,
          keepWithNext: true,
          widowOrphanControl: false,
          pageBreakBefore: true
        },
        content: [{
          type: "text",
          text: bodyText,
          marks: [
            { type: "bold" },
            { type: "link", attrs: { href: "https://example.com/paragraph-policy" } }
          ]
        }]
      },
      {
        type: "heading",
        attrs: {
          nodeId: "clear-paragraph-heading",
          level: 2,
          paragraphStyle: "heading2",
          textAlign: "right",
          spaceAfterPt: 24,
          keepLinesTogether: false,
          keepWithNext: false,
          widowOrphanControl: false,
          pageBreakBefore: true
        },
        content: [{ type: "text", text: headingText, marks: [{ type: "italic" }] }]
      },
      {
        type: "bulletList",
        attrs: {
          nodeId: "clear-paragraph-list",
          bulletStyle: "square",
          leftIndentMm: 37.5,
          spaceAfterPt: 12,
          keepWithNext: true,
          widowOrphanControl: false
        },
        content: [{
          type: "listItem",
          attrs: { nodeId: "clear-paragraph-list-item" },
          content: [{
            type: "paragraph",
            attrs: { nodeId: "clear-paragraph-list-text", textAlign: "center", spaceAfterPt: 6 },
            content: [{ type: "text", text: listText }]
          }]
        }]
      }
    ]
  });
  let state = EditorState.create({
    schema,
    doc: document,
    selection: new AllSelection(document)
  });
  assert.equal(notepadSelectionHasDirectParagraphFormatting(state), true);
  const clear = notepadClearDirectParagraphFormattingTransaction(state);
  assert.ok(clear);
  assert.equal(clear.getMeta("notepadClearDirectParagraphFormatting"), true);
  state = state.apply(clear);

  assert.equal(state.doc.textContent, originalText);
  const body = state.doc.child(0);
  assert.equal(body.attrs.nodeId, "clear-paragraph-body");
  assert.equal(body.attrs.paragraphStyle, "bodyFirstLine");
  assert.equal(body.attrs.textAlign, null);
  assert.equal(body.attrs.lineSpacing, null);
  assert.equal(body.attrs.dropCapMode, null);
  assert.equal(body.attrs.lineBreakMode, null);
  assert.equal(body.attrs.paragraphBackgroundColor, null);
  assert.equal(body.attrs.paragraphBorderStyle, null);
  assert.equal(body.attrs.keepLinesTogether, false);
  assert.equal(body.attrs.keepWithNext, false);
  assert.equal(body.attrs.widowOrphanControl, true);
  assert.equal(body.attrs.pageBreakBefore, false);
  assert.deepEqual(body.child(0).marks.map((mark) => mark.type.name).sort(), ["bold", "link"]);

  const heading = state.doc.child(1);
  assert.equal(heading.type.name, "heading");
  assert.equal(heading.attrs.level, 2);
  assert.equal(heading.attrs.nodeId, "clear-paragraph-heading");
  assert.equal(heading.attrs.paragraphStyle, "heading2");
  assert.equal(heading.attrs.textAlign, null);
  assert.equal(heading.attrs.spaceAfterPt, null);
  assert.equal(heading.attrs.keepLinesTogether, true);
  assert.equal(heading.attrs.keepWithNext, true);
  assert.equal(heading.attrs.widowOrphanControl, true);
  assert.equal(heading.attrs.pageBreakBefore, false);
  assert.equal(heading.child(0).marks.some((mark) => mark.type.name === "italic"), true);

  const list = state.doc.child(2);
  assert.equal(list.attrs.bulletStyle, "square");
  assert.equal(list.attrs.leftIndentMm, null);
  assert.equal(list.attrs.spaceAfterPt, null);
  assert.equal(list.attrs.keepWithNext, false);
  assert.equal(list.attrs.widowOrphanControl, true);
  assert.equal(list.child(0).child(0).attrs.textAlign, null);
  assert.equal(list.child(0).child(0).attrs.spaceAfterPt, null);
  assert.equal(notepadSelectionHasDirectParagraphFormatting(state), false);
  assert.equal(notepadClearDirectParagraphFormattingTransaction(state), null);
  assert.equal(isNotepadDocumentTree(state.doc.toJSON()), true);
});

test("Notepad Clear All Formatting removes direct text and paragraph presentation in one transaction", () => {
  const schema = getSchema(createNotepadSchemaExtensions());
  const bodyText = "清除所有格式保留命名正文、链接与批注语义。".repeat(8);
  const headingText = "Clear All Formatting preserves the governed heading structure and tracked semantics. ".repeat(4);
  const originalText = bodyText + headingText;
  assert.ok(originalText.length >= 300);
  const document = schema.nodeFromJSON({
    type: "doc",
    content: [
      {
        type: "paragraph",
        attrs: {
          nodeId: "clear-all-runtime-body",
          paragraphStyle: "bodyFirstLine",
          textAlign: "center",
          lineSpacing: 2,
          leftIndentMm: 25,
          paragraphBackgroundColor: "#fff3cd",
          keepWithNext: true,
          widowOrphanControl: false
        },
        content: [{
          type: "text",
          text: bodyText,
          marks: [
            { type: "bold" },
            { type: "textStyle", attrs: { fontSizePt: 14, color: "#287a45" } },
            { type: "link", attrs: { href: "https://example.com/clear-all-runtime" } },
            { type: "commentAnchor", attrs: { threadId: "clear-all-runtime-comment" } }
          ]
        }]
      },
      {
        type: "heading",
        attrs: {
          nodeId: "clear-all-runtime-heading",
          level: 2,
          paragraphStyle: "heading2",
          textAlign: "right",
          spaceAfterPt: 24,
          keepLinesTogether: false,
          keepWithNext: false,
          pageBreakBefore: true
        },
        content: [{
          type: "text",
          text: headingText,
          marks: [
            { type: "italic" },
            { type: "underline", attrs: { underlineStyle: "double", underlineColor: "#c23030" } },
            { type: "trackedInsertion", attrs: { changeId: "clear-all-runtime-change" } }
          ]
        }]
      }
    ]
  });
  let state = EditorState.create({ schema, doc: document, selection: new AllSelection(document) });
  const clear = notepadClearAllFormattingTransaction(state);
  assert.ok(clear);
  assert.equal(clear.getMeta("notepadClearAllFormatting"), true);
  state = state.apply(clear);

  assert.equal(state.doc.textContent, originalText);
  const body = state.doc.child(0);
  assert.equal(body.type.name, "paragraph");
  assert.equal(body.attrs.paragraphStyle, "bodyFirstLine");
  assert.equal(body.attrs.textAlign, null);
  assert.equal(body.attrs.lineSpacing, null);
  assert.equal(body.attrs.leftIndentMm, null);
  assert.equal(body.attrs.paragraphBackgroundColor, null);
  assert.equal(body.attrs.keepWithNext, false);
  assert.equal(body.attrs.widowOrphanControl, true);
  assert.deepEqual(body.child(0).marks.map((mark) => mark.type.name).sort(), ["commentAnchor", "link"]);

  const heading = state.doc.child(1);
  assert.equal(heading.type.name, "heading");
  assert.equal(heading.attrs.level, 2);
  assert.equal(heading.attrs.paragraphStyle, "heading2");
  assert.equal(heading.attrs.textAlign, null);
  assert.equal(heading.attrs.spaceAfterPt, null);
  assert.equal(heading.attrs.keepLinesTogether, true);
  assert.equal(heading.attrs.keepWithNext, true);
  assert.equal(heading.attrs.pageBreakBefore, false);
  assert.deepEqual(heading.child(0).marks.map((mark) => mark.type.name), ["trackedInsertion"]);
  assert.equal(notepadSelectionHasDirectTextFormatting(state), false);
  assert.equal(notepadSelectionHasDirectParagraphFormatting(state), false);
  assert.equal(notepadClearAllFormattingTransaction(state), null);
  assert.equal(isNotepadDocumentTree(state.doc.toJSON()), true);
});

test("Notepad Word indent shortcuts preserve relative bilingual paragraph indentation", () => {
  const schema = getSchema(createNotepadSchemaExtensions());
  const texts = [
    "第一段 First paragraph keeps its own indentation。".repeat(4),
    "第二段 Second paragraph remains independently indented。".repeat(4),
    "第三段 Third paragraph clamps at the governed maximum。".repeat(4)
  ];
  const document = schema.nodeFromJSON({
    type: "doc",
    content: texts.map((text, index) => ({
      type: "paragraph",
      attrs: {
        nodeId: `word-indent-${index + 1}`,
        leftIndentMm: [null, 12.5, 95][index]
      },
      content: [{ type: "text", text }]
    }))
  });
  const originalText = document.textContent;
  const state = EditorState.create({
    schema,
    doc: document,
    selection: TextSelection.create(document, 1, document.content.size - 1)
  });
  const increase = notepadAdjustParagraphIndentTransaction(state, 1);
  assert.ok(increase);
  const increased = state.apply(increase);
  assert.deepEqual(
    Array.from({ length: increased.doc.childCount }, (_, index) => increased.doc.child(index).attrs.leftIndentMm),
    [12.5, 25, 100]
  );
  assert.equal(increased.doc.textContent, originalText);
  assert.equal(increase.getMeta("notepadParagraphIndent"), true);

  const decrease = notepadAdjustParagraphIndentTransaction(increased, -1);
  assert.ok(decrease);
  const decreased = increased.apply(decrease);
  assert.deepEqual(
    Array.from({ length: decreased.doc.childCount }, (_, index) => decreased.doc.child(index).attrs.leftIndentMm),
    [null, 12.5, 87.5]
  );
  assert.equal(decreased.doc.textContent, originalText);

  const listDocument = schema.nodeFromJSON({
    type: "doc",
    content: [null, 12.5].map((leftIndentMm, index) => ({
      type: "bulletList",
      attrs: { nodeId: `word-indent-list-${index + 1}`, bulletStyle: index === 0 ? "disc" : "square", leftIndentMm },
      content: [{
        type: "listItem",
        attrs: { nodeId: `word-indent-list-item-${index + 1}` },
        content: [{
          type: "paragraph",
          attrs: { nodeId: `word-indent-list-paragraph-${index + 1}` },
          content: [{
            type: "text",
            text: texts[index],
            marks: index === 0 ? [{ type: "bold" }] : [{ type: "link", attrs: { href: "https://example.com/list-indent" } }]
          }]
        }]
      }]
    }))
  });
  const listState = EditorState.create({ schema, doc: listDocument, selection: new AllSelection(listDocument) });
  const listIncrease = notepadAdjustParagraphIndentTransaction(listState, 1);
  assert.ok(listIncrease);
  const listsIncreased = listState.apply(listIncrease);
  assert.deepEqual(
    Array.from({ length: listsIncreased.doc.childCount }, (_, index) => listsIncreased.doc.child(index).attrs.leftIndentMm),
    [12.5, 25]
  );
  assert.deepEqual(
    Array.from({ length: listsIncreased.doc.childCount }, (_, index) => listsIncreased.doc.child(index).attrs.bulletStyle),
    ["disc", "square"]
  );
  assert.equal(listsIncreased.doc.textContent, listDocument.textContent);
  assert.equal(listsIncreased.doc.child(0).child(0).child(0).child(0).marks.some((mark) => mark.type.name === "bold"), true);
  assert.equal(listsIncreased.doc.child(1).child(0).child(0).child(0).marks.find((mark) => mark.type.name === "link")?.attrs.href, "https://example.com/list-indent");

  assert.equal(notepadAdjustParagraphIndentTransaction(state, -1)?.docChanged, true);
  assert.equal(notepadAdjustParagraphIndentTransaction(state, 0 as -1), null);
});

test("Notepad Word line-start Tab indentation remains relative and preserves authored text", () => {
  const schema = getSchema(createNotepadSchemaExtensions());
  const texts = [
    "First bilingual paragraph keeps its text and receives a first-line indent. ".repeat(4),
    "Second paragraph advances from an existing first-line indent. ".repeat(5),
    "Third paragraph clamps at the governed maximum without text drift. ".repeat(5),
    "A hanging-indent paragraph is not rewritten by the first-line shortcut. ".repeat(5)
  ];
  const document = schema.nodeFromJSON({
    type: "doc",
    content: texts.map((text, index) => ({
      type: "paragraph",
      attrs: {
        nodeId: `word-tab-indent-${index + 1}`,
        firstLineIndentMm: [null, 12.5, 95, -12.5][index]
      },
      content: [{ type: "text", text }]
    }))
  });
  const originalText = document.textContent;
  const state = EditorState.create({
    schema,
    doc: document,
    selection: TextSelection.create(document, 1, document.content.size - 1)
  });

  const increase = notepadAdjustFirstLineIndentTransaction(state, 1);
  assert.ok(increase);
  assert.equal(increase.getMeta("notepadFirstLineIndent"), 1);
  const increased = state.apply(increase);
  assert.deepEqual(
    Array.from({ length: increased.doc.childCount }, (_, index) => increased.doc.child(index).attrs.firstLineIndentMm),
    [12.5, 25, 100, -12.5]
  );
  assert.equal(increased.doc.textContent, originalText);

  const decrease = notepadAdjustFirstLineIndentTransaction(increased, -1);
  assert.ok(decrease);
  const decreased = increased.apply(decrease);
  assert.deepEqual(
    Array.from({ length: decreased.doc.childCount }, (_, index) => decreased.doc.child(index).attrs.firstLineIndentMm),
    [null, 12.5, 87.5, -12.5]
  );
  assert.equal(decreased.doc.textContent, originalText);
  assert.equal(notepadAdjustFirstLineIndentTransaction(state, 0 as -1), null);
  assert.equal(notepadAdjustFirstLineIndentTransaction(state, 1, 0), null);
});

test("Notepad Word Tab key routes line starts, text tabs and list levels independently", () => {
  const schema = getSchema(createNotepadSchemaExtensions());
  const document = schema.nodeFromJSON({
    type: "doc",
    content: [{
      type: "paragraph",
      attrs: { nodeId: "word-tab-routing" },
      content: [{ type: "text", text: "Bilingual paragraph routing" }]
    }]
  });
  const extension = createNotepadSchemaExtensions().find((candidate) => candidate.name === "notepadParagraphFormat");
  assert.ok(extension?.config.addKeyboardShortcuts);
  const calls: string[] = [];
  const editor = {
    state: EditorState.create({ schema, doc: document, selection: TextSelection.create(document, 1) }),
    commands: {
      adjustNotepadFirstLineIndent: (direction: -1 | 1) => {
        calls.push(`first:${direction}`);
        return true;
      },
      insertNotepadTab: () => {
        calls.push("text-tab");
        return true;
      },
      adjustNotepadContextualIndent: (direction: -1 | 1) => {
        calls.push(direction > 0 ? "list-in" : "list-out");
        return true;
      }
    }
  };
  const shortcuts = (extension.config.addKeyboardShortcuts as Function).call({ editor }) as Record<string, () => boolean>;

  assert.equal(shortcuts.Tab?.(), true);
  assert.equal(shortcuts["Shift-Tab"]?.(), true);
  assert.deepEqual(calls.splice(0), ["first:1", "first:-1"]);

  editor.state = EditorState.create({ schema, doc: document, selection: TextSelection.create(document, 2) });
  assert.equal(shortcuts.Tab?.(), true);
  assert.equal(shortcuts["Shift-Tab"]?.(), false);
  assert.deepEqual(calls.splice(0), ["text-tab"]);

  const listDocument = schema.nodeFromJSON({
    type: "doc",
    content: [{
      type: "bulletList",
      attrs: { nodeId: "word-tab-list", bulletStyle: "disc" },
      content: [{
        type: "listItem",
        attrs: { nodeId: "word-tab-list-item" },
        content: [{
          type: "paragraph",
          attrs: { nodeId: "word-tab-list-paragraph" },
          content: [{ type: "text", text: "List item routing" }]
        }]
      }]
    }]
  });
  editor.state = EditorState.create({ schema, doc: listDocument, selection: TextSelection.create(listDocument, 3) });
  assert.equal(shortcuts.Tab?.(), true);
  assert.equal(shortcuts["Shift-Tab"]?.(), true);
  assert.deepEqual(calls, ["list-in", "list-out"]);
});

test("Notepad Word hanging-indent and paragraph-spacing shortcuts remain relative and reversible", () => {
  const schema = getSchema(createNotepadSchemaExtensions());
  const texts = [
    "第一段 keeps its first line fixed while the remaining lines move to the next Word tab stop。".repeat(4),
    "Second bilingual paragraph starts with an existing hanging indent and spacing before it。".repeat(4),
    "第三段 clamps at the governed hanging-indent boundary without changing authored text。".repeat(4)
  ];
  const document = schema.nodeFromJSON({
    type: "doc",
    content: texts.map((text, index) => ({
      type: "paragraph",
      attrs: {
        nodeId: `word-hanging-${index + 1}`,
        leftIndentMm: [null, 12.5, 95][index],
        firstLineIndentMm: [null, -12.5, -45][index],
        spaceBeforePt: [null, 12, 6][index],
        paragraphStyle: index === 1 ? "quote" : "normal"
      },
      content: [{ type: "text", text, marks: index === 0 ? [{ type: "bold" }] : [] }]
    }))
  });
  const originalJson = document.toJSON();
  const state = EditorState.create({
    schema,
    doc: document,
    selection: TextSelection.create(document, 1, document.content.size - 1)
  });
  const increase = notepadAdjustHangingIndentTransaction(state, 1);
  assert.ok(increase);
  const increased = state.apply(increase);
  assert.deepEqual(Array.from({ length: 3 }, (_, index) => ({
    left: increased.doc.child(index).attrs.leftIndentMm,
    first: increased.doc.child(index).attrs.firstLineIndentMm
  })), [
    { left: 12.5, first: -12.5 },
    { left: 25, first: -25 },
    { left: 100, first: -50 }
  ]);
  assert.equal(increase.getMeta("notepadHangingIndent"), true);
  const decrease = notepadAdjustHangingIndentTransaction(increased, -1);
  assert.ok(decrease);
  const decreased = increased.apply(decrease);
  assert.deepEqual(Array.from({ length: 3 }, (_, index) => ({
    left: decreased.doc.child(index).attrs.leftIndentMm,
    first: decreased.doc.child(index).attrs.firstLineIndentMm
  })), [
    { left: null, first: null },
    { left: 12.5, first: -12.5 },
    { left: 87.5, first: -37.5 }
  ]);

  const spacing = notepadToggleParagraphSpaceBeforeTransaction(state);
  assert.ok(spacing);
  const spaced = state.apply(spacing);
  assert.deepEqual(Array.from({ length: 3 }, (_, index) => spaced.doc.child(index).attrs.spaceBeforePt), [12, 0, 12]);
  const spacingAgain = notepadToggleParagraphSpaceBeforeTransaction(spaced);
  assert.ok(spacingAgain);
  const respaced = spaced.apply(spacingAgain);
  assert.deepEqual(Array.from({ length: 3 }, (_, index) => respaced.doc.child(index).attrs.spaceBeforePt), [0, 12, 0]);
  assert.equal(spacing.getMeta("notepadParagraphSpaceBefore"), true);
  assert.equal(respaced.doc.textContent, document.textContent);
  assert.equal(respaced.doc.child(1).attrs.paragraphStyle, "quote");
  assert.equal(respaced.doc.child(0).firstChild?.marks[0]?.type.name, "bold");
  assert.deepEqual(state.doc.toJSON(), originalJson);
  assert.equal(notepadAdjustHangingIndentTransaction(state, 0 as -1), null);
  assert.equal(notepadToggleParagraphSpaceBeforeTransaction(state, 12.25), null);
});

test("Notepad preserves real tabs and applies a bounded millimetre interval", () => {
  const schema = getSchema(createNotepadSchemaExtensions());
  const bilingual = "项目 Project\t负责人 Owner\t状态 Status；治理 Governance\t平台 Platform\t已验证 Verified。".repeat(7);
  assert.ok(bilingual.length >= 300);
  const document = schema.nodeFromJSON({
    type: "doc",
    content: [{
      type: "paragraph",
      attrs: { nodeId: "tabbed-register" },
      content: [{ type: "text", text: bilingual }]
    }]
  });
  const state = EditorState.create({ schema, doc: document, selection: TextSelection.create(document, 1) });
  const tabStops = [
    { positionMm: 35, alignment: "center" as const, leader: "dots" as const },
    { positionMm: 82.5, alignment: "right" as const, leader: "dashes" as const },
    { positionMm: 120, alignment: "decimal" as const, leader: "line" as const }
  ];
  const transaction = notepadParagraphFormatTransaction(state, { tabIntervalMm: 12.5, tabStops });
  assert.ok(transaction);
  const next = state.apply(transaction);
  assert.equal(next.doc.child(0).attrs.tabIntervalMm, 12.5);
  assert.deepEqual(next.doc.child(0).attrs.tabStops, tabStops);
  assert.equal(next.doc.textContent, bilingual);
  assert.equal(isNotepadDocumentTree(next.doc.toJSON()), true);
  assert.equal(notepadParagraphFormatTransaction(next, { tabIntervalMm: 12.25 }), null);
  assert.equal(resolveNotepadTabWidthMm(18, tabStops, 12.5, 20, 8), 7);
  assert.equal(resolveNotepadTabWidthMm(40, tabStops, 12.5, 20, 8), 22.5);
  assert.equal(resolveNotepadTabWidthMm(90, tabStops, 12.5, 20, 8), 22);
  assert.equal(resolveNotepadTabWidthMm(130, tabStops, 12.5, 20, 8), 7.5);
});

test("Notepad applies a governed drop cap to a long bilingual paragraph without text drift", () => {
  const schema = getSchema(createNotepadSchemaExtensions());
  const bilingual = "治理 Governance begins with shared meaning, 明确责任 explicit accountability, 可追溯证据 traceable evidence, and careful review before publication. ".repeat(4);
  assert.ok(bilingual.length >= 300);
  const document = schema.nodeFromJSON({
    type: "doc",
    content: [{
      type: "paragraph",
      attrs: { nodeId: "drop-cap-report" },
      content: [{ type: "text", text: bilingual }]
    }]
  });
  let state = EditorState.create({
    schema,
    doc: document,
    selection: TextSelection.create(document, 1)
  });

  const defaultRendered = schema.nodes.paragraph.spec.toDOM?.(state.doc.child(0)) as [string, Record<string, unknown>];
  assert.equal(defaultRendered[1]["data-notepad-drop-cap"], undefined);
  assert.equal(defaultRendered[1]["data-notepad-drop-cap-lines"], undefined);

  const apply = notepadDropCapTransaction(state, { dropCapMode: "dropped", dropCapLines: 3 });
  assert.ok(apply);
  state = state.apply(apply);
  assert.equal(state.doc.child(0).attrs.dropCapMode, "dropped");
  assert.equal(state.doc.child(0).attrs.dropCapLines, 3);
  const appliedRendered = schema.nodes.paragraph.spec.toDOM?.(state.doc.child(0)) as [string, Record<string, unknown>];
  assert.equal(appliedRendered[1]["data-notepad-drop-cap"], "dropped");
  assert.equal(appliedRendered[1]["data-notepad-drop-cap-lines"], "3");
  assert.equal(state.doc.textContent, bilingual);
  assert.equal(isNotepadDocumentTree(state.doc.toJSON()), true);
  assert.equal(notepadDropCapTransaction(state, { dropCapMode: "dropped", dropCapLines: 6 }), null);

  const clear = notepadDropCapTransaction(state, { dropCapMode: null, dropCapLines: null });
  assert.ok(clear);
  state = state.apply(clear);
  assert.equal(state.doc.child(0).attrs.dropCapMode, null);
  assert.equal(state.doc.child(0).attrs.dropCapLines, null);
  const clearedRendered = schema.nodes.paragraph.spec.toDOM?.(state.doc.child(0)) as [string, Record<string, unknown>];
  assert.equal(clearedRendered[1]["data-notepad-drop-cap"], undefined);
  assert.equal(clearedRendered[1]["data-notepad-drop-cap-lines"], undefined);
  assert.equal(state.doc.textContent, bilingual);
});

test("Notepad applies governed bilingual line breaking without rewriting source text", () => {
  const schema = getSchema(createNotepadSchemaExtensions());
  const bilingual = "跨语言排版 Cross-language typography must preserve 中文治理条款, English accountability, and extraordinarilylongunbrokenidentifiers without rewriting source content. ".repeat(4);
  assert.ok(bilingual.length >= 300);
  const document = schema.nodeFromJSON({
    type: "doc",
    content: [{
      type: "paragraph",
      attrs: { nodeId: "flow-report" },
      content: [{ type: "text", text: bilingual }]
    }]
  });
  const state = EditorState.create({ schema, doc: document, selection: TextSelection.create(document, 1) });
  const transaction = notepadTextFlowTransaction(state, {
    lineBreakMode: "breakAnywhere", hyphenation: "auto", textWrapStyle: "pretty"
  });
  assert.ok(transaction);
  const next = state.apply(transaction);
  assert.equal(next.doc.child(0).attrs.lineBreakMode, "breakAnywhere");
  assert.equal(next.doc.child(0).attrs.hyphenation, "auto");
  assert.equal(next.doc.child(0).attrs.textWrapStyle, "pretty");
  assert.equal(next.doc.textContent, bilingual);
  assert.equal(isNotepadDocumentTree(next.doc.toJSON()), true);
  assert.equal(notepadTextFlowTransaction(next, { lineBreakMode: "break-all" as "standard" }), null);
  assert.equal(notepadTextFlowTransaction(next, { textWrapStyle: "optimal" as "pretty" }), null);
});

test("Notepad paragraph decoration applies safe bilingual callout styling without rewriting text", () => {
  const schema = getSchema(createNotepadSchemaExtensions());
  const document = schema.nodeFromJSON({
    type: "doc",
    content: [
      { type: "heading", attrs: { nodeId: "heading-callout", level: 2 }, content: [{ type: "text", text: "审计提示 Audit notice" }] },
      { type: "paragraph", attrs: { nodeId: "paragraph-callout" }, content: [{ type: "text", text: "发布前核对审批证据。Verify approval evidence before publishing." }] },
      { type: "paragraph", attrs: { nodeId: "paragraph-plain" }, content: [{ type: "text", text: "普通正文 Regular body text" }] }
    ]
  });
  const thirdStart = document.child(0).nodeSize + document.child(1).nodeSize;
  let state = EditorState.create({
    schema,
    doc: document,
    selection: TextSelection.create(document, 1, thirdStart - 1)
  });
  const decorated = notepadParagraphDecorationTransaction(state, {
    paragraphBackgroundColor: "#fff3cd",
    paragraphBorderStyle: "solid",
    paragraphBorderColor: "#d9822b",
    paragraphBorderWidthPt: 1.5,
    paragraphPaddingPt: 8
  });
  assert.ok(decorated);
  state = state.apply(decorated);
  assert.equal(state.doc.child(0).attrs.paragraphBorderStyle, "solid");
  assert.equal(state.doc.child(1).attrs.paragraphBackgroundColor, "#fff3cd");
  assert.equal(state.doc.child(2).attrs.paragraphBackgroundColor, null);
  assert.equal(state.doc.child(1).textContent, "发布前核对审批证据。Verify approval evidence before publishing.");
  assert.equal(isNotepadDocumentTree(state.doc.toJSON()), true);
  assert.equal(notepadParagraphDecorationTransaction(state, { paragraphBorderWidthPt: 3.5 }), null);
});

test("Notepad named styles convert mixed-language blocks without semantic drift", () => {
  const schema = getSchema(createNotepadSchemaExtensions());
  const document = schema.nodeFromJSON({
    type: "doc",
    content: [
      {
        type: "paragraph",
        attrs: { nodeId: "title-style" },
        content: [{ type: "text", text: "客户支持政策 Company Support Policy" }]
      },
      {
        type: "paragraph",
        attrs: { nodeId: "scope-style", lineSpacing: 1.5 },
        content: [{ type: "text", text: "服务范围 Service scope" }]
      },
      {
        type: "paragraph",
        attrs: { nodeId: "body-style" },
        content: [{ type: "text", text: "数据治理 Data Governance" }]
      }
    ]
  });
  const thirdStart = document.child(0).nodeSize + document.child(1).nodeSize;
  let state = EditorState.create({
    schema,
    doc: document,
    selection: TextSelection.create(document, 1, thirdStart - 1)
  });

  const heading = notepadParagraphStyleTransaction(state, "heading2");
  assert.ok(heading);
  state = state.apply(heading);
  assert.equal(state.doc.child(0).type.name, "heading");
  assert.equal(state.doc.child(0).attrs.level, 2);
  assert.equal(state.doc.child(0).attrs.paragraphStyle, "heading2");
  assert.equal(state.doc.child(1).attrs.paragraphStyle, "heading2");
  assert.equal(state.doc.child(1).attrs.lineSpacing, 1.5);
  assert.equal(state.doc.child(2).type.name, "paragraph");
  assert.equal(state.doc.child(2).attrs.paragraphStyle, null);
  assert.equal(isNotepadDocumentTree(state.doc.toJSON()), true);

  const normal = notepadParagraphStyleTransaction(
    state.apply(state.tr.setSelection(TextSelection.create(state.doc, 1))),
    "normal"
  );
  assert.ok(normal);
  state = state.apply(normal);
  assert.equal(state.doc.child(0).type.name, "paragraph");
  assert.equal(state.doc.child(0).attrs.paragraphStyle, "normal");
  assert.equal(state.doc.child(0).attrs.keepWithNext, false);

  const bilingualBody = notepadParagraphStyleTransaction(
    state.apply(state.tr.setSelection(TextSelection.create(state.doc, 1))),
    "bodyFirstLine"
  );
  assert.ok(bilingualBody);
  state = state.apply(bilingualBody);
  assert.equal(state.doc.child(0).type.name, "paragraph");
  assert.equal(state.doc.child(0).attrs.paragraphStyle, "bodyFirstLine");
  assert.equal(state.doc.child(0).textContent, "客户支持政策 Company Support Policy");
});

test("Notepad Word heading and Normal styles preserve mixed direct formatting and stable identities", () => {
  const schema = getSchema(createNotepadSchemaExtensions());
  const texts = [
    "标题快捷键必须生成真实 heading 节点 Heading shortcuts remain governed。".repeat(4),
    "Existing heading two keeps its bilingual content and direct typography。".repeat(4),
    "正文恢复 Normal 后仍保留链接、颜色、缩进和稳定节点标识。".repeat(4)
  ];
  const document = schema.nodeFromJSON({
    type: "doc",
    content: [
      {
        type: "paragraph",
        attrs: { nodeId: "word-style-body", paragraphStyle: "quote", leftIndentMm: 12.5, spaceAfterPt: 8 },
        content: [{ type: "text", text: texts[0], marks: [{ type: "bold" }] }]
      },
      {
        type: "heading",
        attrs: { nodeId: "word-style-heading", level: 2, paragraphStyle: "heading2", lineSpacing: 1.5 },
        content: [{ type: "text", text: texts[1], marks: [{ type: "italic" }] }]
      },
      {
        type: "paragraph",
        attrs: { nodeId: "word-style-linked", paragraphStyle: "bodyText", firstLineIndentMm: 7.5 },
        content: [{
          type: "text",
          text: texts[2],
          marks: [
            { type: "link", attrs: { href: "https://example.com/policy", target: "_blank", rel: "noopener noreferrer nofollow", class: null } },
            { type: "textStyle", attrs: { color: "#1f5f99", fontSizePt: 14 } }
          ]
        }]
      }
    ]
  });
  const originalJson = document.toJSON();
  let state = EditorState.create({
    schema,
    doc: document,
    selection: TextSelection.create(document, 1, document.content.size - 1)
  });
  for (const [style, level] of [["heading1", 1], ["heading2", 2], ["heading3", 3]] as const) {
    const transaction = notepadParagraphStyleTransaction(state, style);
    assert.ok(transaction);
    state = state.apply(transaction);
    assert.deepEqual(Array.from({ length: 3 }, (_, index) => ({
      type: state.doc.child(index).type.name,
      level: state.doc.child(index).attrs.level,
      style: state.doc.child(index).attrs.paragraphStyle,
      nodeId: state.doc.child(index).attrs.nodeId
    })), [
      { type: "heading", level, style, nodeId: "word-style-body" },
      { type: "heading", level, style, nodeId: "word-style-heading" },
      { type: "heading", level, style, nodeId: "word-style-linked" }
    ]);
  }
  const normal = notepadParagraphStyleTransaction(state, "normal");
  assert.ok(normal);
  state = state.apply(normal);
  assert.deepEqual(Array.from({ length: 3 }, (_, index) => ({
    type: state.doc.child(index).type.name,
    style: state.doc.child(index).attrs.paragraphStyle,
    nodeId: state.doc.child(index).attrs.nodeId
  })), [
    { type: "paragraph", style: "normal", nodeId: "word-style-body" },
    { type: "paragraph", style: "normal", nodeId: "word-style-heading" },
    { type: "paragraph", style: "normal", nodeId: "word-style-linked" }
  ]);
  assert.equal(state.doc.child(0).attrs.leftIndentMm, 12.5);
  assert.equal(state.doc.child(0).attrs.spaceAfterPt, 8);
  assert.equal(state.doc.child(1).attrs.lineSpacing, 1.5);
  assert.equal(state.doc.child(2).attrs.firstLineIndentMm, 7.5);
  assert.equal(state.doc.child(0).firstChild?.marks[0]?.type.name, "bold");
  assert.equal(state.doc.child(1).firstChild?.marks[0]?.type.name, "italic");
  assert.deepEqual(state.doc.child(2).firstChild?.marks.map((mark) => mark.type.name).sort(), ["link", "textStyle"]);
  assert.equal(state.doc.textContent, document.textContent);
  assert.equal(isNotepadDocumentTree(state.doc.toJSON()), true);
  assert.deepEqual(document.toJSON(), originalJson);
});

test("Notepad list styles update the containing list level without rewriting its items", () => {
  const schema = getSchema(createNotepadSchemaExtensions());
  const document = schema.nodeFromJSON({
    type: "doc",
    content: [
      {
        type: "bulletList",
        attrs: { nodeId: "bullet-list" },
        content: [{
          type: "listItem",
          attrs: { nodeId: "bullet-item" },
          content: [{
            type: "paragraph",
            attrs: { nodeId: "bullet-text" },
            content: [{ type: "text", text: "服务范围 Service scope" }]
          }]
        }]
      },
      {
        type: "orderedList",
        attrs: { nodeId: "ordered-list", start: 2, type: "1" },
        content: [{
          type: "listItem",
          attrs: { nodeId: "ordered-item" },
          content: [{
            type: "paragraph",
            attrs: { nodeId: "ordered-text" },
            content: [{ type: "text", text: "确认事实 Confirm facts" }]
          }]
        }]
      }
    ]
  });
  let state = EditorState.create({
    schema,
    doc: document,
    selection: TextSelection.create(document, 3)
  });

  const bullet = notepadListStyleTransaction(state, "square");
  assert.ok(bullet);
  state = state.apply(bullet);
  assert.equal(state.doc.child(0).attrs.bulletStyle, "square");
  assert.equal(state.doc.child(0).child(0).attrs.nodeId, "bullet-item");
  assert.equal(notepadListStyleTransaction(state, "upperAlpha"), null);

  const orderedPosition = state.doc.child(0).nodeSize + 3;
  state = state.apply(state.tr.setSelection(TextSelection.create(state.doc, orderedPosition)));
  const ordered = notepadListStyleTransaction(state, "upperAlpha");
  assert.ok(ordered);
  state = state.apply(ordered);
  assert.equal(state.doc.child(1).attrs.numberingStyle, "upperAlpha");
  assert.equal(state.doc.child(1).attrs.type, "A");
  assert.equal(state.doc.child(1).attrs.start, 2);
  assert.equal(isNotepadDocumentTree(state.doc.toJSON()), true);
});

test("Notepad sorts bilingual paragraphs and list items without rewriting document semantics", () => {
  const schema = getSchema(createNotepadSchemaExtensions());
  const longMixedText = "客户支持团队 Customer Support Team 负责统一受理产品咨询、退款申请与账户安全事件，并在每个 case 中记录 customer impact、复现步骤、期望结果和实际结果。This operating policy keeps the response clear, traceable and auditable across regions. 当请求涉及个人信息或商业机密时，只收集解决问题所必需的数据，并遵循 least-privilege principle。服务窗口为工作日 09:00–18:00 China Standard Time；紧急安全事件支持 24/7 escalation。审核人员应核对订单状态、产品使用情况与合同约定；材料不完整时一次性说明缺失信息，避免反复补交。我们建议回复先 acknowledge customer frustration，再说明 next steps、owner 与预计完成时间，确保中文和 English terminology 在真实排版中都能被验证。";
  const document = schema.nodeFromJSON({
    type: "doc",
    content: [
      {
        type: "paragraph",
        attrs: { nodeId: "paragraph-z" },
        content: [{ type: "text", text: `浙江方案 Zhejiang plan。${longMixedText}`, marks: [{ type: "bold" }, { type: "commentAnchor", attrs: { threadId: "thread-z" } }] }]
      },
      {
        type: "paragraph",
        attrs: { nodeId: "paragraph-a" },
        content: [{ type: "text", text: "Alpha 基础方案，保留 paragraph identity 与 semantic anchors。", marks: [{ type: "italic" }] }]
      },
      {
        type: "paragraph",
        attrs: { nodeId: "paragraph-b" },
        content: [{ type: "text", text: "Beta 进阶方案，验证中英 mixed content 的 numeric 10 排序。" }]
      },
      {
        type: "bulletList",
        attrs: { nodeId: "list-1" },
        content: [
          { type: "listItem", attrs: { nodeId: "item-2" }, content: [{ type: "paragraph", attrs: { nodeId: "item-2-text" }, content: [{ type: "text", text: "任务 10 Task 10" }] }] },
          { type: "listItem", attrs: { nodeId: "item-1" }, content: [{ type: "paragraph", attrs: { nodeId: "item-1-text" }, content: [{ type: "text", text: "任务 2 Task 2" }] }] }
        ]
      }
    ]
  });
  const paragraphsEnd = document.child(0).nodeSize + document.child(1).nodeSize + document.child(2).nodeSize;
  let state = EditorState.create({
    schema,
    doc: document,
    selection: TextSelection.create(document, 1, paragraphsEnd - 1)
  });

  assert.equal(notepadSelectionIsSortable(state), true);
  const descending = notepadSortSelectionTransaction(state, "descending");
  assert.ok(descending);
  state = state.apply(descending);
  assert.deepEqual(
    [state.doc.child(0).attrs.nodeId, state.doc.child(1).attrs.nodeId, state.doc.child(2).attrs.nodeId],
    ["paragraph-b", "paragraph-a", "paragraph-z"]
  );
  assert.equal(state.doc.child(2).firstChild?.marks.some((mark) => mark.type.name === "bold"), true);
  assert.equal(state.doc.child(2).firstChild?.marks.some((mark) => mark.type.name === "commentAnchor"), true);

  const listStart = state.doc.child(0).nodeSize + state.doc.child(1).nodeSize + state.doc.child(2).nodeSize;
  const list = state.doc.child(3);
  state = state.apply(state.tr.setSelection(TextSelection.create(
    state.doc,
    listStart + 3,
    listStart + list.nodeSize - 3
  )));
  const listAscending = notepadSortSelectionTransaction(state, "ascending");
  assert.ok(listAscending);
  state = state.apply(listAscending);
  assert.deepEqual(
    [state.doc.child(3).child(0).attrs.nodeId, state.doc.child(3).child(1).attrs.nodeId],
    ["item-1", "item-2"]
  );
  assert.equal(isNotepadDocumentTree(state.doc.toJSON()), true);
  assert.equal(notepadSortSelectionTransaction(state, "ascending"), null);
  assert.equal(notepadSelectionIsSortable(
    state.apply(state.tr.setSelection(TextSelection.create(state.doc, 1)))
  ), false);
});

test("Notepad collaboration binds an editor to its named Yjs fragment", () => {
  const document = new Y.Doc();
  try {
    const extensions = createNotepadEditorExtensions({
      document,
      provider: {} as NotepadCollaborationBinding["provider"],
      field: "header",
      user: { id: "user-1", name: "User One", color: "#137cbd" }
    });
    const collaboration = extensions.find((extension) => extension.name === "collaboration");
    const collaborationCaret = extensions.find((extension) => extension.name === "collaborationCaret");

    assert.equal(collaboration?.options.field, "header");
    assert.equal(
      collaborationCaret?.options.selectionRender({ id: "user-1", name: "User One", color: "#6f42c1" }).style,
      "background-color: transparent"
    );
    assert.equal(
      collaborationCaret?.options.selectionRender({ id: "user-2", name: "User Two", color: "#137333" }).style,
      "background-color: #13733370"
    );
  } finally {
    document.destroy();
  }
});

test("Notepad collaborative history notifies the Ribbon after the Yjs undo stack changes", () => {
  const document = new Y.Doc();
  try {
    const schema = getSchema(createNotepadSchemaExtensions({ undoRedo: false }));
    const fragment = document.getXmlFragment("default");
    const state = EditorState.create({
      schema,
      plugins: [ySyncPlugin(fragment), yUndoPlugin()]
    });
    let notifications = 0;
    const unsubscribe = subscribeNotepadHistoryState(state, () => {
      notifications += 1;
    });
    const undoManager = yUndoPluginKey.getState(state).undoManager as Y.UndoManager;
    const trackedOrigin = [...undoManager.trackedOrigins][0];
    document.transact(() => fragment.insert(0, [new Y.XmlElement("paragraph")]), trackedOrigin);
    assert.equal(notifications, 1);
    unsubscribe();
    document.transact(() => fragment.insert(1, [new Y.XmlElement("paragraph")]), trackedOrigin);
    assert.equal(notifications, 1);
  } finally {
    document.destroy();
  }
});

test("Tiptap node and mark attributes cannot drift from the platform document manifest", () => {
  const extensions = createNotepadSchemaExtensions();
  const schema = getSchema(extensions);
  const runtimeNodes = Object.fromEntries(Object.entries(schema.nodes)
    .map(([name, node]) => [name, Object.keys(node.spec.attrs ?? {}).sort()]));
  const runtimeMarks = Object.fromEntries(Object.entries(schema.marks)
    .map(([name, mark]) => [name, Object.keys(mark.spec.attrs ?? {}).sort()]));
  const contractNodes = Object.fromEntries(Object.entries(NOTEPAD_DOCUMENT_SCHEMA_MANIFEST.nodes)
    .map(([name, attributes]) => [name, [...attributes].sort()]));
  const contractMarks = Object.fromEntries(Object.entries(NOTEPAD_DOCUMENT_SCHEMA_MANIFEST.marks)
    .map(([name, attributes]) => [name, [...attributes].sort()]));

  assert.deepEqual(runtimeNodes, contractNodes);
  assert.deepEqual(runtimeMarks, contractMarks);
  assert.deepEqual(extensions[0]?.options.heading, { levels: [1, 2, 3] });
  assert.deepEqual(extensions[0]?.options.link, {
    openOnClick: false,
    enableClickSelection: true
  });
});

test("nested insertions receive platform stable node ids before persistence", () => {
  const schema = getSchema(createNotepadSchemaExtensions());
  const initialDocument = schema.nodeFromJSON({
    type: "doc",
    content: [{ type: "paragraph", attrs: { nodeId: "paragraph-1" } }]
  });
  const insertedDocument = schema.nodeFromJSON({
    type: "doc",
    content: [{
      type: "table",
      attrs: { nodeId: "duplicate-id" },
      content: [{
        type: "tableRow",
        attrs: { nodeId: "duplicate-id" },
        content: [{
          type: "tableCell",
          content: [{ type: "paragraph" }]
        }]
      }]
    }]
  });
  const state = EditorState.create({
    schema,
    doc: initialDocument,
    plugins: [createNotepadStableNodeIdPlugin()]
  });
  const result = state.applyTransaction(
    state.tr.replaceWith(0, state.doc.content.size, insertedDocument.content)
  );

  assert.equal(isNotepadDocumentTree(result.state.doc.toJSON()), true);
  const ids = new Set<string>();
  result.state.doc.descendants((node) => {
    if (node.attrs.nodeId) ids.add(String(node.attrs.nodeId));
  });
  assert.equal(ids.size, 4);
});

test("inserted section boundaries receive stable section identities", () => {
  const schema = getSchema(createNotepadSchemaExtensions());
  const state = EditorState.create({
    schema,
    doc: schema.nodeFromJSON({
      type: "doc",
      content: [{ type: "paragraph", attrs: { nodeId: "paragraph-1" } }]
    }),
    plugins: [createNotepadStableNodeIdPlugin()]
  });
  const sectionBreak = schema.nodeFromJSON({
    type: "sectionBreak",
    attrs: { breakType: "nextPage" }
  });
  const result = state.applyTransaction(state.tr.insert(0, sectionBreak));
  const inserted = result.state.doc.child(0);

  assert.equal(typeof inserted.attrs.nodeId, "string");
  assert.match(String(inserted.attrs.sectionId), /^section-/u);
  assert.equal(isNotepadDocumentTree(result.state.doc.toJSON()), true);
});

test("Word blank-page insertion uses one or two page breaks only where the cursor needs them", () => {
  const schema = getSchema(createNotepadSchemaExtensions());
  const insertAt = (position: number) => {
    const document = schema.nodeFromJSON({
      type: "doc",
      content: [{
        type: "paragraph",
        attrs: { nodeId: "source-paragraph" },
        content: [{ type: "text", text: "abcdef" }]
      }]
    });
    const state = EditorState.create({
      schema,
      doc: document,
      selection: TextSelection.create(document, position),
      plugins: [createNotepadStableNodeIdPlugin()]
    });
    assert.equal(notepadBlankPageInsertionAvailable(state), true);
    const transaction = notepadBlankPageInsertionTransaction(state);
    assert.ok(transaction);
    return state.applyTransaction(transaction).state;
  };

  const atStart = insertAt(1);
  assert.deepEqual(Array.from({ length: atStart.doc.childCount }, (_, index) => atStart.doc.child(index).type.name), [
    "paragraph", "pageBreak", "paragraph"
  ]);
  assert.equal(atStart.doc.child(0).textContent, "");
  assert.equal(atStart.doc.child(2).textContent, "abcdef");

  const inMiddle = insertAt(4);
  assert.deepEqual(Array.from({ length: inMiddle.doc.childCount }, (_, index) => inMiddle.doc.child(index).type.name), [
    "paragraph", "pageBreak", "paragraph", "pageBreak", "paragraph"
  ]);
  assert.equal(inMiddle.doc.child(0).textContent, "abc");
  assert.equal(inMiddle.doc.child(2).textContent, "");
  assert.equal(inMiddle.doc.child(4).textContent, "def");
  assert.equal(inMiddle.doc.textContent, "abcdef");
  assert.equal(inMiddle.selection.$from.parent.textContent, "");
  assert.equal(inMiddle.selection.$from.parentOffset, 0);

  const atEnd = insertAt(7);
  assert.deepEqual(Array.from({ length: atEnd.doc.childCount }, (_, index) => atEnd.doc.child(index).type.name), [
    "paragraph", "pageBreak", "paragraph"
  ]);
  assert.equal(atEnd.doc.child(0).textContent, "abcdef");
  assert.equal(atEnd.doc.child(2).textContent, "");
  assert.equal(atEnd.selection.$from.parent.type.name, "paragraph");
  assert.equal(atEnd.selection.$from.parent.textContent, "");

  for (const state of [atStart, inMiddle, atEnd]) {
    assert.equal(isNotepadDocumentTree(state.doc.toJSON()), true);
    const ids = new Set<string>();
    state.doc.descendants((node) => {
      if (node.attrs.nodeId) ids.add(String(node.attrs.nodeId));
    });
    assert.equal(ids.size, state.doc.childCount);
  }
});

test("a selected platform page break is removed as a NodeSelection", () => {
  const schema = getSchema(createNotepadSchemaExtensions());
  const document = schema.nodeFromJSON({
    type: "doc",
    content: [
      { type: "paragraph", attrs: { nodeId: "paragraph-1" } },
      { type: "pageBreak", attrs: { nodeId: "page-break-1" } },
      { type: "paragraph", attrs: { nodeId: "paragraph-2" } }
    ]
  });
  let pageBreakPosition = -1;
  document.descendants((node, position) => {
    if (node.type.name === "pageBreak") pageBreakPosition = position;
  });
  const state = EditorState.create({ schema, doc: document });
  const selected = state.apply(
    state.tr.setSelection(NodeSelection.create(state.doc, pageBreakPosition))
  );
  const deleted = selected.apply(selected.tr.deleteSelection());

  let pageBreakRemaining = false;
  deleted.doc.descendants((node) => {
    if (node.type.name === "pageBreak") pageBreakRemaining = true;
  });
  assert.equal(pageBreakRemaining, false);
  assert.equal(isNotepadDocumentTree(deleted.doc.toJSON()), true);
});

test("Word Backspace and Delete remove only a page break adjacent to the text caret", () => {
  const schema = getSchema(createNotepadSchemaExtensions());
  const beforeText = "分页符前正文 Before the page break keeps its authored content。".repeat(6);
  const afterText = "分页符后正文 After the page break keeps its authored content。".repeat(6);
  assert.ok((beforeText + afterText).length >= 300);
  const document = schema.nodeFromJSON({
    type: "doc",
    content: [
      {
        type: "paragraph",
        attrs: { nodeId: "page-break-before" },
        content: [{ type: "text", text: beforeText, marks: [{ type: "bold" }] }]
      },
      { type: "pageBreak", attrs: { nodeId: "page-break-keyboard" } },
      {
        type: "paragraph",
        attrs: { nodeId: "page-break-after" },
        content: [{ type: "text", text: afterText, marks: [{ type: "italic" }] }]
      }
    ]
  });
  const beforeSize = document.child(0).nodeSize;
  const pageBreakSize = document.child(1).nodeSize;

  const backwardState = EditorState.create({
    schema,
    doc: document,
    selection: TextSelection.create(document, beforeSize + pageBreakSize + 1)
  });
  const backwardTransaction = notepadAdjacentPageBreakDeletionTransaction(backwardState, "backward");
  assert.ok(backwardTransaction);
  const afterBackspace = backwardState.apply(backwardTransaction);
  assert.deepEqual(
    Array.from({ length: afterBackspace.doc.childCount }, (_, index) => afterBackspace.doc.child(index).type.name),
    ["paragraph", "paragraph"]
  );
  assert.equal(afterBackspace.doc.textContent, beforeText + afterText);
  assert.equal(afterBackspace.doc.child(0).attrs.nodeId, "page-break-before");
  assert.equal(afterBackspace.doc.child(1).attrs.nodeId, "page-break-after");
  assert.equal(afterBackspace.doc.child(0).child(0).marks[0]?.type.name, "bold");
  assert.equal(afterBackspace.doc.child(1).child(0).marks[0]?.type.name, "italic");

  const forwardState = EditorState.create({
    schema,
    doc: document,
    selection: TextSelection.create(document, beforeSize - 1)
  });
  const forwardTransaction = notepadAdjacentPageBreakDeletionTransaction(forwardState, "forward");
  assert.ok(forwardTransaction);
  const afterDelete = forwardState.apply(forwardTransaction);
  assert.deepEqual(afterDelete.doc.toJSON(), afterBackspace.doc.toJSON());

  const insideText = EditorState.create({
    schema,
    doc: document,
    selection: TextSelection.create(document, 2)
  });
  assert.equal(notepadAdjacentPageBreakDeletionTransaction(insideText, "backward"), null);
  assert.equal(notepadAdjacentPageBreakDeletionTransaction(insideText, "forward"), null);
});

test("Word protected spaces and hyphens remain authored inline text with active marks", () => {
  const schema = getSchema(createNotepadSchemaExtensions());
  const bilingual = "治理术语 Governance terminology, 版本 2026, measurement units and bilingual source text remain stable。".repeat(6);
  assert.ok(bilingual.length >= 300);
  const document = schema.nodeFromJSON({
    type: "doc",
    content: [{
      type: "paragraph",
      attrs: { nodeId: "protected-character-paragraph" },
      content: [{ type: "text", text: bilingual, marks: [{ type: "bold" }] }]
    }]
  });
  let state = EditorState.create({
    schema,
    doc: document,
    selection: TextSelection.create(document, 2)
  });

  const space = notepadProtectedCharacterTransaction(state, "\u00a0");
  assert.ok(space);
  state = state.apply(space);
  assert.equal(state.doc.textContent, `${bilingual.slice(0, 1)}\u00a0${bilingual.slice(1)}`);
  assert.equal(state.doc.child(0).child(0).marks[0]?.type.name, "bold");

  const hyphen = notepadProtectedCharacterTransaction(state, "\u2011");
  assert.ok(hyphen);
  state = state.apply(hyphen);
  assert.equal(state.doc.textContent, `${bilingual.slice(0, 1)}\u00a0\u2011${bilingual.slice(1)}`);
  assert.equal(state.doc.child(0).attrs.nodeId, "protected-character-paragraph");
  assert.equal(state.doc.child(0).child(0).marks[0]?.type.name, "bold");
  assert.equal(isNotepadDocumentTree(state.doc.toJSON()), true);
});

test("Word Ctrl+Backspace and Ctrl+Delete remove one bilingual word without crossing inline boundaries", () => {
  const schema = getSchema(createNotepadSchemaExtensions());
  const tail = "平台正文 keeps bilingual governance terms, punctuation, formatting, and collaboration positions stable。".repeat(5);
  assert.ok(tail.length >= 300);
  const document = schema.nodeFromJSON({
    type: "doc",
    content: [{
      type: "paragraph",
      attrs: { nodeId: "word-deletion-paragraph" },
      content: [
        { type: "text", text: "治理 policy", marks: [{ type: "bold" }] },
        { type: "hardBreak" },
        { type: "text", text: `review ${tail}`, marks: [{ type: "italic" }] }
      ]
    }]
  });
  const policyEnd = 1 + "治理 policy".length;
  let backwardState = EditorState.create({
    schema,
    doc: document,
    selection: TextSelection.create(document, policyEnd)
  });
  const backward = notepadWordDeletionTransaction(backwardState, "backward");
  assert.ok(backward);
  backwardState = backwardState.apply(backward);
  assert.equal(backwardState.doc.child(0).textContent, `治理 review ${tail}`);
  assert.equal(backwardState.doc.child(0).child(0).marks[0]?.type.name, "bold");
  assert.equal(backwardState.doc.child(0).child(2).marks[0]?.type.name, "italic");

  const reviewStart = policyEnd + 1;
  let forwardState = EditorState.create({
    schema,
    doc: document,
    selection: TextSelection.create(document, reviewStart)
  });
  const forward = notepadWordDeletionTransaction(forwardState, "forward");
  assert.ok(forward);
  forwardState = forwardState.apply(forward);
  assert.equal(forwardState.doc.child(0).textContent, `治理 policy ${tail}`);
  assert.equal(forwardState.doc.child(0).attrs.nodeId, "word-deletion-paragraph");
  assert.equal(forwardState.doc.child(0).child(1).type.name, "hardBreak");

  const paragraphStart = EditorState.create({
    schema,
    doc: document,
    selection: TextSelection.create(document, 1)
  });
  assert.equal(notepadWordDeletionTransaction(paragraphStart, "backward"), null);
});

test("Word Ctrl+Arrow navigation moves and extends across bilingual word boundaries", () => {
  const schema = getSchema(createNotepadSchemaExtensions());
  const tail = "核心正文 keeps formatting, stable identities, punctuation, and collaboration positions unchanged。".repeat(6);
  assert.ok(tail.length >= 300);
  const text = `治理 policy review ${tail}`;
  const document = schema.nodeFromJSON({
    type: "doc",
    content: [{
      type: "paragraph",
      attrs: { nodeId: "word-navigation-paragraph" },
      content: [{ type: "text", text, marks: [{ type: "bold" }] }]
    }]
  });
  let state = EditorState.create({
    schema,
    doc: document,
    selection: TextSelection.create(document, 1)
  });

  const firstForward = notepadWordNavigationTransaction(state, "forward");
  assert.ok(firstForward);
  state = state.apply(firstForward);
  assert.equal(state.selection.from, 4);
  const secondForward = notepadWordNavigationTransaction(state, "forward");
  assert.ok(secondForward);
  state = state.apply(secondForward);
  assert.equal(state.selection.from, 11);

  const backward = notepadWordNavigationTransaction(state, "backward");
  assert.ok(backward);
  state = state.apply(backward);
  assert.equal(state.selection.from, 4);

  const extend = notepadWordNavigationTransaction(state, "forward", true);
  assert.ok(extend);
  state = state.apply(extend);
  assert.equal(state.selection.anchor, 4);
  assert.equal(state.selection.head, 11);
  assert.equal(state.doc.textBetween(state.selection.from, state.selection.to), "policy ");
  assert.equal(state.doc.child(0).attrs.nodeId, "word-navigation-paragraph");
  assert.equal(state.doc.child(0).child(0).marks[0]?.type.name, "bold");
});

test("Word Ctrl+Home and Ctrl+End navigate and extend across a long semantic document", () => {
  const schema = getSchema(createNotepadSchemaExtensions());
  const bilingual = "长文导航 keeps Chinese and English paragraphs, formatting, page boundaries, and collaboration positions stable。".repeat(6);
  assert.ok(bilingual.length >= 300);
  const document = schema.nodeFromJSON({
    type: "doc",
    content: [
      { type: "paragraph", attrs: { nodeId: "document-start" }, content: [{ type: "text", text: "Opening" }] },
      { type: "pageBreak", attrs: { nodeId: "document-navigation-break" } },
      {
        type: "paragraph",
        attrs: { nodeId: "document-middle" },
        content: [{ type: "text", text: bilingual, marks: [{ type: "bold" }] }]
      },
      { type: "paragraph", attrs: { nodeId: "document-end" }, content: [{ type: "text", text: "Closing terminal" }] }
    ]
  });
  const middlePosition = document.child(0).nodeSize + document.child(1).nodeSize + 5;
  const endPosition = document.content.size - 1;
  const baseState = EditorState.create({
    schema,
    doc: document,
    selection: TextSelection.create(document, middlePosition)
  });

  const start = notepadDocumentNavigationTransaction(baseState, "start");
  assert.ok(start);
  assert.equal(start.selection.from, 1);
  assert.equal(start.docChanged, false);
  const end = notepadDocumentNavigationTransaction(baseState, "end");
  assert.ok(end);
  assert.equal(end.selection.from, endPosition);
  assert.equal(end.docChanged, false);

  const extendStart = notepadDocumentNavigationTransaction(baseState, "start", true);
  assert.ok(extendStart);
  assert.equal(extendStart.selection.anchor, middlePosition);
  assert.equal(extendStart.selection.head, 1);
  const extendEnd = notepadDocumentNavigationTransaction(baseState, "end", true);
  assert.ok(extendEnd);
  assert.equal(extendEnd.selection.anchor, middlePosition);
  assert.equal(extendEnd.selection.head, endPosition);
  assert.equal(extendEnd.doc.textContent, document.textContent);
  assert.equal(extendEnd.doc.child(2).attrs.nodeId, "document-middle");
  assert.equal(extendEnd.doc.child(2).child(0).marks[0]?.type.name, "bold");
});

test("Word Ctrl+ArrowUp and Ctrl+ArrowDown navigate and extend across semantic paragraphs", () => {
  const schema = getSchema(createNotepadSchemaExtensions());
  const bilingual = "Long-form paragraph navigation keeps Chinese and English text, formatting, page boundaries, and collaboration identities stable. ".repeat(4);
  assert.ok(bilingual.length >= 300);
  const document = schema.nodeFromJSON({
    type: "doc",
    content: [
      { type: "paragraph", attrs: { nodeId: "paragraph-navigation-opening" }, content: [{ type: "text", text: "Opening paragraph" }] },
      { type: "pageBreak", attrs: { nodeId: "paragraph-navigation-break" } },
      {
        type: "paragraph",
        attrs: { nodeId: "paragraph-navigation-body" },
        content: [{ type: "text", text: bilingual, marks: [{ type: "bold" }] }]
      },
      {
        type: "bulletList",
        attrs: { nodeId: "paragraph-navigation-list" },
        content: [{
          type: "listItem",
          attrs: { nodeId: "paragraph-navigation-item" },
          content: [{
            type: "paragraph",
            attrs: { nodeId: "paragraph-navigation-list-text" },
            content: [{ type: "text", text: "Nested list paragraph", marks: [{ type: "italic" }] }]
          }]
        }]
      },
      { type: "paragraph", attrs: { nodeId: "paragraph-navigation-closing" }, content: [{ type: "text", text: "Closing paragraph" }] }
    ]
  });
  const textblocks: Array<{ from: number; to: number; nodeId: string }> = [];
  document.descendants((node, position) => {
    if (node.isTextblock) {
      textblocks.push({ from: position + 1, to: position + node.nodeSize - 1, nodeId: String(node.attrs.nodeId) });
      return false;
    }
    return true;
  });
  const opening = textblocks.find(({ nodeId }) => nodeId === "paragraph-navigation-opening");
  const body = textblocks.find(({ nodeId }) => nodeId === "paragraph-navigation-body");
  const list = textblocks.find(({ nodeId }) => nodeId === "paragraph-navigation-list-text");
  const closing = textblocks.find(({ nodeId }) => nodeId === "paragraph-navigation-closing");
  assert.ok(opening && body && list && closing);

  const middlePosition = body.from + 25;
  let state = EditorState.create({ schema, doc: document, selection: TextSelection.create(document, middlePosition) });
  const currentStart = notepadParagraphNavigationTransaction(state, "previous");
  assert.ok(currentStart);
  state = state.apply(currentStart);
  assert.equal(state.selection.from, body.from);
  const previous = notepadParagraphNavigationTransaction(state, "previous");
  assert.ok(previous);
  state = state.apply(previous);
  assert.equal(state.selection.from, opening.from);

  state = EditorState.create({ schema, doc: document, selection: TextSelection.create(document, middlePosition) });
  const next = notepadParagraphNavigationTransaction(state, "next");
  assert.ok(next);
  state = state.apply(next);
  assert.equal(state.selection.from, list.from);
  const nextAgain = notepadParagraphNavigationTransaction(state, "next");
  assert.ok(nextAgain);
  state = state.apply(nextAgain);
  assert.equal(state.selection.from, closing.from);
  const finalEnd = notepadParagraphNavigationTransaction(state, "next");
  assert.ok(finalEnd);
  state = state.apply(finalEnd);
  assert.equal(state.selection.from, closing.to);

  const extendState = EditorState.create({ schema, doc: document, selection: TextSelection.create(document, middlePosition) });
  const extend = notepadParagraphNavigationTransaction(extendState, "next", true);
  assert.ok(extend);
  assert.equal(extend.selection.anchor, middlePosition);
  assert.equal(extend.selection.head, list.from);
  assert.equal(extend.docChanged, false);
  assert.equal(extend.doc.textContent, document.textContent);
  assert.equal(extend.doc.child(2).attrs.nodeId, "paragraph-navigation-body");
  assert.equal(extend.doc.child(2).child(0).marks[0]?.type.name, "bold");
  assert.equal(extend.doc.child(3).child(0).child(0).child(0).marks[0]?.type.name, "italic");
});

test("Word Shift+F5 returns to the last local edit without following remote collaboration changes", () => {
  const schema = getSchema(createNotepadSchemaExtensions());
  const bilingual = "Long-form editing keeps Chinese-English text, formatting, stable identities, and collaboration positions intact while the user navigates elsewhere. ".repeat(4);
  assert.ok(bilingual.length >= 300);
  const document = schema.nodeFromJSON({
    type: "doc",
    content: [
      {
        type: "paragraph",
        attrs: { nodeId: "last-edit-opening" },
        content: [{ type: "text", text: `Opening ${bilingual}`, marks: [{ type: "bold" }] }]
      },
      {
        type: "paragraph",
        attrs: { nodeId: "last-edit-closing" },
        content: [{ type: "text", text: "Closing collaboration paragraph", marks: [{ type: "italic" }] }]
      }
    ]
  });
  let state = EditorState.create({
    schema,
    doc: document,
    selection: TextSelection.create(document, 1),
    plugins: [createNotepadLastEditPlugin()]
  });
  assert.equal(notepadLastEditNavigationTransaction(state), null);

  const localText = "Edited ";
  let localEdit = state.tr.insertText(localText, 1);
  const localEditPosition = 1 + localText.length;
  localEdit = localEdit.setSelection(TextSelection.create(localEdit.doc, localEditPosition));
  state = state.apply(localEdit);

  const closingStart = state.doc.child(0).nodeSize + 1;
  const remoteText = "Remote ";
  let remoteEdit = state.tr.insertText(remoteText, closingStart);
  remoteEdit = remoteEdit
    .setSelection(TextSelection.create(remoteEdit.doc, closingStart + remoteText.length))
    .setMeta(ySyncPluginKey, { isChangeOrigin: true });
  state = state.apply(remoteEdit);
  assert.equal(state.selection.from, closingStart + remoteText.length);

  const navigation = notepadLastEditNavigationTransaction(state);
  assert.ok(navigation);
  assert.equal(navigation.selection.from, localEditPosition);
  assert.equal(navigation.selection.empty, true);
  assert.equal(navigation.docChanged, false);
  assert.equal(navigation.getMeta("notepadLastEditNavigation"), true);
  assert.equal(navigation.doc.child(0).attrs.nodeId, "last-edit-opening");
  assert.equal(navigation.doc.child(0).child(0).marks[0]?.type.name, "bold");
  assert.equal(navigation.doc.child(1).attrs.nodeId, "last-edit-closing");
  assert.equal(navigation.doc.child(1).lastChild?.marks[0]?.type.name, "italic");
});

test("Word F4 repeats the last governed formatting action and clears it after unrelated local edits", () => {
  const schema = getSchema(createNotepadSchemaExtensions());
  const firstText = "First governed formatting target keeps Chinese-English text and source identity stable. ".repeat(3);
  const secondText = "Second governed formatting target receives the repeated action without replaying old document positions. ".repeat(3);
  assert.ok((firstText + secondText).length >= 300);
  const document = schema.nodeFromJSON({
    type: "doc",
    content: [
      { type: "paragraph", attrs: { nodeId: "repeat-format-first" }, content: [{ type: "text", text: firstText }] },
      { type: "paragraph", attrs: { nodeId: "repeat-format-second" }, content: [{ type: "text", text: secondText, marks: [{ type: "italic" }] }] }
    ]
  });
  let state = EditorState.create({
    schema,
    doc: document,
    selection: TextSelection.create(document, 1, 1 + firstText.length),
    plugins: [createNotepadRepeatFormattingPlugin()]
  });
  assert.equal(notepadRepeatFormattingTransaction(state), null);

  const sourceFormat = notepadTextStyleTransaction(state, { fontFamily: "arial", color: "#287a45" });
  assert.ok(sourceFormat);
  state = state.apply(sourceFormat);

  let remote = state.tr.insertText(" Remote", state.doc.content.size - 1);
  remote = remote.setMeta(ySyncPluginKey, { isChangeOrigin: true });
  state = state.apply(remote);
  const secondStart = state.doc.child(0).nodeSize + 1;
  state = state.apply(state.tr.setSelection(TextSelection.create(state.doc, secondStart, secondStart + secondText.length)));

  const repeated = notepadRepeatFormattingTransaction(state);
  assert.ok(repeated);
  assert.equal(repeated.docChanged, true);
  state = state.apply(repeated);
  assert.equal(state.doc.textContent, `${firstText}${secondText} Remote`);
  assert.equal(state.doc.child(0).attrs.nodeId, "repeat-format-first");
  assert.equal(state.doc.child(1).attrs.nodeId, "repeat-format-second");
  const repeatedRuns: string[] = [];
  state.doc.child(1).descendants((node) => {
    if (node.isText && node.marks.some((mark) => mark.type.name === "textStyle"
      && mark.attrs.fontFamily === "arial" && mark.attrs.color === "#287a45")) {
      repeatedRuns.push(node.text ?? "");
    }
  });
  assert.equal(repeatedRuns.join(""), secondText);
  assert.equal(state.doc.child(1).child(0).marks.some((mark) => mark.type.name === "italic"), true);

  const unrelatedEdit = state.tr.insertText("X", secondStart);
  state = state.apply(unrelatedEdit);
  assert.equal(notepadRepeatFormattingTransaction(state), null);
});
