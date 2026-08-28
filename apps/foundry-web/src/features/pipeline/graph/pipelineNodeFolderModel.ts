import type { PipelineNodeFolder } from "#shared/pipeline";

function cleanId(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function uniqueIds(value: unknown): string[] {
  return Array.isArray(value)
    ? [...new Set(value.map(cleanId).filter(Boolean))]
    : [];
}

export function normalizePipelineNodeFolders(value: unknown): PipelineNodeFolder[] {
  if (!Array.isArray(value)) return [];
  const ids = new Set<string>();
  const candidates = value.flatMap((candidate) => {
    if (!candidate || typeof candidate !== "object") return [];
    const record = candidate as Partial<PipelineNodeFolder>;
    const id = cleanId(record.id);
    const name = cleanId(record.name);
    if (!id || !name || ids.has(id)) return [];
    ids.add(id);
    return [{
      id,
      name,
      ...(cleanId(record.parentId) ? { parentId: cleanId(record.parentId) } : {}),
      nodeIds: uniqueIds(record.nodeIds),
      ...(record.hidden === true ? { hidden: true } : {})
    }];
  });

  const candidateIds = new Set(candidates.map((folder) => folder.id));
  const normalized = candidates.map((folder) => ({
    ...folder,
    ...(folder.parentId && candidateIds.has(folder.parentId) && folder.parentId !== folder.id
      ? { parentId: folder.parentId }
      : { parentId: undefined })
  }));
  const byId = new Map(normalized.map((folder) => [folder.id, folder]));
  for (const folder of normalized) {
    const visited = new Set([folder.id]);
    let parentId = folder.parentId;
    while (parentId) {
      if (visited.has(parentId)) {
        delete folder.parentId;
        break;
      }
      visited.add(parentId);
      parentId = byId.get(parentId)?.parentId;
    }
  }

  const assignedNodeIds = new Set<string>();
  return normalized.map((folder) => ({
    ...folder,
    nodeIds: folder.nodeIds.filter((nodeId) => {
      if (assignedNodeIds.has(nodeId)) return false;
      assignedNodeIds.add(nodeId);
      return true;
    })
  }));
}

export function pipelineNodeFoldersWithCreatedFolder(
  folders: PipelineNodeFolder[],
  input: { id: string; name: string; parentId?: string }
): PipelineNodeFolder[] {
  return normalizePipelineNodeFolders([
    ...folders,
    {
      id: input.id,
      name: input.name,
      ...(input.parentId ? { parentId: input.parentId } : {}),
      nodeIds: []
    }
  ]);
}

export function pipelineNodeFoldersWithRenamedFolder(
  folders: PipelineNodeFolder[],
  folderId: string,
  name: string
): PipelineNodeFolder[] {
  const trimmedName = name.trim();
  if (!trimmedName) return folders;
  return folders.map((folder) => folder.id === folderId ? { ...folder, name: trimmedName } : folder);
}

export function pipelineNodeFoldersWithMovedNode(
  folders: PipelineNodeFolder[],
  nodeId: string,
  folderId: string | null
): PipelineNodeFolder[] {
  return folders.map((folder) => ({
    ...folder,
    nodeIds: [
      ...folder.nodeIds.filter((candidate) => candidate !== nodeId),
      ...(folder.id === folderId ? [nodeId] : [])
    ]
  }));
}

export function pipelineNodeFoldersWithFolderVisibility(
  folders: PipelineNodeFolder[],
  folderId: string,
  hidden: boolean
): PipelineNodeFolder[] {
  return folders.map((folder) => folder.id === folderId
    ? { ...folder, ...(hidden ? { hidden: true } : { hidden: undefined }) }
    : folder);
}

export function pipelineNodeFoldersWithMovedFolder(
  folders: PipelineNodeFolder[],
  folderId: string,
  parentId: string | null
): PipelineNodeFolder[] {
  if (parentId === folderId) return folders;
  const descendants = new Set(pipelineFolderDescendantIds(folders, folderId));
  if (parentId && descendants.has(parentId)) return folders;
  return normalizePipelineNodeFolders(folders.map((folder) => folder.id === folderId
    ? { ...folder, ...(parentId ? { parentId } : { parentId: undefined }) }
    : folder));
}

export function pipelineFolderDescendantIds(
  folders: PipelineNodeFolder[],
  folderId: string
): string[] {
  const descendants: string[] = [];
  const pending = [folderId];
  while (pending.length) {
    const current = pending.shift()!;
    for (const folder of folders) {
      if (folder.parentId !== current || descendants.includes(folder.id)) continue;
      descendants.push(folder.id);
      pending.push(folder.id);
    }
  }
  return descendants;
}

export function pipelineFolderNodeIds(
  folders: PipelineNodeFolder[],
  folderId: string
): string[] {
  const folderIds = new Set([folderId, ...pipelineFolderDescendantIds(folders, folderId)]);
  return [...new Set(folders
    .filter((folder) => folderIds.has(folder.id))
    .flatMap((folder) => folder.nodeIds))];
}

export function pipelineHiddenFolderNodeIds(folders: PipelineNodeFolder[]): Set<string> {
  const hiddenFolderIds = new Set(folders.filter((folder) => folder.hidden).flatMap((folder) => [
    folder.id,
    ...pipelineFolderDescendantIds(folders, folder.id)
  ]));
  return new Set(folders
    .filter((folder) => hiddenFolderIds.has(folder.id))
    .flatMap((folder) => folder.nodeIds));
}

export function pipelineNodeFoldersWithoutEmptyFolder(
  folders: PipelineNodeFolder[],
  folderId: string
): PipelineNodeFolder[] {
  const folder = folders.find((candidate) => candidate.id === folderId);
  if (!folder || folder.nodeIds.length || folders.some((candidate) => candidate.parentId === folderId)) return folders;
  return folders.filter((candidate) => candidate.id !== folderId);
}

export function pipelineNodeFoldersWithoutFolderTree(
  folders: PipelineNodeFolder[],
  folderId: string
): PipelineNodeFolder[] {
  if (!folders.some((folder) => folder.id === folderId)) return folders;
  const removedFolderIds = new Set([
    folderId,
    ...pipelineFolderDescendantIds(folders, folderId)
  ]);
  return folders.filter((folder) => !removedFolderIds.has(folder.id));
}
