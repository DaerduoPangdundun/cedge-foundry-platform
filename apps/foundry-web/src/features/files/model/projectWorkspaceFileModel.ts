import type { MessageKey } from "../../../i18n";
import type { SectionId } from "../../../shared/types";
import type { ProjectApplicationEntry } from "./projectApplicationEntryModel";

export type ProjectWorkspaceFile = {
  id: string;
  name: string;
  kind: "folder" | "repository" | "file";
  icon: string;
  parentId?: string | null;
  pinned?: boolean;
  lastUpdated?: string;
  tags?: string[];
  section?: SectionId;
  applicationEntry?: ProjectApplicationEntry;
  payload?: unknown;
};

export type ProjectResourceInspectorRow = {
  id: string;
  labelKey: MessageKey;
  value: string;
  monospace?: boolean;
};

export function projectMoveDestinationFolders(
  source: ProjectWorkspaceFile,
  files: ProjectWorkspaceFile[]
): ProjectWorkspaceFile[] {
  const folders = files.filter((file) => file.kind === "folder");
  if (source.kind !== "folder") {
    return folders.slice().sort((left, right) => left.name.localeCompare(right.name));
  }

  const childrenByParentId = new Map<string, string[]>();
  for (const folder of folders) {
    if (!folder.parentId) continue;
    const children = childrenByParentId.get(folder.parentId) ?? [];
    children.push(folder.id);
    childrenByParentId.set(folder.parentId, children);
  }
  const disallowedIds = new Set<string>([source.id]);
  const pendingIds = [source.id];
  while (pendingIds.length) {
    const parentId = pendingIds.pop()!;
    for (const childId of childrenByParentId.get(parentId) ?? []) {
      if (disallowedIds.has(childId)) continue;
      disallowedIds.add(childId);
      pendingIds.push(childId);
    }
  }

  return folders
    .filter((folder) => !disallowedIds.has(folder.id))
    .sort((left, right) => left.name.localeCompare(right.name));
}

export function projectFolderPath(
  folder: ProjectWorkspaceFile,
  folderById: ReadonlyMap<string, ProjectWorkspaceFile>
): ProjectWorkspaceFile[] {
  const path: ProjectWorkspaceFile[] = [];
  const seen = new Set<string>();
  let current: ProjectWorkspaceFile | null = folder;
  while (current && !seen.has(current.id)) {
    path.unshift(current);
    seen.add(current.id);
    current = current.parentId ? folderById.get(current.parentId) ?? null : null;
  }
  return path;
}
