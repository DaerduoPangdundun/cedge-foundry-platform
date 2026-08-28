// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vitest";
import {
  navigateToPlatformAssetNode,
  platformAssetNodeTargetPath
} from "./platform-asset-navigation";

describe("platform Asset Graph navigation", () => {
  it("accepts governed same-origin Foundry routes and preserves their product scope", () => {
    expect(platformAssetNodeTargetPath(
      { route: "/foundry/?section=pipeline&projectId=project-one&resourceId=pipeline-one&resourceType=data-pipeline" },
      "http://127.0.0.1:5174/foundry/?section=map"
    )).toBe("/foundry/?section=pipeline&projectId=project-one&resourceId=pipeline-one&resourceType=data-pipeline");
  });

  it("rejects missing, cross-origin, and non-platform routes", () => {
    const current = "http://127.0.0.1:5174/foundry/?section=map";
    expect(platformAssetNodeTargetPath({}, current)).toBeNull();
    expect(platformAssetNodeTargetPath({ route: "https://example.com/foundry/?section=pipeline" }, current)).toBeNull();
    expect(platformAssetNodeTargetPath({ route: "/other/?section=pipeline" }, current)).toBeNull();
    expect(platformAssetNodeTargetPath({ route: "/foundry/?projectId=project-one" }, current)).toBeNull();
  });

  it("pushes the route and notifies the existing workspace router", () => {
    window.history.replaceState(null, "", "/foundry/?section=map");
    const onPopState = vi.fn();
    window.addEventListener("popstate", onPopState);
    expect(navigateToPlatformAssetNode({ route: "/foundry/?section=ontology&objectTypeId=Vessel" })).toBe(true);
    expect(window.location.search).toContain("section=ontology");
    expect(window.location.search).toContain("objectTypeId=Vessel");
    expect(onPopState).toHaveBeenCalledOnce();
    window.removeEventListener("popstate", onPopState);
  });
});
