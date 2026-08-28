import assert from "node:assert/strict";
import test from "node:test";
import { buildPipelineGraph } from "./graph.js";
import { dataConnectionService } from "./service_test_support.js";

test("graph materializes union drafts with all input lineage edges", async () => {
  const graph = await buildPipelineGraph(dataConnectionService(), {
    unions: [{
      id: "union-orders",
      inputNodeIds: ["sync:orders-sync", "output:orders_output"]
    }]
  }, {
    projectId: "project-1",
    resourceId: "pipeline-1",
    resourceType: "data-pipeline"
  });

  const union = graph.nodes.find((node) => node.id === "union-orders");
  assert.equal(union?.kind, "union");
  assert.equal(union?.previewRequest?.nodeKind, "union");
  assert.equal(union?.previewRequest?.union?.inputs.length, 2);
  assert.deepEqual(
    graph.edges.filter((edge) => edge.to === "union-orders").map((edge) => edge.from),
    ["sync:orders-sync", "output:orders_output"]
  );
  assert.equal(graph.summary.unions, 1);
});
