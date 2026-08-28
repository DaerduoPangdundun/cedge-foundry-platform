import { describe, expect, it } from "vitest";
import {
  isResourceManagementViewId,
  resourceManagementViewFromSearch,
  searchForResourceManagementView
} from "./ResourceManagementNavigation";

describe("ResourceManagementNavigation", () => {
  it("defaults unknown and empty routes to overview", () => {
    expect(resourceManagementViewFromSearch("")).toBe("overview");
    expect(resourceManagementViewFromSearch("?resourceView=legacy")).toBe("overview");
  });

  it("round trips every supported destination while preserving the outer route", () => {
    const search = searchForResourceManagementView("?section=resource-management&projectId=alpha", "budgets");
    expect(search).toContain("section=resource-management");
    expect(search).toContain("projectId=alpha");
    expect(resourceManagementViewFromSearch(search)).toBe("budgets");
  });

  it("keeps overview canonical and recognizes supported routes", () => {
    expect(searchForResourceManagementView("?section=resource-management&resourceView=queues", "overview"))
      .toBe("?section=resource-management");
    expect(isResourceManagementViewId("resourceQueues")).toBe(true);
    expect(isResourceManagementViewId("queues")).toBe(false);
  });
});
