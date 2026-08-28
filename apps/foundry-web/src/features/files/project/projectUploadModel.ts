export type ProjectUploadSelectionKind = "files" | "folder";

export function normalizeUploadRelativePath(value: string | null | undefined): string | null {
  const parts = String(value ?? "")
    .split(/[\\/]+/u)
    .map((part) => part.trim())
    .filter((part) => part && part !== "." && part !== "..");
  return parts.length > 1 ? parts.join("/") : null;
}

export function uploadFolderNameFromPaths(fileNames: string[]): string | null {
  const roots = fileNames
    .map((name) => normalizeUploadRelativePath(name)?.split("/")[0] ?? null)
    .filter((name): name is string => Boolean(name));
  if (!roots.length) return null;
  const [firstRoot] = roots;
  return roots.every((root) => root === firstRoot) ? firstRoot : null;
}

export function uploadLeafName(fileName: string): string {
  const parts = fileName.split(/[\\/]+/u).filter(Boolean);
  return parts[parts.length - 1] ?? fileName;
}
