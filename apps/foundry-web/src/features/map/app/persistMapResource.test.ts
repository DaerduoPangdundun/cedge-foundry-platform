import { beforeEach, describe, expect, it, vi } from "vitest";
import { persistMapResource } from "./persistMapResource";

const serviceMocks = vi.hoisted(() => ({
  createMapResource: vi.fn(),
  updateMapResource: vi.fn()
}));

vi.mock("../runtime/services/mapResourceService", () => serviceMocks);

describe("persistMapResource", () => {
  beforeEach(() => {
    serviceMocks.createMapResource.mockReset();
    serviceMocks.updateMapResource.mockReset();
  });

  it("places newly created maps in the configured default folder", () => {
    persistMapResource({
      currentResource: null,
      defaultFolderId: "  folder-ops  ",
      name: "Operational map",
      projectId: "project-demo",
      state: {} as never
    });

    expect(serviceMocks.createMapResource).toHaveBeenCalledWith("project-demo", expect.objectContaining({
      metadata: expect.objectContaining({
        mapState: {},
        parentFolderId: "folder-ops",
        source: "map"
      })
    }));
  });

  it("does not move an existing map when an embedded default changes", () => {
    persistMapResource({
      currentResource: {
        metadata: { mapState: {}, parentFolderId: "folder-existing" },
        resourceId: "map-1"
      } as never,
      defaultFolderId: "folder-new",
      name: "Operational map",
      projectId: "project-demo",
      state: {} as never
    });

    expect(serviceMocks.updateMapResource).toHaveBeenCalledWith("project-demo", "map-1", expect.objectContaining({
      metadata: expect.objectContaining({ parentFolderId: "folder-existing" })
    }));
  });
});
