import type { MarketplaceCatalogSeed } from "#shared/marketplace";
import {
  PLATFORM_MARKETPLACE_CATALOG,
  PLATFORM_MARKETPLACE_UPDATED_AT
} from "../core/platform_core_runtime_seed.js";

export const PLATFORM_VERTICAL_MARKETPLACE_PRODUCTS: NonNullable<MarketplaceCatalogSeed["products"]> = [
    {
      productId: "aip-now-hk-school-operations",
      storeId: "foundry-platform-store",
      capabilityIds: ["aip-now-school-operations"],
      name: "Hong Kong School Operations",
      summary: "Install a governed school-operations reference model for family, case, policy, and staff-review workflows.",
      description: "A portable AIP Now starting point for school operations. It installs a governed reference ontology and preserves connector, privacy, safeguarding, and human-review decisions as target-project configuration work.",
      category: "Education & Schools",
      version: "0.1.0",
      releaseChannel: "preview",
      installationMode: "production",
      icon: "learning",
      tags: ["AIP Now", "Education", "School operations", "Governance"],
      updatedAt: PLATFORM_MARKETPLACE_UPDATED_AT,
      builder: "CedgeCo. Foundry",
      content: {
        ontologyObjects: [{
          definition: {
            id: "AipNowSchoolOperationsCase",
            label: "School Operations Case",
            description: "Portable case spine for family, application, policy-evidence, and staff-review workflows.",
            category: "School operations",
            primaryKey: "id",
            displayField: "name",
            dataSources: ["aip-now-school-source"],
            properties: [
              { id: "id", label: "Case ID", type: "string", required: true },
              { id: "name", label: "Case", type: "string" },
              { id: "status", label: "Review status", type: "string" },
              { id: "evidenceStatus", label: "Evidence status", type: "string" }
            ],
            tools: ["platform.core"],
            sourceBlueprint: { kind: "batch" }
          },
          datasourceMode: "batch"
        }],
        actionTypes: [],
        toolboxes: ["platform.core"],
        scenarios: ["aip-now-school-operations"],
        codeTemplates: [],
        dataSources: []
      },
      inputs: [
        {
          id: "targetProject",
          label: "Target project",
          type: "project",
          required: true,
          defaultValue: "Hong Kong School Operations"
        },
        {
          id: "data-source:aip-now-school-source",
          label: "School operations datasource",
          type: "data_source",
          required: true,
          description: "Map the reference case model to a ready governed datasource in the target project.",
          dataSourceDependency: {
            sourceDataSourceId: "aip-now-school-source",
            objectMappings: []
          }
        }
      ],
      changelog: ["Initial AIP Now school-operations reference package."]
    },
    {
      productId: "sg-maritime-readiness-official",
      storeId: "foundry-platform-store",
      capabilityIds: ["aip-now-maritime-readiness"],
      name: "Singapore Maritime Operations",
      summary: "Install a governed maritime-readiness reference model for vessels, port calls, evidence, and operational review.",
      description: "A portable AIP Now starting point for Singapore maritime operations. It installs a readiness reference ontology while leaving live port, weather, geospatial, and action bindings for explicit target-project review.",
      category: "Maritime & Logistics",
      version: "1.0.0",
      releaseChannel: "stable",
      installationMode: "production",
      icon: "globe-network",
      tags: ["AIP Now", "Singapore", "Maritime", "Port-call readiness"],
      updatedAt: PLATFORM_MARKETPLACE_UPDATED_AT,
      builder: "CedgeCo. Foundry",
      content: {
        ontologyObjects: [{
          definition: {
            id: "AipNowPortCallReadiness",
            label: "Port Call Readiness",
            description: "Portable readiness spine for vessel, port-call, reporting-point, and operational-evidence workflows.",
            category: "Maritime operations",
            primaryKey: "id",
            displayField: "name",
            dataSources: ["aip-now-maritime-source"],
            properties: [
              { id: "id", label: "Readiness ID", type: "string", required: true },
              { id: "name", label: "Port call", type: "string" },
              { id: "status", label: "Readiness status", type: "string" },
              { id: "evidenceStatus", label: "Evidence status", type: "string" }
            ],
            tools: ["platform.core"],
            sourceBlueprint: { kind: "batch" }
          },
          datasourceMode: "batch"
        }],
        actionTypes: [],
        toolboxes: ["platform.core"],
        scenarios: ["aip-now-maritime-readiness"],
        codeTemplates: [],
        dataSources: []
      },
      inputs: [
        {
          id: "targetProject",
          label: "Target project",
          type: "project",
          required: true,
          defaultValue: "Singapore Maritime Operations"
        },
        {
          id: "data-source:aip-now-maritime-source",
          label: "Maritime operations datasource",
          type: "data_source",
          required: true,
          description: "Map the readiness model to a ready governed datasource in the target project.",
          dataSourceDependency: {
            sourceDataSourceId: "aip-now-maritime-source",
            objectMappings: []
          }
        }
      ],
      changelog: ["Registered the Singapore maritime readiness reference package in the AIP Now catalog."]
    }
];

export const FOUNDRY_PLATFORM_MARKETPLACE_CATALOG: MarketplaceCatalogSeed = {
  ...PLATFORM_MARKETPLACE_CATALOG,
  products: [
    ...(PLATFORM_MARKETPLACE_CATALOG.products ?? []),
    ...PLATFORM_VERTICAL_MARKETPLACE_PRODUCTS
  ]
};
