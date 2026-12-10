import type { MarketplaceProduct, MarketplaceProductResource } from "#shared/marketplace";
import { normalizeWorkshopDraftPayload } from "#shared/workshop";
import { marketplaceProductResourceManifest } from "../../marketplace/packages/marketplace_resource_manifest.js";

const UPDATED_AT = "2026-10-07T00:00:00.000Z";
const COLUMNS = ["id", "name", "status", "evidenceStatus"].map((key) => ({ key, label: key, type: "string" }));

function operationsProduct(options: {
  productId: string; name: string; version: string; objectTypeId: string; objectLabel: string;
  category: string; icon: string; capabilityId: string; releaseChannel: "preview" | "stable";
}): MarketplaceProduct {
  const inputId = "operations-cases";
  const moduleId = `${options.productId}-workbench`;
  const pipelineId = `${options.productId}-prepare-cases`;
  const agentId = `${options.productId}-review-assistant`;
  const payload = normalizeWorkshopDraftPayload({
    schemaVersion: 1,
    id: moduleId,
    name: `${options.name} Workbench`,
    description: "Review operational cases and their evidence before making a human decision.",
    variables: [
      { id: "cases", name: "Operations cases", type: { kind: "object_set", objectTypeIds: [options.objectTypeId] },
        definition: { kind: "ontology_object_set", objectTypeIds: [options.objectTypeId] } },
      { id: "selected-case", name: "Selected case", type: { kind: "object_set", objectTypeIds: [options.objectTypeId] },
        definition: { kind: "widget_output", widgetId: "cases-table", outputId: "active_object", defaultValue: [] } },
    ],
    widgets: [{ id: "cases-table", kind: "objectTable", name: "Operations cases",
      inputs: { objects: { variableId: "cases" } }, outputs: { active_object: { variableId: "selected-case" } }, configuration: {} }],
    layout: { pages: [{ id: "operations", title: "Operations", externalId: "operations",
      root: { id: "operations-root", kind: "container", direction: "columns",
        children: [{ id: "cases-slot", kind: "widget", widgetId: "cases-table" }] } }], overlays: [] },
    events: [],
    settings: { defaultPageId: "operations", routing: { enabled: true, preservePage: true },
      stateSaving: { enabled: false, preservePage: true }, theme: "system" },
  });
  const agent: MarketplaceProductResource = {
    kind: "agent", resourceId: agentId, label: `${options.name} Review Assistant`, required: true,
    strategy: "agent_draft_registry", dependencies: [`ontology_object_type:${options.objectTypeId}`],
    agent: { id: agentId, displayName: `${options.name} Review Assistant`, agentType: "standard",
      model: "runtime-default", temperature: 0.1,
      description: "Read-only evidence review; select a configured target-project model before publication.",
      instructions: `You report case records for human review. Use agent.query_objects with objectTypeId ${options.objectTypeId}, searchText equal to caseId, and limit 5. Once the case is returned, answer from that record without searching other platform surfaces. Cite its case ID and report its actual status and evidenceStatus. The evidenceStatus flag is record metadata and does not establish documentary completeness, policy compliance, or approval. Always include: Only record metadata was retrieved; documentary evidence and policy checks were not supplied. Human review is required. Do not recommend approval, state that investigation or approval is unnecessary, change records, or make eligibility decisions. If the case is missing, say it was not found.`,
      outputContract: { mode: "structured", answerField: "status", maxRepairAttempts: 1, failureMode: "failed",
        displayFields: ["caseId", "evidenceStatus", "evidenceBasis", "reviewRequirement"],
        fields: [
          { name: "caseId", type: "string", required: true, description: "The retrieved case ID, or not_found." },
          { name: "status", type: "string", required: true, description: "The actual record status, or unknown." },
          { name: "evidenceStatus", type: "string", required: true, description: "The actual evidence status flag, or unknown." },
          { name: "evidenceBasis", type: "string", required: true,
            enum: ["Only record metadata was retrieved; documentary evidence and policy checks were not supplied."] },
          { name: "reviewRequirement", type: "string", required: true, enum: ["Human review is required."] },
        ] },
      variables: [{ variableId: "case-id", kind: "string", name: "caseId", description: "Case to review.",
        defaultValue: "", llmVisible: true, accessMode: "READ_ONLY" }],
      tools: [
        { toolName: "agent.query_objects", mode: "native", description: "Read operational case records in the governed target project." },
      ],
    },
  };
  const product: MarketplaceProduct = {
    productId: options.productId, name: options.name, version: options.version,
    category: options.category, icon: options.icon, releaseChannel: options.releaseChannel,
    storeId: "foundry-platform-store", capabilityIds: [options.capabilityId],
    summary: "Install an operations case model, data preparation pipeline, case workbench, and governed review assistant.",
    description: "Bind a target-project case dataset with id, name, status and evidenceStatus columns. Review and publish the installed ontology, Workshop application, pipeline and read-only Agent. Live connectors and model configuration remain explicit target-project choices.",
    installationMode: "production", tags: ["AIP Now", options.category, "Operations", "Human review"],
    updatedAt: UPDATED_AT, builder: "CedgeCo. Foundry",
    content: {
      ontologyObjects: [{ datasetInputId: inputId, datasourceMode: "batch", definition: {
        id: options.objectTypeId, label: options.objectLabel, description: "Governed operations cases backed by the selected target-project dataset.",
        category: options.category, primaryKey: "id", displayField: "name", dataSources: [], tools: [],
        properties: COLUMNS.map(({ key }) => ({ id: key, label: key, type: "string", sourceField: key, ...(key==="id" ? { required: true } : {}) })),
        sourceBlueprint: { kind: "batch" },
      } }],
      actionTypes: [], toolboxes: [], scenarios: [], codeTemplates: [], dataSources: [],
      workshopModules: [moduleId], workshopModulePackages: [{ moduleId, appId: moduleId,
        title: `${options.name} Workbench`, purpose: "Review operational cases and evidence.", version: 1, payload }],
      pipelinePackages: [{ pipelineId, name: `${options.name} Case Preparation`,
        description: "Build a governed cases dataset from the selected target-project input.",
        datasetInputs: [{ inputId, nodeId: `marketplace-dataset-input:${inputId}`, label: "Operations cases", columns: COLUMNS }],
        workspace: { version: 1, layout: { pipelineStarted: true, localDeploymentStatus: "idle" },
          localUploads: [], localTransforms: [], localJoins: [],
          localOutputs: [{ id: "prepared-cases", sourceNodeId: `marketplace-dataset-input:${inputId}`,
            targetName: `${options.name} Prepared Cases`, createdAt: UPDATED_AT,
            preview: { kind: "tabular", fileName: "prepared-cases.csv", mimeType: "text/csv", sizeBytes: 0,
              columns: COLUMNS, rows: [], rowCount: 0, datasetName: `${options.name} Prepared Cases` } }],
        },
      }],
    },
    resourceManifest: { schemaVersion: 1, resources: [agent] },
    inputs: [{ id: inputId, label: "Operations cases dataset", type: "project_dataset", required: true,
      description: "Select an active CSV/TSV dataset in the target project with string columns id, name, status and evidenceStatus.",
      downstreamResourceKeys: [`ontology_object_type:${options.objectTypeId}`, `data_pipeline:${pipelineId}`, `workshop_module:${moduleId}`] }],
    devops: { folderTracking: "loose", buildSettings: { buildDatasets: true, buildModels: false } },
    changelog: ["Replace fixed source identities with governed target-project dataset bindings; package the case workbench, preparation pipeline and read-only review Agent."],
  };
  return { ...product, resourceManifest: marketplaceProductResourceManifest(product) };
}

export const PLATFORM_AIP_NOW_MARKETPLACE_PRODUCTS = [
  operationsProduct({ productId: "aip-now-hk-school-operations", name: "Hong Kong School Operations", version: "0.2.0",
    objectTypeId: "AipNowSchoolOperationsCase", objectLabel: "School Operations Case", category: "Education & Schools",
    icon: "learning", capabilityId: "aip-now-school-operations", releaseChannel: "preview" }),
  operationsProduct({ productId: "sg-maritime-readiness-official", name: "Singapore Maritime Operations", version: "1.1.0",
    objectTypeId: "AipNowPortCallReadiness", objectLabel: "Port Call Readiness", category: "Maritime & Logistics",
    icon: "globe-network", capabilityId: "aip-now-maritime-readiness", releaseChannel: "stable" }),
];
