import type {
  MarketplaceCatalogSeed,
  MarketplaceProduct
} from "#shared/marketplace";
import type { OntologyRegistryResponse } from "#shared/ontology";

export function linkedBatchCatalog(): MarketplaceCatalogSeed {
  return {
    stores: [{
      storeId: "local",
      name: "Local",
      description: "Local",
      kind: "local",
      owner: "tester",
      tags: [],
      updatedAt: "2026-07-30T00:00:00.000Z"
    }],
    products: [ontologyProduct(), applicationProduct()]
  };
}

export function emptyTargetRegistry(): OntologyRegistryResponse {
  return {
    objectTypes: [],
    dataSources: [{
      id: "target-inspections",
      label: "Target inspections",
      kind: "dataset",
      status: "ready",
      description: "Target inspections",
      evidence: []
    }],
    sourceMappings: [{
      id: "target-mapping",
      label: "Target mapping",
      description: "Target mapping",
      sourceId: "target-source",
      artifactId: "target-artifact",
      entityId: "target-entity",
      dataSourceId: "target-inspections",
      fieldFingerprint: "target-v1",
      status: "ready",
      targetObjectTypeId: "Inspection",
      fields: [{
        sourceField: "target_inspection_id",
        sourceType: "string",
        targetPropertyId: "inspectionId",
        nullable: false
      }],
      evidence: []
    }]
  } as unknown as OntologyRegistryResponse;
}

function ontologyProduct(): MarketplaceProduct {
  return {
    ...baseProduct("inspection-ontology", "Inspection Ontology"),
    content: {
      ontologyObjects: [{
        definition: {
          id: "Inspection",
          label: "Inspection",
          description: "Inspection",
          category: "Quality",
          primaryKey: "inspectionId",
          displayField: "inspectionId",
          dataSources: ["source-inspections"],
          properties: [{
            id: "inspectionId",
            label: "Inspection ID",
            type: "string",
            sourceField: "inspection_id"
          }],
          tools: []
        },
        datasourceMode: "batch"
      }],
      actionTypes: [],
      toolboxes: [],
      scenarios: [],
      codeTemplates: [],
      dataSources: []
    },
    inputs: [{
      id: "data-source:source-inspections",
      label: "Inspection datasource",
      type: "data_source",
      required: true,
      dataSourceDependency: {
        sourceDataSourceId: "source-inspections",
        objectMappings: [{
          objectTypeId: "Inspection",
          sourceMappingId: "source-mapping",
          columns: [{
            propertyId: "inspectionId",
            propertyType: "string",
            sourceField: "inspection_id",
            sourceType: "string",
            nullable: false
          }]
        }]
      }
    }]
  };
}

function applicationProduct(): MarketplaceProduct {
  return {
    ...baseProduct("inspection-application", "Inspection Application"),
    content: {
      ontologyObjects: [],
      actionTypes: [{
        definition: {
          id: "review_inspection",
          version: "1.0.0",
          title: "Review inspection",
          description: "Review inspection",
          operation: "review_inspection",
          objectTypes: ["Inspection"],
          ontology: {
            primaryObjectType: "Inspection",
            affectedObjectTypes: ["Inspection"],
            effectObjectTypes: []
          },
          riskLevel: "low",
          executionMode: "proposal_only",
          approvalRequired: false,
          realWriteEnvironmentFlag: "PLATFORM_ENABLE_REAL_WRITES",
          parameters: [],
          validationRules: [],
          effects: [],
          requiredToolboxes: [],
          guardrails: []
        },
        dependencies: {
          ontologyObjectTypeIds: ["Inspection"],
          interfaceIds: [],
          structTypeIds: [],
          functionIds: [],
          scheduleRids: [],
          workshopModuleIds: []
        }
      }],
      toolboxes: [],
      scenarios: [],
      codeTemplates: [],
      dataSources: []
    },
    inputs: [{
      id: "ontology-object:Inspection",
      label: "Inspection object",
      type: "ontology_object",
      required: true,
      ontologyObjectDependency: {
        sourceObjectTypeId: "Inspection",
        requiredProperties: [{ id: "inspectionId", type: "string" }]
      }
    }]
  };
}

function baseProduct(productId: string, name: string): MarketplaceProduct {
  return {
    productId,
    storeId: "local",
    name,
    summary: name,
    description: name,
    category: "Test",
    version: "1.0.0",
    releaseChannel: "stable",
    icon: "cube",
    tags: [],
    updatedAt: "2026-07-30T00:00:00.000Z",
    builder: "Foundry DevOps",
    content: {
      ontologyObjects: [],
      actionTypes: [],
      toolboxes: [],
      scenarios: [],
      codeTemplates: [],
      dataSources: []
    },
    inputs: [],
    changelog: []
  };
}
