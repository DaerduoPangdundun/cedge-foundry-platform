import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { workflowLineageActionRule } from "./workflow_lineage_action_rule.js";

describe("workflowLineageActionRule", () => {
  it("classifies registry effects using the official Action rule categories", () => {
    assert.deepEqual(
      workflowLineageActionRule({
        id: "action-review",
        effects: [{ kind: "function" }, { kind: "create" }]
      }, undefined),
      {
        classification: "combination",
        rules: ["runs_function", "creates_objects"],
        sourceContract: "action_type_registry"
      }
    );
  });

  it("uses branch draft effects and function bindings ahead of the published definition", () => {
    assert.deepEqual(
      workflowLineageActionRule({
        id: "action-review",
        effects: [{ kind: "delete" }]
      }, {
        effects: [{ kind: "update" }],
        executor: { function: { functionId: "logic.review" } }
      }),
      {
        classification: "combination",
        rules: ["runs_function", "modifies_objects"],
        sourceContract: "ontology.action_type.draft"
      }
    );
  });

  it("does not infer a rule from labels or write-capability flags", () => {
    assert.equal(
      workflowLineageActionRule({
        id: "action-create-vessel",
        name: "Create vessel",
        writeCapable: true,
        effects: [{ kind: "notify" }]
      }, undefined),
      undefined
    );
  });
});
