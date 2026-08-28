import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import type { MarketplaceProduct } from "#shared/marketplace";
import { createMemoryPlatformPersistence } from "../../core/persistence/platform_persistence_memory.test_support.js";
import { projectManageAccessElevation } from "../../platform/projects/platform_project_access_elevation.js";
import { createPlatformProjectService } from "../../platform/projects/platform_projects.js";
import { generateMarketplacePlaceholderInputs } from "./marketplace_placeholder_inputs.js";

const tenant = { organizationId: "org-placeholder", spaceId: "space-placeholder" };

test("generates idempotent empty Dataset placeholders with the packaged schema", async () => {
  const appRoot = await mkdtemp(join(tmpdir(), "marketplace-placeholders-"));
  try {
    const persistence = createMemoryPlatformPersistence();
    const projects = createPlatformProjectService(appRoot, { namespace: "placeholder-test" }, persistence);
    const project = (await projects.createProject({ name: "Target", actor: "installer", ...tenant })).project!;
    const access = { actor: "installer", ...tenant, ...projectManageAccessElevation("installer") };
    const folder = (await projects.createResource(project.projectId, {
      name: "Marketplace inputs",
      kind: "folder",
      resourceType: "folder",
      status: "active",
      placement: "files",
      ...access
    })).resource;
    const request = {
      idempotencyKey: "placeholder-request-0001",
      productId: "pipeline-product",
      version: "1.0.0",
      projectId: project.projectId,
      folderId: folder.resourceId,
      inputIds: ["sourceDataset"]
    };
    const generated = await generateMarketplacePlaceholderInputs({
      request,
      product: product(),
      actor: "installer",
      projects,
      projectAccess: access,
      tenant
    });
    assert.equal(generated.inputs.length, 1);
    assert.equal(generated.inputs[0]?.created, true);
    const resource = (await projects.getResource!(project.projectId, generated.inputs[0]!.resourceId, access)).resource;
    assert.equal(resource.resourceType, "dataset");
    assert.equal(resource.metadata?.parentFolderId, folder.resourceId);
    assert.equal(resource.metadata?.rowCount, 0);
    assert.deepEqual(resource.metadata?.columns, [
      { key: "assetId", label: "Asset ID", type: "string" },
      { key: "observedAt", label: "Observed at", type: "timestamp" }
    ]);
    const files = await projects.listResourceFiles(project.projectId, resource.resourceId, access);
    assert.equal(files.items.length, 1);
    const content = await projects.readResourceFile(project.projectId, resource.resourceId, files.items[0]!.fileId, access);
    assert.equal(content.content.toString("utf8"), "assetId,observedAt\n");

    const replay = await generateMarketplacePlaceholderInputs({
      request,
      product: product(),
      actor: "installer",
      projects,
      projectAccess: access,
      tenant
    });
    assert.equal(replay.inputs[0]?.resourceId, generated.inputs[0]?.resourceId);
    assert.equal(replay.inputs[0]?.created, false);
  } finally {
    await rm(appRoot, { recursive: true, force: true });
  }
});

function product(): MarketplaceProduct {
  return {
    productId: "pipeline-product",
    storeId: "local",
    name: "Pipeline product",
    summary: "Pipeline product",
    description: "Pipeline product",
    category: "Data",
    version: "1.0.0",
    releaseChannel: "stable",
    icon: "data-lineage",
    tags: [],
    updatedAt: "2026-08-13T00:00:00.000Z",
    builder: "builder",
    content: {
      ontologyObjects: [],
      actionTypes: [],
      workshopModules: [],
      toolboxes: [],
      scenarios: [],
      codeTemplates: [],
      dataSources: [],
      media: [],
      documents: [],
      pipelinePackages: [{
        pipelineId: "pipeline-one",
        name: "Pipeline one",
        datasetInputs: [{
          inputId: "sourceDataset",
          nodeId: "marketplace-dataset-input:sourceDataset",
          label: "Source Dataset",
          columns: [
            { key: "assetId", label: "Asset ID", type: "string" },
            { key: "observedAt", label: "Observed at", type: "timestamp" }
          ]
        }],
        workspace: {
          version: 1,
          layout: { pipelineStarted: false, localDeploymentStatus: "idle" },
          localUploads: [],
          localTransforms: [],
          localJoins: [],
          localOutputs: [{
            id: "output-one",
            sourceNodeId: "marketplace-dataset-input:sourceDataset",
            targetName: "Output one",
            createdAt: "2026-08-13T00:00:00.000Z",
            preview: { kind: "tabular", fileName: "output.csv", sizeBytes: 0, columns: [], rows: [], rowCount: 0, datasetName: "Output one" }
          }]
        }
      }]
    },
    inputs: [{ id: "sourceDataset", label: "Source Dataset", type: "project_dataset", required: true }],
    changelog: []
  };
}
