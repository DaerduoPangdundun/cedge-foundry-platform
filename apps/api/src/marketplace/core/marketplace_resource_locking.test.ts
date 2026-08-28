import assert from "node:assert/strict";
import test from "node:test";
import type { MarketplaceProduct } from "#shared/marketplace";
import type { PlatformPersistenceService } from "../../core/persistence/platform_persistence_service.js";
import { withMarketplaceInstallResourceLocks } from "./marketplace.js";

test("nests Marketplace resource locks in the canonical cross-resource order", async () => {
  const acquired: string[] = [];
  const persistence = {
    withAdvisoryLock: async <T>(key: string, task: () => Promise<T>): Promise<T> => {
      acquired.push(key.split("\u0000", 1)[0]!);
      return task();
    }
  } as unknown as PlatformPersistenceService;

  const result = await withMarketplaceInstallResourceLocks(
    productWithAllResourceLocks(),
    { namespace: "marketplace-lock-order" },
    persistence,
    { organizationId: "org-lock-order", spaceId: "space-lock-order" },
    "project-lock-order",
    async () => {
      acquired.push("task");
      return "completed";
    }
  );

  assert.equal(result, "completed");
  assert.deepEqual(acquired, [
    "marketplace-model-resource-registry",
    "marketplace-agent-draft-registry",
    "marketplace-function-resource-registry",
    "marketplace-workshop-draft-registry",
    "marketplace-data-connection-source-registry",
    "marketplace-code-template-resource-registry",
    "marketplace-project-file-resource-registry",
    "marketplace-simulation-scenario-registry",
    "task"
  ]);
});

function productWithAllResourceLocks(): MarketplaceProduct {
  return {
    productId: "lock-order-product",
    storeId: "local",
    name: "Lock order product",
    summary: "Lock order",
    description: "Lock order",
    category: "Infrastructure",
    version: "1.0.0",
    releaseChannel: "stable",
    icon: "settings",
    tags: [],
    updatedAt: "2026-08-07T00:00:00.000Z",
    builder: "test",
    content: {
      ontologyObjects: [],
      actionTypes: [],
      toolboxes: [],
      scenarios: [],
      codeTemplates: [],
      dataSources: []
    },
    resourceManifest: {
      schemaVersion: 1,
      resources: [
        resource("model", "model_resource_registry"),
        resource("agent", "agent_draft_registry"),
        resource("function", "function_resolution"),
        resource("workshop_module", "workshop_draft_registry", "workshop-draft-package-v1"),
        resource("data_source", "data_connection_source_registry", "data-connection-source-package-v1"),
        resource("scenario", "simulation_scenario_registry", "simulation-scenario-package-v1"),
        resource("code_template", "code_repository_template_registry", "code-repository-template-package-v1"),
        resource("media", "project_resource_file_registry", "project-media-file-package-v1"),
        resource("document", "project_resource_file_registry", "project-document-file-package-v1")
      ]
    },
    inputs: [],
    changelog: []
  };
}

function resource(
  kind: "model" | "agent" | "function" | "workshop_module" | "data_source" | "scenario" | "code_template" | "media" | "document",
  strategy:
    | "model_resource_registry"
    | "agent_draft_registry"
    | "function_resolution"
    | "workshop_draft_registry"
    | "data_connection_source_registry"
    | "simulation_scenario_registry"
    | "code_repository_template_registry"
    | "project_resource_file_registry",
  sourceVersion?: string
) {
  return {
    kind,
    resourceId: `${kind}-resource`,
    label: `${kind} resource`,
    required: true,
    strategy,
    dependencies: [],
    ...(sourceVersion ? { source: { version: sourceVersion } } : {})
  };
}
