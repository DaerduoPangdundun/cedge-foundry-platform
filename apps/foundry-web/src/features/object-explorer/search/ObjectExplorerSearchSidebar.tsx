import { Button, Tag } from "@blueprintjs/core";
import type { ObjectType } from "../../../shared/types";
import type { ObjectExplorerCopy } from "../presentation/objectExplorerCopy";
import type { ObjectExplorerView, ObjectTypeGroupModel } from "../domain/objectExplorerModel";
import { objectExplorerSearchCounts, objectExplorerSearchFacets } from "../domain/objectExplorerSearchModel";
import type { ObjectExplorerGlobalSearchState } from "../controllers/useObjectExplorerGlobalSearch";

export function ObjectExplorerSearchSidebar({
  activeGroupId,
  activeView,
  copy,
  groups,
  search,
  onGroupChange,
  onOpenObjectType,
  onViewChange
}: {
  activeGroupId: string;
  activeView: ObjectExplorerView;
  copy: ObjectExplorerCopy;
  groups: ObjectTypeGroupModel[];
  search: ObjectExplorerGlobalSearchState;
  onGroupChange: (groupId: string) => void;
  onOpenObjectType: (objectType: ObjectType) => void;
  onViewChange: (view: ObjectExplorerView) => void;
}) {
  const counts = objectExplorerSearchCounts({
    groups,
    objectTotal: search.objectTotal,
    platformResults: search.platformResults
  });
  const facets = objectExplorerSearchFacets({
    groups,
    objectRecords: search.objectRecords,
    platformResults: search.platformResults
  });

  return (
    <aside className="object-explorer-group-nav object-explorer-search-sidebar">
      <button className={activeView === "overview" ? "active" : ""} onClick={() => onViewChange("overview")} type="button">
        <span>{copy.searchResults}</span>
        <Tag minimal>{counts.all}</Tag>
      </button>

      <h2>{copy.objectTypes}</h2>
      {facets.objectTypes.slice(0, 5).map((facet) => (
        <button key={facet.key} onClick={() => onOpenObjectType(facet.source)} type="button">
          <span>{facet.label}</span>
          <Tag minimal>{facet.count}</Tag>
        </button>
      ))}
      {facets.objectTypes.length > 5 ? (
        <Button className="object-explorer-search-sidebar-more" minimal rightIcon="chevron-right" onClick={() => onViewChange("objectTypes")}>
          {copy.viewAll}
        </Button>
      ) : null}

      <h2>{copy.groups}</h2>
      {facets.groups.slice(0, 5).map((facet) => (
        <button className={activeGroupId === facet.id ? "active" : ""} key={facet.id} onClick={() => onGroupChange(facet.id)} type="button">
          <span>{facet.label}</span>
          <Tag minimal>{facet.count}</Tag>
        </button>
      ))}

      <h2>{copy.artifacts}</h2>
      {facets.artifacts.slice(0, 5).map((facet) => (
        <button key={facet.id} onClick={() => onViewChange("artifacts")} type="button">
          <span>{facet.label}</span>
          <Tag minimal>{facet.count}</Tag>
        </button>
      ))}
    </aside>
  );
}
