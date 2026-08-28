import { describe, expect, it } from "vitest";
import {
  aipLogicModeFromUrl,
  aipLogicModeUrl,
  aipLogicResourcePath,
  aipLogicRouteTargetCanFail,
  parseAipLogicRouteTarget
} from "./aipLogicRoute";

describe("aipLogicRoute", () => {
  it("parses project AIP Logic deep links without an extra mount path", () => {
    expect(parseAipLogicRouteTarget(
      "http://localhost:5174/demo-manufacturing-ops/AIP%20Logic/demo-manufacturing-ops-runtime-logic-09057aeb"
    )).toEqual({
      projectId: "demo-manufacturing-ops",
      resourceId: "demo-manufacturing-ops-runtime-logic-09057aeb"
    });
  });

  it("rejects non-canonical AIP Logic path aliases", () => {
    expect(parseAipLogicRouteTarget(
      "http://localhost:5174/foundry/demo-manufacturing-ops/AIP%20Logic/demo-manufacturing-ops-runtime-logic-09057aeb"
    )).toBeNull();
    expect(parseAipLogicRouteTarget(
      "http://localhost:5174/demo-manufacturing-ops/aip-logic/demo-manufacturing-ops-runtime-logic-09057aeb"
    )).toBeNull();
  });

  it("formats browser-routable AIP Logic resource paths", () => {
    expect(aipLogicResourcePath("demo-manufacturing-ops", "logic draft 1"))
      .toBe("/demo-manufacturing-ops/AIP%20Logic/logic%20draft%201");
  });

  it("defaults section links to the AIP Logic home route", () => {
    expect(aipLogicModeFromUrl("http://localhost:5174/foundry/?section=aipLogic&mode=home"))
      .toBe("home");
    expect(aipLogicModeUrl("http://localhost:5174/foundry/?section=aipLogic&mode=builder", "home"))
      .toBe("/foundry/?section=aipLogic&mode=home");
  });

  it("does not persist bare builder mode for generic AIP Logic refreshes", () => {
    expect(aipLogicModeFromUrl("http://localhost:5174/foundry/?section=aipLogic&mode=builder"))
      .toBe("builder");
    expect(aipLogicModeUrl("http://localhost:5174/foundry/?section=aipLogic&mode=builder", "builder"))
      .toBe("/foundry/?section=aipLogic");
    expect(aipLogicModeFromUrl("http://localhost:5174/demo/AIP%20Logic/resource-1?section=aipLogic"))
      .toBe("builder");
  });

  it("waits for project logic rows before failing a resource deep link", () => {
    expect(aipLogicRouteTargetCanFail({
      currentProjectId: "demo",
      logicLoaded: true,
      loadingProjectLogic: false,
      projectLogicLoadedFor: null
    })).toBe(false);
    expect(aipLogicRouteTargetCanFail({
      currentProjectId: "demo",
      logicLoaded: true,
      loadingProjectLogic: false,
      projectLogicLoadedFor: "other"
    })).toBe(false);
    expect(aipLogicRouteTargetCanFail({
      currentProjectId: "demo",
      logicLoaded: true,
      loadingProjectLogic: false,
      projectLogicLoadedFor: "demo"
    })).toBe(true);
  });
});
