import { beforeEach, describe, expect, it, vi } from "vitest";
import { loadAllProjectResourceFiles, loadAllProjectResources } from "./projectResourcePagination";

const apiGetMock = vi.hoisted(() => vi.fn());

vi.mock("./api", () => ({ apiGet: apiGetMock }));

describe("loadAllProjectResources", () => {
  beforeEach(() => apiGetMock.mockReset());

  it("owns project resource URL construction and cursor traversal", async () => {
    apiGetMock
      .mockResolvedValueOnce({
        items: [{ projectId: "project/one", resourceId: "one" }],
        page: { limit: 25, nextCursor: "two" }
      })
      .mockResolvedValueOnce({
        items: [{ projectId: "project/one", resourceId: "two" }],
        page: { limit: 25, nextCursor: null }
      });

    const resources = await loadAllProjectResources({
      context: "test resources",
      filters: { resourceType: "dataset", status: "active" },
      pageSize: 25,
      projectId: "project/one"
    });

    expect(apiGetMock).toHaveBeenNthCalledWith(
      1,
      "/api/projects/project%2Fone/resources?limit=25&resourceType=dataset&status=active"
    );
    expect(apiGetMock).toHaveBeenNthCalledWith(
      2,
      "/api/projects/project%2Fone/resources?limit=25&resourceType=dataset&status=active&cursor=two"
    );
    expect(resources.map((resource) => resource.resourceId)).toEqual(["one", "two"]);
  });

  it("forwards the owner signal through every request", async () => {
    const controller = new AbortController();
    apiGetMock.mockResolvedValueOnce({ items: [], page: { limit: 100, nextCursor: null } });

    await loadAllProjectResources({
      context: "test resources",
      projectId: "project-one",
      signal: controller.signal
    });

    expect(apiGetMock).toHaveBeenCalledWith(
      "/api/projects/project-one/resources?limit=100",
      { signal: controller.signal }
    );
  });

  it("stops as soon as a requested resource is found", async () => {
    apiGetMock.mockResolvedValueOnce({
      items: [{ projectId: "project-one", resourceId: "target" }],
      page: { limit: 100, nextCursor: "unneeded" }
    });

    const resources = await loadAllProjectResources({
      context: "target lookup",
      projectId: "project-one",
      stopWhen: (items) => items.some((item) => item.resourceId === "target")
    });

    expect(resources).toHaveLength(1);
    expect(apiGetMock).toHaveBeenCalledTimes(1);
  });

  it("enforces a caller-owned resource budget", async () => {
    apiGetMock.mockResolvedValueOnce({
      items: [
        { projectId: "project-one", resourceId: "one" },
        { projectId: "project-one", resourceId: "two" }
      ],
      page: { limit: 100, nextCursor: null }
    });

    await expect(loadAllProjectResources({
      context: "bounded resources",
      maxItems: 1,
      projectId: "project-one"
    })).rejects.toThrow("bounded resources exceeded the 1-item safety limit");
  });

  it("collects resource files under an exact bounded contract", async () => {
    apiGetMock
      .mockResolvedValueOnce({
    ok: true,
    kind: "platform_project_resource_files",
    generatedAt: "one",
    total: 2,
    items: [{ projectId: "project-one", resourceId: "resource-one", fileId: "file-one" }],
    page: { limit: 500, nextCursor: "two" }
})
      .mockResolvedValueOnce({
    ok: true,
    kind: "platform_project_resource_files",
    generatedAt: "two",
    total: 2,
    items: [{ projectId: "project-one", resourceId: "resource-one", fileId: "file-two" }],
    page: { limit: 500, nextCursor: null }
});

    const response = await loadAllProjectResourceFiles({
      context: "test files",
      maxFiles: 5,
      projectId: "project-one",
      resourceId: "resource-one"
    });

    expect(apiGetMock).toHaveBeenNthCalledWith(
      2,
      "/api/projects/project-one/resources/resource-one/files?limit=200&cursor=two"
    );
    expect(response).toMatchObject({
      total: 2,
      totalMode: "exact",
      page: { limit: 200, nextCursor: null }
    });
    expect(response.items.map((file) => file.fileId)).toEqual(["file-one", "file-two"]);
  });
});
