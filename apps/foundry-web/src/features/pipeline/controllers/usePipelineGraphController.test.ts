import { describe, expect, it } from "vitest";
import { pipelineGraphRequest } from "./usePipelineGraphController";

describe("usePipelineGraphController", () => {
  it("builds the backend graph request at the controller boundary", () => {
    const joins = [{
      id: "join-1",
      leftNodeId: "left",
      rightNodeId: "right",
      joinType: "left" as const,
      leftKey: "id",
      rightKey: "order_id"
    }];

    expect(pipelineGraphRequest("orders", joins)).toEqual({
      query: "orders",
      joins,
      limit: 500
    });
  });

  it("sends the UI-selected Data Connection bindings to the backend graph", () => {
    expect(pipelineGraphRequest("", [], [{
      sourceId: "source-one",
      syncIds: ["sync-one"]
    }])).toEqual({
      query: "",
      joins: [],
      dataConnectionInputs: [{
        sourceId: "source-one",
        syncIds: ["sync-one"]
      }],
      limit: 500
    });
  });
});
