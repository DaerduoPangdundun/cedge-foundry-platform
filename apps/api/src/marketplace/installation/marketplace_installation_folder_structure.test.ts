import assert from "node:assert/strict";
import test from "node:test";
import type { MarketplaceInstallation, MarketplaceProduct } from "#shared/marketplace";
import { createMemoryPlatformPersistence } from "../../core/persistence/platform_persistence_memory.test_support.js";
import { createPlatformProjectService } from "../../platform/projects/platform_projects.js";
import { marketplaceTestRuntimeProjectAccess } from "../core/marketplace_project_access.test_support.js";
import {
  prepareMarketplaceInstallationFolderStructure,
  preflightMarketplaceInstallationFolderStructure,
} from "./marketplace_installation_folder_structure.js";

test("materializes a packaged folder hierarchy and resolves resource placements atomically", async () => {
  const storage = { namespace: "marketplace-folder-install" };
  const persistence = createMemoryPlatformPersistence();
  const projects = createPlatformProjectService(process.cwd(), storage, persistence);
  const project = (await projects.createProject({ name: "Target", actor: "owner" })).project!;
  const context = {
    ...marketplaceTestRuntimeProjectAccess("test Marketplace folder installation"),
    projectResources: projects,
  };
  const product = folderProduct();
  assert.deepEqual(preflightMarketplaceInstallationFolderStructure(product, context), []);
  const plan = await prepareMarketplaceInstallationFolderStructure(
    product,
    project.projectId,
    "installation-one",
    undefined,
    "owner",
    context,
    {},
  );
  assert.equal(plan.states.length, 2);
  assert.equal(plan.folderIdBySourceResourceId["report-source"], plan.states[1]?.targetFolderId);
  await persistence.writeBatch(plan.operations);
  const child = (await projects.getResource!(
    project.projectId,
    plan.states[1]!.targetFolderId,
    { actor: "owner" },
  )).resource;
  assert.equal(child.metadata?.parentFolderId, plan.states[0]?.targetFolderId);
  assert.equal(child.metadata?.installationId, "installation-one");
});

test("checkpoints new parents before moving an upgraded existing folder", async () => {
  const storage = { namespace: "marketplace-folder-upgrade" };
  const persistence = createMemoryPlatformPersistence();
  const projects = createPlatformProjectService(process.cwd(), storage, persistence);
  const project = (await projects.createProject({ name: "Target", actor: "owner" })).project!;
  const context = {
    ...marketplaceTestRuntimeProjectAccess("test Marketplace folder upgrade"),
    projectResources: projects,
  };
  const initialProduct = folderProduct();
  initialProduct.devops!.folderStructure!.folders = [initialProduct.devops!.folderStructure!.folders[1]!];
  initialProduct.devops!.folderStructure!.folders[0] = {
    ...initialProduct.devops!.folderStructure!.folders[0]!,
    parentFolderKey: undefined,
    relativePath: "Reports",
  };
  const initialPlan = await prepareMarketplaceInstallationFolderStructure(
    initialProduct,
    project.projectId,
    "installation-old",
    undefined,
    "owner",
    context,
    {},
  );
  await persistence.writeBatch(initialPlan.operations);
  const sourceInstallation = {
    installationId: "installation-old",
    folderStates: initialPlan.states,
  } as MarketplaceInstallation;

  const createParentPlan = await prepareMarketplaceInstallationFolderStructure(
    folderProduct(),
    project.projectId,
    "installation-new",
    sourceInstallation,
    "owner",
    context,
    {},
  );
  assert.equal(createParentPlan.requiresReplan, true);
  await persistence.writeBatch(createParentPlan.operations);

  const moveExistingPlan = await prepareMarketplaceInstallationFolderStructure(
    folderProduct(),
    project.projectId,
    "installation-new",
    sourceInstallation,
    "owner",
    context,
    {},
  );
  assert.equal(moveExistingPlan.requiresReplan, undefined);
  await persistence.writeBatch(moveExistingPlan.operations);
  const childState = moveExistingPlan.states.find((state) => state.sourceFolderId === "reports")!;
  const parentState = moveExistingPlan.states.find((state) => state.sourceFolderId === "operations")!;
  const child = (await projects.getResource!(project.projectId, childState.targetFolderId, { actor: "owner" })).resource;
  assert.equal(child.metadata?.parentFolderId, parentState.targetFolderId);
  assert.equal(child.metadata?.installationId, "installation-new");
});

function folderProduct(): MarketplaceProduct {
  return {
    productId: "folder-product",
    storeId: "local",
    name: "Folder product",
    summary: "Folder product",
    description: "Folder product",
    category: "Data",
    version: "1.0.0",
    releaseChannel: "release",
    devops: {
      folderTracking: "loose",
      sourceFolder: {
        projectId: "source-project",
        ignoredFolderIds: [],
        discoveredResourceIds: ["report-source"],
        snapshotDigest: "a".repeat(64),
        capturedAt: "2026-08-14T00:00:00.000Z",
      },
      folderStructure: {
        schemaVersion: 1,
        enabled: true,
        folders: [{
          folderKey: "folder:operations",
          sourceFolderId: "operations",
          name: "Operations",
          relativePath: "Operations",
        }, {
          folderKey: "folder:reports",
          sourceFolderId: "reports",
          name: "Reports",
          parentFolderKey: "folder:operations",
          relativePath: "Operations / Reports",
        }],
        placements: [{ sourceResourceId: "report-source", folderKey: "folder:reports" }],
      },
    },
    icon: "folder-close",
    tags: [],
    updatedAt: "2026-08-14T00:00:00.000Z",
    builder: "test",
    content: {
      ontologyObjects: [],
      actionTypes: [],
      workshopModules: [],
      toolboxes: [],
      scenarios: [],
      codeTemplates: [],
      dataSources: [],
    },
    inputs: [],
    changelog: [],
  };
}
