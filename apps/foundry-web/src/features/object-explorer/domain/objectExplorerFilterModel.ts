import type {
  PlatformObjectFilterExpression,
  PlatformObjectFilterGroupOperator,
  PlatformObjectLinkDirection,
  PlatformObjectPropertyFilterOperator
} from "#shared/objects";
import { ontologyPropertyTypeIsNumeric, ontologyScopedResourceKey, resolveOntologyLinkObjectType } from "#shared/ontology";
import type { LinkType, ObjectType, OntologyProperty } from "../../../shared/types";
import { localizedText } from "../../../shared/localized-text";

type FilterTermBase = {
  id: string;
  label: string;
};

export type ObjectExplorerPropertyFilter = FilterTermBase & {
  kind: "property";
  propertyId: string;
  propertyType: string;
  operator: PlatformObjectPropertyFilterOperator;
  value: string | number | boolean;
};

export type ObjectExplorerLinkFilter = FilterTermBase & {
  kind: "link";
  linkTypeId: string;
  direction: PlatformObjectLinkDirection;
  operator: "has" | "not_has";
};

export type ObjectExplorerLinkedPropertyFilter = FilterTermBase & {
  kind: "linked_property";
  linkTypeId: string;
  direction: PlatformObjectLinkDirection;
  linkedObjectTypeId: string;
  propertyId: string;
  propertyLabel: string;
  propertyType: string;
  operator: PlatformObjectPropertyFilterOperator;
  value: string | number | boolean;
};

export type ObjectExplorerLinkedObjectFilter = FilterTermBase & {
  kind: "linked_object";
  linkTypeId: string;
  direction: PlatformObjectLinkDirection;
  linkedObjectTypeId: string;
  objectIds: string[];
  objectLabels?: string[];
};

export type ObjectExplorerFilterTerm =
  | ObjectExplorerPropertyFilter
  | ObjectExplorerLinkFilter
  | ObjectExplorerLinkedPropertyFilter
  | ObjectExplorerLinkedObjectFilter;

export type ObjectExplorerFilterGroup = {
  id: string;
  kind: "group";
  operator: PlatformObjectFilterGroupOperator;
  children: ObjectExplorerFilterNode[];
};

export type ObjectExplorerFilterNode = ObjectExplorerFilterTerm | ObjectExplorerFilterGroup;

export type ObjectExplorerRelationOption = {
  id: string;
  linkTypeId: string;
  label: string;
  direction: PlatformObjectLinkDirection;
  linkedObjectTypeId: string;
  linkedObjectType?: ObjectType;
};

export function objectExplorerPropertyLabel(property: OntologyProperty, locale: string): string {
  return localizedText(property.label, locale) ?? property.name ?? property.id;
}

export function objectExplorerFilterOperators(propertyType: string): PlatformObjectPropertyFilterOperator[] {
  if (propertyType === "string" || propertyType === "enum") {
    return ["equals", "not_equals", "contains", "starts_with"];
  }
  return ["equals", "not_equals"];
}

export function objectExplorerFilterValue(propertyType: string, value: string): string | number | boolean | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  if (ontologyPropertyTypeIsNumeric(propertyType)) {
    const parsed = Number(trimmed);
    return Number.isFinite(parsed) ? parsed : null;
  }
  if (propertyType === "boolean") {
    if (trimmed === "true") return true;
    if (trimmed === "false") return false;
    return null;
  }
  return trimmed;
}

export function objectExplorerRelations(
  objectType: ObjectType,
  links: LinkType[],
  objectTypes: ObjectType[],
  locale: string,
  projectId?: string
): ObjectExplorerRelationOption[] {
  const selectedKey = ontologyScopedResourceKey(objectType);
  return links
    .filter((link) => link.implemented !== false && (link.from === objectType.id || link.to === objectType.id))
    .flatMap((link) => {
      const label = localizedText(link.label, locale) ?? link.id;
      const from = resolveOntologyLinkObjectType(objectTypes, link, link.from, projectId);
      const to = resolveOntologyLinkObjectType(objectTypes, link, link.to, projectId);
      const linkKey = ontologyScopedResourceKey(link);
      const options: ObjectExplorerRelationOption[] = [];
      if (from && ontologyScopedResourceKey(from) === selectedKey) {
        options.push({
          id: `${linkKey}:outgoing`,
          linkTypeId: link.id,
          label,
          direction: "outgoing",
          linkedObjectTypeId: link.to,
          linkedObjectType: to
        });
      }
      if (to && ontologyScopedResourceKey(to) === selectedKey) {
        options.push({
          id: `${linkKey}:incoming`,
          linkTypeId: link.id,
          label,
          direction: "incoming",
          linkedObjectTypeId: link.from,
          linkedObjectType: from
        });
      }
      return options;
    })
    .sort((left, right) => left.label.localeCompare(right.label));
}

export function objectExplorerApiFilterExpression(
  root: ObjectExplorerFilterGroup
): PlatformObjectFilterExpression | undefined {
  return objectExplorerFilterNodeExpression(root);
}

export function objectExplorerEmptyFilterGroup(id = "root"): ObjectExplorerFilterGroup {
  return { id, kind: "group", operator: "and", children: [] };
}

export function objectExplorerFilterTermCount(node: ObjectExplorerFilterNode): number {
  return node.kind === "group"
    ? node.children.reduce((total, child) => total + objectExplorerFilterTermCount(child), 0)
    : 1;
}

export function objectExplorerFindFilterGroup(
  root: ObjectExplorerFilterGroup,
  groupId: string
): ObjectExplorerFilterGroup | undefined {
  if (root.id === groupId) return root;
  for (const child of root.children) {
    if (child.kind !== "group") continue;
    const match = objectExplorerFindFilterGroup(child, groupId);
    if (match) return match;
  }
  return undefined;
}

export function objectExplorerAddFilterNode(
  root: ObjectExplorerFilterGroup,
  groupId: string,
  node: ObjectExplorerFilterNode
): ObjectExplorerFilterGroup {
  if (root.id === groupId) return { ...root, children: [...root.children, node] };
  return {
    ...root,
    children: root.children.map((child) =>
      child.kind === "group" ? objectExplorerAddFilterNode(child, groupId, node) : child
    )
  };
}

export function objectExplorerRemoveFilterNode(
  root: ObjectExplorerFilterGroup,
  nodeId: string
): ObjectExplorerFilterGroup {
  return {
    ...root,
    children: root.children
      .filter((child) => child.id !== nodeId)
      .map((child) => child.kind === "group" ? objectExplorerRemoveFilterNode(child, nodeId) : child)
  };
}

export function objectExplorerSetFilterGroupOperator(
  root: ObjectExplorerFilterGroup,
  groupId: string,
  operator: PlatformObjectFilterGroupOperator
): ObjectExplorerFilterGroup {
  const updated = updateFilterGroupOperator(root, groupId, operator);
  return flattenAdjacentFilterGroups(updated);
}

function objectExplorerFilterNodeExpression(
  node: ObjectExplorerFilterNode
): PlatformObjectFilterExpression | undefined {
  if (node.kind !== "group") return objectExplorerFilterClause(node);
  const clauses = node.children
    .map(objectExplorerFilterNodeExpression)
    .filter((clause): clause is PlatformObjectFilterExpression => Boolean(clause));
  if (!clauses.length) return undefined;
  return clauses.length === 1 ? clauses[0] : { kind: "group", operator: node.operator, clauses };
}

function updateFilterGroupOperator(
  root: ObjectExplorerFilterGroup,
  groupId: string,
  operator: PlatformObjectFilterGroupOperator
): ObjectExplorerFilterGroup {
  return {
    ...root,
    operator: root.id === groupId ? operator : root.operator,
    children: root.children.map((child) =>
      child.kind === "group" ? updateFilterGroupOperator(child, groupId, operator) : child
    )
  };
}

function flattenAdjacentFilterGroups(root: ObjectExplorerFilterGroup): ObjectExplorerFilterGroup {
  const children = root.children.map((child) =>
    child.kind === "group" ? flattenAdjacentFilterGroups(child) : child
  );
  return {
    ...root,
    children: children.flatMap((child) =>
      child.kind === "group" && child.operator === root.operator ? child.children : [child]
    )
  };
}

function objectExplorerFilterClause(filter: ObjectExplorerFilterTerm): PlatformObjectFilterExpression {
  if (filter.kind === "property") {
    return {
      kind: "property",
      propertyId: filter.propertyId,
      operator: filter.operator,
      value: filter.value
    };
  }
  if (filter.kind === "link") {
    return {
      kind: "link",
      linkTypeId: filter.linkTypeId,
      direction: filter.direction,
      operator: filter.operator
    };
  }
  if (filter.kind === "linked_property") {
    return {
      kind: "linked_property",
      linkTypeId: filter.linkTypeId,
      direction: filter.direction,
      linkedObjectTypeId: filter.linkedObjectTypeId,
      propertyId: filter.propertyId,
      operator: filter.operator,
      value: filter.value
    };
  }
  return {
    kind: "linked_object",
    linkTypeId: filter.linkTypeId,
    direction: filter.direction,
    linkedObjectTypeId: filter.linkedObjectTypeId,
    objectIds: filter.objectIds
  };
}
