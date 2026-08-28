import { describe, expect, it } from "vitest";
import type { MarketplaceProduct } from "../../../../shared/types";
import type { WorkflowLineageNode } from "#shared/workflow-lineage";
import {
  auditMarketplaceProduct,
  localMarketplaceStores,
  marketplaceProductNodeIds,
  marketplaceProductsForStore
} from "./WorkflowLineageMarketplaceModel";

describe("WorkflowLineageMarketplaceModel", () => {
  it("limits the Marketplace picker to local stores and sorts products", () => {
    const stores = localMarketplaceStores([
      { storeId: "remote", name: "Remote", kind: "remote" } as never,
      { storeId: "z", name: "Zulu", kind: "local" } as never,
      { storeId: "a", name: "Alpha", kind: "local" } as never
    ]);
    expect(stores.map((store) => store.storeId)).toEqual(["a", "z"]);
    expect(marketplaceProductsForStore([
      { productId: "z", storeId: "a", name: "Zulu" } as never,
      { productId: "a", storeId: "a", name: "Alpha" } as never,
      { productId: "x", storeId: "z", name: "Other" } as never
    ], "a").map((product) => product.productId)).toEqual(["a", "z"]);
  });

  it("maps package resources to graph nodes without fabricating unavailable nodes", () => {
    const product = marketplaceProduct({
      content: {
        ontologyObjects: [{ definition: { id: "Vessel" } } as never],
        actionTypes: [{ definition: { id: "UpdateVessel" } } as never],
        functions: [{ definition: { id: "calculateRisk" } } as never],
        workshopModules: ["readiness-app"],
        toolboxes: [],
        scenarios: [],
        codeTemplates: [],
        dataSources: []
      },
      inputs: [{ id: "vessel-input", label: "Vessel", type: "ontology_object", required: true, ontologyObjectDependency: {
        sourceObjectTypeId: "Vessel",
        requiredProperties: []
      } }]
    });
    const nodes = [
      node("ontology-Vessel", "ontology"),
      node("action-UpdateVessel", "action"),
      node("aip-calculateRisk", "aip"),
      { ...node("workshop-readiness-app", "workshop"), payload: { applicationId: "readiness-app" } }
    ];
    expect(marketplaceProductNodeIds(product, nodes)).toEqual([
      "ontology-Vessel",
      "action-UpdateVessel",
      "aip-calculateRisk",
      "workshop-readiness-app"
    ]);
    expect(auditMarketplaceProduct(product, nodes)).toMatchObject({
      missingResourceIds: [],
      missingInputIds: []
    });
  });

  it("reports missing package resources and required inputs", () => {
    const product = marketplaceProduct({
      content: {
        ontologyObjects: [{ definition: { id: "Vessel" } } as never],
        actionTypes: [],
        toolboxes: [],
        scenarios: [],
        codeTemplates: [],
        dataSources: ["port-data"]
      },
      inputs: [{ id: "port-data-input", label: "Port data", type: "data_source", required: true, dataSourceDependency: {
        sourceDataSourceId: "port-data",
        objectMappings: []
      } }]
    });
    const audit = auditMarketplaceProduct(product, [node("ontology-Vessel", "ontology")]);
    expect(audit.missingResourceIds).toEqual(["port-data"]);
    expect(audit.missingInputIds).toEqual(["port-data-input"]);
  });

  it("keeps legacy string resource references readable and reports unconfigured scalar inputs", () => {
    const product = marketplaceProduct({
      content: {
        ontologyObjects: ["Vessel"] as never,
        actionTypes: [],
        toolboxes: [],
        scenarios: [],
        codeTemplates: [],
        dataSources: []
      },
      inputs: [{ id: "url-input", label: "Endpoint", type: "url", required: true }]
    });
    const audit = auditMarketplaceProduct(product, [node("ontology-Vessel", "ontology")]);
    expect(audit.nodeIds).toEqual(["ontology-Vessel"]);
    expect(audit.missingResourceIds).toEqual([]);
    expect(audit.missingInputIds).toEqual(["url-input"]);
  });
});

function marketplaceProduct(overrides: Partial<MarketplaceProduct> = {}): MarketplaceProduct {
  return {
    productId: "product",
    storeId: "store",
    name: "Product",
    summary: "Summary",
    description: "Description",
    category: "Applications",
    version: "1.0.0",
    releaseChannel: "stable",
    icon: "applications",
    tags: [],
    updatedAt: "2026-08-01T00:00:00.000Z",
    builder: "builder",
    content: {
      ontologyObjects: [],
      actionTypes: [],
      toolboxes: [],
      scenarios: [],
      codeTemplates: [],
      dataSources: []
    },
    inputs: [],
    changelog: [],
    ...overrides
  };
}

function node(id: string, kind: WorkflowLineageNode["kind"]): WorkflowLineageNode {
  return {
    id,
    kind,
    label: id,
    subtitle: "",
    status: "ready",
    x: 0,
    y: 0,
    icon: "cube",
    branchState: "live",
    provenance: {
      sourceContract: "test",
      confidence: "declared",
      diagnostics: []
    }
  };
}
