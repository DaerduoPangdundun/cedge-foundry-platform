import type { PlatformProjectResourceRecord } from "../platform_project_contract.js";
import { PlatformProjectError } from "../model/platform_project_errors.js";

function resourceParentFolderId(resource: PlatformProjectResourceRecord): string | null {
  const parentFolderId = resource.metadata?.parentFolderId;
  if (parentFolderId === undefined || parentFolderId === null) return null;
  if (typeof parentFolderId !== "string" || !parentFolderId.trim()) {
    throw new PlatformProjectError("resource parent folder id must be a non-empty string", 400);
  }
  return parentFolderId.trim();
}

export async function validateProjectResourceParentFolder(
  resource: PlatformProjectResourceRecord,
  readParent: (resourceId: string) => Promise<PlatformProjectResourceRecord | null>
): Promise<void> {
  const parentFolderId = resourceParentFolderId(resource);
  if (!parentFolderId) return;
  if (parentFolderId === resource.resourceId) {
    throw new PlatformProjectError("resource cannot be moved into itself", 400);
  }

  async function readActiveFolder(resourceId: string): Promise<PlatformProjectResourceRecord> {
    const folder = await readParent(resourceId);
    if (!folder || folder.status === "archived" || folder.status === "deleted" || folder.kind !== "folder") {
      throw new PlatformProjectError("resource parent folder not found", 400);
    }
    return folder;
  }

  let parent = await readActiveFolder(parentFolderId);
  if (resource.kind !== "folder") return;

  const visited = new Set([resource.resourceId]);
  for (;;) {
    if (visited.has(parent.resourceId)) {
      throw new PlatformProjectError("resource folder hierarchy cannot contain a cycle", 400);
    }
    visited.add(parent.resourceId);
    const nextParentFolderId = resourceParentFolderId(parent);
    if (!nextParentFolderId) return;
    parent = await readActiveFolder(nextParentFolderId);
  }
}
