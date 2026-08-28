import { Button, ButtonGroup, Icon } from "@blueprintjs/core";
import type { ObjectExplorerCopy } from "../presentation/objectExplorerCopy";
import type { ObjectExplorerFilterGroup, ObjectExplorerFilterNode } from "../domain/objectExplorerFilterModel";

export function FilterGroupStructure({
  copy,
  group,
  root = false,
  selectedGroupId,
  onAddGroup,
  onOperatorChange,
  onRemoveGroup,
  onRemoveNode,
  onSelectGroup
}: {
  copy: ObjectExplorerCopy;
  group: ObjectExplorerFilterGroup;
  root?: boolean;
  selectedGroupId: string;
  onAddGroup: (groupId: string, operator: ObjectExplorerFilterGroup["operator"]) => void;
  onOperatorChange: (groupId: string, operator: ObjectExplorerFilterGroup["operator"]) => void;
  onRemoveGroup: (groupId: string) => void;
  onRemoveNode: (nodeId: string) => void;
  onSelectGroup: (groupId: string) => void;
}) {
  return (
    <section className={`object-explorer-filter-group${selectedGroupId === group.id ? " active" : ""}`}>
      <header>
        <Button
          icon={root ? "filter-list" : "folder-open"}
          minimal
          small
          onClick={() => onSelectGroup(group.id)}
        >
          {root ? copy.matchFilters : `${copy.matchFilters} (${group.operator === "and" ? copy.and : copy.or})`}
        </Button>
        <ButtonGroup>
          <Button
            active={group.operator === "and"}
            small
            onClick={() => onOperatorChange(group.id, "and")}
          >
            {copy.and}
          </Button>
          <Button
            active={group.operator === "or"}
            small
            onClick={() => onOperatorChange(group.id, "or")}
          >
            {copy.or}
          </Button>
          <Button icon="add" small onClick={() => onAddGroup(group.id, group.operator === "and" ? "or" : "and")}>
            {group.operator === "and" ? copy.or : copy.and}
          </Button>
          {!root ? <Button icon="trash" minimal small onClick={() => onRemoveGroup(group.id)} /> : null}
        </ButtonGroup>
      </header>
      {group.children.length ? (
        <div className="object-explorer-filter-group-children">
          {group.children.map((node) => node.kind === "group" ? (
            <FilterGroupStructure
              copy={copy}
              group={node}
              key={node.id}
              selectedGroupId={selectedGroupId}
              onAddGroup={onAddGroup}
              onOperatorChange={onOperatorChange}
              onRemoveGroup={onRemoveGroup}
              onRemoveNode={onRemoveNode}
              onSelectGroup={onSelectGroup}
            />
          ) : (
            <div className="object-explorer-filter-group-term" key={node.id}>
              <Icon icon={filterTreeNodeIcon(node)} />
              <span>{node.label}</span>
              <Button icon="cross" minimal small onClick={() => onRemoveNode(node.id)} />
            </div>
          ))}
        </div>
      ) : (
        <small className="object-explorer-filter-group-empty">{copy.selectPropertyOrLink}</small>
      )}
    </section>
  );
}
function filterTreeNodeIcon(node: Exclude<ObjectExplorerFilterNode, ObjectExplorerFilterGroup>): "flows" | "filter" {
  return node.kind === "property" ? "filter" : "flows";
}
