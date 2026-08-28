import assert from "node:assert/strict";
import test from "node:test";
import type { MarketplaceProduct } from "#shared/marketplace";
import {
  executeMarketplaceInstallationBuilds,
  marketplaceInstallationBuildState,
  preflightMarketplaceInstallationBuildSettings,
} from "./marketplace_installation_build_settings.js";
import { marketplaceTestRuntimeProjectAccess } from "../core/marketplace_project_access.test_support.js";

test("plans and executes every packaged Pipeline Dataset output in one governed build", async () => {
  const product = pipelineProduct();
  const state = marketplaceInstallationBuildState(product, [{
    resourceKey: "data_pipeline:pipeline-one",
    kind: "data_pipeline",
    resourceId: "pipeline-one",
    resolvedResourceId: "target-pipeline",
    status: "materialized",
  }]);
  assert.deepEqual(state.outputs.map((output) => output.sourceOutputId), ["output-a", "output-b"]);
  const requests: unknown[] = [];
  const executed = await executeMarketplaceInstallationBuilds(
    state,
    "project-one",
    "installer",
    {
      ...marketplaceTestRuntimeProjectAccess("test Marketplace build settings"),
      pipelineOntologyAuthorization: {
        principalId: "installer",
        source: "verified_session",
        capabilities: { edit: true, review: true, publish: true },
      },
      pipelineBuilds: {
        workspace: async () => ({
          resource: { updatedAt: "2026-08-14T00:00:01.000Z" },
        }) as never,
        deployWorkspace: async (request, filters, ontologyAuthorization) => {
          requests.push({ request, filters, ontologyAuthorization });
          return {
            ok: true,
            kind: "pipeline_workspace_deploy",
            generatedAt: "2026-08-14T00:00:00.000Z",
            deployment: {
              deploymentId: "deployment-one",
              status: "succeeded",
              executionId: "execution-one",
              buildSettings: {
                mode: "batch",
                computeProfile: "small",
                profileManagement: "managed",
                nativeAcceleration: false,
              },
            },
          } as never;
        },
      },
    },
    {},
  );
  assert.equal(executed.status, "succeeded");
  assert.equal(executed.outputs.every((output) => output.executionId === "execution-one"), true);
  assert.deepEqual((requests[0] as { request: { scope: { outputIds: string[] } } }).request.scope.outputIds, [
    "output-a",
    "output-b",
  ]);
  assert.equal(
    (requests[0] as { request: { expectedResourceUpdatedAt: string } }).request.expectedResourceUpdatedAt,
    "2026-08-14T00:00:01.000Z",
  );
  const filters = (requests[0] as {
    filters: { projectId: string; resourceId: string; resourceType: string };
  }).filters;
  assert.equal(filters.projectId, "project-one");
  assert.equal(filters.resourceId, "target-pipeline");
  assert.equal(filters.resourceType, "data-pipeline");
  assert.equal(
    (requests[0] as { request: { deployedBy: string } }).request.deployedBy,
    "installer",
  );
  assert.equal(
    (requests[0] as { ontologyAuthorization?: { principalId: string } }).ontologyAuthorization?.principalId,
    "installer",
  );
});

test("blocks Model Build Settings for registry-only AIP model outputs", () => {
  const product = pipelineProduct();
  product.devops!.buildSettings = { buildDatasets: false, buildModels: true };
  product.resourceManifest!.resources.push({
    kind: "model",
    resourceId: "aip-model",
    label: "AIP model",
    required: true,
    strategy: "model_resource_registry",
    dependencies: [],
  });
  assert.equal(
    preflightMarketplaceInstallationBuildSettings(product, {})[0]?.code,
    "model_output_not_buildable",
  );
});

function pipelineProduct(): MarketplaceProduct {
  return {
    productId: "build-product",
    storeId: "local",
    name: "Build product",
    summary: "Build product",
    description: "Build product",
    category: "Data",
    version: "1.0.0",
    releaseChannel: "release",
    devops: {
      folderTracking: "loose",
      buildSettings: { buildDatasets: true, buildModels: false },
    },
    icon: "data-lineage",
    tags: [],
    updatedAt: "2026-08-14T00:00:00.000Z",
    builder: "test",
    content: {
      ontologyObjects: [],
      ontologyLinks: [],
      actionTypes: [],
      workshopModules: [],
      toolboxes: [],
      scenarios: [],
      codeTemplates: [],
      dataSources: [],
      pipelinePackages: [{
        pipelineId: "pipeline-one",
        name: "Pipeline one",
        workspace: {
          version: 1,
          layout: {},
          localUploads: [],
          localTransforms: [],
          localJoins: [],
          localOutputs: [{
            id: "output-a",
            sourceNodeId: "node-a",
            targetName: "Output A",
            createdAt: "2026-08-14T00:00:00.000Z",
            preview: {
              kind: "tabular",
              fileName: "output-a.csv",
              sizeBytes: 0,
              columns: [],
              rows: [],
              rowCount: 0,
              datasetName: "Output A",
            },
          }, {
            id: "output-b",
            sourceNodeId: "node-b",
            targetName: "Output B",
            createdAt: "2026-08-14T00:00:00.000Z",
            preview: {
              kind: "tabular",
              fileName: "output-b.csv",
              sizeBytes: 0,
              columns: [],
              rows: [],
              rowCount: 0,
              datasetName: "Output B",
            },
          }],
        },
      }],
    },
    resourceManifest: {
      schemaVersion: 1,
      resources: [{
        kind: "data_pipeline",
        resourceId: "pipeline-one",
        label: "Pipeline one",
        required: true,
        strategy: "pipeline_project_resource_registry",
        dependencies: [],
        source: { version: "marketplace-pipeline-package/v1" },
      }],
    },
    inputs: [],
    changelog: [],
  };
}
