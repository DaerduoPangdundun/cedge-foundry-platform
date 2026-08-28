import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { parseOntologyBlueprintImport } from "../../../apps/foundry-web/src/features/ontology/import-blueprint/OntologyBlueprintImportModel.ts";
import { marketplacePipelinePackageIssues } from "../../../apps/api/src/marketplace/packages/marketplace_pipeline_package.ts";
import { marketplaceActionTypePackageIssues } from "../../../apps/api/src/marketplace/packages/marketplace_action_type_package.ts";
import {
  marketplaceFunctionArtifactIssues,
  marketplaceFunctionPackageIssues,
} from "../../../apps/api/src/marketplace/packages/marketplace_function_package.ts";
import { previewMarketplaceProduct } from "../../../apps/api/src/marketplace/products/marketplace_product_authoring.ts";
import { pipelineObjectTypeContract } from "../../../apps/api/src/pipeline/outputs/object_type_output.ts";
import { pipelineLinkTypeContract } from "../../../apps/api/src/pipeline/outputs/link_type_output.ts";
import {
  buildMainlandChinaShrimpMarketplaceRequest,
  buildMainlandChinaShrimpPipelinePackage,
} from "./mainland_china_shrimp_marketplace_package.ts";

const base = resolve(process.cwd(), "docs/demos/mainland-china-shrimp");
const project = json("project-manifest.json");
const blueprint = json("ontology-blueprints/mainland-china-shrimp-core-ontology-blueprint.json");
const seeds = json("demo-data/synthetic-demo-pack.json");
const marketplace = json("marketplace/marketplace-authoring-request.json");
const mobile = json("mobile-workspace-contract.json");

assert.equal(project.projectId, "project-mainland-china-shrimp-project-051e4843");
assert.equal(project.dataClassification, "synthetic_demo");
assert.equal(project.lifecycle.productionWriteback, false);
assert.equal(project.authoringBundle.fileCount, 6);
assert.match(project.authoringFolder.resourceId, /-folder-/u);
assert.equal(project.access.owner, "user_admin");
assert(project.access.ontologyCapabilities.includes("publish_change"));
assert.equal(blueprint.projectId, project.projectId);
assert.equal(blueprint.policy.publishMode, "draft_then_approval");
assert.equal(blueprint.policy.productionWriteback, false);
assert.equal(blueprint.policy.syntheticRecordsMustBeMarked, true);

const preview = parseOntologyBlueprintImport(JSON.stringify(blueprint), {
  projectId: project.projectId
});
assert.equal(preview.summary.objects, 10);
assert.equal(preview.summary.links, 11);
assert.equal(preview.summary.preparedSources, 10);

const objectIds = new Set<string>(blueprint.objects.map((object: { apiName: string }) => object.apiName));
const sourceOutputs = new Set<string>();
for (const object of blueprint.objects) {
  assert.equal(object.source.dataClass, "synthetic", `${object.apiName} source class`);
  assert.equal(object.source.deploymentStatus, "prepared_not_deployed", `${object.apiName} must not claim deployment`);
  assert(object.properties.some((property: { id: string; required?: boolean }) =>
    property.id === "dataClassification" && property.required === true
  ), `${object.apiName} must require dataClassification`);
  assert(!sourceOutputs.has(object.source.outputName), `duplicate source output ${object.source.outputName}`);
  sourceOutputs.add(object.source.outputName);
}

assert.equal(seeds.classification, "synthetic_demo");
assert.deepEqual(new Set(Object.keys(seeds.datasets)), objectIds);
let recordCount = 0;
for (const [objectType, rows] of Object.entries(seeds.datasets) as Array<[string, Array<Record<string, unknown>>]>) {
  assert(rows.length > 0, `${objectType} must include at least one synthetic record`);
  recordCount += rows.length;
  for (const row of rows) {
    assert.equal(row.dataClassification, "synthetic_demo", `${objectType} record must be synthetic_demo`);
  }
  const blueprintObject = blueprint.objects.find((candidate: { apiName: string }) => candidate.apiName === objectType);
  assert.equal(blueprintObject.source.recordCount, rows.length, `${objectType} source count must match seed pack`);
}

assert.equal(marketplace.productId, project.templateProductId);
assert.equal(marketplace.storeId, "mainland-china-shrimp-store");
assert.equal(marketplace.version, project.templateVersion);
assert.equal(marketplace.installationMode, "bootstrap");
assert.equal(marketplace.sourceFolderTracking.folderId, project.authoringFolder.resourceId);
assert.deepEqual(marketplace.ontologyObjectTypeIds, []);
assert.equal(marketplace.dataSources, undefined, "portable product must not package target data source bindings");
assert.equal(marketplace.productSettings.buildDatasets, true);

const pipelinePackage = buildMainlandChinaShrimpPipelinePackage(blueprint, seeds);
assert.deepEqual(marketplacePipelinePackageIssues(pipelinePackage), []);
assert.equal(pipelinePackage.workspace.localUploads.length, 10);
assert.equal(pipelinePackage.workspace.localOutputs.length, 10);
assert.equal(pipelinePackage.workspace.ontologyLinkOutputs?.length, 11);
assert.equal(
  pipelinePackage.workspace.localOutputs.reduce((sum, output) => sum + output.preview.rowCount, 0),
  recordCount,
);
assert.deepEqual(
  new Set(pipelinePackage.workspace.localOutputs.map((output) => output.ontologyOutput?.objectTypeId)),
  objectIds,
);
const deployableMarketplace = buildMainlandChinaShrimpMarketplaceRequest(marketplace, blueprint, seeds);
assert.equal(deployableMarketplace.productSettings?.buildDatasets, true);
assert.equal(deployableMarketplace.sourceFolderTracking.mode, "manual");
assert.equal(deployableMarketplace.productSettings?.preserveFolderStructure, false);
assert.deepEqual(deployableMarketplace.ontologyObjectTypeIds, []);
assert.deepEqual(deployableMarketplace.pipelinePackages, [pipelinePackage]);
assert.deepEqual(
  deployableMarketplace.actionTypePackages?.map((packaged) => packaged.definition.id),
  [
    "mcsp.record-feeding",
    "mcsp.record-water-quality",
    "mcsp.record-health-event",
    "mcsp.create-equipment-work-order",
  ],
);
assert.deepEqual(
  deployableMarketplace.functionPackages?.map((packaged) => packaged.definition.id),
  [
    "ri.cedgeco.main.logic-function.mcsp.record-feeding.plan",
    "ri.cedgeco.main.logic-function.mcsp.record-water-quality.plan",
    "ri.cedgeco.main.logic-function.mcsp.record-health-event.plan",
    "ri.cedgeco.main.logic-function.mcsp.create-equipment-work-order.plan",
  ],
);
for (const packaged of deployableMarketplace.functionPackages ?? []) {
  assert.deepEqual(marketplaceFunctionPackageIssues(packaged), []);
  assert.deepEqual(marketplaceFunctionArtifactIssues(packaged), []);
}
const authoringPreview = previewMarketplaceProduct({
  ...deployableMarketplace,
  productSettings: {
    ...deployableMarketplace.productSettings!,
    preserveFolderStructure: false,
  },
}, [], undefined, undefined);
assert.equal(authoringPreview.validation.ok, true, authoringPreview.validation.issues.join(" "));
assert.equal(authoringPreview.product.devops?.buildSettings?.buildDatasets, true);
for (const packaged of deployableMarketplace.actionTypePackages ?? []) {
  assert.deepEqual(
    marketplaceActionTypePackageIssues(
      packaged,
      authoringPreview.product.content,
      authoringPreview.product.inputs,
    ),
    [],
  );
}
assert.deepEqual(
  authoringPreview.product.resourceManifest?.resources.map((resource) => resource.kind),
  [
    "action_type",
    "action_type",
    "action_type",
    "action_type",
    "data_pipeline",
    "function",
    "function",
    "function",
    "function",
  ],
);

const targetPipelineBinding = {
  projectId: "target-project",
  resourceId: "target-pipeline",
  resourceType: "data-pipeline",
};
const deploymentArtifacts = pipelinePackage.workspace.localOutputs.map((output) => ({
  targetId: output.id,
  nodeKind: "localOutput" as const,
  datasetName: output.targetName,
  datasetResourceId: `dataset-${output.id}`,
  materializedAt: seeds.generatedAt,
  rowCount: output.preview.rowCount,
  columns: output.preview.columns,
  rows: output.preview.rows,
  ontologyOutput: output.ontologyOutput,
  provenance: {
    provider: "pipeline_workspace_local_output",
    sourceIds: [],
    syncIds: [],
    security: { markings: [] },
    diagnostics: [],
  },
}));
assert.equal(
  deploymentArtifacts.map((artifact) => pipelineObjectTypeContract(targetPipelineBinding, artifact)).length,
  10,
);
assert.equal(
  (pipelinePackage.workspace.ontologyLinkOutputs ?? []).map((definition) =>
    pipelineLinkTypeContract(
      targetPipelineBinding,
      definition,
      pipelinePackage.workspace.localOutputs,
      deploymentArtifacts,
    )
  ).length,
  11,
);

assert.equal(mobile.marketplaceProduct.productId, marketplace.productId);
assert.equal(mobile.marketplaceProduct.version, marketplace.version);
assert.equal(mobile.projectSelector.mode, "installation_result");
assert.equal(mobile.projectSelector.fallbackProjectId, undefined);
assert.equal(mobile.provisioning.endpoint, "/api/v1/mobile/workspace-provisioning");
assert.deepEqual(mobile.provisioning.requestBody, {});
assert.equal(mobile.provisioning.entitlementSource, "server_app_id_policy");
assert.equal(mobile.dataAccess.readEndpoint, "/api/v1/objects/query");
assert.equal(mobile.dataAccess.scope, "installation_project");
assert.equal(mobile.dataAccess.authenticatedFallback, "fail_closed_without_local_demo_mix");
assert.equal(mobile.dataAccess.sourceDeployment, "marketplace_pipeline_build_required");
assert.equal(mobile.dataAccess.writeEndpoint, "/api/v1/actions/proposals");
assert.equal(mobile.dataAccess.writeMode, "governed_action_proposal");
assert.deepEqual(
  mobile.dataAccess.actionTypeIds,
  deployableMarketplace.actionTypePackages?.map((packaged) => packaged.definition.id),
);
assert.equal(mobile.dataAccess.proposalLifecycle.initialStatus, "pending_approval");
assert.equal(mobile.dataAccess.proposalLifecycle.approvalRequired, true);
assert.equal(mobile.security.projectScope, "installation_project");
assert.equal(mobile.security.writeBoundary, "governed_action_proposal");
for (const module of mobile.homeModules) {
  assert(objectIds.has(module.objectType), `mobile module ${module.id} has unknown object type`);
  if (module.offlineWrite !== undefined) {
    assert.equal(module.offlineWrite, "not_enabled", `mobile module ${module.id} must not claim an unpublished write Action`);
  }
}

console.log(JSON.stringify({
  ok: true,
  kind: "mainland_china_shrimp_demo_contract",
  projectId: project.projectId,
  ontology: { objectTypes: preview.summary.objects, linkTypes: preview.summary.links, preparedSources: preview.summary.preparedSources },
  syntheticDemoRecords: recordCount,
  marketplace: {
    productId: marketplace.productId,
    version: marketplace.version,
    installationMode: marketplace.installationMode,
    pipelineOutputs: pipelinePackage.workspace.localOutputs.length,
    actionTypes: deployableMarketplace.actionTypePackages?.length ?? 0,
    functions: deployableMarketplace.functionPackages?.length ?? 0,
    buildDatasets: deployableMarketplace.productSettings?.buildDatasets,
  },
  mobileModules: mobile.homeModules.length,
  productionWriteback: false
}, null, 2));

function json(relativePath: string): any {
  return JSON.parse(readFileSync(resolve(base, relativePath), "utf8"));
}
