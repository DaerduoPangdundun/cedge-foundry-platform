import { FREE_APPLICATION_SOURCE_LIMITS, type PlatformFreeApplicationPublishRequest } from "#shared/applications";
import type { FoundryCodeFile, FoundryCodeTreeItem } from "../../../shared/types";
import { languageForPath } from "../../code-repositories/domain/codeUtils";

export type FreeApplicationSourceFile = { path: string; content: string };

// The existing source snapshot persists files, so empty directories use a small
// JSON marker that the builder already accepts and the IDE does not expose.
const folderMarkerName = ".folder.json";
const folderMarkerContent = '{"kind":"foundry.free-application.folder","version":1}\n';

export function freeApplicationFolderMarker(path: string): FreeApplicationSourceFile {
  return { path: `${path}/${folderMarkerName}`, content: folderMarkerContent };
}

export function isFreeApplicationFolderMarker(file: FreeApplicationSourceFile): boolean {
  return file.path.endsWith(`/${folderMarkerName}`) && file.content.trim() === folderMarkerContent.trim();
}

export function validFreeApplicationFolderPath(path: string): boolean {
  return path.length > 0 && path.length + folderMarkerName.length + 1 <= FREE_APPLICATION_SOURCE_LIMITS.maxPathLength
    && /^[a-zA-Z0-9_][a-zA-Z0-9_./-]*$/u.test(path)
    && path.split("/").every(segment => segment && segment !== "." && segment !== "..");
}

export function freeApplicationPathAvailable(files: FreeApplicationSourceFile[], path: string, originalPath?: string): boolean {
  return !files.some(file => file.path !== originalPath && (
    file.path === path || file.path.startsWith(`${path}/`) || path.startsWith(`${file.path}/`)
  ));
}

export function freeApplicationMovedPath(path: string, original: string, target: string, directory: boolean): string {
  return path === original || (directory && path.startsWith(`${original}/`)) ? target + path.slice(original.length) : path;
}

export function moveFreeApplicationSource(files: FreeApplicationSourceFile[], original: string, target: string, directory: boolean): FreeApplicationSourceFile[] | null {
  if (!original || original === target || (directory && target.startsWith(`${original}/`))) return null;
  if (!(directory ? validFreeApplicationFolderPath(target) : validFreeApplicationEditorPath(target))) return null;
  const moving = files.filter(file => file.path === original || (directory && file.path.startsWith(`${original}/`)));
  const retained = files.filter(file => !moving.includes(file));
  if (!moving.length || !freeApplicationPathAvailable(retained, target)) return null;
  const moved = moving.map(file => ({ ...file, path: freeApplicationMovedPath(file.path, original, target, directory) }));
  if (moved.some(file => !validFreeApplicationEditorPath(file.path) || !freeApplicationPathAvailable(retained, file.path))) return null;
  return files.map(file => ({ ...file, path: freeApplicationMovedPath(file.path, original, target, directory) }));
}

export function freeApplicationEditorFile(file: FreeApplicationSourceFile, repoId: string, modifiedAt: string): FoundryCodeFile {
  return { repoId, path: file.path, content: file.content, language: file.path.endsWith(".jsx") ? "javascript" : languageForPath(file.path) ?? "plaintext",
    size: new TextEncoder().encode(file.content).length, modifiedAt };
}

export function freeApplicationEditorTree(files: FreeApplicationSourceFile[], modifiedAt: string): FoundryCodeTreeItem[] {
  const root: FoundryCodeTreeItem = { name: "", path: "", kind: "directory", modifiedAt, children: [] };
  for (const file of files) {
    let parent = root;
    const segments = file.path.split("/");
    segments.forEach((name, index) => {
      const path = segments.slice(0, index + 1).join("/");
      if (index === segments.length - 1) {
        if (!isFreeApplicationFolderMarker(file)) parent.children!.push({ name, path, kind: "file", language: languageForPath(file.path), size: new TextEncoder().encode(file.content).length, modifiedAt });
      } else {
        let directory = parent.children!.find(item => item.path === path && item.kind === "directory");
        if (!directory) { directory = { name, path, kind: "directory", modifiedAt, children: [] }; parent.children!.push(directory); }
        parent = directory;
      }
    });
  }
  function sort(items: FoundryCodeTreeItem[]): FoundryCodeTreeItem[] {
    return items.sort((a, b) => (a.kind === b.kind ? a.name.localeCompare(b.name) : a.kind === "directory" ? -1 : 1))
      .map(item => item.children ? { ...item, children: sort(item.children) } : item);
  }
  return sort(root.children!);
}

export function validFreeApplicationEditorPath(path: string): boolean {
  return path.length <= FREE_APPLICATION_SOURCE_LIMITS.maxPathLength && /^[a-zA-Z0-9_][a-zA-Z0-9_./-]*\.(?:tsx?|jsx?|css|json)$/u.test(path)
    && !path.includes("\\") && path.split("/").every(segment => segment && segment !== "." && segment !== "..");
}

/** GET file records have IDs/digests; PUT accepts only the source snapshot fields. */
export function freeApplicationSourceSaveRequest(expectedUpdatedAt: string, files: FreeApplicationSourceFile[], draft: PlatformFreeApplicationPublishRequest) {
  if (!files.length || files.length > FREE_APPLICATION_SOURCE_LIMITS.maxFiles) throw new Error(`Application source exceeds the ${FREE_APPLICATION_SOURCE_LIMITS.maxFiles} file limit.`);
  const sourceFiles = files.map(({ path, content }) => ({ path, content: content || "\n" })), paths = new Set<string>();
  let sourceBytes = 0;
  for (const file of sourceFiles) {
    if (!validFreeApplicationEditorPath(file.path) || paths.has(file.path)) throw new Error("Invalid or duplicate application source path.");
    paths.add(file.path);
    const fileBytes = new TextEncoder().encode(file.content).length;
    if (fileBytes > FREE_APPLICATION_SOURCE_LIMITS.maxFileBytes) throw new Error("Application source file exceeds 2 MiB.");
    sourceBytes += fileBytes;
    if (sourceBytes > FREE_APPLICATION_SOURCE_LIMITS.maxBytes) throw new Error("Application source exceeds 4 MiB.");
  }
  return { expectedUpdatedAt, files: sourceFiles, draft };
}
