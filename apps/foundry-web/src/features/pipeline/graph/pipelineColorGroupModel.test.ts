import { describe, expect, it } from "vitest";
import {
  effectivePipelineColorGroups,
  nextPipelineColorGroupColor,
  normalizePipelineColorGroups,
  recolorPipelineNodeViewStates,
  replacePipelineColorGroup
} from "./pipelineColorGroupModel";

describe("pipelineColorGroupModel", () => {
  it("normalizes names and enforces one official group per color", () => {
    expect(normalizePipelineColorGroups([
      { color: "blue", name: "  Inputs  " },
      { color: "blue", name: "Duplicate" },
      { color: "green", name: " " }
    ])).toEqual([{ color: "blue", name: "Inputs" }]);
  });

  it("infers named legacy groups from existing node colors", () => {
    expect(effectivePipelineColorGroups(
      [{ color: "green", name: "Outputs" }],
      {
        source: { color: "blue" },
        output: { color: "green" }
      },
      (color) => `${color} group`
    )).toEqual([
      { color: "green", name: "Outputs" },
      { color: "blue", name: "blue group" }
    ]);
  });

  it("selects the first unused palette color", () => {
    expect(nextPipelineColorGroupColor([{ color: "blue", name: "Inputs" }])).toBe("green");
  });

  it("renames or recolors a group without overwriting another group", () => {
    const groups = [
      { color: "blue" as const, name: "Inputs" },
      { color: "green" as const, name: "Outputs" }
    ];
    expect(replacePipelineColorGroup(groups, "blue", { color: "purple", name: "  Raw  " })).toEqual([
      { color: "green", name: "Outputs" },
      { color: "purple", name: "Raw" }
    ]);
    expect(replacePipelineColorGroup(groups, "blue", { color: "green", name: "Conflict" })).toEqual(groups);
  });

  it("recolors or clears every member node as one governed group operation", () => {
    expect(recolorPipelineNodeViewStates({
      source: { color: "blue", hidden: true },
      sync: { color: "blue" },
      output: { color: "green" }
    }, "blue", "purple")).toEqual({
      source: { color: "purple", hidden: true },
      sync: { color: "purple" },
      output: { color: "green" }
    });
    expect(recolorPipelineNodeViewStates({ sync: { color: "blue" } }, "blue", null)).toEqual({});
  });
});
