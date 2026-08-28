import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { createMemoryPlatformPersistence } from "../../core/persistence/platform_persistence_memory.test_support.js";
import {
  createFoundryConfigDraft,
  publishFoundryConfigDraft,
  validateFoundryConfigDraft,
} from "./foundry_config.js";
import { marketplaceProductBlobCollection } from "../../marketplace/packages/marketplace_product_blob_package.js";

test("Foundry Config validation blocks Marketplace publication when the package Blob is missing", async () => {
  const appRoot = await mkdtemp(
    join(tmpdir(), "foundry-config-marketplace-package-"),
  );
  const persistence = createMemoryPlatformPersistence();
  const tenant = {
    organizationId: "org-marketplace",
    spaceId: "space-marketplace",
  };
  const storage = { namespace: "marketplace-package-validation" };
  const product = {
    productId: "component-kit",
    storeId: "local-store",
    name: "Component kit",
    summary: "Kit",
    description: "Kit",
    category: "Applications",
    version: "1.0.0",
    releaseChannel: "stable",
    icon: "applications",
    tags: [],
    updatedAt: "2026-08-07T00:00:00.000Z",
    builder: "Platform",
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
  const reference = {
    schema: "marketplace-product-package/v1",
    blobRef: `local://platform-blobs/${storage.namespace}/${marketplaceProductBlobCollection(tenant)}/${"a".repeat(64)}`,
    sha256: "a".repeat(64),
    sizeBytes: 1,
    productId: product.productId,
    storeId: product.storeId,
    version: product.version,
  };

  try {
    const created = await createFoundryConfigDraft(
      appRoot,
      {
        kind: "workspace",
        title: "Marketplace component",
        createdBy: "publisher",
        projectId: "store-project",
        payload: {
          marketplaceProduct: product,
          marketplaceProductPackageRef: reference,
        },
      },
      storage,
      persistence,
      { tenant },
    );

    const result = await validateFoundryConfigDraft(
      appRoot,
      created.draft.draftId,
      storage,
      persistence,
      { tenant },
      tenant,
    );

    assert.equal(result.validation.ok, false);
    assert.match(
      result.validation.errors.join("\n"),
      /Marketplace product package reference could not be verified/u,
    );
  } finally {
    await rm(appRoot, { recursive: true, force: true });
  }
});

test("Foundry Config validation repeats complete Marketplace package validation", async () => {
  const appRoot = await mkdtemp(
    join(tmpdir(), "foundry-config-marketplace-release-"),
  );
  const persistence = createMemoryPlatformPersistence();
  const tenant = {
    organizationId: "org-marketplace",
    spaceId: "space-marketplace",
  };
  const product = marketplaceProduct({
    content: {
      ontologyObjects: [
        {
          definition: {
            id: "Asset",
            apiName: "Asset",
            label: "Asset",
            properties: [],
            dataSources: [],
          },
          datasourceMode: "none",
        },
        {
          definition: {
            id: "Asset",
            apiName: "Asset",
            label: "Asset",
            properties: [],
            dataSources: [],
          },
          datasourceMode: "none",
        },
      ],
      actionTypes: [],
      toolboxes: [],
      scenarios: [],
      codeTemplates: [],
      dataSources: [],
    },
  });

  try {
    const created = await createFoundryConfigDraft(
      appRoot,
      {
        kind: "workspace",
        title: "Invalid Marketplace release",
        createdBy: "publisher",
        projectId: "store-project",
        payload: { marketplaceProduct: product },
      },
      { namespace: "marketplace-release-validation" },
      persistence,
      { tenant },
    );
    const result = await validateFoundryConfigDraft(
      appRoot,
      created.draft.draftId,
      { namespace: "marketplace-release-validation" },
      persistence,
      { tenant },
      tenant,
    );

    assert.equal(result.validation.ok, false);
    assert.match(
      result.validation.errors.join("\n"),
      /Marketplace product package is not publishable:.*has no datasource/u,
    );
  } finally {
    await rm(appRoot, { recursive: true, force: true });
  }
});

test("Marketplace publication fails closed without catalog projection persistence", async () => {
  const appRoot = await mkdtemp(
    join(tmpdir(), "foundry-config-marketplace-infrastructure-"),
  );
  const persistence = createMemoryPlatformPersistence();
  const tenant = {
    organizationId: "org-marketplace",
    spaceId: "space-marketplace",
  };
  const withoutCatalog = { ...persistence, marketplaceCatalog: undefined };

  try {
    const created = await createFoundryConfigDraft(
      appRoot,
      {
        kind: "workspace",
        title: "Marketplace infrastructure gate",
        createdBy: "publisher",
        projectId: "store-project",
        payload: { marketplaceProduct: marketplaceProduct() },
      },
      { namespace: "marketplace-infrastructure-validation" },
      withoutCatalog,
      { tenant },
    );

    await assert.rejects(
      publishFoundryConfigDraft(
        appRoot,
        created.draft.draftId,
        { actor: "publisher" },
        { namespace: "marketplace-infrastructure-validation" },
        withoutCatalog,
        { tenant },
        tenant,
      ),
      /Marketplace catalog projection persistence is required/u,
    );
  } finally {
    await rm(appRoot, { recursive: true, force: true });
  }
});

test("Marketplace publication probes catalog projection infrastructure before committing", async () => {
  const appRoot = await mkdtemp(
    join(tmpdir(), "foundry-config-marketplace-infrastructure-probe-"),
  );
  const persistence = createMemoryPlatformPersistence();
  const tenant = {
    organizationId: "org-marketplace",
    spaceId: "space-marketplace",
  };
  const unavailableCatalog = {
    ...persistence,
    marketplaceCatalog: {
      ...persistence.marketplaceCatalog!,
      listCurrentEntriesPage: async () => {
        throw new Error("catalog projection table is unavailable");
      },
    },
  };

  try {
    const created = await createFoundryConfigDraft(
      appRoot,
      {
        kind: "workspace",
        title: "Marketplace infrastructure probe",
        createdBy: "publisher",
        projectId: "store-project",
        payload: { marketplaceProduct: marketplaceProduct() },
      },
      { namespace: "marketplace-infrastructure-probe" },
      unavailableCatalog,
      { tenant },
    );

    await assert.rejects(
      publishFoundryConfigDraft(
        appRoot,
        created.draft.draftId,
        { actor: "publisher" },
        { namespace: "marketplace-infrastructure-probe" },
        unavailableCatalog,
        { tenant },
        tenant,
      ),
      /Marketplace catalog projection infrastructure is unavailable: catalog projection table is unavailable/u,
    );
  } finally {
    await rm(appRoot, { recursive: true, force: true });
  }
});

test("Marketplace product publication honors the store's separate-approver gate", async () => {
  const appRoot = await mkdtemp(join(tmpdir(), "foundry-config-marketplace-approval-"));
  const persistence = createMemoryPlatformPersistence();
  const tenant = { organizationId: "org-marketplace", spaceId: "space-marketplace" };
  const storage = { namespace: "marketplace-approval-validation" };
  const context = {
    tenant,
    marketplaceProductPublicationPolicy: async () => ({
      schemaVersion: "marketplace-product-publication-policy/v1" as const,
      storeId: "local-store",
      requireSeparateApprover: true
    })
  };
  try {
    const created = await createFoundryConfigDraft(
      appRoot,
      {
        kind: "workspace",
        title: "Marketplace approval gate",
        createdBy: "author",
        projectId: "store-project",
        payload: {
          marketplaceProduct: marketplaceProduct(),
          marketplaceProductPublicationPolicy: {
            schemaVersion: "marketplace-product-publication-policy/v1",
            storeId: "local-store",
            requireSeparateApprover: true
          }
        }
      },
      storage,
      persistence,
      context
    );
    await assert.rejects(
      publishFoundryConfigDraft(
        appRoot,
        created.draft.draftId,
        { actor: "author" },
        storage,
        persistence,
        context,
        tenant
      ),
      /approver different from the draft author/u
    );
    const published = await publishFoundryConfigDraft(
      appRoot,
      created.draft.draftId,
      { actor: "reviewer" },
      storage,
      persistence,
      context,
      tenant
    );
    assert.equal(published.draft.publishedBy, "reviewer");
  } finally {
    await rm(appRoot, { recursive: true, force: true });
  }
});

test("Marketplace product publication ignores a forged permissive policy snapshot", async () => {
  const appRoot = await mkdtemp(join(tmpdir(), "foundry-config-marketplace-policy-forgery-"));
  const persistence = createMemoryPlatformPersistence();
  const tenant = { organizationId: "org-marketplace", spaceId: "space-marketplace" };
  const storage = { namespace: "marketplace-policy-forgery" };
  const context = {
    tenant,
    marketplaceProductPublicationPolicy: async () => ({
      schemaVersion: "marketplace-product-publication-policy/v1" as const,
      storeId: "local-store",
      requireSeparateApprover: true
    })
  };
  try {
    const created = await createFoundryConfigDraft(
      appRoot,
      {
        kind: "workspace",
        title: "Forged Marketplace approval snapshot",
        createdBy: "author",
        projectId: "store-project",
        payload: {
          marketplaceProduct: marketplaceProduct(),
          marketplaceProductPublicationPolicy: {
            schemaVersion: "marketplace-product-publication-policy/v1",
            storeId: "local-store",
            requireSeparateApprover: false
          }
        }
      },
      storage,
      persistence,
      context
    );
    await assert.rejects(
      publishFoundryConfigDraft(
        appRoot,
        created.draft.draftId,
        { actor: "author" },
        storage,
        persistence,
        context,
        tenant
      ),
      /approver different from the draft author/u
    );
  } finally {
    await rm(appRoot, { recursive: true, force: true });
  }
});

function marketplaceProduct(overrides: Record<string, unknown> = {}) {
  return {
    productId: "component-kit",
    storeId: "local-store",
    name: "Component kit",
    summary: "Kit",
    description: "Kit",
    category: "Applications",
    version: "1.0.0",
    releaseChannel: "stable",
    icon: "applications",
    tags: [],
    updatedAt: "2026-08-07T00:00:00.000Z",
    builder: "Platform",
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
    ...overrides,
  };
}
