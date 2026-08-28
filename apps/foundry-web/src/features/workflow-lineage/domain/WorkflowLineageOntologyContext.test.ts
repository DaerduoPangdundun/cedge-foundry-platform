import { describe, expect, it } from "vitest";
import type { WorkflowLineageNode } from "#shared/workflow-lineage";
import {
  workflowLineageNodeIsCrossOntology,
  workflowLineageNodeOntologyContext,
  workflowLineageOntologyContexts
} from "./WorkflowLineageOntologyContext";

describe("WorkflowLineageOntologyContext", () => {
  it("reads only explicit Ontology identity and never substitutes project identity", () => {
    expect(workflowLineageNodeOntologyContext(node({ projectId: "project-one" }))).toBeNull();
    expect(workflowLineageNodeOntologyContext(node({
      ontologyId: "ontology-one",
      ontologyName: "Operations"
    }))).toEqual({ id: "ontology-one", name: "Operations" });
  });

  it("deduplicates contexts in graph order and marks only known foreign nodes", () => {
    const primary = node({ workflowLineageOntology: { id: "one", name: "Primary" } }, "primary");
    const duplicate = node({ ontology: { id: "one", name: "Primary duplicate" } }, "duplicate");
    const foreign = node({ ontologyId: "two", ontologyName: "Foreign" }, "foreign");
    const unknown = node({}, "unknown");
    expect(workflowLineageOntologyContexts([primary, duplicate, foreign])).toEqual([
      { id: "one", name: "Primary" },
      { id: "two", name: "Foreign" }
    ]);
    expect(workflowLineageNodeIsCrossOntology(foreign, "one")).toBe(true);
    expect(workflowLineageNodeIsCrossOntology(primary, "one")).toBe(false);
    expect(workflowLineageNodeIsCrossOntology(unknown, "one")).toBe(false);
  });
});

function node(payload: unknown, id = "node"): WorkflowLineageNode {
  return {
    branchState: "live",
    icon: "cube",
    id,
    kind: "ontology",
    label: id,
    payload,
    provenance: { confidence: "declared", diagnostics: [], sourceContract: "ontology.registry" },
    status: "ready",
    subtitle: "object type",
    x: 0,
    y: 0
  };
}
