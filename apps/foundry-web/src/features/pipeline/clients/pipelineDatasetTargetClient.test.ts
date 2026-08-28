import { afterEach, describe, expect, it, vi } from "vitest";
import { loadPipelineOverwriteDatasetCandidates } from "./pipelineDatasetTargetClient";

describe("Pipeline Dataset target client", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("loads every active Dataset page and rejects non-Dataset projections", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const second = String(input).includes("cursor=next-page");
      return {
        ok: true,
        headers: new Headers({ "content-type": "application/json" }),
        json: async () => ({
          ok: true,
          kind: "platform_project_resources",
          generatedAt: "",
          total: 3,
          items: second
            ? [{ resourceId: "dataset-2", resourceType: "dataset", status: "active", name: "Two", updatedAt: "r2" }]
            : [
                { resourceId: "dataset-1", resourceType: "dataset", status: "active", name: "One", updatedAt: "r1" },
                { resourceId: "not-dataset", resourceType: "upload-files", status: "active", name: "No", updatedAt: "r1" }
              ],
          page: { limit: 100, nextCursor: second ? null : "next-page" }
        })
      } as Response;
    });
    vi.stubGlobal("fetch", fetchMock);

    const resources = await loadPipelineOverwriteDatasetCandidates("project/one");

    expect(resources.map((resource) => resource.resourceId)).toEqual(["dataset-1", "dataset-2"]);
    expect(String(fetchMock.mock.calls[0]?.[0])).toContain(
      "/api/v1/projects/project%2Fone/resources?limit=100&resourceType=dataset&status=active"
    );
  });
});
