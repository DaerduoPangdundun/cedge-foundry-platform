import { describe, expect, it } from "vitest";
import {
  MACHINERY_ELEMENT_ICONS,
  MACHINERY_PANEL_ICONS,
} from "./machineryIconography";

describe("Machinery iconography", () => {
  it("keeps element and panel identity icons stable across entry points", () => {
    expect(MACHINERY_ELEMENT_ICONS).toEqual({
      action: "play",
      automation: "lightning",
      rootProcess: "cube",
      state: "new-object",
      subprocess: "inheritance",
    });
    expect(MACHINERY_PANEL_ICONS).toEqual({
      analysis: "panel-stats",
      inspector: "properties",
      monitor: "pulse",
      navigation: "diagram-tree",
    });
  });
});
