// @ts-nocheck -- restored legacy Workshop UI baseline; migrate to canonical contracts before activation.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { loadWorkshopMapTemplates } from "./workshopMapTemplateClient";

const apiMocks = vi.hoisted(() => ({ apiGet: vi.fn() }));
vi.mock("../../../shared/api", () => ({ apiGet: apiMocks.apiGet }));

describe("Workshop Map template client", () => {
  beforeEach(() => apiMocks.apiGet.mockReset());

  it("drains only Map template resource pages", async () => {
    apiMocks.apiGet
      .mockResolvedValueOnce({
        resources: [{ resourceId: "one", status: "active" }],
        nextCursor: "next"
      })
      .mockResolvedValueOnce({
        resources: [
          { resourceId: "two", status: "active" },
          { resourceId: "deleted", status: "deleted" }
        ]
      });
    const resources = await loadWorkshopMapTemplates("project one");
    expect(resources.map((resource) => resource.resourceId)).toEqual(["one", "two"]);
    expect(apiMocks.apiGet.mock.calls.map(([url]) => String(url))).toEqual([
      "/api/projects/project%20one/resources?limit=100&resourceType=runtime-map-template",
      "/api/projects/project%20one/resources?limit=100&resourceType=runtime-map-template&cursor=next"
    ]);
  });
});
