// @vitest-environment happy-dom

import { act } from "react";
import { createRoot } from "react-dom/client";
import type {
  WorkflowLineageBranchResource,
  WorkflowLineageEdge,
  WorkflowLineageNode
} from "#shared/workflow-lineage";
import { afterEach, describe, expect, it } from "vitest";
import { useWorkflowLineagePinnedDetails } from "./useWorkflowLineagePinnedDetails";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const mounted: Array<() => void> = [];

afterEach(() => {
  for (const unmount of mounted.splice(0)) unmount();
});

describe("useWorkflowLineagePinnedDetails", () => {
  it("keeps the pinned node, links, and resources stable while graph selection changes", () => {
    const first = node("first");
    const second = node("second");
    const edges = [edge("first-edge", "first", "second")];
    const resources = [resource("first-resource", "first"), resource("second-resource", "second")];
    const host = document.createElement("div");
    const root = createRoot(host);
    let latest: ReturnType<typeof useWorkflowLineagePinnedDetails> | undefined;

    function Harness({ scopeKey, selectedNode }: { scopeKey: string; selectedNode: WorkflowLineageNode }) {
      latest = useWorkflowLineagePinnedDetails({
        branchResources: resources,
        edges,
        nodes: [first, second],
        scopeKey,
        selectedNode
      });
      return null;
    }

    act(() => root.render(<Harness scopeKey="project-one" selectedNode={first} />));
    act(() => latest?.setDetailsPinned(true));
    act(() => root.render(<Harness scopeKey="project-one" selectedNode={second} />));

    expect(latest?.detailsPinned).toBe(true);
    expect(latest?.detailsNode?.id).toBe("first");
    expect(latest?.detailsRelatedEdges.map((item) => item.id)).toEqual(["first-edge"]);
    expect(latest?.detailsResources.map((item) => item.id)).toEqual(["first-resource"]);

    act(() => latest?.setDetailsPinned(false));
    expect(latest?.detailsPinned).toBe(false);
    expect(latest?.detailsNode?.id).toBe("second");
    expect(latest?.detailsResources.map((item) => item.id)).toEqual(["second-resource"]);

    act(() => latest?.setDetailsPinned(true));
    act(() => root.render(<Harness scopeKey="project-two" selectedNode={second} />));
    expect(latest?.detailsPinned).toBe(false);

    mounted.push(() => {
      act(() => root.unmount());
      host.remove();
    });
  });
});

function node(id: string): WorkflowLineageNode {
  return {
    branchState: "live",
    icon: "cube",
    id,
    kind: "ontology",
    label: id,
    provenance: {
      confidence: "declared",
      diagnostics: [],
      sourceContract: "test"
    },
    status: "ready",
    subtitle: "",
    x: 0,
    y: 0
  };
}

function edge(id: string, from: string, to: string): WorkflowLineageEdge {
  return {
    id,
    from,
    to,
    relationType: "depends_on",
    provenance: {
      confidence: "declared",
      sourceContract: "test"
    }
  };
}

function resource(id: string, nodeId: string): WorkflowLineageBranchResource {
  return {
    change: "updated",
    id,
    kind: "object",
    name: id,
    nodeId,
    owner: "test",
    status: "ready",
    summary: id,
    updatedAt: "2026-07-30T00:00:00.000Z"
  };
}
