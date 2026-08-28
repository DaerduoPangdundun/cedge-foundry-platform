import type { I18nApi } from "../../../i18n";
import { isRelatedLink, objectTypeMatchesEndpoint } from "../../../shared/ontology-relations";
import type { OntologyRegistryResponse } from "../../../shared/types";
import { objectTypeDisplayName, objectTypePropertyIds } from "../../../shared/foundry-model";

export type GraphLink = NonNullable<OntologyRegistryResponse["links"]>[number];
export type GraphNode = NonNullable<OntologyRegistryResponse["objectTypes"]>[number];

export type GraphPosition = {
  left: number;
  top: number;
};

export type VisibleGraphLink = {
  edgeClassName: "implemented-edge" | "planned-edge";
  fromIndex: number;
  fromPosition: GraphPosition;
  link: GraphLink;
  toIndex: number;
  toPosition: GraphPosition;
};

export type GraphNodeModel = {
  ariaLabel: string;
  className: string;
  index: number;
  name: string;
  node: GraphNode;
  position: GraphPosition;
  propertyLabel: string;
  relationshipLabel: string;
  status: string;
  title: string;
};

export type OntologyGraphModel = {
  implementedVisibleLinks: number;
  nodeModels: GraphNodeModel[];
  nodes: GraphNode[];
  plannedVisibleLinks: number;
  totalLinks: number;
  totalNodes: number;
  truncated: boolean;
  visibleLinks: VisibleGraphLink[];
};

const MAX_GRAPH_NODES = 64;
const MAX_GRAPH_LINKS = 256;

export function buildOntologyGraphModel({
  i18n,
  links,
  objectTypes
}: {
  i18n: I18nApi;
  links: GraphLink[];
  objectTypes: GraphNode[];
}): OntologyGraphModel {
  const nodes = objectTypes.slice(0, MAX_GRAPH_NODES);
  const positions = graphGridPositions(nodes.length);
  const visibleLinks = links
    .map((link) => visibleGraphLink(nodes, positions, link))
    .filter((link): link is VisibleGraphLink => Boolean(link))
    .slice(0, MAX_GRAPH_LINKS);
  const implementedVisibleLinks = visibleLinks.filter(({ link }) => isImplementedLink(link)).length;
  const nodeModels = nodes.map((node, index) => graphNodeModel({
    i18n,
    index,
    links,
    node,
    position: positions[index]!
  }));

  return {
    implementedVisibleLinks,
    nodeModels,
    nodes,
    plannedVisibleLinks: visibleLinks.length - implementedVisibleLinks,
    totalLinks: links.length,
    totalNodes: objectTypes.length,
    truncated: nodes.length < objectTypes.length || visibleLinks.length < links.length,
    visibleLinks
  };
}

export function graphGridPositions(count: number): GraphPosition[] {
  if (count <= 0) return [];
  const columns = Math.ceil(Math.sqrt(count));
  const rows = Math.ceil(count / columns);
  return Array.from({ length: count }, (_, index) => ({
    left: columns === 1 ? 50 : 6 + (index % columns) * (88 / (columns - 1)),
    top: rows === 1 ? 50 : 6 + Math.floor(index / columns) * (88 / (rows - 1))
  }));
}

export function isImplementedLink(link: GraphLink): boolean {
  return link.implemented !== false && link.status !== "planned";
}

export function nodeIndexForEndpoint(nodes: GraphNode[], endpoint: string): number {
  return nodes.findIndex((node) => objectTypeMatchesEndpoint(node, endpoint));
}

export function graphNodeStatus(propertyCount: number, relationshipCount: number): string {
  if (!propertyCount) return "planned";
  if (!relationshipCount) return "partial";
  return "ready";
}

function visibleGraphLink(
  nodes: GraphNode[],
  positions: GraphPosition[],
  link: GraphLink
): VisibleGraphLink | null {
  const fromIndex = nodeIndexForEndpoint(nodes, link.from);
  const toIndex = nodeIndexForEndpoint(nodes, link.to);
  const fromPosition = positions[fromIndex];
  const toPosition = positions[toIndex];
  if (fromIndex < 0 || toIndex < 0 || !fromPosition || !toPosition) return null;
  return {
    edgeClassName: isImplementedLink(link) ? "implemented-edge" : "planned-edge",
    fromIndex,
    fromPosition,
    link,
    toIndex,
    toPosition
  };
}

function graphNodeModel({
  i18n,
  index,
  links,
  node,
  position
}: {
  i18n: I18nApi;
  index: number;
  links: GraphLink[];
  node: GraphNode;
  position: GraphPosition;
}): GraphNodeModel {
  const propertyCount = objectTypePropertyIds(node).length;
  const relationshipCount = links.filter((link) => isRelatedLink(node, link)).length;
  const name = objectTypeDisplayName(node, i18n);
  const propertyLabel = i18n.t("common.properties", { count: i18n.number(propertyCount) });
  const relationshipLabel = i18n.t("ontology.discover.dependents", { count: i18n.number(relationshipCount) });
  const status = graphNodeStatus(propertyCount, relationshipCount);
  return {
    ariaLabel: `${name} - ${propertyLabel} - ${relationshipLabel}`,
    className: `graph-node is-${status}`,
    index,
    name,
    node,
    position,
    propertyLabel,
    relationshipLabel,
    status,
    title: `${propertyLabel} - ${relationshipLabel}`
  };
}
