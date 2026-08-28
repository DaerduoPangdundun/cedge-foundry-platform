import type {
  FileExplorerRecord,
  PlatformProjectResourceRecord
} from "../../../../shared/types";
import type { SourceProjectPickerItem } from "../../source-creation/domain/sourceCreationModel";

export function projectLocationRootPath(project: FileExplorerRecord): string {
  return `/${[project.portfolio, project.name].filter(Boolean).join("/")}`;
}

export function projectResourceParentMetadataPath(project: FileExplorerRecord, parentPath: string): string {
  const normalized = parentPath.replace(/^\/+/, "");
  const portfolioPrefix = `${project.portfolio}/`;
  const projectScoped = normalized.startsWith(portfolioPrefix)
    ? normalized.slice(portfolioPrefix.length)
    : normalized;
  return projectScoped.split("/").map((segment) => segment.trim()).filter(Boolean).join(" / ");
}

export function outputFolderPath(parentPath: string, folderName: string): string {
  const normalizedParent = parentPath.replace(/\/+$/, "");
  const normalizedFolder = folderName.replace(/^\/+|\/+$/g, "");
  const parentSegments = normalizedParent.split("/").filter(Boolean);
  const lastSegment = parentSegments[parentSegments.length - 1];
  if (lastSegment && lastSegment.toLowerCase() === normalizedFolder.toLowerCase()) {
    return normalizedParent;
  }
  return `${normalizedParent}/${normalizedFolder}`;
}

export function sourceOutputFolderResourceId(projectLocationId: string, folderName: string): string {
  const folderSlug = folderName.toLowerCase().replace(/[^a-z0-9_-]+/g, "-").replace(/^-+|-+$/g, "") || "raw";
  return `${projectLocationId}-data-source-output-${folderSlug}`;
}

export function sourceProjectLocationItems(
  project: FileExplorerRecord,
  resources: PlatformProjectResourceRecord[]
): SourceProjectPickerItem[] {
  const rootItem: SourceProjectPickerItem = {
    id: project.id,
    name: project.name,
    path: projectLocationRootPath(project),
    type: "module",
    icon: project.icon,
    favorite: true,
    owner: project.role,
    categories: ["recent", "favorites", "projects", "yourFiles"]
  };
  const rawResource = resources.find((resource) => (
    !isTutorialProjectResource(resource)
    && resource.kind === "folder"
    && resource.name.toLowerCase() === "raw"
  ));
  const rawItem = rawResource
    ? projectResourceLocationItem(project, rawResource)
    : {
      id: sourceOutputFolderResourceId(project.id, "raw"),
      name: "raw",
      path: outputFolderPath(projectLocationRootPath(project), "raw"),
      type: "folder" as const,
      icon: "folder-close",
      owner: project.role,
      categories: ["recent", "favorites", "projects", "yourFiles"] as SourceProjectPickerItem["categories"]
    };
  const resourceItems = resources
    .filter((resource) => !isTutorialProjectResource(resource))
    .map((resource) => projectResourceLocationItem(project, resource))
    .filter((item): item is SourceProjectPickerItem => Boolean(item));
  const ordered = [rootItem, ...(rawItem ? [rawItem] : []), ...resourceItems];
  const seen = new Set<string>();
  return ordered.filter((item) => {
    if (seen.has(item.id)) return false;
    seen.add(item.id);
    return true;
  });
}

function projectResourceLocationType(resource: PlatformProjectResourceRecord): SourceProjectPickerItem["type"] | null {
  if (resource.kind === "folder") return "folder";
  if (resource.kind === "repository") return "repository";
  if (resource.kind === "workspace") return resource.resourceType.includes("pipeline") ? "pipeline" : "module";
  return null;
}

export function projectResourceLocationPath(project: FileExplorerRecord, resource: PlatformProjectResourceRecord): string {
  const parentPath = typeof resource.metadata?.parentFolderPath === "string" ? resource.metadata.parentFolderPath : "";
  const parentSegments = parentPath.split(/\s*\/\s*/).map((segment) => segment.trim()).filter(Boolean);
  const segments = parentSegments.length
    ? [project.portfolio, ...parentSegments, resource.name]
    : [project.portfolio, project.name, resource.name];
  const normalizedSegments = segments
    .filter(Boolean)
    .filter((segment, index, allSegments) => index === 0 || segment.toLowerCase() !== allSegments[index - 1]?.toLowerCase());
  return `/${normalizedSegments.join("/")}`;
}

export function isTutorialProjectResource(resource: PlatformProjectResourceRecord): boolean {
  const tags = resource.tags.join(" ").toLowerCase();
  const tutorial = typeof resource.metadata?.tutorial === "string" ? resource.metadata.tutorial : "";
  return Boolean(tutorial) || tags.includes("tutorial") || /palantir tutorials|deep dive/i.test(resource.name);
}

function projectResourceLocationItem(project: FileExplorerRecord, resource: PlatformProjectResourceRecord): SourceProjectPickerItem | null {
  const type = projectResourceLocationType(resource);
  if (!type) return null;
  return {
    id: resource.resourceId,
    name: resource.name,
    path: projectResourceLocationPath(project, resource),
    type,
    icon: resource.icon,
    owner: resource.updatedBy || resource.createdBy || project.name,
    categories: ["recent", "projects", "catalog", "yourFiles"]
  };
}
