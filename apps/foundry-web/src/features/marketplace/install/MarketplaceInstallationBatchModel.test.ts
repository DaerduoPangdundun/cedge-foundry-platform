import { describe, expect, it } from "vitest";
import type {
  MarketplaceInstallation,
  MarketplaceProduct,
  PlatformProjectRecord,
} from "../../../shared/types";
import {
  marketplaceInputValuesForTargetProject,
  marketplaceInputValuesWithLinkedReferences,
  marketplaceInstallationBatchTargets,
  marketplaceInstallationDraftPreflightReady,
  marketplaceInstallationPosition,
  marketplaceInstallationsWithBatchResponse,
  marketplaceLinkedInputValues,
  marketplaceProductsInDependencyOrder,
  marketplaceRemainingInstallationQueue,
} from "../MarketplaceModel";

describe("Marketplace installation batch model", () => {
  it("advances one product at a time without dropping duplicate references", () => {
    const first = product("first");
    const second = product("second");

    expect(
      marketplaceRemainingInstallationQueue([first, second], "first"),
    ).toEqual([second]);
    expect(marketplaceInstallationPosition(2, 2)).toBe(1);
    expect(marketplaceInstallationPosition(2, 1)).toBe(2);
  });

  it("keeps every target project in one installation job", () => {
    expect(
      marketplaceInstallationBatchTargets([
        {
          productId: "first",
          projectId: "project-one",
          target: { folderId: "folder-a" },
        },
        {
          productId: "second",
          projectId: "project-two",
          target: { folderId: "folder-b" },
        },
        {
          productId: "third",
          projectId: "project-one",
          target: { folderId: "folder-c" },
        },
      ]),
    ).toEqual({
      projectId: "project-one",
      projectIds: ["project-one", "project-two"],
    });
  });

  it("never treats a batch as ready when only the primary product passed preflight", () => {
    const primaryReady = { status: "ready" } as never;
    const batchBlocked = { status: "blocked" } as never;
    const batchReady = { status: "ready" } as never;

    expect(marketplaceInstallationDraftPreflightReady(true, primaryReady, batchBlocked)).toBe(false);
    expect(marketplaceInstallationDraftPreflightReady(true, primaryReady, batchReady)).toBe(true);
    expect(marketplaceInstallationDraftPreflightReady(false, primaryReady, null)).toBe(true);
  });

  it("rebases every project input when the target project changes", () => {
    const pack = product("starter");
    pack.inputs = [
      {
        id: "targetProject",
        label: "Target project",
        type: "project",
        required: true,
      },
      {
        id: "secondaryProject",
        label: "Secondary project",
        type: "project",
        required: true,
      },
      { id: "url", label: "URL", type: "url", required: false },
    ];

    expect(
      marketplaceInputValuesForTargetProject(
        pack,
        {
          targetProject: "Old",
          secondaryProject: "Old",
          url: "https://example.test",
        },
        project(),
      ),
    ).toEqual({
      targetProject: "Target",
      secondaryProject: "Target",
      url: "https://example.test",
    });
  });

  it("orders linked upstream products first and fulfills typed inputs", () => {
    const upstream = product("ontology");
    const downstream = product("application");
    downstream.linkedProducts = [
      {
        source: "same_store",
        upstreamProductId: upstream.productId,
        upstreamProductName: upstream.name,
        upstreamStoreId: upstream.storeId,
        versionRange: "^1.0.0",
        mappings: [
          {
            inputId: "ontology-object:Inspection",
            sourceObjectTypeId: "Inspection",
            upstreamObjectTypeId: "Inspection",
          },
        ],
      },
    ];

    expect(
      marketplaceProductsInDependencyOrder([downstream, upstream]).map(
        (item) => item.productId,
      ),
    ).toEqual(["ontology", "application"]);
    expect(
      marketplaceLinkedInputValues(
        downstream,
        new Set(["ontology", "application"]),
        [],
        "project-target",
      ),
    ).toEqual({
      "ontology-object:Inspection": "Inspection",
    });
    expect(
      marketplaceInputValuesWithLinkedReferences(
        downstream,
        { "ontology-object:Inspection": "Inspection", keep: "value" },
        new Set(),
        [],
        "project-downstream",
        [],
      ),
    ).toEqual({
      "ontology-object:Inspection": "",
      keep: "value",
    });
  });

  it("merges every installation returned by one governed batch", () => {
    const first = {
      installationId: "install-ontology",
      productId: "ontology",
      productName: "ontology",
    };
    const second = {
      installationId: "install-application",
      productId: "application",
      productName: "application",
    };
    const result = marketplaceInstallationsWithBatchResponse([], {
      batch: {
        batchId: "batch-one",
        projectId: "project-target",
        projectName: "Target",
        productIds: ["ontology", "application"],
        status: "awaiting_review",
        startedAt: "2026-07-30T00:00:00.000Z",
        updatedAt: "2026-07-30T00:00:01.000Z",
        installations: [first, second],
      },
    } as never);

    expect(result.map((installation) => installation.installationId)).toEqual([
      "install-application",
      "install-ontology",
    ]);
  });

  it("only fulfills installation references with their exact installed instance", () => {
    const downstream = product("application");
    downstream.linkedProducts = [
      {
        source: "installation",
        upstreamProductId: "ontology",
        upstreamProductName: "ontology",
        upstreamStoreId: "foundry",
        sourceInstallationId: "install-expected",
        versionRange: "^1.0.0",
        mappings: [
          {
            inputId: "ontology-object:Inspection",
            sourceObjectTypeId: "Inspection",
            upstreamObjectTypeId: "Inspection",
          },
        ],
      },
    ];
    const installations: MarketplaceInstallation[] = [
      {
        installationId: "install-other",
        productId: "ontology",
        productName: "ontology",
        version: "1.0.0",
        projectId: "project-target",
        projectName: "Target",
        status: "installed",
        installedAt: "2026-07-30T00:00:00.000Z",
        installedBy: "tester",
        inputValues: {},
        generatedDraftIds: [],
      },
    ];

    expect(
      marketplaceLinkedInputValues(
        downstream,
        new Set(["ontology"]),
        installations,
        "project-target",
      ),
    ).toEqual({});
    expect(
      marketplaceLinkedInputValues(
        downstream,
        new Set(),
        installations,
        "project-downstream",
        [{
          upstreamProductId: "ontology",
          upstreamStoreId: "foundry",
          installationId: "install-other",
          projectId: "project-target",
        }],
      ),
    ).toEqual({
      "ontology-object:Inspection": "Inspection",
    });
  });
});

function product(productId: string): MarketplaceProduct {
  return {
    productId,
    storeId: "foundry",
    name: productId,
    summary: productId,
    description: productId,
    category: "Platform",
    version: "1.0.0",
    releaseChannel: "stable",
    icon: "cube",
    tags: [],
    updatedAt: "2026-07-30T00:00:00.000Z",
    builder: "Foundry",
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
    projectId: "project-target",
    name: "Target",
    description: "",
    portfolio: "",
    status: "active",
    role: "owner",
    icon: "folder-close",
    createdAt: "2026-07-30T00:00:00.000Z",
    createdBy: "tester",
    updatedAt: "2026-07-30T00:00:00.000Z",
    updatedBy: "tester",
    tags: [],
    members: [],
  };
}
