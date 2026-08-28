import { describe, expect, it } from "vitest";
import {
  DEFAULT_CONTOUR_PARAMETER_DRAFT,
  contourParameterId,
  saveContourParameterDraft
} from "./ContourParametersPanel";

describe("ContourParametersPanel model", () => {
  it("normalizes the Plant parameter from the create-parameter flow", () => {
    const parameter = saveContourParameterDraft({
      ...DEFAULT_CONTOUR_PARAMETER_DRAFT,
      name: " Plant ",
      defaultValue: " Austin "
    });

    expect(parameter).toMatchObject({
      id: "plant",
      name: "Plant",
      defaultValue: "Austin",
      type: "String"
    });
  });

  it("keeps ids stable for human-entered names", () => {
    expect(contourParameterId("Plant Region / Site")).toBe("plant-region-site");
  });
});
