import type { NotepadInterchangeFormat } from "#notepad-runtime/editor";

export const NOTEPAD_INTERCHANGE_MAX_FILE_BYTES = 4 * 1024 * 1024;

export function notepadInterchangeFormatForFile(file: Pick<File, "name" | "type">): NotepadInterchangeFormat | null {
  const name = file.name.toLowerCase();
  const type = file.type.toLowerCase();
  if (name.endsWith(".md") || name.endsWith(".markdown") || type === "text/markdown") return "markdown";
  if (name.endsWith(".txt") || type === "text/plain") return "plainText";
  return null;
}

export function notepadInterchangeFileName(title: string, format: NotepadInterchangeFormat): string {
  const safeTitle = title.trim().replace(/[<>:"/\\|?*\u0000-\u001f]+/g, "-").replace(/[. ]+$/g, "").slice(0, 120)
    || "document";
  return `${safeTitle}.${format === "markdown" ? "md" : "txt"}`;
}

export function downloadNotepadInterchange(content: string, fileName: string, format: NotepadInterchangeFormat): void {
  const blob = new Blob([content], {
    type: `${format === "markdown" ? "text/markdown" : "text/plain"};charset=utf-8`
  });
  const href = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = href;
  link.download = fileName;
  link.click();
  URL.revokeObjectURL(href);
}
