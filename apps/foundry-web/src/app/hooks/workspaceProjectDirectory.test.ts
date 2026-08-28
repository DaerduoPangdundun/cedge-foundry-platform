import { beforeEach, describe, expect, it, vi } from "vitest";
import { apiGet } from "../../shared/api";
import { ApiError } from "../../shared/api";
import type { PlatformProjectRecord } from "../../shared/types";
import {
  loadWorkspaceProjectDirectory,
  workspaceProjectDirectoryReloadDelayMs
} from "./workspaceProjectDirectory";

vi.mock("../../shared/api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../shared/api")>()),
  apiGet: vi.fn()
}));

const mockedApiGet = vi.mocked(apiGet);

function project(projectId: string): PlatformProjectRecord {
  return {
    projectId,
    name: projectId,
    description: "",
    portfolio: "",
    createdBy: "test-user",
    updatedBy: "test-user",
    status: "active",
    role: "owner",
    icon: "folder-close",
    tags: [],
    members: [],
    createdAt: "2026-08-02T00:00:00.000Z",
    updatedAt: "2026-08-02T00:00:00.000Z"
  };
}

describe("loadWorkspaceProjectDirectory", () => {
  beforeEach(() => mockedApiGet.mockReset());

  it("resolves an explicit deep-link project when the directory request fails", async () => {
    const routedProject = project("project-routed");
    mockedApiGet
      .mockRejectedValueOnce(new Error("directory temporarily unavailable"))
      .mockResolvedValueOnce({ project: routedProject });

    await expect(loadWorkspaceProjectDirectory(" project-routed ")).resolves.toEqual([routedProject]);
    expect(mockedApiGet).toHaveBeenNthCalledWith(1, "/api/projects");
    expect(mockedApiGet).toHaveBeenNthCalledWith(2, "/api/projects/project-routed");
  });

  it("does not synthesize a project when the detail lookup is not visible", async () => {
    const listedProject = project("project-listed");
    mockedApiGet
      .mockResolvedValueOnce({ items: [listedProject] })
      .mockResolvedValueOnce({ project: null });

    await expect(loadWorkspaceProjectDirectory("project-routed")).resolves.toEqual([listedProject]);
  });

  it("does not issue a detail lookup when the routed project is already listed", async () => {
    const listedProject = project("project-routed");
    mockedApiGet.mockResolvedValueOnce({ items: [listedProject] });

    await expect(loadWorkspaceProjectDirectory("project-routed")).resolves.toEqual([listedProject]);
    expect(mockedApiGet).toHaveBeenCalledTimes(1);
  });

  it("does not convert an unavailable directory into an authoritative empty project list", async () => {
    const unavailable = new Error("directory temporarily unavailable");
    mockedApiGet.mockRejectedValueOnce(unavailable);

    await expect(loadWorkspaceProjectDirectory()).rejects.toBe(unavailable);
  });

  it("respects server Retry-After and bounds background directory recovery", () => {
    expect(workspaceProjectDirectoryReloadDelayMs(
      new ApiError("busy", 429, {}, 12_000),
      1
    )).toBe(12_000);
    expect(workspaceProjectDirectoryReloadDelayMs(new Error("offline"), 20)).toBe(30_000);
  });
});
