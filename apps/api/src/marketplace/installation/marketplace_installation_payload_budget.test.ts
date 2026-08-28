import assert from "node:assert/strict";
import test from "node:test";

import {
  assertMarketplaceInstallationPayload,
  marketplaceInstallationPayloadIssues,
  MAX_MARKETPLACE_INSTALLATION_PAYLOAD_BYTES
} from "./marketplace_installation_payload_budget.js";

function installation(overrides: Record<string, unknown> = {}) {
  return {
    installationId: "installation-1",
    productId: "product-1",
    productName: "Product 1",
    version: "1.0.0",
    projectId: "project-1",
    projectName: "Project 1",
    status: "installed",
    installedAt: "2026-08-07T00:00:00.000Z",
    installedBy: "user-1",
    inputValues: {},
    generatedDraftIds: [],
    ...overrides
  };
}

test("Marketplace installation payload budget accepts a bounded identity image", () => {
  const value = installation();
  assert.deepEqual(marketplaceInstallationPayloadIssues(value), []);
  assert.doesNotThrow(() => assertMarketplaceInstallationPayload(value));
});

test("Marketplace installation payload budget rejects missing identity", () => {
  assert.match(
    marketplaceInstallationPayloadIssues(installation({ status: "" })).join(" "),
    /status/
  );
});

test("Marketplace installation payload budget rejects oversized current state", () => {
  const value = installation({ failureReason: "x".repeat(MAX_MARKETPLACE_INSTALLATION_PAYLOAD_BYTES) });
  assert.match(
    marketplaceInstallationPayloadIssues(value).join(" "),
    /current-state limit/
  );
});
