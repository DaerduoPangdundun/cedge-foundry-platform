import type { SqlStudioWorkspaceResponse } from "#shared/sql-studio";

export type SqlStudioProjectPickerNavId = "recent" | "favorites" | "projects" | "catalog" | "objects" | "shared" | "yours";
export type SqlStudioProjectPickerTypeId = "dataset" | "folder" | "action" | "pipeline" | "aipLogic";
export type SqlStudioProjectPickerItemKind = "project" | "folder" | "dataset";

export interface SqlStudioProjectPickerItem {
  id: string;
  kind: SqlStudioProjectPickerItemKind;
  name: string;
  path: string;
  rid: string;
  typeId: SqlStudioProjectPickerTypeId;
  navIds: SqlStudioProjectPickerNavId[];
  tags: string[];
  spaceId: string;
  openable: boolean;
  updatedAt?: string;
}

export interface SqlStudioProjectPickerFilters {
  spaceId: string;
  navId: SqlStudioProjectPickerNavId;
  query: string;
  typeIds: ReadonlySet<SqlStudioProjectPickerTypeId>;
  tags: ReadonlySet<string>;
}

export interface SqlStudioProjectPickerView {
  items: SqlStudioProjectPickerItem[];
  searchedItems: SqlStudioProjectPickerItem[];
  tagOptions: string[];
  typeCounts: Record<SqlStudioProjectPickerTypeId, number>;
}

type SqlStudioProjectPickerWorkspace = Pick<SqlStudioWorkspaceResponse, "project" | "folders">;

export const SQL_STUDIO_PROJECT_PICKER_CURRENT_SPACE_ID = "current-project";

export function sqlStudioProjectPickerRootItemId(workspace: SqlStudioProjectPickerWorkspace) {
  return `project:${workspace.project.id}`;
}

export function createSqlStudioProjectPickerItems(
  workspace: SqlStudioProjectPickerWorkspace
): SqlStudioProjectPickerItem[] {
  return [
    {
      id: sqlStudioProjectPickerRootItemId(workspace),
      kind: "project",
      name: "sql-studio",
      path: workspace.project.path,
      rid: `ri.foundry.main.project.${workspace.project.id}`,
      typeId: "folder",
      navIds: ["recent", "projects", "yours"],
      tags: ["sql-studio", "project"],
      spaceId: SQL_STUDIO_PROJECT_PICKER_CURRENT_SPACE_ID,
      openable: true
    },
    ...workspace.folders.flatMap((folder): SqlStudioProjectPickerItem[] => [
      {
        id: `folder:${folder.id}`,
        kind: "folder",
        name: folder.name,
        path: folder.path,
        rid: `ri.foundry.main.folder.${folder.id}`,
        typeId: "folder",
        navIds: ["recent", "projects", "yours"],
        tags: [folder.id, "project"],
        spaceId: SQL_STUDIO_PROJECT_PICKER_CURRENT_SPACE_ID,
        openable: false
      },
      ...folder.tables.map((table): SqlStudioProjectPickerItem => ({
        id: `dataset:${table.rid}`,
        kind: "dataset",
        name: table.name,
        path: table.path,
        rid: table.rid,
        typeId: "dataset",
        navIds: ["recent", "catalog", "yours"],
        tags: [folder.id, "dataset"],
        spaceId: SQL_STUDIO_PROJECT_PICKER_CURRENT_SPACE_ID,
        openable: false,
        updatedAt: table.updatedAt
      }))
    ])
  ];
}

export function deriveSqlStudioProjectPickerView(
  allItems: SqlStudioProjectPickerItem[],
  filters: SqlStudioProjectPickerFilters
): SqlStudioProjectPickerView {
  const navItems = allItems.filter((item) => item.spaceId === filters.spaceId && item.navIds.includes(filters.navId));
  const normalizedQuery = filters.query.trim().toLowerCase();
  const searchedItems = normalizedQuery
    ? navItems.filter((item) => `${item.name} ${item.path} ${item.rid}`.toLowerCase().includes(normalizedQuery))
    : navItems;
  const typedItems = filters.typeIds.size
    ? searchedItems.filter((item) => filters.typeIds.has(item.typeId))
    : searchedItems;
  const items = filters.tags.size
    ? typedItems.filter((item) => item.tags.some((tag) => filters.tags.has(tag)))
    : typedItems;
  const typeCounts: Record<SqlStudioProjectPickerTypeId, number> = {
    dataset: 0,
    folder: 0,
    action: 0,
    pipeline: 0,
    aipLogic: 0
  };
  searchedItems.forEach((item) => {
    typeCounts[item.typeId] += 1;
  });
  return {
    items,
    searchedItems,
    tagOptions: Array.from(new Set(typedItems.flatMap((item) => item.tags))).sort((left, right) => left.localeCompare(right)),
    typeCounts
  };
}

export function selectSqlStudioProjectPickerItem(
  items: SqlStudioProjectPickerItem[],
  selectedItemId: string
) {
  return items.find((item) => item.id === selectedItemId) ?? items[0] ?? null;
}
