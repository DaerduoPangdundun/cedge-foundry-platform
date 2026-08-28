import { describe, expect, it } from "vitest";
import {
  CONTOUR_TRANSFORM_BOARD_OPEN_KEYS,
  contourTransformBoardViewRequested,
  type ContourTransformBoardDemandState
} from "./ContourTransformBoardDemandModel";

const sourceOnlyState = Object.fromEntries(
  CONTOUR_TRANSFORM_BOARD_OPEN_KEYS.map((key) => [key, false])
) as ContourTransformBoardDemandState;

describe("contourTransformBoardViewRequested", () => {
  it("keeps a source-only workspace out of the transform-render graph", () => {
    expect(contourTransformBoardViewRequested(sourceOnlyState)).toBe(false);
  });

  it.each(CONTOUR_TRANSFORM_BOARD_OPEN_KEYS)("requests the transform view for %s", (key) => {
    expect(contourTransformBoardViewRequested({ ...sourceOnlyState, [key]: true })).toBe(true);
  });
});
