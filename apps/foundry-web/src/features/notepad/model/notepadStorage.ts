import { parseNotepadDocumentContentEnvelope } from "#shared/notepad";
import { seededNotepadDocument, type NotepadDocument } from "./notepadProjectResources";

export function notepadStorageKey(projectId: string): string {
  return `foundry:notepad:${projectId}`;
}

export function readNotepadDocuments(
  storageKey: string,
  projectId: string,
  projectName: string
): NotepadDocument[] {
  if (typeof window !== "undefined") {
    try {
      const parsed = JSON.parse(window.localStorage.getItem(storageKey) ?? "[]") as NotepadDocument[];
      const documents = Array.isArray(parsed)
        ? parsed.map(normalizeStoredNotepadDocument).filter((document): document is NotepadDocument => Boolean(document))
        : [];
      if (documents.length === parsed.length && documents.length) return documents;
    } catch {
      // Fall through to seeded project documentation.
    }
  }
  return [seededNotepadDocument(projectId, projectName)];
}

export function writeNotepadDocuments(storageKey: string, documents: NotepadDocument[]) {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(storageKey, JSON.stringify(documents));
}

function normalizeStoredNotepadDocument(value: unknown): NotepadDocument | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const document = value as Record<string, unknown>;
  if (typeof document.id !== "string" || typeof document.title !== "string") return null;
  const content = parseNotepadDocumentContentEnvelope(document.content);
  if (!content) return null;
  return {
    ...(document as unknown as NotepadDocument),
    content
  };
}
