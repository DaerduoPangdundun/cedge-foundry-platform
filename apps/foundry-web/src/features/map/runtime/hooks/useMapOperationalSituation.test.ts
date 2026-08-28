import { describe, expect, it } from "vitest";
import { normalizedMapOperationalSituationObjectTypeIds } from "./useMapOperationalSituation";

describe("Map operational situation type identity", () => {
  it("preserves distinct dynamic type IDs that contain separator-like characters", () => {
    expect(normalizedMapOperationalSituationObjectTypeIds([
      "alpha\0beta",
      "alpha",
      "alpha\0beta",
      " beta\0gamma "
    ])).toEqual(["alpha", "alpha\0beta", "beta\0gamma"]);
  });
});
