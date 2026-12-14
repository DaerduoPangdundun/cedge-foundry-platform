import type { FileExplorerRecord, PlatformProjectRecord } from "./types";

export function projectDisplayName(project: Pick<FileExplorerRecord, "name"> | null | undefined, fallback: string): string {
  return project?.name.trim() || fallback;
}

export function projectEffectiveRole(project: PlatformProjectRecord): PlatformProjectRecord["role"] {
  return project.effectiveAccess?.role ?? "viewer";
}

export function projectCanWriteResources(project: PlatformProjectRecord): boolean {
  return project.effectiveAccess?.canWriteResources === true;
}

export function projectCanManage(project: PlatformProjectRecord): boolean {
  return project.effectiveAccess?.canManageProject === true;
}

export function projectCanManageMembers(project: PlatformProjectRecord): boolean {
  return project.effectiveAccess?.canManageMembers === true;
}

export function fileProjectCanWriteResources(project: FileExplorerRecord | null | undefined): boolean {
  if (project?.kind !== "project" || !project.payload) return false;
  return projectCanWriteResources(project.payload as PlatformProjectRecord);
}

export function fileProjectCanManage(project: FileExplorerRecord | null | undefined): boolean {
  if (project?.kind !== "project" || !project.payload) return false;
  return projectCanManage(project.payload as PlatformProjectRecord);
}

export function fileProjectCanManageMembers(project: FileExplorerRecord | null | undefined): boolean {
  if (project?.kind !== "project" || !project.payload) return false;
  return projectCanManageMembers(project.payload as PlatformProjectRecord);
}

export function projectRecordToFileRecord(project: PlatformProjectRecord): FileExplorerRecord {
  return {
    id: project.projectId,
    kind: "project",
    name: project.name,
    description: project.description,
    role: projectEffectiveRole(project),
    lastViewed: project.updatedAt,
    icon: project.icon || "folder-close",
    section: "ontology",
    stats: project.tags,
    payload: project
  };
}

export function projectReferenceMatchesFileRecord(
  project: Pick<FileExplorerRecord, "id" | "name">,
  reference: string | null | undefined
): boolean {
  const normalizedReference = reference?.trim();
  if (!normalizedReference) return false;
  return project.id === normalizedReference
    || project.name === normalizedReference;
}

export function projectRecordFromFileRecord(record: FileExplorerRecord | null | undefined): PlatformProjectRecord | null {
  if (!record?.payload || typeof record.payload !== "object" || Array.isArray(record.payload)) return null;
  const payload = record.payload as Partial<PlatformProjectRecord>;
  return typeof payload.projectId === "string" && Array.isArray(payload.members)
    ? payload as PlatformProjectRecord
    : null;
}

export function isUserVisibleProjectRecord(project: PlatformProjectRecord): boolean {
  // Internal application dependencies remain active and authorized through the
  // project service, but do not appear as separate customer-facing projects.
  return project.status !== "archived"
    && project.metadata?.kind !== "system"
    && project.metadata?.directoryVisibility !== "internal";
}

export function dedupeFileExplorerRecordsById(records: FileExplorerRecord[]): FileExplorerRecord[] {
  const seen = new Set<string>();
  return records.filter((record) => {
    if (seen.has(record.id)) return false;
    seen.add(record.id);
    return true;
  });
}
