import { describe, expect, it } from "vitest";
import type {
  MarketplaceInstallationDraft,
  MarketplaceProduct,
  PlatformProjectRecord,
} from "../../../shared/types";
import {
  marketplaceInstallationDraftResumeState,
  marketplaceInstallationDraftSaveRequest,
} from "./MarketplaceInstallationDraftModel";

describe("Marketplace installation draft model", () => {
  it("saves the current product configuration together with staged products", () => {
    const current = product("downstream", "2.0.0");
    const upstream = product("upstream", "1.0.0");
    const request = marketplaceInstallationDraftSaveRequest({
      idempotencyKey: "attempt-one",
      projectId: "project-one",
      projectName: "Project one",
      selectedProducts: [upstream, current],
      currentProduct: current,
      queue: [current],
      currentRequest: installRequest("downstream", "2.0.0"),
      stagedRequests: [installRequest("upstream", "1.0.0")],
    });
    expect(request.productSelections.map((item) => item.productId)).toEqual(["upstream", "downstream"]);
    expect(request.items.map((item) => item.productId)).toEqual(["upstream", "downstream"]);
    expect(request.remainingProductIds).toEqual(["downstream"]);
  });

  it("resumes exact versions but deliberately returns no preflight state", () => {
    const current = product("downstream", "2.0.0");
    const upstream = product("upstream", "1.0.0");
    const state = marketplaceInstallationDraftResumeState(
      draft(),
      [upstream, current],
      [],
      [project()],
    );
    expect(state.currentProduct.version).toBe("2.0.0");
    expect(state.stagedRequests.map((item) => item.productId)).toEqual(["upstream"]);
    expect(state.currentRequest.inputValues).toEqual({ required: "mapped" });
    expect(state.currentRequest.sourceInstallationId).toBe("installation-downstream-old");
    expect(state.currentRequest.operation).toBe("upgrade");
    expect("preflight" in state).toBe(false);
  });
});

function draft(): MarketplaceInstallationDraft {
  return {
    schemaVersion: "marketplace-installation-draft/v1",
    draftId: "draft-one",
    status: "active",
    idempotencyKey: "attempt-one",
    projectId: "project-one",
    projectName: "Project one",
    productSelections: [
      { productId: "upstream", storeId: "store-one", version: "1.0.0" },
      { productId: "downstream", storeId: "store-one", version: "2.0.0" },
    ],
    currentProductId: "downstream",
    remainingProductIds: ["downstream"],
    items: [
      installRequest("upstream", "1.0.0"),
      {
        ...installRequest("downstream", "2.0.0"),
        sourceInstallationId: "installation-downstream-old",
        operation: "upgrade",
        inputValues: { required: "mapped" },
      },
    ],
    createdAt: "2026-08-14T00:00:00.000Z",
    createdBy: "builder",
    updatedAt: "2026-08-14T00:00:00.000Z",
    updatedBy: "builder",
  };
}

function installRequest(productId: string, version: string) {
  return {
    productId,
    version,
    projectId: "project-one",
    projectName: "Project one",
    inputValues: {},
  };
}

function product(productId: string, version: string): MarketplaceProduct {
  return {
    productId,
    storeId: "store-one",
    name: productId,
    summary: productId,
    description: productId,
    category: "Applications",
    version,
    releaseChannel: "release",
    icon: "applications",
    tags: [],
    updatedAt: "2026-08-14T00:00:00.000Z",
    builder: "Builder",
    content: {
      ontologyObjects: [],
      actionTypes: [],
      toolboxes: [],
      scenarios: [],
      codeTemplates: [],
      dataSources: [],
    },
    inputs: [],
    changelog: [],
  };
}

function project(): PlatformProjectRecord {
  return {
    projectId: "project-one",
    name: "Project one",
    portfolio: "",
    role: "owner",
    status: "active",
    icon: "folder-close",
    createdAt: "2026-08-14T00:00:00.000Z",
    createdBy: "builder",
    updatedAt: "2026-08-14T00:00:00.000Z",
    updatedBy: "builder",
    tags: [],
    members: [],
  };
}
