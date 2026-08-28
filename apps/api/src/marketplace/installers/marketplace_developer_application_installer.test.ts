import assert from "node:assert/strict";
import test from "node:test";
import type { MarketplaceProduct } from "#shared/marketplace";
import type { DeveloperApplicationService } from "../../platform/developer-applications/developer_application_service.js";
import {
  materializeMarketplaceDeveloperApplications,
  preflightMarketplaceDeveloperApplications
} from "./marketplace_developer_application_installer.js";
import { previewMarketplaceProduct } from "../products/marketplace_product_authoring.js";

const product: MarketplaceProduct = {
  productId: "application-product",
  storeId: "local-store",
  name: "Application product",
  summary: "Portable application",
  description: "Portable application",
  category: "Applications",
  version: "1.0.0",
  releaseChannel: "stable",
  icon: "application",
  tags: [],
  updatedAt: "2026-08-13T00:00:00.000Z",
  builder: "builder",
  changelog: [],
  inputs: [{
    id: "developer-application:source-app:subdomain",
    label: "Application subdomain",
    type: "string",
    required: true
  }],
  content: {
    ontologyObjects: [],
    actionTypes: [],
    toolboxes: [],
    scenarios: [],
    codeTemplates: [],
    dataSources: [],
    developerApplicationPackages: [{
      applicationId: "source-app",
      package: {
        schemaVersion: 1,
        exportedAt: "2026-08-13T00:00:00.000Z",
        sourceApplicationId: "source-app",
        application: {
          slug: "portable-app",
          displayName: "Portable app",
          description: "Portable app",
          applicationType: "client",
          authorizationProfile: {
            mode: "user_delegated",
            restrictionMode: "restricted",
            redirectUris: [],
            corsOrigins: []
          },
          resourceSelection: {
            scope: "project",
            objectTypeIds: [],
            interfaceTypeIds: [],
            linkTypeIds: [],
            actionTypeIds: [],
            logicFunctionIds: [],
            platformOperations: []
          }
        },
        authorizationClients: [],
        website: { domainType: "enrollment_subdomain" }
      }
    }]
  }
};

test("Developer Application preflight requires target hosting parameters", async () => {
  const issues = await preflightMarketplaceDeveloperApplications(product, {}, {
    developerApplications: {} as DeveloperApplicationService
  });
  assert.deepEqual(issues.map((issue) => issue.code), ["developer_application_host_missing"]);
  assert.equal((await preflightMarketplaceDeveloperApplications(product, {
    "developer-application:source-app:subdomain": "installed-app"
  }, { developerApplications: {} as DeveloperApplicationService })).length, 0);
});

test("product authoring carries Developer Application outputs and infers install-time hosting inputs", () => {
  const preview = previewMarketplaceProduct({
    productId: "application-product",
    storeId: "local-store",
    name: "Application product",
    summary: "Portable application",
    description: "Portable application",
    category: "Applications",
    version: "1.0.0",
    releaseChannel: "stable",
    installationMode: "production",
    icon: "application",
    tags: [],
    builder: "builder",
    workshopAppIds: [],
    developerApplicationIds: ["source-app"],
    developerApplicationPackages: product.content.developerApplicationPackages
  }, [], undefined, undefined);
  assert.equal(preview.validation.ok, true, preview.validation.issues.join("; "));
  assert.equal(preview.product.content.developerApplicationPackages?.length, 1);
  assert.equal(preview.product.inputs[0]?.id, "developer-application:source-app:subdomain");
  assert.equal(
    preview.product.resourceManifest?.resources[0]?.strategy,
    "developer_application_registry"
  );
});

test("Developer Application materialization delegates to the governed registry with verified project scope", async () => {
  const calls: unknown[] = [];
  const service = {
    installMarketplacePackage: async (request: unknown, context: unknown) => {
      calls.push({ request, context });
      return {
        ok: true as const,
        kind: "developer_application_marketplace_installation" as const,
        generatedAt: "2026-08-13T00:00:00.000Z",
        application: { applicationId: "installed-app" },
        authorizationClients: [],
        domainApprovalRequired: true
      } as never;
    }
  } as unknown as DeveloperApplicationService;
  const states = await materializeMarketplaceDeveloperApplications(
    product,
    "installation-1",
    "target-project",
    { "developer-application:source-app:subdomain": "installed-app" },
    { organizationId: "org", spaceId: "space" },
    {
      developerApplications: service,
      projectAccess: { actor: "installer" }
    }
  );
  assert.equal(states.get("developer_application:source-app")?.resolvedResourceId, "installed-app");
  assert.deepEqual(calls, [{
    request: {
      projectId: "target-project",
      installationId: "installation-1",
      package: product.content.developerApplicationPackages![0]!.package,
      subdomain: "installed-app"
    },
    context: {
      actor: "installer",
      actorGroups: undefined,
      actorPermissions: undefined,
      projectId: "target-project",
      organizationId: "org",
      spaceId: "space"
    }
  }]);

  calls.length = 0;
  await materializeMarketplaceDeveloperApplications(
    product,
    "installation-2",
    "target-project",
    { "developer-application:source-app:subdomain": "installed-app" },
    { organizationId: "org", spaceId: "space" },
    { developerApplications: service, projectAccess: { actor: "installer" } },
    {
      ...productInstallation(),
      resourceStates: [{
        resourceKey: "developer_application:source-app",
        kind: "developer_application",
        resourceId: "source-app",
        resolvedResourceId: "installed-app",
        status: "materialized"
      }]
    }
  );
  assert.equal((calls[0] as { request: { targetApplicationId?: string } }).request.targetApplicationId, "installed-app");
});

function productInstallation() {
  return {
    installationId: "installation-1",
    productId: product.productId,
    productName: product.name,
    version: product.version,
    projectId: "target-project",
    projectName: "Target project",
    status: "installed" as const,
    installedAt: "2026-08-13T00:00:00.000Z",
    installedBy: "installer",
    inputValues: {},
    generatedDraftIds: []
  };
}
