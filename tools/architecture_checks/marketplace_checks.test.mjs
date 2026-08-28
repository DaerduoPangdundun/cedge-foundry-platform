import assert from "node:assert/strict";
import test from "node:test";
import { checkMarketplaceBoundary } from "./platform_feature_checks.mjs";

const autoUpgradePolicyFile =
  "apps/api/src/marketplace/products/marketplace_auto_upgrade_policy.ts";

test("Marketplace architecture rejects exact-only automatic upgrade channels", () => {
  const errors = [];
  checkMarketplaceBoundary(
    autoUpgradePolicyFile,
    [
      "const releaseChannelStability = new Map();",
      "version.releaseChannel === policy.releaseChannel"
    ].join("\n"),
    errors
  );

  assert.match(
    errors.join("\n"),
    /must preserve hierarchical release channels and installation-scoped settings across upgrade lineages/u
  );
  assert.match(
    errors.join("\n"),
    /must not reduce hierarchical release channels to exact equality/u
  );
});

test("Marketplace architecture accepts explicit hierarchical automatic upgrade channels", () => {
  const errors = [];
  checkMarketplaceBoundary(
    autoUpgradePolicyFile,
    [
      "const releaseChannelStability = new Map();",
      "const marketplaceOfficialReleaseChannels = [];",
      "function marketplaceOfficialReleaseChannel() {}",
      "marketplaceReleaseChannelAccepts(policy.releaseChannel, version.releaseChannel);",
      "return candidateStability >= trackedStability;",
      'if (window.mode === "always_open") return true;',
      "marketplaceInstallationLineageDistance",
      "effectiveScopedPolicies"
    ].join("\n"),
    errors
  );

  assert.deepEqual(errors, []);
});

test("Marketplace architecture rejects input presets that exist only in the UI", () => {
  const errors = [];
  checkMarketplaceBoundary(
    "apps/api/src/marketplace/core/marketplace_product_contract.ts",
    "export function validateMarketplaceInputs() {}",
    errors
  );
  assert.match(errors.join("\n"), /must enforce presets and tracked defaults server-side/u);
});

test("Marketplace architecture rejects product validation that trusts linked-product metadata", () => {
  const errors = [];
  checkMarketplaceBoundary(
    "apps/api/src/marketplace/packages/marketplace_product_package_validation.ts",
    [
      "preset policy must declare at least one value",
      "default preset does not exist",
      "invalid portable locator",
      "source preset policy must resolve to exactly one value",
      "requires a portable locator"
    ].join("\n"),
    errors
  );
  assert.match(
    errors.join("\n"),
    /must reject forged linked-product identity, versions, sources, and input mappings/u
  );
});

test("Marketplace architecture rejects source presets without governed refresh and target lookup", () => {
  const authoringErrors = [];
  checkMarketplaceBoundary(
    "apps/api/src/marketplace/products/marketplace_product_authoring.ts",
    "export function previewMarketplaceProduct() {}",
    authoringErrors
  );
  assert.match(authoringErrors.join("\n"), /must be refreshed from the governed source dependency/u);

  const preflightErrors = [];
  checkMarketplaceBoundary(
    "apps/api/src/marketplace/installation/marketplace_installation_preflight.ts",
    "export function preflightMarketplaceInstallation() {}",
    preflightErrors
  );
  assert.match(preflightErrors.join("\n"), /must resolve in the target Ontology/u);
});

test("Marketplace architecture rejects automatic upgrades that skip manual-action preflight", () => {
  const errors = [];
  checkMarketplaceBoundary(
    "apps/api/src/core/runtime/control_plane_services.ts",
    "await service.install(upgradeRequest);",
    errors
  );
  assert.match(
    errors.join("\n"),
    /must stop for manual action before creating an installation command/u
  );
});

test("Marketplace architecture rejects store approval that is not enforced at publication", () => {
  const errors = [];
  checkMarketplaceBoundary(
    "apps/api/src/platform/foundry-config/foundry_config.ts",
    "export async function publishFoundryConfigDraft() {}",
    errors
  );
  assert.match(errors.join("\n"), /must be enforced at publication/u);
});

test("Marketplace architecture rejects ungoverned cross-store dependency discovery", () => {
  const errors = [];
  checkMarketplaceBoundary(
    "apps/api/src/marketplace/products/marketplace_linked_products.ts",
    "return products.map(deriveEveryMatchingProduct);",
    errors
  );
  assert.match(
    errors.join("\n"),
    /must be one-way, locally configured, and derived only from authorized upstream stores/u
  );
});

test("Marketplace architecture rejects catalogs that ignore configured store links", () => {
  const errors = [];
  checkMarketplaceBoundary(
    "apps/api/src/core/runtime/control_plane_services.ts",
    [
      "service.preflightInstall(",
      "result.manualActionRequired.push(",
      "Marketplace auto-upgrade requires manual input or validation review",
      "Marketplace auto-upgrade policy requires installationId",
      "installationId: installation.installationId",
      "productTransferReadiness: async",
      "releaseReadiness: async",
      "marketplaceProductTransferInfrastructureReadiness(",
      "marketplaceReleaseReadiness("
    ].join("\n"),
    errors
  );
  assert.match(
    errors.join("\n"),
    /catalog projection must apply governed one-way store links/u
  );
});

test("Marketplace architecture rejects publication that trusts only the draft policy snapshot", () => {
  const errors = [];
  checkMarketplaceBoundary(
    "apps/api/src/platform/foundry-config/foundry_config.ts",
    [
      "marketplaceProductPublicationPolicyIssues(draft);",
      "assertMarketplaceProductPublicationActor(draft, publicationActor);"
    ].join("\n"),
    errors
  );
  assert.match(errors.join("\n"), /must be enforced at publication/u);
});

test("Marketplace architecture rejects resource execution flattened into the core orchestrator", () => {
  const errors = [];
  checkMarketplaceBoundary(
    "apps/api/src/marketplace/installation/marketplace_installation_materialization.ts",
    [
      'import "../installation/marketplace_installation_resource_plan.js";',
      'import "../installation/marketplace_installation_identity.js";',
      'export * from "./marketplace_catalog_queries.js";',
      "prepareMarketplaceModelResourceInstallation(product);"
    ].join("\n"),
    errors
  );
  assert.match(errors.join("\n"), /must not flatten resource-family preparation/u);
});

test("Marketplace architecture accepts a cohesive materialization domain delegating complete business domains", () => {
  const errors = [];
  checkMarketplaceBoundary(
    "apps/api/src/marketplace/installation/marketplace_installation_materialization.ts",
    [
      'import "../installation/marketplace_installation_resource_plan.js";',
      'import "../installation/marketplace_installation_identity.js";',
      'export * from "./marketplace_catalog_queries.js";',
      'export * from "../installation/marketplace_installation_reconciliation.js";'
    ].join("\n"),
    errors
  );
  assert.deepEqual(errors, []);
});

test("Marketplace architecture rejects partial installation reconciliation extraction", () => {
  const errors = [];
  checkMarketplaceBoundary(
    "apps/api/src/marketplace/installation/marketplace_installation_reconciliation.ts",
    "export function reconcile() { return installation; }",
    errors
  );
  assert.match(
    errors.join("\n"),
    /must remain a complete locked, compensating business domain/u
  );
});

test("Marketplace architecture rejects unsigned or provenance-free product transfer", () => {
  const errors = [];
  checkMarketplaceBoundary(
    "apps/api/src/marketplace/products/marketplace_product_transfer.ts",
    "export function importProduct() { return product; }",
    errors
  );
  assert.match(
    errors.join("\n"),
    /must verify signatures, local-store scope, recall, provenance, and signing infrastructure/u
  );
});

test("Marketplace architecture rejects unbounded or reusable product export downloads", () => {
  const errors = [];
  checkMarketplaceBoundary(
    "apps/api/src/marketplace/products/marketplace_product_transfer_download.ts",
    "export function download() { return artifact; }",
    errors
  );
  assert.match(
    errors.join("\n"),
    /must remain bounded, short-lived, one-time, and bound to exact authenticated scope/u
  );
});

test("Marketplace architecture rejects transfer readiness without real infrastructure probes", () => {
  const errors = [];
  checkMarketplaceBoundary(
    "apps/api/src/core/runtime/control_plane_services.ts",
    [
      "service.preflightInstall(",
      "result.manualActionRequired.push(",
      "Marketplace auto-upgrade requires manual input or validation review",
      "Marketplace auto-upgrade policy requires installationId",
      "installationId: installation.installationId",
      "productTransferReadiness: async () => ({ ready: true })"
    ].join("\n"),
    errors
  );
  assert.match(
    errors.join("\n"),
    /must delegate transfer and release readiness to the cohesive readiness domain/u
  );
});

test("Marketplace architecture rejects release readiness without persistence and scheduler probes", () => {
  const errors = [];
  checkMarketplaceBoundary(
    "apps/api/src/marketplace/core/marketplace_release_readiness.ts",
    "export async function readiness() { return { ready: true }; }",
    errors
  );
  assert.match(
    errors.join("\n"),
    /must use real persistence, package, signing, and scheduler probes/u
  );
});

test("Marketplace architecture rejects project-only authorization without official operations", () => {
  const errors = [];
  checkMarketplaceBoundary(
    "apps/api/src/routes/marketplace.ts",
    "handleMarketplaceInstallationRoutes(); requireRouteProjectAccess();",
    errors
  );
  assert.match(
    errors.join("\n"),
    /must enforce official operations after project\/store authorization/u
  );
});

test("Marketplace architecture rejects a release-check UI without the owner operation contract", () => {
  const errors = [];
  checkMarketplaceBoundary(
    "apps/foundry-web/src/features/marketplace/useMarketplaceController.tsx",
    "export function Marketplace() { return null; }",
    errors
  );
  assert.match(
    errors.join("\n"),
    /must expose operation-aware release checks without replacing server authorization/u
  );
});

test("Marketplace architecture rejects a Publishing Center that hides release evidence", () => {
  const errors = [];
  checkMarketplaceBoundary(
    "apps/foundry-web/src/features/marketplace/publishing/MarketplacePublishingCenter.tsx",
    "export function MarketplacePublishingCenter() { return null; }",
    errors
  );
  assert.match(
    errors.join("\n"),
    /must render authoritative release-readiness evidence/u
  );
});

test("Marketplace architecture rejects store-link controls that ignore the link operation", () => {
  const errors = [];
  checkMarketplaceBoundary(
    "apps/foundry-web/src/features/marketplace/dialogs/MarketplaceStoreSettingsDialog.tsx",
    "export function MarketplaceStoreSettingsDialog() { return null; }",
    errors
  );
  assert.match(
    errors.join("\n"),
    /must remain permission-aware, local-only, and one-way/u
  );
});

test("Marketplace architecture rejects rebuilding an export file from the command response", () => {
  const errors = [];
  checkMarketplaceBoundary(
    "apps/foundry-web/src/features/marketplace/useMarketplaceGovernanceActions.ts",
    [
      "MARKETPLACE_OPERATION.exportProduct",
      "MarketplaceReleaseReadinessResponse",
      'withProjectIdQuery(\"/api/marketplace/release-readiness\"',
      "canExportMarketplaceProduct",
      'i18n.t(\"marketplace.releaseChecks\")',
      'className=\"marketplace-release-readiness\"',
      "anchor.href = result.downloadUrl",
      "JSON.stringify(result.artifact)"
    ].join("\n"),
    errors
  );
  assert.match(errors.join("\n"), /must download the server-hosted short-lived export/u);
});

test("Marketplace architecture rejects linked installation jobs without official Ontology entity limits", () => {
  const errors = [];
  checkMarketplaceBoundary(
    "apps/api/src/marketplace/installation/marketplace_installation_entity_limits.ts",
    "export function validate() { return true; }",
    errors
  );
  assert.match(
    errors.join("\n"),
    /must enforce the official distinct Ontology entity limits before writes/u
  );
});

test("Marketplace architecture rejects installation jobs without official Store and Space boundaries", () => {
  const plannerErrors = [];
  checkMarketplaceBoundary(
    "apps/api/src/marketplace/installation/marketplace_installation_batch.ts",
    "export function planMarketplaceInstallationBatch() {}",
    plannerErrors
  );
  assert.match(plannerErrors.join("\n"), /must remain in one Store/u);

  const routeErrors = [];
  checkMarketplaceBoundary(
    "apps/api/src/routes/marketplace_installation_routes.ts",
    [
      "MARKETPLACE_OPERATIONS.installFromLocalStore",
      "MARKETPLACE_OPERATIONS.useResourceAsInput",
      "MARKETPLACE_OPERATIONS.installIn",
      "requireMarketplaceInstallMutationOperations"
    ].join("\n"),
    routeErrors
  );
  assert.match(routeErrors.join("\n"), /trusted same-Space project scope/u);
});

test("Marketplace architecture rejects asymmetric or Production-only project locking", () => {
  const lockErrors = [];
  checkMarketplaceBoundary(
    "apps/api/src/platform/projects/platform_project_marketplace_lock.ts",
    "export function marketplaceProjectUnlockMetadata() {}",
    lockErrors
  );
  assert.match(lockErrors.join("\n"), /Production and Singleton/u);

  const routeErrors = [];
  checkMarketplaceBoundary(
    "apps/api/src/routes/marketplace_installation_routes.ts",
    [
      "MARKETPLACE_OPERATIONS.installFromLocalStore",
      "MARKETPLACE_OPERATIONS.useResourceAsInput",
      "MARKETPLACE_OPERATIONS.installIn",
      "requireMarketplaceInstallMutationOperations",
      "access.spaceId !== primary.spaceId",
      "installations included in one job must target projects in the same space",
      "linked installation references must remain in the same space"
    ].join("\n"),
    routeErrors
  );
  assert.match(routeErrors.join("\n"), /Lock down and Unlock/u);
});

test("Marketplace architecture rejects control-plane execution that skips aggregate entity limits", () => {
  const errors = [];
  checkMarketplaceBoundary(
    "apps/api/src/core/runtime/control_plane_services.ts",
    [
      "service.preflightInstall(",
      "result.manualActionRequired.push(",
      "Marketplace auto-upgrade requires manual input or validation review",
      "Marketplace auto-upgrade policy requires installationId",
      "installationId: installation.installationId",
      "productTransferReadiness: async",
      "releaseReadiness: async",
      "marketplaceProductTransferInfrastructureReadiness(",
      "marketplaceReleaseReadiness(",
      "marketplaceLinkedStoreIdsByStore(remoteAccess.stores)",
      "const authoringCatalog = await effectiveCatalog(filters)",
      "marketplaceLinkedStoreIdsByStore(authoringCatalog.stores)",
      "[preview.product]",
      "{ linkedStoreIdsByStore }"
    ].join("\n"),
    errors
  );
  assert.match(
    errors.join("\n"),
    /must fail fast on official Ontology entity limits/u
  );
});
