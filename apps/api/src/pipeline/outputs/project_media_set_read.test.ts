import { expect, test } from "vitest";
import type { PlatformProjectService } from "../../platform/projects/platform_project_contract.js";
import { listProjectMediaSetItems, readProjectMediaSetItem } from "./project_media_set_read.js";

const projects = {
  getResource: async () => ({ resource: { resourceId: "clean-images", resourceType: "media-set", metadata: { transactional: true } } }),
  listResourceFiles: async () => ({
    items: [{ fileId: "file-1", fileName: "photo.png", mimeType: "image/png", sizeBytes: 3, sha256: "abc" }],
    page: { limit: 100, nextCursor: null },
  }),
  readResourceFile: async () => ({ content: Buffer.from("png") })
} as unknown as PlatformProjectService;

test("exposes current transactional Project Media Set items to the shared Media API", async () => {
  const items = await listProjectMediaSetItems({ projects, projectId: "project-1", mediaSetId: "clean-images", accessOptions: { actor: "reader" }, limit: 100 });
  expect(items).toEqual([{ mediaSourceRid: "clean-images", mediaId: "file-1", fileName: "photo.png", contentType: "image/png", sizeBytes: 3, sha256: "abc" }]);
  const item = await readProjectMediaSetItem({ projects, projectId: "project-1", mediaSetId: "clean-images", mediaId: "file-1", accessOptions: { actor: "reader" } });
  expect(item?.content.toString()).toBe("png");
});

test("does not project ordinary project files as Media Sets", async () => {
  const ordinary = { ...projects, getResource: async () => ({ resource: { resourceId: "dataset-1", resourceType: "dataset", metadata: {} } }) } as unknown as PlatformProjectService;
  expect(await listProjectMediaSetItems({ projects: ordinary, projectId: "project-1", mediaSetId: "dataset-1", accessOptions: {}, limit: 100 })).toBeNull();
});
