import { describe, expect, it } from "vitest";
import {
  setPipelineNodeColor,
  setPipelineNodesHidden,
  togglePipelineNodeHidden
} from "./pipelineNodeViewStateModel";

describe("pipelineNodeViewStateModel", () => {
  it("sets, replaces, and explicitly clears node color state", () => {
    expect(setPipelineNodeColor({}, "node-1", "green")).toEqual({
      "node-1": { color: "green" }
    });
    expect(setPipelineNodeColor({
      "node-1": { color: "green" }
    }, "node-1", "green")).toEqual({
      "node-1": { color: "green" }
    });
    expect(setPipelineNodeColor({
      "node-1": { color: "green" }
    }, "node-1", "purple")).toEqual({
      "node-1": { color: "purple" }
    });
    expect(setPipelineNodeColor({
      "node-1": { color: "purple" }
    }, "node-1", null)).toEqual({});
  });

  it("toggles the reversible hidden view state without losing color", () => {
    const hidden = togglePipelineNodeHidden({
      "node-1": { color: "blue" }
    }, "node-1");

    expect(hidden).toEqual({
      "node-1": { color: "blue", hidden: true }
    });
    expect(togglePipelineNodeHidden(hidden, "node-1")).toEqual({
      "node-1": { color: "blue" }
    });
  });

  it("sets visibility for a color group without changing node colors", () => {
    const hidden = setPipelineNodesHidden({
      blue: { color: "blue" },
      green: { color: "green", hidden: true }
    }, ["blue", "green", "blue"], true);

    expect(hidden).toEqual({
      blue: { color: "blue", hidden: true },
      green: { color: "green", hidden: true }
    });
    expect(setPipelineNodesHidden(hidden, ["blue", "green"], false)).toEqual({
      blue: { color: "blue" },
      green: { color: "green" }
    });
  });
});
