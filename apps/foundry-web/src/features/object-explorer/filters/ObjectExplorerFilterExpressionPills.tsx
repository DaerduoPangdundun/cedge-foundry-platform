import { Button, Tag } from "@blueprintjs/core";
import { objectExplorerCopy } from "../presentation/objectExplorerCopy";
import type { ObjectExplorerFilterGroup, ObjectExplorerFilterTerm } from "../domain/objectExplorerFilterModel";

export function ObjectExplorerFilterExpressionPills({
  copy,
  group,
  root = false,
  onRemove,
  onToggle
}: {
  copy: ReturnType<typeof objectExplorerCopy>;
  group: ObjectExplorerFilterGroup;
  root?: boolean;
  onRemove: (nodeId: string) => void;
  onToggle: (groupId: string, operator: ObjectExplorerFilterGroup["operator"]) => void;
}) {
  return (
    <span className={`object-explorer-filter-expression${root ? " root" : ""}`}>
      {!root ? <span className="object-explorer-filter-parenthesis">(</span> : null}
      {group.children.map((node, index) => (
        <span className="object-explorer-filter-pill-group" key={node.id}>
          {index > 0 ? (
            <Tag interactive minimal onClick={() => onToggle(group.id, group.operator)}>
              {group.operator === "and" ? copy.and : copy.or}
            </Tag>
          ) : null}
          {node.kind === "group" ? (
            <>
              <ObjectExplorerFilterExpressionPills
                copy={copy}
                group={node}
                onRemove={onRemove}
                onToggle={onToggle}
              />
              <Button
                aria-label={`${copy.clearFilters} ${node.id}`}
                icon="cross"
                minimal
                small
                onClick={() => onRemove(node.id)}
              />
            </>
          ) : (
            <Tag interactive onRemove={() => onRemove(node.id)}>
              {filterTermLabel(copy, node)}
            </Tag>
          )}
        </span>
      ))}
      {!root ? <span className="object-explorer-filter-parenthesis">)</span> : null}
    </span>
  );
}
function filterTermLabel(
  copy: ReturnType<typeof objectExplorerCopy>,
  filter: ObjectExplorerFilterTerm
): string {
  if (filter.kind === "link") {
    return `${filter.label} ${filter.operator === "has" ? copy.hasLink : copy.hasNoLink}`;
  }
  if (filter.kind === "linked_object") {
    return `${filter.label} ${copy.linkedObject}: ${(filter.objectLabels?.length ? filter.objectLabels : filter.objectIds).join(", ")}`;
  }
  if (filter.kind === "linked_property") {
    return `${filter.label} · ${filter.propertyLabel} ${filterOperatorLabel(copy, filter.operator)} ${String(filter.value)}`;
  }
  return `${filter.label} ${filterOperatorLabel(copy, filter.operator)} ${String(filter.value)}`;
}

function filterOperatorLabel(
  copy: ReturnType<typeof objectExplorerCopy>,
  operator: Extract<ObjectExplorerFilterTerm, { kind: "property" | "linked_property" }>["operator"]
): string {
  if (operator === "not_equals") return copy.isNot;
  if (operator === "contains") return copy.contains;
  if (operator === "starts_with") return copy.startsWith;
  if (operator === "in") return copy.oneOf;
  return copy.equals;
}
