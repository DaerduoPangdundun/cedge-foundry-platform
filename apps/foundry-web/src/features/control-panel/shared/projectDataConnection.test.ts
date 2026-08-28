import { beforeEach, describe, expect, it, vi } from "vitest";
import { loadProjectDataConnectionRegistry } from "./projectDataConnection";

const apiGetMock = vi.hoisted(() => vi.fn());

vi.mock("../../../shared/api", () => ({
  apiGet: apiGetMock
}));

describe("loadProjectDataConnectionRegistry", () => {
  beforeEach(() => {
    apiGetMock.mockReset();
  });

  it("does not load a Data Connection registry without a project id", async () => {
    await expect(loadProjectDataConnectionRegistry(null)).resolves.toBeNull();
    await expect(loadProjectDataConnectionRegistry("")).resolves.toBeNull();

    expect(apiGetMock).not.toHaveBeenCalled();
  });

  it("loads the Data Connection registry with the project id", async () => {
    apiGetMock.mockResolvedValueOnce({ ok: true, sources: [] });

    await expect(loadProjectDataConnectionRegistry("project-one")).resolves.toEqual({ ok: true, sources: [] });

    expect(apiGetMock).toHaveBeenCalledWith("/api/data-connection?projectId=project-one");
  });
});
