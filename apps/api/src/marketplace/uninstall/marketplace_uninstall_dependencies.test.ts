import assert from "node:assert/strict";
import test from "node:test";
import type {
  MarketplaceInstallation,
  MarketplaceLinkedProduct,
  MarketplaceProduct
} from "#shared/marketplace";
import {
  marketplaceUninstallDependencyBlockers
} from "./marketplace_uninstall_dependencies.js";

test("blocks uninstall when a required same-store downstream dependency would be removed", () => {
  const target = installation({
    installationId: "upstream-installation",
    productId: "upstream",
    version: "1.0.0"
  });
  const downstream = installation({
    installationId: "downstream-installation",
    productId: "downstream",
    productName: "Downstream",
    version: "1.0.0"
  });
  const downstreamProduct = product({
    productId: "downstream",
    name: "Downstream",
    linkedProducts: [link({ required: true })]
  });

  const blockers = marketplaceUninstallDependencyBlockers(
    target,
    product({ productId: "upstream" }),
    [target, downstream],
    [product({ productId: "upstream" }), downstreamProduct]
  );

  assert.equal(blockers.length, 1);
  assert.equal(blockers[0]?.downstreamInstallationId, "downstream-installation");
  assert.equal(blockers[0]?.source, "same_store");
});

test("does not block an unused optional same-store link", () => {
  const target = installation({ productId: "upstream" });
  const downstream = installation({
    installationId: "downstream-installation",
    productId: "downstream",
    productName: "Downstream"
  });
  const downstreamProduct = product({
    productId: "downstream",
    linkedProducts: [link()]
  });

  assert.deepEqual(
    marketplaceUninstallDependencyBlockers(
      target,
      product({ productId: "upstream" }),
      [target, downstream],
      [product({ productId: "upstream" }), downstreamProduct]
    ),
    []
  );
});

test("allows uninstall when another active upstream installation satisfies the link", () => {
  const target = installation({
    installationId: "upstream-installation",
    productId: "upstream",
    version: "1.0.0"
  });
  const replacement = installation({
    installationId: "replacement-installation",
    productId: "upstream",
    productName: "Upstream",
    version: "1.1.0"
  });
  const downstream = installation({
    installationId: "downstream-installation",
    productId: "downstream",
    productName: "Downstream"
  });
  const downstreamProduct = product({
    productId: "downstream",
    linkedProducts: [link({ required: true, versionRange: "^1.0.0" })]
  });

  assert.deepEqual(
    marketplaceUninstallDependencyBlockers(
      target,
      product({ productId: "upstream" }),
      [target, replacement, downstream],
      [
        product({ productId: "upstream", version: "1.0.0" }),
        product({ productId: "upstream", version: "1.1.0" }),
        downstreamProduct
      ]
    ),
    []
  );
});

test("blocks an installation-scoped dependency for the exact source installation", () => {
  const target = installation({
    installationId: "upstream-installation",
    productId: "upstream"
  });
  const downstream = installation({
    installationId: "downstream-installation",
    productId: "downstream",
    productName: "Downstream"
  });
  const downstreamProduct = product({
    productId: "downstream",
    linkedProducts: [link({
      source: "installation",
      sourceInstallationId: target.installationId,
      required: false
    })]
  });

  const blockers = marketplaceUninstallDependencyBlockers(
    target,
    product({ productId: "upstream" }),
    [target, downstream],
    [product({ productId: "upstream" }), downstreamProduct]
  );

  assert.equal(blockers[0]?.source, "installation");
  assert.equal(blockers[0]?.required, true);
});

test("blocks uninstall when another project explicitly references the installation", () => {
  const target = installation({
    installationId: "upstream-installation",
    productId: "upstream",
    projectId: "project-upstream",
  });
  const downstream = installation({
    installationId: "downstream-installation",
    productId: "downstream",
    productName: "Downstream",
    projectId: "project-downstream",
    linkedProductReferences: [{
      upstreamProductId: "upstream",
      upstreamStoreId: "store-one",
      installationId: target.installationId,
      projectId: target.projectId,
    }],
  });
  const downstreamProduct = product({
    productId: "downstream",
    linkedProducts: [link({ required: true })],
  });

  const blockers = marketplaceUninstallDependencyBlockers(
    target,
    product({ productId: "upstream" }),
    [target, downstream],
    [product({ productId: "upstream" }), downstreamProduct],
  );

  assert.equal(blockers.length, 1);
  assert.equal(blockers[0]?.downstreamInstallationId, "downstream-installation");
  assert.match(blockers[0]?.reason ?? "", /explicitly references/);
});

test("fails closed when an active downstream product version is missing from the catalog", () => {
  const target = installation({ productId: "upstream" });
  const downstream = installation({
    installationId: "downstream-installation",
    productId: "missing-downstream",
    productName: "Missing downstream",
    version: "2.0.0"
  });

  const blockers = marketplaceUninstallDependencyBlockers(
    target,
    product({ productId: "upstream" }),
    [target, downstream],
    [product({ productId: "upstream" })]
  );

  assert.equal(blockers[0]?.source, "unknown");
  assert.equal(blockers[0]?.downstreamProductId, "missing-downstream");
});

function link(
  overrides: Partial<MarketplaceLinkedProduct> = {}
): MarketplaceLinkedProduct {
  return {
    source: "same_store",
    upstreamProductId: "upstream",
    upstreamProductName: "Upstream",
    upstreamStoreId: "store-one",
    versionRange: "^1.0.0",
    mappings: [],
    ...overrides
  };
}

function product(
  overrides: Partial<MarketplaceProduct> = {}
): MarketplaceProduct {
  return {
    productId: "upstream",
    storeId: "store-one",
    name: "Upstream",
    summary: "summary",
    description: "description",
    category: "test",
    version: "1.0.0",
    releaseChannel: "stable",
    icon: "box",
    tags: [],
    updatedAt: "2026-08-07T00:00:00.000Z",
    builder: "test",
    content: {
      ontologyObjects: [],
      actionTypes: [],
      toolboxes: [],
      scenarios: [],
      codeTemplates: [],
      dataSources: [],
      media: [],
      documents: []
    },
    inputs: [],
    changelog: [],
    ...overrides
  };
}

function installation(
  overrides: Partial<MarketplaceInstallation> = {}
): MarketplaceInstallation {
  return {
    installationId: "upstream-installation",
    productId: "upstream",
    productName: "Upstream",
    version: "1.0.0",
    projectId: "project-one",
    projectName: "Project one",
    status: "installed",
    installedAt: "2026-08-07T00:00:00.000Z",
    installedBy: "owner",
    inputValues: {},
    generatedDraftIds: [],
    ...overrides
  };
}
