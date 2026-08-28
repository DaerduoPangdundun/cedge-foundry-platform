// @vitest-environment happy-dom

import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { WorkflowLineageEdge, WorkflowLineageNode } from "#shared/workflow-lineage";
import { createI18n } from "../../../i18n";
import {
  WorkflowLineageObjectLinks,
  workflowLineageObjectLinkEdges
} from "./WorkflowLineageObjectLinks";

vi.mock("@blueprintjs/core", () => ({
  Icon: ({ icon, title }: { icon: string; title?: string }) => <i data-icon={icon} title={title} />,
  Popover: ({ children, content }: { children?: ReactNode; content?: ReactNode }) => (
    <div className="test-popover">{children}<div data-testid="hover-preview">{content}</div></div>
  ),
  Tag: ({ children }: { children?: ReactNode }) => <span>{children}</span>
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe("WorkflowLineageObjectLinks", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it("keeps only governed ontology-link edges", () => {
    expect(workflowLineageObjectLinkEdges([objectLinkEdge(), genericEdge()]).map((edge) => edge.id))
      .toEqual(["edge-object-link-vessel-at-port"]);
  });

  it("previews every usage and opens complete link details on selection", () => {
    act(() => root.render(
      <WorkflowLineageObjectLinks
        edges={[objectLinkEdge()]}
        i18n={createI18n("en-US")}
        selectedNode={ontologyNode("ontology-Vessel", "Vessel")}
      />
    ));

    expect(container.querySelector("[data-testid='hover-preview']")?.textContent).toContain("Vessel");
    expect(container.querySelector("[data-testid='hover-preview']")?.textContent).toContain("Port dashboard");
    expect(container.querySelector("[data-testid='hover-preview']")?.textContent).toContain("Edited");
    expect(container.querySelector("[data-testid='workflow-lineage-object-link-detail']")).toBeNull();

    act(() => (container.querySelector(".workflow-lineage-object-link-row") as HTMLButtonElement).click());

    const details = container.querySelector("[data-testid='workflow-lineage-object-link-detail']");
    expect(details?.textContent).toContain("Vessel at port");
    expect(details?.textContent).toContain("many to one");
    expect(details?.textContent).toContain("foreign key");
    expect(details?.textContent).toContain("portId → id");
  });
});

function objectLinkEdge(): WorkflowLineageEdge {
  return {
    id: "edge-object-link-vessel-at-port",
    from: "ontology-Vessel",
    to: "ontology-Port",
    label: "Vessel at port",
    relationType: "ontology_object_link",
    branchState: "live",
    objectLink: {
      linkTypeId: "vessel-at-port",
      fromObjectTypeId: "Vessel",
      toObjectTypeId: "Port",
      cardinality: "many_to_one",
      description: "Current vessel port",
      joinMethod: "foreign_key",
      sourceProperty: "portId",
      targetProperty: "id",
      implemented: true,
      usageCount: 3,
      usages: [{
        nodeId: "ontology-Vessel",
        nodeLabel: "Vessel",
        nodeKind: "ontology",
        paths: ["from"],
        confidence: "declared",
        edited: false
      }, {
        nodeId: "ontology-Port",
        nodeLabel: "Port",
        nodeKind: "ontology",
        paths: ["to"],
        confidence: "declared",
        edited: false
      }, {
        nodeId: "branch-resource-port-dashboard",
        nodeLabel: "Port dashboard",
        nodeKind: "draft",
        paths: ["payload.links[0].id"],
        confidence: "derived",
        edited: true
      }]
    },
    provenance: { sourceContract: "ontology.link_type", confidence: "declared" }
  };
}

function genericEdge(): WorkflowLineageEdge {
  return {
    id: "edge-generic",
    from: "ontology-Vessel",
    to: "action-update-vessel",
    relationType: "object_action",
    provenance: { sourceContract: "action.registry", confidence: "declared" }
  };
}

function ontologyNode(id: string, label: string): WorkflowLineageNode {
  return {
    id,
    kind: "ontology",
    label,
    subtitle: "ontology object",
    status: "ready",
    x: 0,
    y: 0,
    icon: "cube",
    branchState: "live",
    provenance: { sourceContract: "ontology.object_type", confidence: "declared", diagnostics: [] }
  };
}
