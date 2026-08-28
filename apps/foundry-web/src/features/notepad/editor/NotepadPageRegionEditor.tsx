import { Button, ButtonGroup } from "@blueprintjs/core";
import { useEffect, useRef, useState } from "react";
import type { CSSProperties } from "react";
import type { NotepadDocumentNode } from "#shared/notepad";
import {
  Editor,
  createNotepadEditorExtensions,
  type JSONContent,
  type NotepadCollaborationBinding
} from "#notepad-runtime/editor";

interface NotepadPageRegionEditorProps {
  active?: boolean;
  collaborationBinding: NotepadCollaborationBinding | null | undefined;
  content: NotepadDocumentNode;
  documentId: string;
  editable: boolean;
  field: string;
  label: string;
  insertPageCountLabel: string;
  insertPageNumberLabel: string;
  onUpdate: (document: NotepadDocumentNode) => void;
  placeholder: string;
  pageCount: number;
  pageNumber: string;
  focusMode?: "editor" | "pageNumber";
  focusRequest?: number;
  region: "header" | "footer";
}

export function NotepadPageRegionEditor({
  active = false,
  collaborationBinding,
  content,
  documentId,
  editable,
  field,
  label,
  insertPageCountLabel,
  insertPageNumberLabel,
  onUpdate,
  placeholder,
  pageCount,
  pageNumber,
  focusMode = "editor",
  focusRequest = 0,
  region
}: NotepadPageRegionEditorProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const hostRef = useRef<HTMLDivElement | null>(null);
  const editorRef = useRef<Editor | null>(null);
  const contentRef = useRef(content);
  const updateRef = useRef(onUpdate);
  const [empty, setEmpty] = useState(true);
  contentRef.current = content;
  updateRef.current = onUpdate;

  useEffect(() => {
    if (!hostRef.current || collaborationBinding === undefined) return;
    const collaborative = collaborationBinding !== null;
    const binding = collaborative
      ? { ...collaborationBinding, field }
      : undefined;
    const editor = new Editor({
      element: hostRef.current,
      extensions: createNotepadEditorExtensions(binding),
      ...(collaborative ? {} : { content: contentRef.current as JSONContent }),
      editable,
      editorProps: {
        attributes: {
          class: `notepad-prosemirror notepad-page-region-editor is-${region}`,
          "aria-label": label
        }
      },
      onCreate: ({ editor: current }) => setEmpty(current.isEmpty),
      onUpdate: ({ editor: current }) => {
        setEmpty(current.isEmpty);
        updateRef.current(current.getJSON() as NotepadDocumentNode);
      }
    });
    editorRef.current = editor;
    setEmpty(editor.isEmpty);
    return () => {
      editorRef.current = null;
      editor.destroy();
      hostRef.current?.replaceChildren();
    };
  }, [collaborationBinding, documentId, editable, field, label, region]);

  useEffect(() => {
    if (!active || !focusRequest) return;
    const frame = requestAnimationFrame(() => {
      containerRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
      if (focusMode === "pageNumber") {
        containerRef.current
          ?.querySelector<HTMLButtonElement>('[data-notepad-page-field-action="pageNumber"]')
          ?.focus();
        return;
      }
      editorRef.current?.chain().focus().run();
      hostRef.current?.querySelector<HTMLElement>(".notepad-page-region-editor")?.focus();
    });
    return () => cancelAnimationFrame(frame);
  }, [active, field, focusMode, focusRequest]);

  return (
    <div
      className={`notepad-page-region is-${region}${active ? " is-ribbon-target" : ""}`}
      data-empty={empty ? "true" : "false"}
      data-placeholder={placeholder}
      ref={containerRef}
      style={{
        "--notepad-page-field-number": `"${pageNumber}"`,
        "--notepad-page-field-count": `"${pageCount}"`
      } as CSSProperties}
    >
      {editable ? (
        <ButtonGroup className="notepad-page-field-controls" minimal>
          <Button
            data-notepad-page-field-action="pageNumber"
            icon="numbered-list"
            small
            text={insertPageNumberLabel}
            onClick={() => editorRef.current?.chain().focus().insertContent({ type: "pageField", attrs: { fieldKind: "pageNumber" } }).run()}
          />
          <Button
            icon="document"
            small
            text={insertPageCountLabel}
            onClick={() => editorRef.current?.chain().focus().insertContent({ type: "pageField", attrs: { fieldKind: "pageCount" } }).run()}
          />
        </ButtonGroup>
      ) : null}
      <div ref={hostRef} />
    </div>
  );
}
