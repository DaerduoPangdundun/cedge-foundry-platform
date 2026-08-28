import assert from "node:assert/strict";
import test from "node:test";
import { columnProvenanceForObjectNode } from "./workflow_lineage_builder.js";
import { statusFromString } from "./workflow_lineage_model.js";

test("workflow lineage status uses an explicit vocabulary and fails unknown values closed", () => {
  assert.equal(statusFromString("published"), "ready");
  assert.equal(statusFromString("failed"), "blocked");
  assert.equal(statusFromString("validating"), "draft");
  assert.equal(statusFromString("published-with-warning"), "partial");
  assert.equal(statusFromString(undefined), "partial");
});

test("workflow lineage publishes declared source-to-output column mappings", () => {
  const sourceNode = lineageNode("source-orders", "source");
  const objectNode = lineageNode("ontology-order", "ontology");
  const columns = columnProvenanceForObjectNode({
    edges: [{
      id: "edge-source-order",
      from: sourceNode.id,
      to: objectNode.id,
      relationType: "source_feeds_object",
      provenance: { sourceContract: "test", confidence: "declared" }
    }],
    locale: "en-US",
    node: objectNode,
    nodes: [sourceNode, objectNode],
    objectType: {
      id: "order",
      properties: [{ id: "orderId", label: "Order ID", sourceField: "order_id", type: "string" }]
    }
  });

  assert.deepEqual(columns, [{
    output: { nodeId: "ontology-order", columnId: "orderId", label: "Order ID", type: "string" },
    inputs: [{ nodeId: "source-orders", columnId: "order_id", label: "order_id", type: "string" }],
    transformation: { kind: "renamed" },
    sourceContract: "ontology.object_type.properties.sourceField",
    confidence: "declared"
  }]);
});

function lineageNode(id: string, kind: "source" | "ontology") {
  return {
    id,
    kind,
    label: id,
    subtitle: "test",
    status: "ready" as const,
    x: 0,
    y: 0,
    icon: "test",
    branchState: "live" as const,
    provenance: { sourceContract: "test", confidence: "declared" as const, diagnostics: [] }
  };
}
