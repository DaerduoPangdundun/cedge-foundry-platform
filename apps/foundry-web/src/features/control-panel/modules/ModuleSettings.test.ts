import { describe, expect, it } from "vitest";
import { nativeControlPanelModuleViews } from "./ModuleSettings";

describe("nativeControlPanelModuleViews", () => {
  it("routes the simulation module to the read-only planning view", () => {
    expect(nativeControlPanelModuleViews.simulation).toBe("simulationPlanning");
  });
});
