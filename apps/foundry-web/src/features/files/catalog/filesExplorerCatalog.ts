import type { FileExplorerRecord, FilesTab } from "../../../shared/types";
import { fileProjectCanWriteResources } from "../../../shared/project-records";
import { RUNTIME_AGENT_RESOURCE_TYPE, projectResourceFromWorkspaceFile, type ProjectWorkspaceFile } from "../model/filesProjectModel";

export type RepositoryActionMode = "rename" | "archive" | "delete";
export type ProjectResourceActionMode = "rename" | "archive" | "delete";
export type ProjectFileBulkActionMode = Exclude<ProjectResourceActionMode, "rename">;
export type ProjectFileBulkAction = { mode: ProjectFileBulkActionMode; files: ProjectWorkspaceFile[] };
export type ProjectWorkspaceViewMode =
  | "cover"
  | "files"
  | "autosaved"
  | "fileReferences"
  | "externalReferences"
  | "trash";
export type NewResourceAnchor = "toolbar" | "empty";
export type ProjectRenameTarget =
  | { kind: "project"; id: string; name: string }
  | { kind: "file"; file: ProjectWorkspaceFile };
export type InlineRenameSource = "breadcrumb" | "content-title" | "catalog-row";
export type InlineRenameTarget = ProjectRenameTarget & { source: InlineRenameSource };
export type ProjectContextMenuState = {
  file: ProjectWorkspaceFile;
  x: number;
  y: number;
} | null;

export type PendingUploadFile = {
  fileName: string;
  mimeType?: string;
  sizeBytes: number;
  contentBase64: string;
};

export type PipelineCreateType = "batch" | "streaming";

export const projectDatasetActionItems = [
  { id: "analyzeInContour", icon: "panel-stats", labelKey: "files.context.analyzeInContour" }
] as const;

export function projectRoleLabelKey(role: FileExplorerRecord["role"]) {
  if (role === "owner") return "files.owner";
  if (role === "member") return "files.member";
  return "files.viewer";
}

export function canManageProjectResources(project: FileExplorerRecord | null): boolean {
  return fileProjectCanWriteResources(project);
}

export function projectFileNameClassName(file: ProjectWorkspaceFile): string {
  const resource = projectResourceFromWorkspaceFile(file);
  if (resource?.resourceType === RUNTIME_AGENT_RESOURCE_TYPE) return "project-file-name project-file-name--runtime-agent";
  return resource?.resourceType === "upload-files" && file.kind !== "folder" ? "project-file-name project-file-name--dataset" : "project-file-name";
}

export function isDatasetProjectFile(file: ProjectWorkspaceFile): boolean {
  const resource = projectResourceFromWorkspaceFile(file);
  return resource?.resourceType === "upload-files" && file.kind !== "folder";
}

export function filesTabIcon(tabId: FilesTab): string {
  if (tabId === "projects") return "briefcase";
  if (tabId === "portfolios") return "panel-table";
  if (tabId === "files") return "user";
  if (tabId === "trash") return "trash";
  return "people";
}

export type FilesCatalogMode = "explore" | "browse";
export type FilesCatalogSort = "updated-desc" | "updated-asc" | "name-asc" | "name-desc";

export const workspaceToolButtons = [
  { icon: "info-sign", labelKey: "files.toolInfo", mode: "overview" },
  { icon: "lock", labelKey: "files.toolPermissions", mode: "access" },
  { icon: "feed", labelKey: "files.toolActivity", mode: "activity" },
  { icon: "search-text", labelKey: "files.toolDiscoverability", mode: "discoverability" },
  { icon: "stacked-chart", labelKey: "files.toolResourceQueues", mode: "resourceQueues" }
] as const;

export const sqlStudioProjectActionIcons = [
  "selection",
  "arrow-right",
  "link",
  "clipboard",
  "search",
  "lock",
  "shield",
  "tag",
  "star",
  "tick-circle",
  "trash"
];
