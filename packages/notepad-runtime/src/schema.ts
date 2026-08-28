import { Extension, Mark, Node, mergeAttributes, type Extensions } from "@tiptap/core";
import Highlight from "@tiptap/extension-highlight";
import { TableKit, TableView } from "@tiptap/extension-table";
import TextAlign from "@tiptap/extension-text-align";
import StarterKit from "@tiptap/starter-kit";
import { closeHistory } from "@tiptap/pm/history";
import { Fragment, Slice, type Node as ProseMirrorNode, type ResolvedPos } from "@tiptap/pm/model";
import { AllSelection, NodeSelection, Plugin, PluginKey, Selection, TextSelection, type EditorState, type Transaction } from "@tiptap/pm/state";
import type { EditorView } from "@tiptap/pm/view";
import { ySyncPluginKey } from "y-prosemirror";
import {
  NOTEPAD_TABLE_CELL_BORDER_SIDES,
  isNotepadBulletListStyle,
  isNotepadCaptionAttributes,
  isNotepadCaptionIndexAttributes,
  isNotepadBibliographyAttributes,
  isNotepadCitationAttributes,
  isNotepadCitationSources,
  isNotepadCommentAnchorAttributes,
  isNotepadCommentThreads,
  isNotepadTrackedChangeMarkAttributes,
  isNotepadTrackedChanges,
  isNotepadHeadingNumberingConfig,
  isNotepadImageAttributes,
  isNotepadDropCapAttributes,
  isNotepadCrossReferenceAttributes,
  isNotepadListStyle,
  isNotepadNoteReferenceAttributes,
  isNotepadNumberingStyle,
  isNotepadParagraphFormatAttributes,
  isNotepadParagraphDecorationAttributes,
  isNotepadParagraphStyle,
  isNotepadPageFieldAttributes,
  isNotepadTextFlowAttributes,
  isNotepadRubyAttributes,
  isNotepadTextStyleAttributes,
  isNotepadUnderlineAttributes,
  isNotepadStrikeAttributes,
  isNotepadTableCellFormatAttributes,
  isNotepadTableRowFormatAttributes,
  isNotepadTableOfContentsAttributes,
  isNotepadTableCellVerticalAlignment,
  isNotepadTableCellHorizontalAlignment,
  isNotepadTableCellTextDirection,
  isNotepadTableFormatAttributes,
  isNotepadTableAlignment,
  isNotepadTableLayoutMode,
  isNotepadTableStyle,
  notepadOrderedListTypeForStyle,
  notepadCaptionLabel,
  type NotepadCaptionKind,
  type NotepadCaptionIndexAttributes,
  type NotepadCaptionIndexEntry,
  type NotepadBibliographyAttributes,
  type NotepadCitationSource,
  type NotepadCommentThread,
  type NotepadTrackedChangeRecord,
  type NotepadHeadingNumberingConfig,
  type NotepadImageAlignment,
  type NotepadImageAttributes,
  type NotepadImageMimeType,
  type NotepadImageWrapStyle,
  type NotepadBulletListStyle,
  type NotepadFontFamily,
  type NotepadDropCapAttributes,
  type NotepadListStyle,
  type NotepadNumberingStyle,
  type NotepadParagraphFormatAttributes,
  type NotepadParagraphDecorationAttributes,
  type NotepadParagraphStyle,
  type NotepadTableCellFormatAttributes,
  type NotepadTableRowFormatAttributes,
  type NotepadTableOfContentsAttributes,
  type NotepadTableOfContentsEntry,
  type NotepadTableCellVerticalAlignment,
  type NotepadTableCellHorizontalAlignment,
  type NotepadTableCellTextDirection,
  type NotepadTableFormatAttributes,
  type NotepadTableAlignment,
  type NotepadTableLayoutMode,
  type NotepadTableStyle,
  type NotepadTextStyleAttributes,
  type NotepadUnderlineAttributes,
  type NotepadStrikeAttributes,
  type NotepadTextFlowAttributes
} from "#shared/notepad";
import { NotepadStableNodeId } from "./stable-node-id.js";
import { notepadRenumberCaptionsTransaction, notepadRenumberNotesTransaction } from "./navigation.js";
import {
  NotepadTextStyle,
  NotepadUniformCharacterToggles,
  NotepadUnderlineFormatting,
  NotepadStrikeFormatting,
  NotepadHeadingNumbering,
  NotepadTableOfContents,
  NotepadBookmark,
  NotepadCrossReference,
  NotepadNoteReference,
  NotepadPageField,
  NotepadRuby,
  NotepadNoteNumbering,
  NotepadCaption,
  NotepadCaptionIndex,
  NotepadCaptionNumbering,
  NotepadCitationSources,
  NotepadCommentThreads,
  NotepadCommentAnchor,
  NotepadTrackedChanges,
  NotepadTrackedInsertion,
  NotepadTrackedDeletion,
  NotepadCitation,
  NotepadBibliography,
  NotepadPageBreak,
  NotepadColumnBreak,
  NotepadSectionBreak,
  NotepadImage,
  NotepadFoundryWidget
} from "./schema-text.js";
import type { NotepadSchemaExtensionOptions } from "./schema-text.js";
import {
  PlatformNotepadTableView,
  NotepadParagraphStyles,
  NotepadListStyles,
  NotepadTableFormats,
  NotepadPaginationRules,
  NotepadParagraphDecoration,
  NotepadDropCap,
  NotepadTextFlow,
  NotepadLastEditNavigation,
  NotepadRepeatFormatting,
  NotepadParagraphFormat
} from "./schema-layout.js";

export * from "./schema-text.js";
export * from "./schema-layout.js";

export function createNotepadSchemaExtensions(
  options: NotepadSchemaExtensionOptions = {}
): Extensions {
  return [
    StarterKit.configure({
      heading: { levels: [1, 2, 3] },
      link: {
        openOnClick: false,
        enableClickSelection: true
      },
      undoRedo: options.undoRedo === false ? false : {}
    }) as unknown as Extensions[number],
    TableKit.configure({
      table: { resizable: true, View: PlatformNotepadTableView },
      tableCell: {},
      tableHeader: {},
      tableRow: {}
    }),
    TextAlign.configure({ types: ["heading", "paragraph"] }),
    NotepadTextStyle,
    NotepadUniformCharacterToggles,
    NotepadUnderlineFormatting,
    NotepadStrikeFormatting,
    Highlight.configure({ multicolor: true }),
    NotepadHeadingNumbering,
    NotepadParagraphStyles,
    NotepadListStyles,
    NotepadTableFormats,
    NotepadTableOfContents,
    NotepadBookmark,
    NotepadCrossReference,
    NotepadNoteReference,
    NotepadPageField,
    NotepadRuby,
    NotepadNoteNumbering,
    NotepadCaption,
    NotepadCaptionIndex,
    NotepadCaptionNumbering,
    NotepadCitationSources,
    NotepadCommentThreads,
    NotepadCommentAnchor,
    NotepadTrackedChanges,
    NotepadTrackedInsertion,
    NotepadTrackedDeletion,
    NotepadCitation,
    NotepadBibliography,
    NotepadPaginationRules,
    NotepadParagraphDecoration,
    NotepadDropCap,
    NotepadTextFlow,
    NotepadLastEditNavigation,
    NotepadRepeatFormatting,
    NotepadParagraphFormat,
    NotepadPageBreak,
    NotepadColumnBreak,
    NotepadSectionBreak,
    NotepadStableNodeId,
    NotepadImage,
    NotepadFoundryWidget
  ];
}
