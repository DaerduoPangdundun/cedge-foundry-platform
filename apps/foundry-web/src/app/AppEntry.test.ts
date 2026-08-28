import { describe, expect, it } from "vitest";
import { appEntryRoute } from "./AppEntry";

describe("appEntryRoute", () => {
  it("keeps public pages outside the authenticated workspace graph", () => {
    expect(appEntryRoute("https://foundry.example/")).toBe("marketing");
    expect(appEntryRoute("https://foundry.example/pricing")).toBe("marketing");
  });

  it("loads Agent Lite independently", () => {
    expect(appEntryRoute("https://foundry.example/foundry/?agentLite=1")).toBe("agentLite");
  });

  it("loads the authenticated workspace for platform routes", () => {
    expect(appEntryRoute("https://foundry.example/foundry/?section=projects")).toBe("workspace");
  });
});
