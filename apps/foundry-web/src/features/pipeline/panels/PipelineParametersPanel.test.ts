import { describe, expect, it } from "vitest";
import {
  pipelineParameterDraft,
  pipelineParameterFromDraft
} from "./PipelineParametersPanel";

describe("PipelineParametersPanel model", () => {
  it("round-trips typed constant parameters", () => {
    const draft = pipelineParameterDraft({
      id: "threshold",
      name: "Threshold",
      kind: "constant",
      valueType: "Double",
      value: 0.75,
      description: "Minimum score"
    });

    expect(draft.value).toBe("0.75");
    expect(pipelineParameterFromDraft(draft)).toEqual({
      id: "threshold",
      name: "Threshold",
      kind: "constant",
      valueType: "Double",
      value: 0.75,
      description: "Minimum score"
    });
  });

  it("preserves blank values as official editing placeholders", () => {
    expect(pipelineParameterFromDraft({
      id: "column",
      name: "Source column",
      description: "",
      kind: "column",
      valueType: "String",
      value: ""
    })).toEqual({
      id: "column",
      name: "Source column",
      kind: "column"
    });
  });

  it("does not turn an invalid typed value into a persisted value", () => {
    expect(pipelineParameterFromDraft({
      id: "count",
      name: "Count",
      description: "",
      kind: "constant",
      valueType: "Integer",
      value: "1.5"
    })).toEqual({
      id: "count",
      name: "Count",
      kind: "constant",
      valueType: "Integer"
    });
  });
});
