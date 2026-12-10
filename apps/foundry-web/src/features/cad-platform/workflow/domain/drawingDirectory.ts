import { drawingFileFormat, type DrawingFileFormat } from "./drawingFormats";
import type { CadDrawing } from "./types";

export type DrawingDirectoryFile = {fileId: string; name: string; sha256: string; resourceId: string; sizeBytes: number};
export type DrawingDirectoryEntry = {key: string; file: DrawingDirectoryFile; format: DrawingFileFormat; drawing?: CadDrawing};
export type DrawingDirectoryFormat = "all" | DrawingFileFormat;

/** File metadata is the current source roster. CAD discovery supplies a launch
 * descriptor only when it still describes that exact file binding. */
export function drawingDirectoryEntries(files: readonly DrawingDirectoryFile[], drawings: readonly CadDrawing[]): DrawingDirectoryEntry[] {
  const seen = new Set<string>(), fileResources = new Map<string, Set<string>>(), drawingsByFile = new Map<string, CadDrawing[]>();
  for (const drawing of drawings) if (drawing.fileId) {
    const candidates = drawingsByFile.get(drawing.fileId) ?? [];
    candidates.push(drawing); drawingsByFile.set(drawing.fileId, candidates);
  }
  for (const file of files) {
    const resources = fileResources.get(file.fileId) ?? new Set<string>();
    resources.add(file.resourceId); fileResources.set(file.fileId, resources);
  }
  return files.flatMap(file => {
    const format = drawingFileFormat(file.name), key = JSON.stringify([file.resourceId, file.fileId]);
    if (!format || seen.has(key)) return [];
    seen.add(key);
    const drawing = format === "dwg" ? drawingsByFile.get(file.fileId)?.find(candidate => (!candidate.sourceSha256 || candidate.sourceSha256 === file.sha256)
      && (candidate.sourceResourceId ? candidate.sourceResourceId === file.resourceId : fileResources.get(file.fileId)?.size === 1)) : undefined;
    return [{key, file, format, ...(drawing ? {drawing} : {})}];
  });
}

export function filterDrawingDirectory(entries: readonly DrawingDirectoryEntry[], query: string, format: DrawingDirectoryFormat, locale: string): DrawingDirectoryEntry[] {
  const normalized = query.normalize("NFKC").trim().toLocaleLowerCase(locale);
  return entries.filter(entry => (format === "all" || entry.format === format)
    && entry.file.name.normalize("NFKC").toLocaleLowerCase(locale).includes(normalized));
}
