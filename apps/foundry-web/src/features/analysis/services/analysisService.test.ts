import { beforeEach, describe, expect, it, vi } from "vitest";
import { loadAnalysisProjectResources } from "./analysisService";

const apiGetMock = vi.hoisted(() => vi.fn());

vi.mock("../../../shared/api", () => ({
  apiGet: apiGetMock,
  apiFetch: vi.fn(),
  apiPatch: vi.fn(),
  apiPost: vi.fn()
}));

describe("analysisService", () => {
  beforeEach(() => {
    apiGetMock.mockReset();
  });

  it("loads typed analysis project resources across cursor pages", async () => {
    apiGetMock
      .mockResolvedValueOnce({
        ok: true,
        kind: "platform_project_resources",
        generatedAt: "2026-07-03T00:00:00.000Z",
        page: { limit: 100, nextCursor: "upload-cursor-two" },
        items: [
          { projectId: "project-one", resourceId: "upload-one", resourceType: "upload-files" }
        ]
      })
      .mockResolvedValueOnce({
        ok: true,
        kind: "platform_project_resources",
        generatedAt: "2026-07-03T00:00:01.000Z",
        items: [
          { projectId: "project-one", resourceId: "analysis-one", resourceType: "runtime-analysis" }
        ], page: { limit: 100, nextCursor: null }
      })
      .mockResolvedValueOnce({
        ok: true,
        kind: "platform_project_resources",
        generatedAt: "2026-07-03T00:00:02.000Z",
        items: [
          { projectId: "project-one", resourceId: "upload-two", resourceType: "upload-files" },
          { projectId: "project-one", resourceId: "analysis-one", resourceType: "runtime-analysis" }
        ], page: { limit: 100, nextCursor: null }
      });

    const response = await loadAnalysisProjectResources("project-one", { limitPerType: 2 });

    expect(apiGetMock).toHaveBeenNthCalledWith(
      1,
      "/api/projects/project-one/resources?limit=2&resourceType=upload-files"
    );
    expect(apiGetMock).toHaveBeenNthCalledWith(
      2,
      "/api/projects/project-one/resources?limit=2&resourceType=runtime-analysis"
    );
    expect(apiGetMock).toHaveBeenNthCalledWith(
      3,
      "/api/projects/project-one/resources?limit=2&resourceType=upload-files&cursor=upload-cursor-two"
    );
    expect(response.items.map((resource) => resource.resourceId)).toEqual([
      "upload-one",
      "upload-two",
      "analysis-one"
    ]);
  });
});
