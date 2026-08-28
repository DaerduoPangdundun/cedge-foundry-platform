import { beforeEach, describe, expect, it, vi } from "vitest";
import { loadWorkshopCanonicalObjectType } from "./workshopClient";

const apiMocks = vi.hoisted(() => ({
  apiFetch: vi.fn(),
  apiGet: vi.fn(),
  apiPost: vi.fn(),
  apiPut: vi.fn(),
}));

vi.mock("../../../shared/api", () => apiMocks);

const response = {
  ok: true as const,
  kind: "object_query" as const,
  generatedAt: "2026-08-13T00:00:00.000Z",
  objectTypeId: "SchoolFamilyProfile",
  total: 1,
  records: [],
};

describe("Workshop canonical object type client", () => {
  beforeEach(() => apiMocks.apiPost.mockReset());

  it("uses the governed project preview before ordinary object storage", async () => {
    apiMocks.apiPost.mockResolvedValueOnce(response);

    await expect(loadWorkshopCanonicalObjectType({
      objectTypeId: "SchoolFamilyProfile",
      projectId: "project-hk",
    })).resolves.toBe(response);

    expect(apiMocks.apiPost).toHaveBeenCalledOnce();
    expect(apiMocks.apiPost.mock.calls[0]?.[0]).toBe(
      "/api/objects/query-page?includeDrafts=true&projectId=project-hk",
    );
  });

  it("falls back to ordinary published storage when no project preview is available", async () => {
    apiMocks.apiPost
      .mockRejectedValueOnce(new Error("published object type not found"))
      .mockResolvedValueOnce(response);

    await expect(loadWorkshopCanonicalObjectType({
      objectTypeId: "SchoolFamilyProfile",
      projectId: "project-hk",
    })).resolves.toBe(response);

    expect(apiMocks.apiPost).toHaveBeenCalledTimes(2);
    expect(apiMocks.apiPost.mock.calls[1]?.[0]).toBe(
      "/api/objects/query-page?projectId=project-hk",
    );
  });
});
