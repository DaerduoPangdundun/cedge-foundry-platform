import { beforeEach, describe, expect, it, vi } from "vitest";
import { listVertexGraphs } from "./vertexClient";

const apiGetMock = vi.hoisted(() => vi.fn());

vi.mock("../../../shared/api", () => ({
  apiDelete: vi.fn(),
  apiFetch: vi.fn(),
  apiGet: apiGetMock,
  apiPatch: vi.fn(),
  apiPost: vi.fn()
}));

describe("Vertex graph directory", () => {
  beforeEach(() => apiGetMock.mockReset());

  it("loads every project-scoped graph page through the shared directory boundary", async () => {
    apiGetMock
      .mockResolvedValueOnce({
        items: [{ projectId: "project/one", resourceId: "graph-one" }],
        page: { limit: 100, nextCursor: "page-two" }
      })
      .mockResolvedValueOnce({
        items: [{ projectId: "project/one", resourceId: "graph-two" }],
        page: { limit: 100, nextCursor: null }
      });

    await expect(listVertexGraphs("project/one")).resolves.toEqual([
      expect.objectContaining({ resourceId: "graph-one" }),
      expect.objectContaining({ resourceId: "graph-two" })
    ]);
    expect(apiGetMock).toHaveBeenNthCalledWith(
      2,
      "/api/projects/project%2Fone/resources?limit=100&resourceType=runtime-vertex-graph&cursor=page-two"
    );
  });

  it("forwards cancellation to the project resource request", async () => {
    const controller = new AbortController();
    apiGetMock.mockResolvedValueOnce({ items: [], page: { limit: 100, nextCursor: null } });

    await listVertexGraphs("project-one", controller.signal);

    expect(apiGetMock).toHaveBeenCalledWith(
      "/api/projects/project-one/resources?limit=100&resourceType=runtime-vertex-graph",
      { signal: controller.signal }
    );
  });
});
