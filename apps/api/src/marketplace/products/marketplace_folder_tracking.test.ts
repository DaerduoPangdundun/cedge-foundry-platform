import assert from "node:assert/strict";
import test from "node:test";
import type {
  MarketplaceProductAuthoringOptionsResponse,
  MarketplaceProductAuthoringRequest,
} from "#shared/marketplace";
import type { PlatformProjectResourceRecord } from "#shared/projects";
import type { PlatformProjectService } from "../../platform/projects/platform_project_contract.js";
import { marketplaceTestProjectAccess } from "../core/marketplace_project_access.test_support.js";
import {
  applyMarketplaceFolderDiscovery,
  marketplaceProductFolderStructure,
  marketplaceProductSourceFolderOptions,
  resolveMarketplaceProductSourceFolder,
} from "./marketplace_folder_tracking.js";

test("packages only folders below the lowest common ancestor and records placements", async () => {
  const resolution = await resolveMarketplaceProductSourceFolder(
    projectService([
      resource("root", "Root", "folder"),
      resource("shared", "Shared", "folder", "root"),
      resource("alpha", "Alpha", "folder", "shared"),
      resource("beta", "Beta", "folder", "shared"),
      resource("one", "One", "file", "alpha", "upload-files"),
      resource("two", "Two", "file", "beta", "upload-files"),
    ]),
    "project-one",
    undefined,
    [],
    {},
    marketplaceTestProjectAccess("test portable folder structure"),
  );
  const structure = marketplaceProductFolderStructure(
    resolution,
    new Set(["one", "two"]),
    true,
  );
  assert.equal(structure.sourceCommonAncestorFolderId, "shared");
  assert.deepEqual(structure.folders.map((folder) => folder.relativePath), ["Alpha", "Beta"]);
  assert.deepEqual(structure.placements, [
    { sourceResourceId: "one", folderKey: "folder:alpha" },
    { sourceResourceId: "two", folderKey: "folder:beta" },
  ]);
});

test("discovers a bounded source-folder snapshot and excludes ignored descendants", async () => {
  const resources = [
    resource("source", "Source", "folder"),
    resource("included", "Included", "folder", "source"),
    resource("ignored", "Ignored", "folder", "source"),
    resource("quality-app", "Quality app", "link", "included", "workshop"),
    resource("report", "Report", "file", "included", "upload-files"),
    resource("experiment", "Experiment", "file", "ignored", "upload-files"),
    resource("outside", "Outside", "file", undefined, "upload-files"),
  ];
  const projects = projectService(resources, 2);
  const access = marketplaceTestProjectAccess("test source-folder discovery");
  const options = await marketplaceProductSourceFolderOptions(projects, "project-one", {}, access);
  assert.deepEqual(options.map((option) => option.path), [
    "Entire project",
    "Source",
    "Source / Ignored",
    "Source / Included",
  ]);

  const first = await resolveMarketplaceProductSourceFolder(
    projects,
    "project-one",
    "source",
    ["ignored"],
    {},
    access,
    new Date("2026-08-14T01:00:00.000Z"),
  );
  assert.deepEqual(first.snapshot.discoveredResourceIds, ["quality-app", "report"]);
  assert.deepEqual(first.snapshot.ignoredFolderIds, ["ignored"]);
  assert.equal(first.snapshot.capturedAt, "2026-08-14T01:00:00.000Z");
  assert.match(first.snapshot.snapshotDigest, /^[a-f0-9]{64}$/u);

  const changed = resources.map((entry) => entry.resourceId === "report"
    ? { ...entry, updatedAt: "2026-08-14T02:00:00.000Z" }
    : entry);
  const second = await resolveMarketplaceProductSourceFolder(
    projectService(changed),
    "project-one",
    "source",
    ["ignored"],
    {},
    access,
  );
  assert.notEqual(second.snapshot.snapshotDigest, first.snapshot.snapshotDigest);
});

test("strict discovery replaces manual outputs and reports unsupported folder resources", async () => {
  const resolution = await resolveMarketplaceProductSourceFolder(
    projectService([
      resource("source", "Source", "folder"),
      resource("quality-app", "Quality app", "link", "source", "workshop"),
      resource("report", "Report", "file", "source", "upload-files"),
      resource("unknown", "Unknown", "workspace", "source", "unsupported"),
    ]),
    "project-one",
    "source",
    [],
    {},
    marketplaceTestProjectAccess("test strict discovery"),
  );
  const request = productRequest();
  request.manualActionTypeIds = ["manual-action"];
  const resolved = applyMarketplaceFolderDiscovery(request, resolution, authoringOptions());

  assert.deepEqual(resolved.workshopAppIds, ["quality-app"]);
  assert.deepEqual(resolved.manualActionTypeIds, []);
  assert.deepEqual(resolved.media, ["report:image-one"]);
  assert.equal(resolved.devops?.folderTracking, "strict");
  assert.equal(resolved.devops?.sourceFolder?.snapshotDigest, resolution.snapshot.snapshotDigest);
  assert.equal(resolved.devops?.sourceFolder?.trackedResourceIds?.includes("quality-action"), true);
  assert.deepEqual(resolution.unresolvedResources.map((entry) => entry.resourceId), ["unknown"]);
});

test("tracked discovery refreshes folder outputs while preserving manual outputs", async () => {
  const resolution = await resolveMarketplaceProductSourceFolder(
    projectService([
      resource("source", "Source", "folder"),
      resource("quality-app", "Quality app", "link", "source", "workshop"),
      resource("report", "Report", "file", "source", "upload-files"),
    ]),
    "project-one",
    "source",
    [],
    {},
    marketplaceTestProjectAccess("test tracked discovery"),
  );
  const request = productRequest();
  request.sourceFolderTracking = { mode: "tracked", folderId: "source" };
  request.workshopAppIds = ["manual-app", "removed-folder-app"];
  request.manualActionTypeIds = ["manual-action", "derived-folder-action"];
  request.devops = {
    folderTracking: "loose",
    sourceFolder: {
      projectId: "project-one",
      folderId: "source",
      ignoredFolderIds: [],
      discoveredResourceIds: ["removed-folder-app"],
      trackedResourceIds: ["removed-folder-app", "derived-folder-action"],
      snapshotDigest: "a".repeat(64),
      capturedAt: "2026-08-13T00:00:00.000Z",
    },
  };

  const resolved = applyMarketplaceFolderDiscovery(request, resolution, authoringOptions());
  assert.deepEqual(resolved.workshopAppIds, ["manual-app", "quality-app"]);
  assert.deepEqual(resolved.manualActionTypeIds, ["manual-action"]);
  assert.deepEqual(resolved.media, ["report:image-one"]);
  assert.equal(resolved.devops?.folderTracking, "loose");
  assert.equal(resolved.devops?.sourceFolder?.snapshotDigest, resolution.snapshot.snapshotDigest);
});

test("fails closed for ignored folders outside the source and cyclic directory state", async () => {
  const resources = [
    resource("source", "Source", "folder"),
    resource("outside", "Outside", "folder"),
    resource("item", "Item", "file", "source", "upload-files"),
  ];
  await assert.rejects(
    resolveMarketplaceProductSourceFolder(
      projectService(resources), "project-one", "source", ["outside"], {},
      marketplaceTestProjectAccess("test ignored folder scope"),
    ),
    /must be a descendant/u,
  );
  await assert.rejects(
    resolveMarketplaceProductSourceFolder(projectService([
      resource("one", "One", "folder", "two"),
      resource("two", "Two", "folder", "one"),
      resource("item", "Item", "file", "one", "upload-files"),
    ]), "project-one", "one", [], {}, marketplaceTestProjectAccess("test folder cycle")),
    /contains a cycle/u,
  );
});

function projectService(
  resources: PlatformProjectResourceRecord[],
  pageSize = 500,
): PlatformProjectService {
  return {
    listResources: async (_projectId, options) => {
      const offset = options?.cursor ? Number(options.cursor) : 0;
      const page = resources.slice(offset, offset + pageSize);
      const nextOffset = offset + page.length;
      return {
        ok: true,
        kind: "platform_project_resources",
        generatedAt: "2026-08-14T00:00:00.000Z",
        total: resources.length,
        items: page,
        page: {
          limit: pageSize,
          nextCursor: nextOffset < resources.length ? String(nextOffset) : null,
        },
      };
    },
  } as PlatformProjectService;
}

function resource(
  resourceId: string,
  name: string,
  kind: PlatformProjectResourceRecord["kind"],
  parentFolderId?: string,
  resourceType: string = kind,
): PlatformProjectResourceRecord {
  return {
    resourceId,
    projectId: "project-one",
    name,
    kind,
    resourceType,
    status: "active",
    icon: kind === "folder" ? "folder-close" : "document",
    createdAt: "2026-08-14T00:00:00.000Z",
    createdBy: "author",
    updatedAt: "2026-08-14T00:00:00.000Z",
    updatedBy: "author",
    tags: [],
    ...(parentFolderId ? { metadata: { parentFolderId } } : {}),
  };
}

function productRequest(): MarketplaceProductAuthoringRequest {
  return {
    productId: "quality-product",
    storeId: "local",
    name: "Quality product",
    summary: "Quality",
    description: "Quality",
    category: "Applications",
    version: "1.0.0",
    releaseChannel: "release",
    icon: "applications",
    tags: [],
    builder: "Foundry DevOps",
    workshopAppIds: [],
    sourceFolderTracking: { mode: "strict", folderId: "source" },
  };
}

function authoringOptions(): MarketplaceProductAuthoringOptionsResponse {
  return {
    applications: [{
      appId: "quality-app",
      draftId: "quality-app-draft",
      title: "Quality app",
      version: 1,
      actionTypeIds: ["quality-action"],
    }],
    actionTypes: [],
    ontologyObjectTypes: [],
    media: [{
      id: "report:image-one",
      kind: "media",
      label: "Report image",
      description: "Report image",
      icon: "media",
    }],
    stores: [],
  };
}
