import type { WorkflowLineageNode } from "#shared/workflow-lineage";
import { describe, expect, it } from "vitest";
import {
  workflowLineageActionRule,
  workflowLineageNodeAccent,
  workflowLineageOntologyPermissionAccent,
  workflowLineageResourcePermissionAccent,
  workflowLineageOntologyStatus
} from "./WorkflowLineageControllerUtils";

describe("workflowLineageOntologyStatus", () => {
  it("uses declared ontology development status without inventing a fallback", () => {
    const active = node("ontology", { developmentStatus: "active" });
    const missing = node("ontology", {});
    const unrelated = node("source", { developmentStatus: "deprecated" });

    expect(workflowLineageOntologyStatus(active)).toBe("active");
    expect(workflowLineageOntologyStatus(missing)).toBeNull();
    expect(workflowLineageOntologyStatus(unrelated)).toBeNull();
    expect(workflowLineageNodeAccent(active, "ontologyStatus")).toBe("#2d72d2");
    expect(workflowLineageNodeAccent(missing, "ontologyStatus")).toBe("#8a9ba8");
  });

  it("rejects unknown and unsupported values instead of presenting them as official statuses", () => {
    expect(workflowLineageOntologyStatus(node("ontology", { developmentStatus: "unknown" }))).toBeNull();
    expect(workflowLineageOntologyStatus(node("action", { developmentStatus: "planned" }))).toBeNull();
    expect(workflowLineageOntologyStatus(node("action", { developmentStatus: "promoted" }))).toBe("promoted");
  });

  it("keeps effective permission colors distinct from unavailable security analysis", () => {
    expect(workflowLineageOntologyPermissionAccent("owner")).toBe("#7b59bd");
    expect(workflowLineageOntologyPermissionAccent("viewer")).toBe("#238551");
    expect(workflowLineageOntologyPermissionAccent("no_access")).toBe("#c23030");
    expect(workflowLineageOntologyPermissionAccent(null)).toBe("#8a9ba8");
  });

  it("colors effective resource roles without treating unavailable analysis as access", () => {
    expect(workflowLineageResourcePermissionAccent("owner")).toBe("#7b59bd");
    expect(workflowLineageResourcePermissionAccent("editor")).toBe("#2d72d2");
    expect(workflowLineageResourcePermissionAccent("viewer")).toBe("#238551");
    expect(workflowLineageResourcePermissionAccent("discoverer")).toBe("#d9822b");
    expect(workflowLineageResourcePermissionAccent("no_access")).toBe("#c23030");
    expect(workflowLineageResourcePermissionAccent(null)).toBe("#8a9ba8");
  });

  it("uses only materialized Action rule metadata", () => {
    const classified = node("action", {});
    classified.actionRule = {
      classification: "combination",
      rules: ["runs_function", "creates_objects"],
      sourceContract: "action_type_registry"
    };
    const unclassified = node("action", { writeCapable: true, effects: [{ kind: "create" }] });

    expect(workflowLineageActionRule(classified)).toBe("combination");
    expect(workflowLineageNodeAccent(classified, "actionRule")).toBe("#d9822b");
    expect(workflowLineageActionRule(unclassified)).toBeNull();
    expect(workflowLineageNodeAccent(unclassified, "actionRule")).toBe("#8a9ba8");
  });
});

function node(kind: WorkflowLineageNode["kind"], payload: unknown): WorkflowLineageNode {
  return {
    branchState: "live",
    icon: "cube",
    id: `${kind}-node`,
    kind,
    label: `${kind} node`,
    payload,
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
