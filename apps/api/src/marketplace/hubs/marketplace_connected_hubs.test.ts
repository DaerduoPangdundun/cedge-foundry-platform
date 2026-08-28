import assert from "node:assert/strict";
import test from "node:test";
import type {
  MarketplaceConnectedHubUpsertRequest,
  MarketplaceFoundryProductManagedInstallRequest,
  MarketplaceProduct,
  MarketplaceProductVersion,
  MarketplaceStoreSeed,
} from "#shared/marketplace";
import { createMemoryPlatformPersistence } from "../../core/persistence/platform_persistence_memory.test_support.js";
import { createPlatformSecretStore } from "../../platform/secrets/platform_secret_store.js";
import {
  assertMarketplaceConnectedHubInstallationAllowed,
  marketplaceConnectedHubProductEligibility,
  marketplaceConnectedHubReadinessCheck,
  marketplaceConnectedHubSecretRef,
  runMarketplaceConnectedHubPublishing,
  upsertMarketplaceConnectedHub,
  verifyMarketplaceConnectedHub,
  type MarketplaceConnectedHubClient,
} from "./marketplace_connected_hubs.js";

const tenant = { organizationId: "org-hubs", spaceId: "space-allowed" };
const store: MarketplaceStoreSeed = {
  storeId: "shipping-store",
  projectId: "project-marketplace",
  name: "Shipping store",
  description: "Connected hub release source",
  kind: "local",
  owner: "owner-one",
  tags: [],
  updatedAt: "2026-08-14T00:00:00.000Z",
};

test("stores hub credentials in platform secrets and verifies without exposing secret material", async () => {
  const persistence = createMemoryPlatformPersistence();
  const secrets = createPlatformSecretStore("unused", {}, persistence);
  const client: MarketplaceConnectedHubClient = {
    name: "test-apollo",
    verifyConnection: async ({ clientSecret }) => ({ valid: clientSecret === "hub-secret" }),
    publishProduct: async () => ({}),
  };
  const dependencies = { namespace: "connected-hub-test", tenant, persistence, secrets, client };
  const saved = await upsertMarketplaceConnectedHub(
    dependencies,
    hubRequest(),
    "admin-one",
    [store],
    new Date("2026-08-14T01:00:00.000Z"),
  );

  assert.equal(saved.connection.status, "unverified");
  assert.equal(saved.clientSecretRef, marketplaceConnectedHubSecretRef("hub-one"));
  assert.equal("clientSecret" in saved, false);
  assert.equal(
    await secrets.getSecret(saved.clientSecretRef, { organizationId: tenant.organizationId }),
    "hub-secret",
  );
  assert.equal(await secrets.getSecret(saved.clientSecretRef, tenant), null);

  const verified = await verifyMarketplaceConnectedHub(
    dependencies,
    "hub-one",
    "admin-one",
    new Date("2026-08-14T01:01:00.000Z"),
  );
  assert.equal(verified.connection.status, "valid");
  assert.equal(verified.connection.checkedAt, "2026-08-14T01:01:00.000Z");
});

test("publishes only strict Maven-coordinate products and reuses the durable idempotency key", async () => {
  const persistence = createMemoryPlatformPersistence();
  const secrets = createPlatformSecretStore("unused", {}, persistence);
  const calls: string[] = [];
  const client: MarketplaceConnectedHubClient = {
    name: "test-apollo",
    verifyConnection: async () => ({ valid: true }),
    publishProduct: async ({ idempotencyKey }) => {
      calls.push(idempotencyKey);
      return { providerReleaseId: "release-one" };
    },
  };
  const dependencies = { namespace: "connected-hub-publish", tenant, persistence, secrets, client };
  await upsertMarketplaceConnectedHub(dependencies, hubRequest(), "admin-one", [store]);
  await verifyMarketplaceConnectedHub(dependencies, "hub-one", "admin-one");
  const eligible = version(product());
  const ineligible = version({
    ...product(),
    productId: "loose-product",
    name: "Loose product",
    devops: { folderTracking: "loose" },
  });

  const first = await runMarketplaceConnectedHubPublishing(
    dependencies,
    [eligible, ineligible],
    100,
    new Date("2026-08-14T02:00:00.000Z"),
  );
  assert.deepEqual(
    { scanned: first.scanned, eligible: first.eligible, ineligible: first.ineligible, published: first.published },
    { scanned: 2, eligible: 1, ineligible: 1, published: 1 },
  );
  assert.equal(calls.length, 1);

  const second = await runMarketplaceConnectedHubPublishing(
    dependencies,
    [eligible, ineligible],
    100,
    new Date("2026-08-14T02:05:00.000Z"),
  );
  assert.equal(second.published, 0);
  assert.equal(second.skipped, 1);
  assert.equal(calls.length, 1);
  assert.equal(marketplaceConnectedHubProductEligibility(ineligible.product).eligible, false);

  const readiness = await marketplaceConnectedHubReadinessCheck(dependencies, [eligible, ineligible]);
  assert.equal(readiness.status, "warning");
  assert.equal(readiness.details.ineligibleProducts, 1);
});

test("fails a connected-hub plan on environment, space, resource, and marking policy violations", async () => {
  const persistence = createMemoryPlatformPersistence();
  const secrets = createPlatformSecretStore("unused", {}, persistence);
  const client: MarketplaceConnectedHubClient = {
    name: "test-apollo",
    verifyConnection: async () => ({ valid: true }),
    publishProduct: async () => ({}),
  };
  const dependencies = { namespace: "connected-hub-policy", tenant, persistence, secrets, client };
  await upsertMarketplaceConnectedHub(dependencies, hubRequest(), "admin-one", [store]);
  await verifyMarketplaceConnectedHub(dependencies, "hub-one", "admin-one");
  const request: MarketplaceFoundryProductManagedInstallRequest = {
    provider: "apollo",
    providerInstallationId: "provider-installation-one",
    changeId: "provider-change-one",
    changedAt: "2026-08-14T03:00:00.000Z",
    hubId: "hub-one",
    apolloEnvironmentId: "environment-one",
    productId: "portable-product",
    version: "1.0.0",
    projectId: "target-project",
  };

  await assertMarketplaceConnectedHubInstallationAllowed(
    dependencies,
    request,
    product(),
    "space-allowed",
  );
  await assert.rejects(
    assertMarketplaceConnectedHubInstallationAllowed(dependencies, { ...request, apolloEnvironmentId: "wrong" }, product(), "space-allowed"),
    /attached Apollo environment ID/u,
  );
  await assert.rejects(
    assertMarketplaceConnectedHubInstallationAllowed(dependencies, request, product(), "space-denied"),
    /blocks installation in space/u,
  );
  await assert.rejects(
    assertMarketplaceConnectedHubInstallationAllowed(dependencies, request, {
      ...product(),
      resourceManifest: { schemaVersion: 1, resources: [{
        kind: "runtime_plugin", resourceId: "plugin-one", label: "Plugin", required: true,
        strategy: "runtime_plugin_registry", dependencies: [],
      }] },
    }, "space-allowed"),
    /denies resource types: runtime_plugin/u,
  );
  await assert.rejects(
    assertMarketplaceConnectedHubInstallationAllowed(dependencies, request, {
      ...product(),
      foundryProduct: {
        ...product().foundryProduct!,
        markingReferences: { mandatory: ["mandatory-not-allowed"] },
      },
    }, "space-allowed"),
    /blocks mandatory markings/u,
  );
});

function hubRequest(): MarketplaceConnectedHubUpsertRequest {
  return {
    hubId: "hub-one",
    name: "Apollo Hub One",
    hubUrl: "https://apollo.example.test",
    apolloSpaceId: "apollo-space-one",
    clientId: "client-one",
    clientSecret: "hub-secret",
    publishingStoreIds: ["shipping-store"],
    attachedEnvironmentId: "environment-one",
    thirdPartyInstallationsEnabled: true,
    installationPolicy: {
      deniedResourceKinds: ["runtime_plugin"],
      spaceRestriction: { mode: "allowlist", spaceIds: ["space-allowed"] },
      highestClassification: { markingId: "classification-secret", rank: 2 },
      organizationMarkingIds: ["org-marking-one"],
      mandatoryMarkingIds: ["mandatory-one"],
    },
  };
}

function product(): MarketplaceProduct {
  return {
    productId: "portable-product",
    storeId: "shipping-store",
    name: "Portable product",
    summary: "Portable",
    description: "Portable",
    category: "Applications",
    version: "1.0.0",
    releaseChannel: "stable",
    foundryProduct: {
      provider: "apollo",
      distributionId: "distribution-portable-one",
      portability: "cross_enrollment",
      markingReferences: {
        classification: [{ markingId: "classification-secret", rank: 2 }],
        organization: ["org-marking-one"],
        mandatory: ["mandatory-one"],
      },
    },
    devops: {
      folderTracking: "strict",
      sourceFolder: {
        projectId: "source-project",
        folderId: "product-folder",
        ignoredFolderIds: [],
        discoveredResourceIds: ["portable-product-resource"],
        snapshotDigest: "a".repeat(64),
        capturedAt: "2026-08-14T00:00:00.000Z",
      },
      mavenCoordinate: { groupId: "com.example.shipping-store", artifactId: "portable-product" },
    },
    icon: "cube",
    tags: [],
    updatedAt: "2026-08-14T00:00:00.000Z",
    builder: "builder-one",
    content: { ontologyObjects: [], actionTypes: [], toolboxes: [], scenarios: [], codeTemplates: [], dataSources: [] },
    resourceManifest: { schemaVersion: 1, resources: [] },
    inputs: [],
    changelog: [],
  };
}

function version(value: MarketplaceProduct): MarketplaceProductVersion {
  return {
    productId: value.productId,
    version: value.version,
    releaseChannel: value.releaseChannel,
    status: "available",
    publishedAt: "2026-08-14T00:30:00.000Z",
    product: value,
  };
}
