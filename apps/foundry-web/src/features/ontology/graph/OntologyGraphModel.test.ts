import { describe, expect, it } from "vitest";
import { createI18n } from "../../../i18n";
import type { LinkType, ObjectType } from "../../../shared/types";
import {
  buildOntologyGraphModel,
  graphGridPositions,
  graphNodeStatus,
  isImplementedLink,
  nodeIndexForEndpoint
} from "./OntologyGraphModel";

const i18n = createI18n("en-US");

describe("OntologyGraphModel", () => {
  it("keeps only visible links, caps the graph, and counts implemented edges", () => {
    const nodes = [
      objectType("Part", { name: "Part" }),
      objectType("Line", { name: "Line" }),
      objectType("Supplier", { name: "Supplier" })
    ];
    const links = [
      link("part-line", "Part", "Line"),
      link("line-supplier", "Line", "Supplier", { status: "planned" }),
      link("supplier-missing", "Supplier", "Missing"),
      link("part-supplier", "Part", "Supplier", { implemented: false })
    ];

    const graph = buildOntologyGraphModel({ i18n, links, objectTypes: nodes });

    expect(graph.nodes.map((node) => node.id)).toEqual(["Part", "Line", "Supplier"]);
    expect(graph.visibleLinks.map(({ edgeClassName, link }) => [link.id, edgeClassName])).toEqual([
      ["part-line", "implemented-edge"],
      ["line-supplier", "planned-edge"],
      ["part-supplier", "planned-edge"]
    ]);
    expect(graph.implementedVisibleLinks).toBe(1);
    expect(graph.plannedVisibleLinks).toBe(2);
  });

  it("builds node labels, classes, and positions from object relationships", () => {
    const graph = buildOntologyGraphModel({
      i18n,
      links: [link("part-line", "Part", "Line")],
      objectTypes: [
        objectType("Part", { name: "Part", primaryKey: undefined, properties: [] }),
        objectType("Line", { name: "Line" }),
        objectType("Tool", { name: "Tool" })
      ]
    });

    expect(graph.nodeModels.map(({ className, name, status }) => ({ className, name, status }))).toEqual([
      { name: "Part", className: "graph-node is-planned", status: "planned" },
      { name: "Line", className: "graph-node is-ready", status: "ready" },
      { name: "Tool", className: "graph-node is-partial", status: "partial" }
    ]);
    expect(graph.nodeModels[1].ariaLabel).toContain(i18n.t("ontology.discover.dependents", { count: i18n.number(1) }));
    expect(graph.nodeModels[0].position).toEqual(expect.objectContaining({ left: expect.any(Number), top: expect.any(Number) }));
  });

  it("matches endpoints by object id or display name and maps status rules", () => {
    const nodes = [
      objectType("PartObject", { name: "Part" }),
      objectType("LineObject", { name: "Line" })
    ];

    expect(nodeIndexForEndpoint(nodes, "PartObject")).toBe(0);
    expect(nodeIndexForEndpoint(nodes, "Part")).toBe(0);
    expect(nodeIndexForEndpoint(nodes, "Line")).toBe(1);
    expect(nodeIndexForEndpoint(nodes, "Missing")).toBe(-1);

    expect(graphNodeStatus(0, 1)).toBe("planned");
    expect(graphNodeStatus(1, 0)).toBe("partial");
    expect(graphNodeStatus(1, 1)).toBe("ready");
  });

  it("treats explicit false or planned links as not implemented", () => {
    expect(isImplementedLink(link("implemented", "Part", "Line"))).toBe(true);
    expect(isImplementedLink(link("false", "Part", "Line", { implemented: false }))).toBe(false);
    expect(isImplementedLink(link("planned", "Part", "Line", { status: "planned" }))).toBe(false);
  });

  it("lays out a bounded large graph and reports truncation instead of silently hiding it", () => {
    const objectTypes = Array.from({ length: 80 }, (_, index) => objectType(`Object${index}`));
    const links = Array.from({ length: 79 }, (_, index) => link(
      `link-${index}`,
      `Object${index}`,
      `Object${index + 1}`
    ));
    const graph = buildOntologyGraphModel({ i18n, links, objectTypes });

    expect(graph.nodes).toHaveLength(64);
    expect(graph.totalNodes).toBe(80);
    expect(graph.totalLinks).toBe(79);
    expect(graph.truncated).toBe(true);
    expect(new Set(graph.nodeModels.map((node) => `${node.position.left}:${node.position.top}`)).size).toBe(64);
    expect(graphGridPositions(1)).toEqual([{ left: 50, top: 50 }]);
  });
});

function objectType(id: string, overrides: Partial<ObjectType> = {}): ObjectType {
  return {
    id,
    label: id,
    name: id,
    description: `${id} registry`,
    category: "engineering",
    primaryKey: `${id.toLowerCase()}_id`,
    displayField: `${id.toLowerCase()}_id`,
    dataSources: [],
    tools: [],
    properties: [
      { id: `${id.toLowerCase()}_id`, label: `${id} id`, required: true, sourceField: `${id.toLowerCase()}_id`, type: "string" }
    ],
    ...overrides
  };
}

function link(id: string, from: string, to: string, overrides: Partial<LinkType> = {}): LinkType {
  return {
    id,
    label: id,
    description: id,
    from,
    to,
    cardinality: "one_to_many",
    dataSources: [],
    resolverTools: [],
    implemented: true,
    ...overrides
  };
}
