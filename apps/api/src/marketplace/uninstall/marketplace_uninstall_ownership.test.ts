import assert from "node:assert/strict";
import test from "node:test";
import type {
  FoundryConfigDraftRecord
} from "#shared/foundry-config";
import type {
  MarketplaceInstallation,
  MarketplaceProduct
} from "#shared/marketplace";
import {
  marketplaceOwnedUninstallResources
} from "./marketplace_uninstall.js";

test("builds an uninstall preview only from published installation-owned resources", () => {
  assert.deepEqual(
    marketplaceOwnedUninstallResources(
      installation(),
      [
        draft("object-draft", "ontology_object_type", {
          id: "Aircraft",
          label: { default: "Aircraft" },
          marketplace: { installationId: "installation-one" }
        }),
        draft("action-draft", "action_type", {
          id: "InspectAircraft",
          title: "Inspect aircraft",
          marketplace: { installationId: "installation-one" }
        }),
        draft("manifest-draft", "workspace", {
          installationId: "installation-one"
        })
      ],
      product()
    ),
    [{
      kind: "ontology_object_type",
      resourceId: "Aircraft",
      resourceName: "Aircraft",
      sourceDraftId: "object-draft",
      status: "pending"
    }, {
      kind: "action_type",
      resourceId: "InspectAircraft",
      resourceName: "Inspect aircraft",
      sourceDraftId: "action-draft",
      status: "pending"
    }, {
      kind: "runtime_plugin",
      resourceId: "aircraft-plugin",
      resourceName: "aircraft-plugin",
      status: "pending"
    }]
  );
});

test("fails closed when a generated draft does not prove installation ownership", () => {
  assert.throws(
    () => marketplaceOwnedUninstallResources(
      installation(),
      [
        draft("object-draft", "ontology_object_type", {
          id: "Aircraft",
          marketplace: { installationId: "another-installation" }
        }),
        draft("action-draft", "action_type", {
          id: "InspectAircraft",
          marketplace: { installationId: "installation-one" }
        }),
        draft("manifest-draft", "workspace", {
          installationId: "installation-one"
        })
      ]
    ),
    /not owned by this installation/
  );
});

test("includes materialized Agent and Chatbot targets in the uninstall preview", () => {
  const targetInstallation = {
    ...installation(),
    generatedDraftIds: [],
    resourceStates: [{
      resourceKey: "agent:shipment-agent",
      kind: "agent" as const,
      resourceId: "shipment-agent",
      status: "materialized" as const,
      resolvedResourceId: "marketplace-agent-target"
    }]
  };
  const targetProduct = {
    ...product(),
    resourceManifest: {
      schemaVersion: 1 as const,
      resources: [{
        resourceId: "shipment-agent",
        kind: "agent" as const,
        label: "Shipment Agent",
        required: true,
        strategy: "agent_draft_registry" as const,
        dependencies: [],
        agent: {
          id: "shipment-agent",
          agentType: "standard" as const,
          displayName: "Shipment Agent",
          description: "Shipment Agent",
          model: "gpt-shipment",
          instructions: "Review shipment exceptions."
        }
      }]
    }
  };
  const resources = marketplaceOwnedUninstallResources(
    targetInstallation,
    [],
    targetProduct
  );
  assert.equal(resources.some((resource) =>
    resource.kind === "agent"
    && resource.resourceId === "marketplace-agent-target"
    && resource.resourceName === "Shipment Agent"
  ), true);
});

test("shows tenant-scoped Marketplace models as retained during uninstall", () => {
  const resources = marketplaceOwnedUninstallResources(
    {
      ...installation(),
      generatedDraftIds: ["manifest-draft"],
      resourceStates: [{
        resourceKey: "model:shipment-chat",
        kind: "model",
        resourceId: "shipment-chat",
        status: "registered"
      }]
    },
    [draft("manifest-draft", "workspace", {
      installationId: "installation-one"
    })],
    {
      ...product(),
      resourceManifest: {
        schemaVersion: 1,
        resources: [{
          kind: "model",
          resourceId: "shipment-chat",
          label: "Shipment Chat",
          required: true,
          strategy: "model_resource_registry",
          dependencies: []
        }]
      }
    }
  );

  assert.deepEqual(resources.find((resource) => resource.kind === "model"), {
    kind: "model",
    resourceId: "shipment-chat",
    resourceName: "Shipment Chat",
    status: "retained",
    reason: "Tenant-scoped AIP model registration is retained after uninstall because it may be shared across project installations; manage it through AIP Control."
  });
});

test("includes a materialized Developer Application in the governed uninstall plan", () => {
  const targetInstallation = {
    ...installation(),
    generatedDraftIds: [],
    resourceStates: [{
      resourceKey: "developer_application:source-app",
      kind: "developer_application" as const,
      resourceId: "source-app",
      resolvedResourceId: "installed-app",
      status: "materialized" as const
    }]
  };
  const resources = marketplaceOwnedUninstallResources(targetInstallation, []);
  assert.deepEqual(resources.find((resource) => resource.kind === "developer_application"), {
    kind: "developer_application",
    resourceId: "installed-app",
    resourceName: "source-app",
    status: "pending"
  });
});

test("includes materialized Folder Structure outputs in the uninstall plan", () => {
  const resources = marketplaceOwnedUninstallResources({
    ...installation(),
    generatedDraftIds: [],
    folderStates: [{
      folderKey: "folder:source-reports",
      sourceFolderId: "source-reports",
      targetFolderId: "marketplace-folder-reports",
      name: "Reports",
      relativePath: "Operations / Reports",
      status: "materialized",
    }],
  }, []);
  assert.deepEqual(resources.find((resource) => resource.kind === "folder"), {
    kind: "folder",
    resourceId: "marketplace-folder-reports",
    resourceName: "Operations / Reports",
    status: "pending",
  });
});

function installation(): MarketplaceInstallation {
  return {
    installationId: "installation-one",
    productId: "aircraft",
    productName: "Aircraft",
    version: "1.0.0",
    projectId: "project-one",
    projectName: "Project one",
    status: "installed",
    installedAt: "2026-07-30T00:00:00.000Z",
    installedBy: "owner",
    inputValues: {},
    generatedDraftIds: ["object-draft", "action-draft", "manifest-draft"]
  };
}

function product(): MarketplaceProduct {
  return {
    productId: "aircraft",
    storeId: "local",
    name: "Aircraft",
    summary: "Aircraft",
    description: "Aircraft",
    category: "Applications",
    version: "1.0.0",
    releaseChannel: "stable",
    icon: "applications",
    tags: [],
    updatedAt: "2026-07-30T00:00:00.000Z",
    builder: "Platform",
    runtimePlugin: {
      pluginId: "aircraft-plugin",
      module: "./aircraft.js"
    },
    content: {
      ontologyObjects: [],
      actionTypes: [],
      toolboxes: [],
      scenarios: [],
      codeTemplates: [],
      dataSources: []
    },
    inputs: [],
    changelog: []
  };
}

function draft(
  draftId: string,
  kind: FoundryConfigDraftRecord["kind"],
  payload: Record<string, unknown>
): FoundryConfigDraftRecord {
  return {
    draftId,
    kind,
    title: draftId,
    status: "published",
    createdAt: "2026-07-30T00:00:00.000Z",
    updatedAt: "2026-07-30T00:00:00.000Z",
    createdBy: "owner",
    projectId: "project-one",
    payload,
    notes: []
  };
}
