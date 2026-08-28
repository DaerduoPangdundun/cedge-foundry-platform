import assert from "node:assert/strict";
import test from "node:test";
import type { OntologyRegistryResponse } from "#shared/ontology";
import { PLATFORM_MARKETPLACE_CATALOG } from "../../presets/core/platform_core_runtime_seed.js";
import { preflightMarketplaceInstallation } from "./marketplace_installation_preflight.js";

test("identity-only datasource inputs reject unrelated ready datasources", () => {
  const product = PLATFORM_MARKETPLACE_CATALOG.products?.[0];
  assert.ok(product);
  const ontology = {
    dataSources: [
      dataSource("local-platform"),
      dataSource("unrelated-ready")
    ],
    sourceMappings: []
  } as unknown as OntologyRegistryResponse;

  const incompatible = preflightMarketplaceInstallation(
    product,
    "project-target",
    request("unrelated-ready"),
    ontology
  );
  assert.equal(incompatible.response.status, "blocked");
  assert.deepEqual(
    incompatible.response.issues.map((issue) => issue.code),
    ["target_data_source_incompatible"]
  );

  const compatible = preflightMarketplaceInstallation(
    product,
    "project-target",
    request("local-platform"),
    ontology
  );
  assert.equal(compatible.response.status, "ready");
  assert.deepEqual(
    compatible.response.dataSourceOptions[0]?.candidates.map((candidate) => candidate.dataSourceId),
    ["local-platform"]
  );
});

function request(dataSourceId: string) {
  return {
    productId: "foundry-platform-starter-kit",
    projectId: "project-target",
    installedBy: "tester",
    dataSourceBindings: {
      "data-source:local-platform": { dataSourceId }
    }
  };
}

function dataSource(id: string) {
  return {
    id,
    label: id,
    kind: "dataset",
    status: "ready",
    description: id,
    evidence: []
  };
}
