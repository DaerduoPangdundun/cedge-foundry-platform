import { describe, expect, it } from "vitest";
import type { WorkflowLineageEdge, WorkflowLineageNode } from "#shared/workflow-lineage";
import {
  workflowLineageAutomationTriggerNodeIds,
  workflowLineageGraphWithAutomationTriggers,
  workflowLineageIsAutomationNode
} from "./WorkflowLineageAutomationTriggers";

describe("WorkflowLineageAutomationTriggers", () => {
  it("recognizes Automation only from an authoritative source contract", () => {
    expect(workflowLineageIsAutomationNode(node("automation", "source", "automation.registry"))).toBe(true);
    expect(workflowLineageIsAutomationNode(node("named-automation", "source", "dataset.registry"))).toBe(false);
  });

  it("finds only declared action and function triggers entering the Automation", () => {
    const automation = node("automation", "source", "automation.registry");
    const action = node("action", "action", "action_type.registry");
    const logic = node("logic", "aip", "logic.function.registry");
    const unrelated = node("object", "ontology", "ontology.registry");
    const result = workflowLineageAutomationTriggerNodeIds(
      automation,
      [automation, action, logic, unrelated],
      [
        edge("action-trigger", "action", "automation", "triggers_automation", "automation.trigger"),
        edge("logic-trigger", "logic", "automation", "property_triggers_automation", "automation.condition"),
        edge("ordinary-input", "object", "automation", "reads_object", "ontology.object")
      ]
    );
    expect([...result].sort()).toEqual(["action", "logic"]);
  });

  it("hides trigger nodes and their incident edges without mutating the source graph", () => {
    const automation = node("automation", "source", "automation.registry");
    const action = node("action", "action", "action_type.registry");
    const object = node("object", "ontology", "ontology.registry");
    const edges = [
      edge("trigger", "action", "automation", "triggers_automation", "automation.trigger"),
      edge("input", "object", "automation", "reads_object", "ontology.object")
    ];
    const hidden = workflowLineageGraphWithAutomationTriggers({
      edges,
      nodes: [automation, action, object],
      triggerNodeIds: new Set(["action"]),
      triggersVisible: false
    });
    expect(hidden.nodes.map((candidate) => candidate.id)).toEqual(["automation", "object"]);
    expect(hidden.edges.map((candidate) => candidate.id)).toEqual(["input"]);
    expect(edges).toHaveLength(2);
  });
});

function node(id: string, kind: WorkflowLineageNode["kind"], sourceContract: string): WorkflowLineageNode {
  return {
    branchState: "live",
    icon: "cube",
    id,
    kind,
    label: id,
    provenance: { confidence: "declared", diagnostics: [], sourceContract },
    status: "ready",
    subtitle: kind,
    x: 0,
    y: 0
  };
}

function edge(
  id: string,
  from: string,
  to: string,
  relationType: string,
  sourceContract: string
): WorkflowLineageEdge {
  return {
    from,
    id,
    provenance: { confidence: "declared", sourceContract },
    relationType,
    to
  };
}
