import assert from "node:assert/strict";
import test from "node:test";
import type { MarketplaceInstallation, MarketplaceProduct } from "#shared/marketplace";
import {
  marketplaceFoundryProductInstallationRecord,
  marketplaceFoundryProductManagement,
  marketplaceInstallationWithRefreshedFoundryProductManagement,
  marketplaceManagedFoundryProductExecution,
} from "./marketplace_foundry_products.js";

test("managed Foundry products retain Apollo identity across reconciliation", () => {
  const product = portableProduct();
  const installing = installation(product, "installing");
  const execution = marketplaceManagedFoundryProductExecution({
    idempotencyKey: "managed-install-one",
    productId: product.productId,
    projectId: installing.projectId,
    provider: "apollo",
    providerInstallationId: "apollo-installation-one",
    changeId: "apollo-change-one",
    changedAt: "2026-08-14T00:00:00.000Z",
  });
  installing.foundryProduct = marketplaceFoundryProductManagement(product, installing, execution);

  const installed = marketplaceInstallationWithRefreshedFoundryProductManagement({
    ...installing,
    status: "installed",
    completedAt: "2026-08-14T00:01:00.000Z",
  });

  assert.equal(installed.foundryProduct?.deliveryMode, "managed");
  assert.equal(installed.foundryProduct?.providerInstallationId, "apollo-installation-one");
  assert.deepEqual(installed.foundryProduct?.lastChange, {
    changeId: "apollo-change-one",
    kind: "install",
    status: "succeeded",
    changedAt: "2026-08-14T00:01:00.000Z",
  });
  assert.equal(marketplaceFoundryProductInstallationRecord(installed)?.health, "in_progress");
  const reported = {
    ...installed,
    foundryProduct: {
      ...installed.foundryProduct!,
      reporting: {
        ...installed.foundryProduct!.reporting!,
        status: "reported" as const,
        attempts: 1,
        updatedAt: "2026-08-14T00:02:00.000Z",
        reportedAt: "2026-08-14T00:02:00.000Z",
      },
    },
  };
  assert.equal(marketplaceFoundryProductInstallationRecord(reported)?.health, "healthy");
});

test("Foundry product uninstall has a distinct lifecycle identity and diagnostic", () => {
  const product = portableProduct();
  const installed = installation(product, "installed");
  installed.foundryProduct = marketplaceFoundryProductManagement(product, installed, {
    deliveryMode: "artifact",
    changeId: "artifact-install-change",
    changedAt: installed.installedAt,
  });

  const failed = marketplaceInstallationWithRefreshedFoundryProductManagement({
    ...installed,
    status: "uninstalling",
    uninstall: {
      uninstallId: "uninstall-one",
      installationId: installed.installationId,
      projectId: installed.projectId,
      status: "failed",
      authorizationDraftId: "authorization-one",
      cleanupDraftIds: [],
      resources: [],
      requestedAt: "2026-08-14T01:00:00.000Z",
      requestedBy: "operator",
      updatedAt: "2026-08-14T01:01:00.000Z",
      failureReason: "Cleanup draft publication failed.",
    },
  });

  assert.equal(failed.foundryProduct?.lastChange.kind, "uninstall");
  assert.equal(failed.foundryProduct?.lastChange.status, "failed");
  assert.equal(failed.foundryProduct?.lastChange.changeId, "artifact:installation-one:uninstall");
  assert.equal(marketplaceFoundryProductInstallationRecord(failed)?.diagnostic, "Cleanup draft publication failed.");
});

function portableProduct(): MarketplaceProduct {
  return {
    productId: "portable-product",
    storeId: "portable-store",
    name: "Portable product",
    summary: "Portable",
    description: "Portable",
    category: "Applications",
    version: "1.0.0",
    releaseChannel: "stable",
    foundryProduct: {
      provider: "apollo",
      distributionId: "distribution-one",
      portability: "cross_enrollment",
      sourceEnrollment: "source-enrollment",
    },
    icon: "application",
    tags: [],
    updatedAt: "2026-08-14T00:00:00.000Z",
    builder: "Platform",
    content: {
      ontologyObjects: [], actionTypes: [], toolboxes: [], scenarios: [],
      codeTemplates: [], dataSources: [],
    },
    inputs: [],
    changelog: [],
  };
}

function installation(product: MarketplaceProduct, status: MarketplaceInstallation["status"]): MarketplaceInstallation {
  return {
    installationId: "installation-one",
    productId: product.productId,
    productName: product.name,
    version: product.version,
    productSnapshot: product,
    projectId: "project-one",
    projectName: "Project One",
    status,
    installedAt: "2026-08-14T00:00:00.000Z",
    installedBy: "operator",
    inputValues: {},
    generatedDraftIds: [],
  };
}
