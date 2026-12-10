const MAP_RECENT_RESOURCE_STORAGE_PREFIX = "foundry.map.recent-resource";

export function recentMapResourceStorageKey(projectId: string): string {
  return `${MAP_RECENT_RESOURCE_STORAGE_PREFIX}:${projectId.trim()}`;
}

export function readRecentMapResourceId(
  storage: Pick<Storage, "getItem">,
  projectId: string
): string | undefined {
  try {
    return storage.getItem(recentMapResourceStorageKey(projectId))?.trim() || undefined;
  } catch {
    return undefined;
  }
}

export function writeRecentMapResourceId(
  storage: Pick<Storage, "setItem">,
  projectId: string,
  resourceId: string
): void {
  const normalizedProjectId = projectId.trim();
  const normalizedResourceId = resourceId.trim();
  if (!normalizedProjectId || !normalizedResourceId) return;
  try {
    storage.setItem(recentMapResourceStorageKey(normalizedProjectId), normalizedResourceId);
  } catch {
    // Browsers can deny storage access; the saved project resource remains canonical.
  }
}
