// @vitest-environment happy-dom

import { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it } from "vitest";
import type {
  MarketplaceCatalogResponse,
  MarketplaceInstallation,
  MarketplaceInstallationResponse,
  MarketplaceProduct,
  MarketplaceUninstallPreviewResponse
} from "../../shared/types";
import {
  marketplaceInstallationCountFromStorage,
  marketplaceInstallationsWithResponse,
  marketplaceUninstallRequiresOntologyEdit,
  MarketplaceWorkshopApplicationSelector
} from "./Marketplace";
import { marketplaceInstallRequest } from "./MarketplaceModel";

describe("Marketplace storage-backed install state", () => {
  it("requires ontology edit only when uninstalling ontology definitions", () => {
    const preview = (kind: MarketplaceUninstallPreviewResponse["resources"][number]["kind"]): MarketplaceUninstallPreviewResponse => ({
      installationId: "installation-one",
      productId: "product-one",
      productName: "Product One",
      version: "1.0.0",
      projectId: "project-one",
      resources: [{ kind, resourceId: "resource-one", resourceName: "Resource One", status: "pending" }],
      confirmationPhrase: "delete installation",
      irreversible: true
    });

    expect(marketplaceUninstallRequiresOntologyEdit(preview("ontology_object_type"))).toBe(true);
    expect(marketplaceUninstallRequiresOntologyEdit(preview("action_type"))).toBe(true);
    expect(marketplaceUninstallRequiresOntologyEdit(preview("workshop_module"))).toBe(false);
  });

  it("merges install responses into the current installation list", () => {
    const existing = installation("install-one", "quality-pack", "installing");
    const other = installation("install-two", "connector-pack", "installed");
    const response = {
      installation: installation("install-one", "quality-pack", "installed"),
      activeView: {} as MarketplaceInstallationResponse["activeView"],
      publishReceipt: {} as MarketplaceInstallationResponse["publishReceipt"],
      writeProjection: {} as MarketplaceInstallationResponse["writeProjection"]
    } satisfies MarketplaceInstallationResponse;

    expect(marketplaceInstallationsWithResponse([existing, other], response)).toEqual([
      response.installation,
      other
    ]);
  });

  it("prefers StorageKernel active-view row counts for installation totals", () => {
    expect(marketplaceInstallationCountFromStorage(
      storageWithRowCount(3),
      storageWithRowCount(2),
      1
    )).toBe(3);
    expect(marketplaceInstallationCountFromStorage(
      null,
      storageWithRowCount(2),
      1
    )).toBe(2);
    expect(marketplaceInstallationCountFromStorage(null, null, 1)).toBe(1);
  });

  it("selects one Workshop application without nesting checkbox labels", () => {
    const container = document.createElement("div");
    const root = createRoot(container);
    const toggles: Array<{ appId: string; checked: boolean }> = [];
    act(() => {
      root.render(
        <MarketplaceWorkshopApplicationSelector
          applications={[
            {
              appId: "app-readiness",
              draftId: "draft-readiness",
              title: "Infrastructure Readiness",
              version: 15,
              actionTypeIds: ["action-readiness"]
            },
            {
              appId: "app-statistics",
              draftId: "draft-statistics",
              title: "Official Statistics",
              version: 1,
              actionTypeIds: []
            }
          ]}
          selectedApplicationIds={["app-readiness"]}
          onToggle={(appId, checked) => toggles.push({ appId, checked })}
        />
      );
    });

    expect(container.querySelector("fieldset > legend")?.textContent)
      .toBe("Published Workshop applications");
    expect(container.querySelectorAll("label label")).toHaveLength(0);
    const inputs = [...container.querySelectorAll<HTMLInputElement>("input[type='checkbox']")];
    expect(inputs.map((input) => input.checked)).toEqual([true, false]);
    act(() => inputs[1]!.click());
    expect(toggles).toEqual([{ appId: "app-statistics", checked: true }]);

    act(() => root.unmount());
  });

  it("builds explicit typed datasource bindings before preflight", () => {
    const request = marketplaceInstallRequest(
      marketplaceProduct(),
      "project-target",
      "Target project",
      {
        targetProject: "Target project",
        "data-source:source-inspections": "target-inspections"
      }
    );

    expect(request.dataSourceBindings).toEqual({
      "data-source:source-inspections": {
        dataSourceId: "target-inspections"
      }
    });
    expect(request.projectId).toBe("project-target");
  });
});

function marketplaceProduct(): MarketplaceProduct {
  return {
    productId: "inspection-product",
    storeId: "local",
    name: "Inspection product",
    summary: "Inspection",
    description: "Inspection",
    category: "Ontology",
    version: "1.0.0",
    releaseChannel: "stable",
    icon: "cube",
    tags: [],
    updatedAt: "2026-07-28T00:00:00.000Z",
    builder: "test",
    content: {
      ontologyObjects: [],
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
        objectMappings: []
      }
    }],
    changelog: []
  };
}

function installation(
  installationId: string,
  productId: string,
  status: MarketplaceInstallation["status"]
): MarketplaceInstallation {
  return {
    installationId,
    productId,
    productName: productId,
    version: "1.0.0",
    projectId: "project-one",
    projectName: "Project One",
    status,
    installedAt: "2026-06-05T00:00:00.000Z",
    installedBy: "tester",
    inputValues: {},
    generatedDraftIds: []
  };
}

function storageWithRowCount(
  rowCount: number
): NonNullable<MarketplaceCatalogResponse["storage"]> {
  return {
    readSurface: {
      kind: "platform_storage_kernel_read_surface_contract",
      status: "ready",
      surfaceId: "marketplace.installations",
      readerId: "marketplace.installations",
      generatedAt: "2026-06-05T00:00:00.000Z",
      contractVersion: "2026-06-23.read_surface.v2",
      publicImport: "#shared/platform-storage-kernel",
      productSurfacePolicy: "read_surface_only",
      proofChainInternalsExposed: false,
      requiredInputFields: [],
      trustedOutputFields: [],
      refOutputFields: [],
      contractDigest: "test",
      source: "marketplace_installations"
    },
    activeView: {
      dataset: { datasetId: "marketplace-installations", projectId: "project-one" },
      viewId: "marketplace-installations:active-view",
      transactionId: "marketplace-installations:test",
      generatedAt: "2026-06-05T00:00:00.000Z",
      rowCount,
      contentDigest: "test",
      schemaDigest: "test"
    }
  };
}
